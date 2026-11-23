import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env'
import type { Db } from '../../db'
import { currentUser, parse, RateLimiter } from '../../plugins/core'
import { HttpError } from '../../shared/errors'
import { pieceSchema } from '../../shared/pieces'
import { parseWav, WavError } from '../../shared/wav'
import type { Storage } from '../../storage/storage'
import { sampleUsage } from './access'

const uploadFieldsSchema = z.object({
  label: z.string().trim().min(1, 'Informe um nome').max(40, 'Máximo de 40 caracteres'),
  piece: pieceSchema,
})

const listQuerySchema = z.object({ piece: pieceSchema.optional() })

interface SampleRow {
  id: string
  ownerId: string | null
  piece: string
  label: string
  gain: number
  sizeBytes: number
  durationMs: number | null
}

export function serializeSample(sample: SampleRow) {
  return {
    id: sample.id,
    label: sample.label,
    piece: sample.piece,
    gain: sample.gain,
    isSystem: sample.ownerId === null,
    sizeBytes: sample.sizeBytes,
    durationMs: sample.durationMs,
    fileUrl: `/api/v1/samples/${encodeURIComponent(sample.id)}/file`,
  }
}

function slugify(label: string): string {
  return (
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/\.wav$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'sample'
  )
}

/**
 * Recebe o multipart (`file`, `label`, `piece`), confere o conteúdo do WAV e grava.
 * `ownerId = null` -> sample do sistema (admin).
 */
export async function receiveSample(
  deps: { env: Env; db: Db; storage: Storage },
  request: FastifyRequest,
  ownerId: string | null,
) {
  const { env, db, storage } = deps
  if (!request.isMultipart()) throw new HttpError('BAD_REQUEST', 'Envie multipart/form-data')

  const fields: Record<string, string> = {}
  let file: Buffer | null = null
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      if (part.fieldname !== 'file' || file) {
        part.file.resume()
        continue
      }
      file = await part.toBuffer() // lança FST_REQ_FILE_TOO_LARGE -> 413
    } else if (typeof part.value === 'string') {
      fields[part.fieldname] = part.value
    }
  }

  if (!file) {
    throw new HttpError('VALIDATION_ERROR', 'Dados inválidos', [
      { path: 'file', message: 'Envie um arquivo .wav no campo "file"' },
    ])
  }

  let info
  try {
    info = parseWav(file)
  } catch (error) {
    if (error instanceof WavError) {
      throw new HttpError('UNSUPPORTED_MEDIA_TYPE', `Arquivo WAV inválido: ${error.message}`)
    }
    throw error
  }

  const body = parse(uploadFieldsSchema, fields)

  if (ownerId) {
    const count = await db.sample.count({ where: { ownerId } })
    if (count >= env.MAX_USER_SAMPLES) {
      throw new HttpError('CONFLICT', `Limite de ${env.MAX_USER_SAMPLES} samples atingido`)
    }
  }

  const fileName = `${randomUUID()}.wav` // nunca usa o nome enviado
  const id = ownerId ? randomUUID() : `${slugify(body.label)}-${randomUUID().slice(0, 6)}`
  await storage.save(fileName, file)
  try {
    const sample = await db.sample.create({
      data: {
        id,
        ownerId,
        piece: body.piece,
        label: body.label,
        fileName,
        gain: 1,
        sizeBytes: file.length,
        durationMs: info.durationMs,
      },
    })
    return serializeSample(sample)
  } catch (error) {
    await storage.delete(fileName).catch(() => undefined)
    throw error
  }
}

/** Apaga o sample se ninguém o usa; senão 409 com a lista de usos (RF-33/41). */
export async function removeSample(
  deps: { db: Db; storage: Storage },
  sample: { id: string; fileName: string },
) {
  const usage = await sampleUsage(deps.db, sample.id)
  if (usage.length) throw new HttpError('CONFLICT', 'Sample em uso', usage)
  try {
    await deps.db.sample.delete({ where: { id: sample.id } })
  } catch (error) {
    // Corrida: um kit passou a usar o sample entre a checagem e o delete (RESTRICT).
    if ((error as { code?: string }).code === 'P2003') {
      throw new HttpError('CONFLICT', 'Sample em uso', await sampleUsage(deps.db, sample.id))
    }
    throw error
  }
  await deps.storage.delete(sample.fileName).catch(() => undefined)
}

export function sampleRoutes(deps: { env: Env; db: Db; storage: Storage }) {
  const { env, db, storage } = deps
  const uploadLimiter = new RateLimiter(env.UPLOAD_RATE_LIMIT_MAX, 60 * 60_000)

  return async function register(app: FastifyInstance) {
    const auth = { preHandler: app.authenticate }

    app.get('/samples', auth, async (request) => {
      const me = currentUser(request)
      const { piece } = parse(listQuerySchema, request.query)
      const samples = await db.sample.findMany({
        where: { OR: [{ ownerId: null }, { ownerId: me.id }], ...(piece ? { piece } : {}) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return samples.map(serializeSample)
    })

    app.post('/samples', auth, async (request, reply) => {
      const me = currentUser(request)
      uploadLimiter.consume(me.id, reply)
      const sample = await receiveSample(deps, request, me.id)
      return reply.code(201).send(sample)
    })

    app.get<{ Params: { id: string } }>('/samples/:id/file', async (request, reply) => {
      const sample = await db.sample.findUnique({ where: { id: request.params.id } })
      if (!sample) throw new HttpError('NOT_FOUND', 'Sample não encontrado')

      const isSystem = sample.ownerId === null
      if (!isSystem) {
        await app.authenticate(request)
        if (currentUser(request).id !== sample.ownerId) {
          throw new HttpError('NOT_FOUND', 'Sample não encontrado')
        }
      }

      const etag = `"${sample.id}-${sample.sizeBytes}-${sample.createdAt.getTime()}"`
      void reply
        .header('ETag', etag)
        .header('Cache-Control', `${isSystem ? 'public' : 'private'}, max-age=86400`)
        .header('Content-Type', 'audio/wav')
      if (request.headers['if-none-match'] === etag) return reply.code(304).send()

      let data: Buffer
      try {
        data = await storage.read(sample.fileName)
      } catch {
        throw new HttpError('NOT_FOUND', 'Arquivo do sample não encontrado')
      }
      return reply.send(data)
    })

    app.delete<{ Params: { id: string } }>('/samples/:id', auth, async (request, reply) => {
      const me = currentUser(request)
      const sample = await db.sample.findUnique({ where: { id: request.params.id } })
      if (!sample || (sample.ownerId !== null && sample.ownerId !== me.id)) {
        throw new HttpError('NOT_FOUND', 'Sample não encontrado')
      }
      if (sample.ownerId === null) throw new HttpError('FORBIDDEN', 'Samples do sistema são somente leitura')
      await removeSample({ db, storage }, sample)
      return reply.code(204).send()
    })
  }
}


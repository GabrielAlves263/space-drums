import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import type { Db } from '../../db'
import { HttpError } from '../../shared/errors'
import {
  PIECE_IDS,
  pieceSettingsMapSchema,
  type PieceSettingsMap,
} from '../../shared/pieces'
import { assertPieceSamples } from '../samples/access'

export const kitBodySchema = z.object({
  name: z.string().trim().min(1, 'Informe um nome').max(40, 'Máximo de 40 caracteres'),
  pieces: pieceSettingsMapSchema,
})
export const cloneBodySchema = z
  .object({ name: z.string().trim().min(1).max(40).optional() })
  .optional()

type KitRow = Prisma.KitGetPayload<{ include: { pieces: true } }>

export function serializeKit(kit: KitRow) {
  const pieces = {} as PieceSettingsMap
  for (const row of kit.pieces) {
    pieces[row.piece] = {
      sampleId: row.sampleId,
      volume: row.volume,
      threshold: row.threshold,
      pitch: row.pitch,
      pan: row.pan,
    }
  }
  return {
    id: kit.id,
    name: kit.name,
    isSystem: kit.ownerId === null,
    ownerId: kit.ownerId,
    pieces,
    updatedAt: kit.updatedAt.toISOString(),
  }
}

export function pieceRows(pieces: PieceSettingsMap) {
  return PIECE_IDS.map((piece) => ({ piece, ...pieces[piece] }))
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string }).code === 'P2002'
}

/** Kit visível ao usuário (sistema ou dele); senão 404 (não revela existência). */
export async function findVisibleKit(db: Db, userId: string, kitId: string) {
  if (!z.uuid().safeParse(kitId).success) throw new HttpError('NOT_FOUND', 'Kit não encontrado')
  const kit = await db.kit.findFirst({
    where: { id: kitId, OR: [{ ownerId: null }, { ownerId: userId }] },
    include: { pieces: true },
  })
  if (!kit) throw new HttpError('NOT_FOUND', 'Kit não encontrado')
  return kit
}

async function assertNameFree(db: Db, ownerId: string | null, name: string, exceptId?: string) {
  const clash = await db.kit.findFirst({
    where: {
      ownerId,
      name: { equals: name, mode: 'insensitive' },
      ...(exceptId ? { NOT: { id: exceptId } } : {}),
    },
    select: { id: true },
  })
  if (clash) {
    throw new HttpError('CONFLICT', 'Já existe um kit com esse nome', [
      { path: 'name', message: 'Nome já usado por outro kit' },
    ])
  }
}

export async function listKits(db: Db, userId: string) {
  const kits = await db.kit.findMany({
    where: { OR: [{ ownerId: null }, { ownerId: userId }] },
    include: { pieces: true },
  })
  // Sistema primeiro, depois por nome.
  kits.sort(
    (a, b) =>
      Number(b.ownerId === null) - Number(a.ownerId === null) ||
      a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }),
  )
  return kits.map(serializeKit)
}

/** `ownerId = null` cria kit do sistema (admin). */
export async function createKit(
  db: Db,
  ownerId: string | null,
  body: z.infer<typeof kitBodySchema>,
  maxKits: number,
) {
  if (ownerId) {
    const count = await db.kit.count({ where: { ownerId } })
    if (count >= maxKits) {
      throw new HttpError('CONFLICT', `Limite de ${maxKits} kits atingido`)
    }
  }
  await assertNameFree(db, ownerId, body.name)
  await assertPieceSamples(db, ownerId, body.pieces)
  try {
    const kit = await db.kit.create({
      data: { ownerId, name: body.name, pieces: { create: pieceRows(body.pieces) } },
      include: { pieces: true },
    })
    return serializeKit(kit)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new HttpError('CONFLICT', 'Já existe um kit com esse nome', [
        { path: 'name', message: 'Nome já usado por outro kit' },
      ])
    }
    throw error
  }
}

export async function updateKit(
  db: Db,
  kitId: string,
  ownerId: string | null,
  body: z.infer<typeof kitBodySchema>,
) {
  await assertNameFree(db, ownerId, body.name, kitId)
  await assertPieceSamples(db, ownerId, body.pieces)
  try {
    const [, , kit] = await db.$transaction([
      db.kitPiece.deleteMany({ where: { kitId } }),
      db.kitPiece.createMany({ data: pieceRows(body.pieces).map((row) => ({ kitId, ...row })) }),
      db.kit.update({
        where: { id: kitId },
        data: { name: body.name, updatedAt: new Date() },
        include: { pieces: true },
      }),
    ])
    return serializeKit(kit)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new HttpError('CONFLICT', 'Já existe um kit com esse nome', [
        { path: 'name', message: 'Nome já usado por outro kit' },
      ])
    }
    throw error
  }
}

export async function cloneKit(
  db: Db,
  userId: string,
  kitId: string,
  requestedName: string | undefined,
  maxKits: number,
) {
  const source = await findVisibleKit(db, userId, kitId)
  const count = await db.kit.count({ where: { ownerId: userId } })
  if (count >= maxKits) throw new HttpError('CONFLICT', `Limite de ${maxKits} kits atingido`)

  let name = requestedName
  if (!name) {
    const base = `${source.name} (cópia)`.slice(0, 40)
    name = base
    for (let n = 2; n < 100; n++) {
      const clash = await db.kit.findFirst({
        where: { ownerId: userId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      })
      if (!clash) break
      name = `${base.slice(0, 40 - String(n).length - 1)} ${n}`
    }
  } else {
    await assertNameFree(db, userId, name)
  }

  const kit = await db.kit.create({
    data: {
      ownerId: userId,
      name,
      pieces: {
        create: source.pieces.map((row) => ({
          piece: row.piece,
          sampleId: row.sampleId,
          volume: row.volume,
          threshold: row.threshold,
          pitch: row.pitch,
          pan: row.pan,
        })),
      },
    },
    include: { pieces: true },
  })
  return serializeKit(kit)
}

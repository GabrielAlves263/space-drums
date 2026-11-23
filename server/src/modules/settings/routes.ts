import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Db } from '../../db'
import { currentUser, parse } from '../../plugins/core'
import { defaultMapping, mappingSchema, type MappingSettings } from '../../shared/mapping'
import {
  defaultPieces,
  pieceSettingsMapSchema,
  type PieceSettingsMap,
} from '../../shared/pieces'
import { findVisibleKit, serializeKit } from '../kits/service'
import { assertPieceSamples } from '../samples/access'

const putSchema = z.object({
  selectedKitId: z.uuid().nullable().optional(),
  pieces: pieceSettingsMapSchema,
  mapping: mappingSchema,
})

const selectKitSchema = z.object({ kitId: z.string().min(1).max(64) })

interface SettingsDto {
  selectedKitId: string | null
  pieces: PieceSettingsMap
  mapping: MappingSettings
  updatedAt: string | null
}

export function settingsRoutes(deps: { db: Db }) {
  const { db } = deps

  async function load(userId: string): Promise<SettingsDto> {
    const row = await db.userSettings.findUnique({ where: { userId } })
    if (!row) {
      return { selectedKitId: null, pieces: defaultPieces(), mapping: defaultMapping(), updatedAt: null }
    }
    return {
      selectedKitId: row.selectedKitId,
      pieces: row.pieces as unknown as PieceSettingsMap,
      mapping: row.mapping as unknown as MappingSettings,
      updatedAt: row.updatedAt.toISOString(),
    }
  }

  return async function register(app: FastifyInstance) {
    const auth = { preHandler: app.authenticate }

    app.get('/me/settings', auth, async (request) => load(currentUser(request).id))

    app.put('/me/settings', auth, async (request) => {
      const me = currentUser(request)
      const body = parse(putSchema, request.body)
      await assertPieceSamples(db, me.id, body.pieces)

      const current = await db.userSettings.findUnique({
        where: { userId: me.id },
        select: { selectedKitId: true },
      })
      let selectedKitId = current?.selectedKitId ?? null
      if (body.selectedKitId !== undefined) {
        selectedKitId = body.selectedKitId
        if (selectedKitId) await findVisibleKit(db, me.id, selectedKitId)
      }

      const data = {
        selectedKitId,
        pieces: body.pieces as object,
        mapping: body.mapping as object,
        updatedAt: new Date(),
      }
      await db.userSettings.upsert({
        where: { userId: me.id },
        create: { userId: me.id, ...data },
        update: data,
      })
      return load(me.id)
    })

    app.post('/me/settings/select-kit', auth, async (request) => {
      const me = currentUser(request)
      const { kitId } = parse(selectKitSchema, request.body)
      const kit = serializeKit(await findVisibleKit(db, me.id, kitId))
      const current = await load(me.id)

      const data = {
        selectedKitId: kit.id,
        pieces: kit.pieces as object,
        mapping: current.mapping as object,
        updatedAt: new Date(),
      }
      await db.userSettings.upsert({
        where: { userId: me.id },
        create: { userId: me.id, ...data },
        update: data,
      })
      return load(me.id)
    })
  }
}


import type { FastifyInstance } from 'fastify'
import type { Env } from '../../config/env'
import type { Db } from '../../db'
import { currentUser, parse } from '../../plugins/core'
import { HttpError } from '../../shared/errors'
import {
  cloneBodySchema,
  cloneKit,
  createKit,
  findVisibleKit,
  kitBodySchema,
  listKits,
  serializeKit,
  updateKit,
} from './service'

export function kitRoutes(deps: { env: Env; db: Db }) {
  const { env, db } = deps

  return async function register(app: FastifyInstance) {
    const auth = { preHandler: app.authenticate }

    app.get('/kits', auth, async (request) => listKits(db, currentUser(request).id))

    app.get<{ Params: { id: string } }>('/kits/:id', auth, async (request) => {
      const kit = await findVisibleKit(db, currentUser(request).id, request.params.id)
      return serializeKit(kit)
    })

    app.post('/kits', auth, async (request, reply) => {
      const body = parse(kitBodySchema, request.body)
      const kit = await createKit(db, currentUser(request).id, body, env.MAX_USER_KITS)
      return reply.code(201).send(kit)
    })

    app.put<{ Params: { id: string } }>('/kits/:id', auth, async (request) => {
      const me = currentUser(request)
      const kit = await findVisibleKit(db, me.id, request.params.id)
      if (kit.ownerId === null) throw new HttpError('FORBIDDEN', 'Kits do sistema são somente leitura')
      return updateKit(db, kit.id, me.id, parse(kitBodySchema, request.body))
    })

    app.delete<{ Params: { id: string } }>('/kits/:id', auth, async (request, reply) => {
      const me = currentUser(request)
      const kit = await findVisibleKit(db, me.id, request.params.id)
      if (kit.ownerId === null) throw new HttpError('FORBIDDEN', 'Kits do sistema são somente leitura')
      // user_settings.selected_kit_id tem ON DELETE SET NULL (RF-25); os ajustes ficam.
      await db.kit.delete({ where: { id: kit.id } })
      return reply.code(204).send()
    })

    app.post<{ Params: { id: string } }>('/kits/:id/clone', auth, async (request, reply) => {
      const body = parse(cloneBodySchema, request.body ?? undefined)
      const kit = await cloneKit(
        db,
        currentUser(request).id,
        request.params.id,
        body?.name,
        env.MAX_USER_KITS,
      )
      return reply.code(201).send(kit)
    })
  }
}

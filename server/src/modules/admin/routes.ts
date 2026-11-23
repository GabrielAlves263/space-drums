import type { FastifyInstance } from 'fastify'
import type { Env } from '../../config/env'
import type { Db } from '../../db'
import { parse } from '../../plugins/core'
import { HttpError } from '../../shared/errors'
import type { Storage } from '../../storage/storage'
import { createKit, kitBodySchema, updateKit } from '../kits/service'
import { receiveSample, removeSample } from '../samples/routes'

/** Rotas /admin/*: kits e samples do sistema (owner_id = NULL). */
export function adminRoutes(deps: { env: Env; db: Db; storage: Storage }) {
  const { env, db, storage } = deps

  return async function register(app: FastifyInstance) {
    const admin = { preHandler: app.requireAdmin }

    const systemKit = async (id: string) => {
      const kit = await db.kit.findFirst({ where: { id: /^[0-9a-f-]{36}$/i.test(id) ? id : '', ownerId: null } })
      if (!kit) throw new HttpError('NOT_FOUND', 'Kit do sistema não encontrado')
      return kit
    }

    app.post('/admin/kits', admin, async (request, reply) => {
      const kit = await createKit(db, null, parse(kitBodySchema, request.body), Infinity)
      return reply.code(201).send(kit)
    })

    app.put<{ Params: { id: string } }>('/admin/kits/:id', admin, async (request) => {
      const kit = await systemKit(request.params.id)
      return updateKit(db, kit.id, null, parse(kitBodySchema, request.body))
    })

    app.delete<{ Params: { id: string } }>('/admin/kits/:id', admin, async (request, reply) => {
      const kit = await systemKit(request.params.id)
      await db.kit.delete({ where: { id: kit.id } }) // selected_kit_id -> NULL (ON DELETE SET NULL)
      return reply.code(204).send()
    })

    app.post('/admin/samples', admin, async (request, reply) => {
      const sample = await receiveSample({ env, db, storage }, request, null)
      return reply.code(201).send(sample)
    })

    app.delete<{ Params: { id: string } }>('/admin/samples/:id', admin, async (request, reply) => {
      const sample = await db.sample.findFirst({ where: { id: request.params.id, ownerId: null } })
      if (!sample) throw new HttpError('NOT_FOUND', 'Sample do sistema não encontrado')
      await removeSample({ db, storage }, sample)
      return reply.code(204).send()
    })
  }
}

import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import jwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import Fastify, { type FastifyInstance } from 'fastify'
import { randomUUID } from 'node:crypto'
import type { Env } from './config/env'
import type { Db } from './db'
import { adminRoutes } from './modules/admin/routes'
import { authRoutes } from './modules/auth/routes'
import { kitRoutes } from './modules/kits/routes'
import { sampleRoutes } from './modules/samples/routes'
import { settingsRoutes } from './modules/settings/routes'
import { buildOpenApi } from './openapi'
import { registerAuth, registerCsrf, registerErrorHandling } from './plugins/core'
import type { Storage } from './storage/storage'

export interface AppDeps {
  env: Env
  db: Db
  storage: Storage
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { env, db, storage } = deps

  const app = Fastify({
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            level: 'info',
            // Nunca registrar cookies/tokens/senhas.
            redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
          },
    genReqId: (req) => (req.headers['x-request-id'] as string | undefined) ?? randomUUID(),
    bodyLimit: 1_048_576,
    trustProxy: false,
  })

  // Corpo vazio com Content-Type JSON (ex. DELETE/POST sem payload) vira `undefined`.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const text = body as string
    if (!text) return done(null, undefined)
    try {
      done(null, JSON.parse(text))
    } catch {
      const error = new Error('JSON malformado') as Error & { statusCode: number; code: string }
      error.statusCode = 400
      error.code = 'FST_ERR_CTP_INVALID_JSON_BODY'
      done(error, undefined)
    }
  })

  registerErrorHandling(app)

  await app.register(helmet, {
    // Os .wav são lidos pelo front em outra origem (:5173); a API só serve JSON/áudio.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
  await app.register(cors, {
    origin: env.corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Requested-With'],
    exposedHeaders: ['ETag', 'Retry-After'],
    maxAge: 600,
  })
  // O plugin de CORS sempre manda Allow-Credentials; só faz sentido com origem permitida.
  app.addHook('onSend', async (_request, reply) => {
    if (!reply.getHeader('access-control-allow-origin')) {
      void reply.removeHeader('access-control-allow-credentials')
    }
  })
  await app.register(cookie)
  await app.register(jwt, {
    secret: env.JWT_SECRET,
    cookie: { cookieName: env.COOKIE_NAME, signed: false },
    sign: { algorithm: 'HS256' },
    verify: { algorithms: ['HS256'] },
  })
  await app.register(multipart, {
    limits: { fileSize: env.MAX_UPLOAD_BYTES, files: 1, fields: 8, parts: 12 },
  })

  registerCsrf(app, env)
  registerAuth(app, db)

  const openapi = buildOpenApi()
  await app.register(swagger, { mode: 'static', specification: { document: openapi as never } })
  await app.register(swaggerUi, { routePrefix: '/docs' })
  app.get('/openapi.json', async () => openapi)

  const health = async () => {
    try {
      await db.$queryRaw`SELECT 1`
    } catch {
      throw Object.assign(new Error('db'), { statusCode: 503 })
    }
    return { status: 'ok' }
  }
  app.get('/health', health)

  await app.register(
    async (api) => {
      api.get('/health', health)
      await api.register(authRoutes({ env, db, storage }))
      await api.register(settingsRoutes({ db }))
      await api.register(kitRoutes({ env, db }))
      await api.register(sampleRoutes({ env, db, storage }))
      await api.register(adminRoutes({ env, db, storage }))
    },
    { prefix: '/api/v1' },
  )

  return app
}

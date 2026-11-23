import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { ZodError, type ZodType } from 'zod'
import type { Env } from '../config/env'
import type { Db } from '../db'
import { HttpError } from '../shared/errors'

export interface AuthUser {
  id: string
  nickname: string
  email: string
  role: 'user' | 'admin'
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthUser | null
  }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest) => Promise<void>
    requireAdmin: (request: FastifyRequest) => Promise<void>
  }
}

export function zodDetails(error: ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }))
}

/** Valida com Zod e lança 422 no formato único de erro (seção 7.1). */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw new HttpError('VALIDATION_ERROR', 'Dados inválidos', zodDetails(result.error))
  }
  return result.data
}

interface FastifyLikeError {
  statusCode?: number
  code?: string
  message?: string
}

/** Erros -> `{ error: { code, message, details } }`. Nunca vaza stack nem mensagens internas. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => {
    void reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Rota não encontrada' } })
  })

  app.setErrorHandler((error: FastifyLikeError & Error, request, reply) => {
    let status = 500
    let code = 'INTERNAL'
    let message = 'Erro interno do servidor'
    let details: unknown

    if (error instanceof HttpError) {
      status = error.status
      code = error.code
      message = error.message
      details = error.details
    } else if (error instanceof ZodError) {
      status = 422
      code = 'VALIDATION_ERROR'
      message = 'Dados inválidos'
      details = zodDetails(error)
    } else if (
      error.code === 'FST_REQ_FILE_TOO_LARGE' ||
      error.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
    ) {
      status = 413
      code = 'PAYLOAD_TOO_LARGE'
      message = 'Arquivo grande demais'
    } else if (error.code?.startsWith('FST_') && error.statusCode && error.statusCode < 500) {
      // JSON malformado, multipart inválido, content-type não suportado etc.
      status = error.statusCode === 415 ? 400 : error.statusCode
      code = status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST'
      message = status === 413 ? 'Corpo grande demais' : 'Requisição inválida'
    } else {
      request.log.error({ err: error }, 'erro não tratado')
    }

    void reply.code(status).send({ error: { code, message, ...(details ? { details } : {}) } })
  })
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** CSRF: header customizado (força preflight de CORS) + conferência de Origin. */
export function registerCsrf(app: FastifyInstance, env: Env): void {
  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method)) return
    const origin = request.headers.origin
    if (origin && !env.corsOrigins.includes(origin)) {
      throw new HttpError('FORBIDDEN', 'Origem não permitida')
    }
    if (request.headers['x-requested-with'] !== 'spacedrums') {
      throw new HttpError('FORBIDDEN', 'Header X-Requested-With ausente')
    }
  })
}

export function registerAuth(app: FastifyInstance, db: Db): void {
  app.decorateRequest('auth', null)

  app.decorate('authenticate', async (request: FastifyRequest) => {
    let sub: string
    try {
      const payload = await request.jwtVerify<{ sub: string }>()
      sub = payload.sub
    } catch {
      throw new HttpError('UNAUTHORIZED', 'Sessão inválida ou expirada')
    }
    // Confere no banco: conta apagada ou papel alterado valem na hora.
    const user = await db.user.findUnique({
      where: { id: sub },
      select: { id: true, nickname: true, email: true, role: true },
    })
    if (!user) throw new HttpError('UNAUTHORIZED', 'Sessão inválida ou expirada')
    request.auth = user
  })

  app.decorate('requireAdmin', async (request: FastifyRequest) => {
    await app.authenticate(request)
    if (request.auth?.role !== 'admin') throw new HttpError('FORBIDDEN', 'Apenas administradores')
  })
}

export function currentUser(request: FastifyRequest): AuthUser {
  if (!request.auth) throw new HttpError('UNAUTHORIZED', 'Sessão inválida ou expirada')
  return request.auth
}

export function setSessionCookie(
  reply: FastifyReply,
  env: Env,
  token: string,
): void {
  void reply.setCookie(env.COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    maxAge: env.jwtExpiresInSeconds,
  })
}

export function clearSessionCookie(reply: FastifyReply, env: Env): void {
  void reply.clearCookie(env.COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
  })
}

/** Limitador em memória (janela fixa). Suficiente para uma instância local. */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>()
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Lança 429 se `key` passou do limite na janela atual. */
  consume(key: string, reply: FastifyReply): void {
    const now = Date.now()
    const entry = this.hits.get(key)
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs })
      this.prune(now)
      return
    }
    entry.count += 1
    if (entry.count > this.max) {
      void reply.header('Retry-After', Math.ceil((entry.resetAt - now) / 1000))
      throw new HttpError('TOO_MANY_REQUESTS', 'Muitas tentativas. Tente novamente em instantes.')
    }
  }

  private prune(now: number): void {
    if (this.hits.size < 5000) return
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key)
  }
}

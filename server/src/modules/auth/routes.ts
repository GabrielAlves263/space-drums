import argon2 from 'argon2'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env'
import type { Db } from '../../db'
import {
  clearSessionCookie,
  currentUser,
  parse,
  RateLimiter,
  setSessionCookie,
} from '../../plugins/core'
import { HttpError } from '../../shared/errors'
import type { Storage } from '../../storage/storage'

const registerSchema = z.object({
  nickname: z
    .string()
    .min(3, 'Mínimo de 3 caracteres')
    .max(24, 'Máximo de 24 caracteres')
    .regex(/^[A-Za-z0-9_-]+$/, 'Use apenas letras, números, _ e -'),
  email: z.string().max(254).email('E-mail inválido'),
  password: z.string().min(8, 'Mínimo de 8 caracteres').max(128, 'Máximo de 128 caracteres'),
})

const loginSchema = z.object({
  identifier: z.string().min(1, 'Informe apelido ou e-mail').max(254),
  password: z.string().min(1, 'Informe a senha').max(128),
})

const deleteMeSchema = z.object({ password: z.string().min(1).max(128) })

const ARGON_OPTIONS = { type: argon2.argon2id } as const

export function publicUser(user: { id: string; nickname: string; email: string; role: string }) {
  return { id: user.id, nickname: user.nickname, email: user.email, role: user.role }
}

export function authRoutes(deps: { env: Env; db: Db; storage: Storage }) {
  const { env, db, storage } = deps
  const limiter = new RateLimiter(env.AUTH_RATE_LIMIT_MAX, 60_000)
  // Hash falso: login de usuário inexistente gasta o mesmo tempo que um real.
  const dummyHash = argon2.hash('senha-inexistente', ARGON_OPTIONS)

  return async function register(app: FastifyInstance) {
    const issueSession = async (
      reply: Parameters<typeof setSessionCookie>[0],
      user: { id: string; role: string },
    ) => {
      const token = app.jwt.sign(
        { sub: user.id, role: user.role },
        { expiresIn: env.jwtExpiresInSeconds },
      )
      setSessionCookie(reply, env, token)
    }

    app.post('/auth/register', async (request, reply) => {
      limiter.consume(`register:${request.ip}`, reply)
      const body = parse(registerSchema, request.body)

      const [nicknameTaken, emailTaken] = await Promise.all([
        db.user.findFirst({
          where: { nickname: { equals: body.nickname, mode: 'insensitive' } },
          select: { id: true },
        }),
        db.user.findFirst({
          where: { email: { equals: body.email, mode: 'insensitive' } },
          select: { id: true },
        }),
      ])
      const conflicts: { path: string; message: string }[] = []
      if (nicknameTaken) conflicts.push({ path: 'nickname', message: 'Apelido já está em uso' })
      if (emailTaken) conflicts.push({ path: 'email', message: 'E-mail já está em uso' })
      if (conflicts.length) throw new HttpError('CONFLICT', 'Apelido ou e-mail já cadastrado', conflicts)

      const passwordHash = await argon2.hash(body.password, ARGON_OPTIONS)
      let user
      try {
        user = await db.user.create({
          data: { nickname: body.nickname, email: body.email, passwordHash },
        })
      } catch (error) {
        // Corrida entre dois cadastros iguais: o índice único em lower() barra o segundo.
        if ((error as { code?: string }).code === 'P2002') {
          throw new HttpError('CONFLICT', 'Apelido ou e-mail já cadastrado', [
            { path: 'nickname', message: 'Apelido ou e-mail já está em uso' },
          ])
        }
        throw error
      }

      await issueSession(reply, user)
      return reply.code(201).send({ user: publicUser(user) })
    })

    app.post('/auth/login', async (request, reply) => {
      const body = parse(loginSchema, request.body)
      limiter.consume(`login:${request.ip}:${body.identifier.toLowerCase()}`, reply)

      const user = await db.user.findFirst({
        where: {
          OR: [
            { nickname: { equals: body.identifier, mode: 'insensitive' } },
            { email: { equals: body.identifier, mode: 'insensitive' } },
          ],
        },
      })
      const ok = user
        ? await argon2.verify(user.passwordHash, body.password)
        : (await argon2.verify(await dummyHash, body.password), false)
      if (!user || !ok) throw new HttpError('UNAUTHORIZED', 'Apelido/e-mail ou senha incorretos')

      await issueSession(reply, user)
      return { user: publicUser(user) }
    })

    app.post('/auth/logout', async (_request, reply) => {
      clearSessionCookie(reply, env)
      return reply.code(204).send()
    })

    app.get('/auth/me', { preHandler: app.authenticate }, async (request) => ({
      user: publicUser(currentUser(request)),
    }))

    app.delete('/me', { preHandler: app.authenticate }, async (request, reply) => {
      const me = currentUser(request)
      const { password } = parse(deleteMeSchema, request.body)
      const user = await db.user.findUniqueOrThrow({ where: { id: me.id } })
      if (!(await argon2.verify(user.passwordHash, password))) {
        throw new HttpError('UNAUTHORIZED', 'Senha incorreta')
      }

      const files = await db.sample.findMany({
        where: { ownerId: me.id },
        select: { fileName: true },
      })
      await db.$transaction([
        // Kits primeiro: kit_pieces tem RESTRICT sobre samples.
        db.kit.deleteMany({ where: { ownerId: me.id } }),
        db.user.delete({ where: { id: me.id } }),
      ])
      await Promise.all(files.map((file) => storage.delete(file.fileName).catch(() => undefined)))

      clearSessionCookie(reply, env)
      return reply.code(204).send()
    })
  }
}

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { client, loginAdmin, makeWav, registerUser, setupApp, type Client, type TestCtx } from './helpers'
import { RateLimiter } from '../src/plugins/core'

let ctx: TestCtx
let c: Client

beforeAll(async () => {
  ctx = await setupApp()
  c = client(ctx)
})
afterAll(() => ctx.close())

describe('platform', () => {
  it('RF-50 /health e /api/v1/health', async () => {
    expect((await c.get('/health')).body).toEqual({ status: 'ok' })
    expect((await c.get('/api/v1/health')).status).toBe(200)
  })

  it('RF-51 /openapi.json e /docs', async () => {
    const spec = await c.get('/openapi.json')
    expect(spec.status).toBe(200)
    expect(spec.body.openapi).toMatch(/^3\./)
    expect(Object.keys(spec.body.paths)).toContain('/kits/{id}/clone')
    expect((await c.get('/docs')).status).toBeLessThan(400)
  })

  it('RF-52 seed idempotente', async () => {
    const count = async () => [
      await ctx.db.sample.count(),
      await ctx.db.kit.count(),
      await ctx.db.user.count(),
    ]
    const before = await count()
    expect(before).toEqual([11, 4, 1])
    const { runSeed } = await import('../src/seed')
    await runSeed({ env: ctx.env, db: ctx.db, storage: ctx.storage })
    expect(await count()).toEqual(before)
  })

  it('rota inexistente devolve o formato de erro único', async () => {
    const res = await c.get('/nada')
    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('NOT_FOUND')
  })

  it('JSON malformado -> 400', async () => {
    const res = await c.post('/auth/login', {
      payload: '{oops',
      headers: { 'content-type': 'application/json' },
    })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('BAD_REQUEST')
  })
})

describe('RF-01 cadastro', () => {
  it('cria usuário, define cookie httpOnly e não devolve token no corpo', async () => {
    const res = await c.post('/auth/register', {
      body: { nickname: 'gabriel', email: 'g@exemplo.com', password: '12345678' },
    })
    expect(res.status).toBe(201)
    expect(res.body.user).toMatchObject({ nickname: 'gabriel', email: 'g@exemplo.com', role: 'user' })
    expect(JSON.stringify(res.body)).not.toMatch(/token|jwt|hash/i)
    expect(res.setCookie).toMatch(/^sd_session=.+HttpOnly/i)
    expect(res.setCookie).toMatch(/SameSite=Lax/i)
    expect(res.setCookie).toMatch(/Max-Age=604800/)
    expect(res.setCookie).toMatch(/Path=\//)
  })

  it('apelido repetido com outra caixa -> 409 apontando nickname', async () => {
    const res = await c.post('/auth/register', {
      body: { nickname: 'Gabriel', email: 'outro@exemplo.com', password: '12345678' },
    })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details[0].path).toBe('nickname')
  })

  it('e-mail repetido -> 409 apontando email', async () => {
    const res = await c.post('/auth/register', {
      body: { nickname: 'novo', email: 'G@Exemplo.com', password: '12345678' },
    })
    expect(res.status).toBe(409)
    expect(res.body.error.details[0].path).toBe('email')
  })

  it('senha de 7 caracteres -> 422', async () => {
    const res = await c.post('/auth/register', {
      body: { nickname: 'curta', email: 'c@exemplo.com', password: '1234567' },
    })
    expect(res.status).toBe(422)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')
    expect(res.body.error.details[0].path).toBe('password')
  })

  it('apelido inválido e e-mail inválido -> 422', async () => {
    const res = await c.post('/auth/register', {
      body: { nickname: 'a b', email: 'x', password: '12345678' },
    })
    expect(res.status).toBe(422)
    expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(['email', 'nickname'])
  })
})

describe('RF-02/03/04 sessão', () => {
  it('login por apelido e por e-mail; /auth/me', async () => {
    for (const identifier of ['gabriel', 'GABRIEL', 'g@exemplo.com']) {
      const res = await c.post('/auth/login', { body: { identifier, password: '12345678' } })
      expect(res.status).toBe(200)
      expect(res.setCookie).toMatch(/HttpOnly/i)
      expect(res.setCookie).toMatch(/SameSite=Lax/i)
      expect(JSON.stringify(res.body)).not.toMatch(/token|jwt/i)
      const me = await c.get('/auth/me', { cookie: res.cookie })
      expect(me.status).toBe(200)
      expect(me.body.user.nickname).toBe('gabriel')
    }
  })

  it('senha errada e usuário inexistente -> 401 com a mesma mensagem', async () => {
    const a = await c.post('/auth/login', { body: { identifier: 'gabriel', password: 'errada-123' } })
    const b = await c.post('/auth/login', { body: { identifier: 'fantasma', password: 'errada-123' } })
    expect(a.status).toBe(401)
    expect(b.status).toBe(401)
    expect(a.body).toEqual(b.body)
  })

  it('sem cookie, adulterado ou expirado -> 401 em /auth/me', async () => {
    expect((await c.get('/auth/me')).status).toBe(401)
    const { cookie } = await registerUser(c, 'adulterado')
    expect((await c.get('/auth/me', { cookie: cookie + 'x' })).status).toBe(401)

    const expired = ctx.app.jwt.sign({ sub: 'x', role: 'user' }, { expiresIn: -10 })
    expect((await c.get('/auth/me', { cookie: `sd_session=${expired}` })).status).toBe(401)
  })

  it('token de usuário apagado -> 401', async () => {
    const { cookie, user } = await registerUser(c, 'fantasminha')
    await ctx.db.user.delete({ where: { id: user.id } })
    expect((await c.get('/auth/me', { cookie })).status).toBe(401)
  })

  it('logout expira o cookie e é idempotente', async () => {
    const { cookie } = await registerUser(c, 'saindo')
    const out = await c.post('/auth/logout', { cookie })
    expect(out.status).toBe(204)
    expect(out.setCookie).toMatch(/sd_session=;/)
    expect(out.setCookie).toMatch(/Expires=|Max-Age=0/i)
    expect((await c.post('/auth/logout')).status).toBe(204)
  })

  it('a senha nunca é armazenada em claro (argon2id)', async () => {
    const row = await ctx.db.user.findFirstOrThrow({ where: { nickname: 'gabriel' } })
    expect(row.passwordHash).toMatch(/^\$argon2id\$/)
  })
})

describe('RF-07 CSRF e CORS', () => {
  it('mutação com cookie válido mas sem X-Requested-With -> 403', async () => {
    const { cookie } = await registerUser(c, 'csrf1')
    const res = await c.post('/kits', { cookie, csrf: false, body: {} })
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('FORBIDDEN')
  })

  it('Origin fora de CORS_ORIGINS -> 403', async () => {
    const { cookie } = await registerUser(c, 'csrf2')
    const res = await c.post('/kits', { cookie, body: {}, headers: { origin: 'http://evil.example' } })
    expect(res.status).toBe(403)
  })

  it('Origin permitido passa pelo CSRF', async () => {
    const { cookie } = await registerUser(c, 'csrf3')
    const res = await c.post('/kits', { cookie, body: {}, headers: { origin: 'http://localhost:5173' } })
    expect(res.status).toBe(422)
  })

  it('preflight: origem permitida recebe Allow-Credentials; não permitida, não', async () => {
    const ok = await c.req('OPTIONS', '/kits', {
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'x-requested-with,content-type',
      },
    })
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    expect(ok.headers['access-control-allow-credentials']).toBe('true')

    const bad = await c.req('OPTIONS', '/kits', {
      headers: {
        origin: 'http://evil.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'x-requested-with',
      },
    })
    expect(bad.headers['access-control-allow-origin']).toBeUndefined()
    expect(bad.headers['access-control-allow-credentials']).toBeUndefined()
  })
})

describe('RF-05/42 papéis', () => {
  it('usuário comum em /admin/* -> 403; sem sessão -> 401', async () => {
    const { cookie } = await registerUser(c, 'comum')
    expect((await c.post('/admin/kits', { cookie, body: {} })).status).toBe(403)
    expect((await c.del('/admin/samples/x', { cookie })).status).toBe(403)
    expect((await c.post('/admin/kits', { body: {} })).status).toBe(401)
  })

  it('admin do seed consegue entrar', async () => {
    const cookie = await loginAdmin(c)
    expect((await c.get('/auth/me', { cookie })).body.user.role).toBe('admin')
  })
})

describe('RF-06 rate limit', () => {
  it('login: excede por IP + identificador -> 429', async () => {
    await ctx.close()
    const limited = await setupApp({ AUTH_RATE_LIMIT_MAX: '3' })
    const lc = client(limited)
    const codes: number[] = []
    for (let i = 0; i < 5; i++) {
      codes.push((await lc.post('/auth/login', { body: { identifier: 'x', password: 'y' } })).status)
    }
    expect(codes).toEqual([401, 401, 401, 429, 429])
    await limited.close()
    // O banco é compartilhado: restaura o estado para as demais suítes.
    ctx = await setupApp()
    c = client(ctx)
  })

  it('RateLimiter reabre a janela depois do tempo', () => {
    const limiter = new RateLimiter(1, 10)
    const reply = { header: () => reply } as never
    limiter.consume('a', reply)
    expect(() => limiter.consume('a', reply)).toThrow()
  })
})

describe('RNF-10 DELETE /me', () => {
  it('exige a senha e apaga usuário, kits, samples e arquivos', async () => {
    const { cookie, user } = await registerUser(c, 'apagar', 'minha-senha-1')
    const { payload, headers } = (await import('./helpers')).multipart(
      { label: 'Meu', piece: 'tom' },
      { name: 'a.wav', data: makeWav() },
    )
    const up = await c.post('/samples', { cookie, payload, headers })
    expect(up.status).toBe(201)
    const row = await ctx.db.sample.findUniqueOrThrow({ where: { id: up.body.id } })
    await expect(ctx.storage.read(row.fileName)).resolves.toBeInstanceOf(Buffer)

    const pieces = Object.fromEntries(
      ['kick', 'snare', 'hihat', 'crash', 'ride', 'tom'].map((p) => [
        p,
        { sampleId: p === 'tom' ? up.body.id : p === 'kick' ? 'kick-acoustic' : p === 'snare' ? 'snare-crack' : p === 'hihat' ? 'hihat-closed' : p, volume: 75, threshold: 94, pitch: 0, pan: 0 },
      ]),
    )
    expect((await c.post('/kits', { cookie, body: { name: 'Com sample', pieces } })).status).toBe(201)

    expect((await c.del('/me', { cookie, body: { password: 'errada-123' } })).status).toBe(401)
    expect((await c.del('/me', { cookie })).status).toBe(422)

    expect((await c.del('/me', { cookie, body: { password: 'minha-senha-1' } })).status).toBe(204)
    expect(await ctx.db.user.count({ where: { id: user.id } })).toBe(0)
    expect(await ctx.db.kit.count({ where: { ownerId: user.id } })).toBe(0)
    expect(await ctx.db.sample.count({ where: { ownerId: user.id } })).toBe(0)
    await expect(ctx.storage.read(row.fileName)).rejects.toThrow()
    expect((await c.get('/auth/me', { cookie })).status).toBe(401)
  })
})

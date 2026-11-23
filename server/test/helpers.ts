import { rm } from 'node:fs/promises'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app'
import { loadEnv, type Env } from '../src/config/env'
import { createDb, type Db } from '../src/db'
import { runSeed } from '../src/seed'
import { DiskStorage } from '../src/storage/storage'

export interface TestCtx {
  app: FastifyInstance
  db: Db
  env: Env
  storage: DiskStorage
  close(): Promise<void>
}

export async function setupApp(overrides: Record<string, string> = {}): Promise<TestCtx> {
  const env = loadEnv({ ...process.env, ...overrides })
  const db = createDb()
  const storage = new DiskStorage(env.UPLOAD_DIR)
  await resetDb(db)
  await rm(env.UPLOAD_DIR, { recursive: true, force: true })
  await runSeed({ env, db, storage })
  const app = await buildApp({ env, db, storage })
  await app.ready()
  return {
    app,
    db,
    env,
    storage,
    async close() {
      await app.close()
      await db.$disconnect()
    },
  }
}

export async function resetDb(db: Db): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE user_settings, kit_pieces, kits, samples, users RESTART IDENTITY CASCADE',
  )
}

export interface Res {
  status: number
  body: any
  headers: Record<string, string | string[] | number | undefined>
  raw: Buffer
  /** Valor `nome=valor` do cookie de sessão, se a resposta definiu um. */
  cookie: string | null
  setCookie: string | null
}

export interface ReqOpts {
  body?: unknown
  cookie?: string | null
  /** Padrão: envia o header CSRF em mutações. */
  csrf?: boolean
  headers?: Record<string, string>
  payload?: Buffer | string
}

export function client(ctx: TestCtx) {
  async function req(method: string, url: string, opts: ReqOpts = {}): Promise<Res> {
    const headers: Record<string, string> = { ...opts.headers }
    if (method !== 'GET' && opts.csrf !== false) headers['x-requested-with'] = 'spacedrums'
    if (opts.cookie) headers.cookie = opts.cookie
    let payload = opts.payload
    if (opts.body !== undefined) {
      payload = JSON.stringify(opts.body)
      headers['content-type'] = 'application/json'
    }
    const res = await ctx.app.inject({
      method: method as 'GET',
      url: url.startsWith('/') && !url.startsWith('/api') && !/^\/(health|docs|openapi)/.test(url) ? `/api/v1${url}` : url,
      headers,
      payload,
    })
    const setCookieHeader = res.headers['set-cookie']
    const setCookie = Array.isArray(setCookieHeader) ? setCookieHeader[0] ?? null : (setCookieHeader ?? null)
    let body: any = null
    const type = String(res.headers['content-type'] ?? '')
    if (type.includes('json')) body = res.json()
    return {
      status: res.statusCode,
      body,
      headers: res.headers,
      raw: res.rawPayload,
      cookie: setCookie ? setCookie.split(';')[0]! : null,
      setCookie,
    }
  }
  return {
    req,
    get: (url: string, opts?: ReqOpts) => req('GET', url, opts),
    post: (url: string, opts?: ReqOpts) => req('POST', url, opts),
    put: (url: string, opts?: ReqOpts) => req('PUT', url, opts),
    del: (url: string, opts?: ReqOpts) => req('DELETE', url, opts),
  }
}

export type Client = ReturnType<typeof client>

/** Cadastra e devolve o cookie de sessão. */
export async function registerUser(c: Client, nickname: string, password = 'senha-12345') {
  const res = await c.post('/auth/register', {
    body: { nickname, email: `${nickname.toLowerCase()}@exemplo.com`, password },
  })
  if (res.status !== 201 || !res.cookie) throw new Error(`register falhou: ${res.status}`)
  return { cookie: res.cookie, user: res.body.user as { id: string } }
}

export async function loginAdmin(c: Client): Promise<string> {
  const res = await c.post('/auth/login', {
    body: { identifier: 'admin', password: 'senha-do-admin-123' },
  })
  if (res.status !== 200 || !res.cookie) throw new Error(`login admin falhou: ${res.status}`)
  return res.cookie
}

/** WAV PCM válido (silêncio). */
export function makeWav(opts: { ms?: number; sampleRate?: number; channels?: number; bits?: number } = {}): Buffer {
  const { ms = 100, sampleRate = 44100, channels = 1, bits = 16 } = opts
  const dataSize = Math.round((sampleRate * ms) / 1000) * channels * (bits / 8)
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8, 'ascii')
  buf.write('fmt ', 12, 'ascii')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(channels, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE((sampleRate * channels * bits) / 8, 28)
  buf.writeUInt16LE((channels * bits) / 8, 32)
  buf.writeUInt16LE(bits, 34)
  buf.write('data', 36, 'ascii')
  buf.writeUInt32LE(dataSize, 40)
  return buf
}

/** Monta um multipart/form-data na mão (campos primeiro, arquivo por último). */
export function multipart(fields: Record<string, string>, file?: { name: string; data: Buffer }) {
  const boundary = '----sdtest' + Math.random().toString(16).slice(2)
  const chunks: Buffer[] = []
  for (const [key, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`),
    )
  }
  if (file) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: audio/wav\r\n\r\n`,
      ),
      file.data,
      Buffer.from('\r\n'),
    )
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`))
  return {
    payload: Buffer.concat(chunks),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }
}

export async function uploadSample(
  c: Client,
  cookie: string,
  opts: { label?: string; piece?: string; data?: Buffer; url?: string } = {},
) {
  const { payload, headers } = multipart(
    { label: opts.label ?? 'Meu sample', piece: opts.piece ?? 'snare' },
    { name: 'x.wav', data: opts.data ?? makeWav() },
  )
  return c.post(opts.url ?? '/samples', { cookie, payload, headers })
}

export const PIECES = ['kick', 'snare', 'hihat', 'crash', 'ride', 'tom'] as const

export function piecesWith(overrides: Record<string, string> = {}) {
  const defaults: Record<string, string> = {
    kick: 'kick-acoustic',
    snare: 'snare-crack',
    hihat: 'hihat-closed',
    crash: 'crash',
    ride: 'ride',
    tom: 'tom',
  }
  const out: Record<string, object> = {}
  for (const piece of PIECES) {
    out[piece] = {
      sampleId: overrides[piece] ?? defaults[piece],
      volume: 75,
      threshold: 94,
      pitch: 0,
      pan: 0,
    }
  }
  return out
}

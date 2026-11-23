import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  client,
  loginAdmin,
  makeWav,
  multipart,
  piecesWith,
  registerUser,
  setupApp,
  uploadSample,
  type Client,
  type TestCtx,
} from './helpers'

let ctx: TestCtx
let c: Client
let alice: string
let bob: string

beforeAll(async () => {
  ctx = await setupApp({ MAX_UPLOAD_BYTES: '65536' })
  c = client(ctx)
  alice = (await registerUser(c, 'alice')).cookie
  bob = (await registerUser(c, 'bob')).cookie
})
afterAll(() => ctx.close())

describe('listagem', () => {
  it('401 sem sessão', async () => {
    expect((await c.get('/samples')).status).toBe(401)
  })

  it('RF-30: 11 samples do sistema com o formato do SampleDef; filtro por peça', async () => {
    const all = await c.get('/samples', { cookie: alice })
    expect(all.status).toBe(200)
    expect(all.body).toHaveLength(11)
    const kick = all.body.find((s: { id: string }) => s.id === 'kick-acoustic')
    expect(kick).toMatchObject({
      label: 'Kick_Acoustic_01.wav',
      piece: 'kick',
      gain: 1,
      isSystem: true,
      fileUrl: '/api/v1/samples/kick-acoustic/file',
    })
    expect(kick.sizeBytes).toBeGreaterThan(44)
    expect(kick.durationMs).toBeGreaterThan(0)
    expect(all.body.find((s: { id: string }) => s.id === 'ride').gain).toBe(1.2)

    const snares = await c.get('/samples?piece=snare', { cookie: alice })
    expect(snares.body.map((s: { id: string }) => s.id).sort()).toEqual(['snare-crack', 'snare-rim', 'snare-vinyl01'])
    expect((await c.get('/samples?piece=banjo', { cookie: alice })).status).toBe(422)
  })
})

describe('RF-31 upload', () => {
  it('WAV válido -> 201 e aparece só para o dono', async () => {
    const res = await uploadSample(c, alice, { label: 'Minha caixa', piece: 'snare' })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ label: 'Minha caixa', piece: 'snare', isSystem: false, gain: 1 })
    expect(res.body.durationMs).toBeGreaterThanOrEqual(99)
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(res.body.fileUrl).toBe(`/api/v1/samples/${res.body.id}/file`)

    const aliceList = (await c.get('/samples', { cookie: alice })).body
    const bobList = (await c.get('/samples', { cookie: bob })).body
    expect(aliceList).toHaveLength(12)
    expect(bobList).toHaveLength(11)
  })

  it('o nome enviado é ignorado: arquivo vira <uuid>.wav', async () => {
    const { payload, headers } = multipart(
      { label: 'Traversal', piece: 'tom' },
      { name: '../../evil.wav', data: makeWav() },
    )
    const res = await c.post('/samples', { cookie: alice, payload, headers })
    expect(res.status).toBe(201)
    const row = await ctx.db.sample.findUniqueOrThrow({ where: { id: res.body.id } })
    expect(row.fileName).toMatch(/^[0-9a-f-]{36}\.wav$/)
    await c.del(`/samples/${res.body.id}`, { cookie: alice })
  })

  it('arquivo acima de MAX_UPLOAD_BYTES -> 413', async () => {
    const res = await uploadSample(c, alice, { data: makeWav({ ms: 1000, sampleRate: 44100, channels: 2 }) })
    expect(res.status).toBe(413)
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('PNG renomeado para .wav -> 415', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)])
    const res = await uploadSample(c, alice, { data: png })
    expect(res.status).toBe(415)
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE')
  })

  it('WAV fora do aceito (8 bits, 96 kHz, 3 canais, > 10 s) -> 415', async () => {
    for (const opts of [{ bits: 8 }, { sampleRate: 96000 }, { channels: 3 }]) {
      expect((await uploadSample(c, alice, { data: makeWav(opts) })).status, JSON.stringify(opts)).toBe(415)
    }
    // 11 s mono 8 kHz 16 bits = 176 KB: maior que o limite do teste, então sobe o limite só aqui.
    await ctx.close()
    const big = await setupApp({ MAX_UPLOAD_BYTES: '2097152' })
    const bc = client(big)
    const who = (await registerUser(bc, 'longo')).cookie
    const res = await uploadSample(bc, who, { data: makeWav({ ms: 11000, sampleRate: 8000 }) })
    expect(res.status).toBe(415)
    await big.close()
    ctx = await setupApp({ MAX_UPLOAD_BYTES: '65536' })
    c = client(ctx)
    alice = (await registerUser(c, 'alice')).cookie
    bob = (await registerUser(c, 'bob')).cookie
  })

  it('campos inválidos -> 422; sem arquivo -> 422; sem multipart -> 400', async () => {
    expect((await uploadSample(c, alice, { label: '', piece: 'snare' })).status).toBe(422)
    expect((await uploadSample(c, alice, { label: 'x', piece: 'banjo' })).status).toBe(422)
    const { payload, headers } = multipart({ label: 'x', piece: 'snare' })
    expect((await c.post('/samples', { cookie: alice, payload, headers })).status).toBe(422)
    expect((await c.post('/samples', { cookie: alice, body: {} })).status).toBe(400)
  })

  it('401 sem sessão e 403 sem CSRF', async () => {
    const { payload, headers } = multipart({ label: 'x', piece: 'snare' }, { name: 'a.wav', data: makeWav() })
    expect((await c.post('/samples', { payload, headers })).status).toBe(401)
    expect((await c.post('/samples', { cookie: alice, csrf: false, payload, headers })).status).toBe(403)
  })

  it('MAX_USER_SAMPLES: o 4º sample (limite 3 nos testes) -> 409', async () => {
    const who = (await registerUser(c, 'colecionador')).cookie
    for (let i = 0; i < 3; i++) expect((await uploadSample(c, who, { label: `s${i}` })).status).toBe(201)
    const res = await uploadSample(c, who, { label: 'demais' })
    expect(res.status).toBe(409)
  })
})

describe('RF-32/34 download', () => {
  it('sample do sistema é público, com ETag e cache público; 304 com If-None-Match', async () => {
    const res = await c.get('/samples/kick-acoustic/file')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('audio/wav')
    expect(res.headers['cache-control']).toBe('public, max-age=86400')
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin')
    expect(res.raw.toString('ascii', 0, 4)).toBe('RIFF')
    const etag = String(res.headers.etag)
    expect(etag).toBeTruthy()
    const cached = await c.get('/samples/kick-acoustic/file', { headers: { 'if-none-match': etag } })
    expect(cached.status).toBe(304)
  })

  it('CORS no download: origem permitida recebe Allow-Origin e Allow-Credentials', async () => {
    const res = await c.get('/samples/kick-acoustic/file', { headers: { origin: 'http://localhost:5173' } })
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    expect(res.headers['access-control-allow-credentials']).toBe('true')
  })

  it('sample do usuário: dono baixa (cache privado); anônimo 401; outro usuário 404', async () => {
    const up = await uploadSample(c, alice, { label: 'privado' })
    const url = `/samples/${up.body.id}/file`
    const mine = await c.get(url, { cookie: alice })
    expect(mine.status).toBe(200)
    expect(mine.headers['cache-control']).toBe('private, max-age=86400')
    expect(mine.raw.length).toBe(up.body.sizeBytes)
    expect((await c.get(url)).status).toBe(401)
    expect((await c.get(url, { cookie: bob })).status).toBe(404)
    expect((await c.get('/samples/nao-existe/file')).status).toBe(404)
    await c.del(`/samples/${up.body.id}`, { cookie: alice })
  })
})

describe('RF-33 exclusão', () => {
  it('exclui o próprio sample (204) e apaga o arquivo', async () => {
    const up = await uploadSample(c, alice, { label: 'descartavel' })
    const row = await ctx.db.sample.findUniqueOrThrow({ where: { id: up.body.id } })
    expect((await c.del(`/samples/${up.body.id}`, { cookie: alice })).status).toBe(204)
    await expect(ctx.storage.read(row.fileName)).rejects.toThrow()
    expect((await c.get(`/samples/${up.body.id}/file`, { cookie: alice })).status).toBe(404)
  })

  it('sample em uso por kit -> 409 com a lista; some do 409 ao liberar', async () => {
    const up = await uploadSample(c, alice, { label: 'em uso', piece: 'snare' })
    const kit = await c.post('/kits', { cookie: alice, body: { name: 'Meu kit', pieces: piecesWith({ snare: up.body.id }) } })
    const res = await c.del(`/samples/${up.body.id}`, { cookie: alice })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
    expect(res.body.error.details).toEqual([{ kitId: kit.body.id, kitName: 'Meu kit' }])

    await c.del(`/kits/${kit.body.id}`, { cookie: alice })
    expect((await c.del(`/samples/${up.body.id}`, { cookie: alice })).status).toBe(204)
  })

  it('sample usado nos ajustes do usuário -> 409', async () => {
    const up = await uploadSample(c, alice, { label: 'nos ajustes', piece: 'ride' })
    const current = (await c.get('/me/settings', { cookie: alice })).body
    await c.put('/me/settings', { cookie: alice, body: { ...current, pieces: piecesWith({ ride: up.body.id }) } })
    const res = await c.del(`/samples/${up.body.id}`, { cookie: alice })
    expect(res.status).toBe(409)
    expect(res.body.error.details).toEqual([{ usedIn: 'settings', count: 1 }])

    await c.put('/me/settings', { cookie: alice, body: { ...current, pieces: piecesWith() } })
    expect((await c.del(`/samples/${up.body.id}`, { cookie: alice })).status).toBe(204)
  })

  it('sample do sistema -> 403; de outro usuário -> 404; 403 sem CSRF', async () => {
    expect((await c.del('/samples/kick-acoustic', { cookie: alice })).status).toBe(403)
    const up = await uploadSample(c, alice, { label: 'da alice' })
    expect((await c.del(`/samples/${up.body.id}`, { cookie: bob })).status).toBe(404)
    expect((await c.del(`/samples/${up.body.id}`, { cookie: alice, csrf: false })).status).toBe(403)
  })
})

describe('admin: samples do sistema', () => {
  it('admin envia (público para todos) e exclui; em uso -> 409', async () => {
    const admin = await loginAdmin(c)
    const up = await uploadSample(c, admin, { url: '/admin/samples', label: 'Kick Novo', piece: 'kick' })
    expect(up.status).toBe(201)
    expect(up.body.isSystem).toBe(true)
    expect(up.body.id).toMatch(/^kick-novo-[0-9a-f]{6}$/)
    expect((await c.get(up.body.fileUrl)).status).toBe(200)
    expect((await c.get('/samples', { cookie: bob })).body.some((s: { id: string }) => s.id === up.body.id)).toBe(true)

    const kit = await c.post('/admin/kits', { cookie: admin, body: { name: 'Usa novo', pieces: piecesWith({ kick: up.body.id }) } })
    const blocked = await c.del(`/admin/samples/${up.body.id}`, { cookie: admin })
    expect(blocked.status).toBe(409)
    expect(blocked.body.error.details[0]).toMatchObject({ kitId: kit.body.id })

    await c.del(`/admin/kits/${kit.body.id}`, { cookie: admin })
    expect((await c.del(`/admin/samples/${up.body.id}`, { cookie: admin })).status).toBe(204)
    expect((await c.get(up.body.fileUrl)).status).toBe(404)
  })

  it('usuário comum não envia nem exclui; admin não apaga sample de usuário por esta rota', async () => {
    const res = await uploadSample(c, alice, { url: '/admin/samples' })
    expect(res.status).toBe(403)
    expect((await c.del('/admin/samples/kick-acoustic', { cookie: alice })).status).toBe(403)

    const admin = await loginAdmin(c)
    const mine = await uploadSample(c, alice, { label: 'da alice 2' })
    expect((await c.del(`/admin/samples/${mine.body.id}`, { cookie: admin })).status).toBe(404)
  })

  it('excluir sample do sistema usado nos ajustes de alguém -> 409', async () => {
    const admin = await loginAdmin(c)
    const up = await uploadSample(c, admin, { url: '/admin/samples', label: 'Kick Ajuste', piece: 'kick' })
    const current = (await c.get('/me/settings', { cookie: bob })).body
    await c.put('/me/settings', { cookie: bob, body: { ...current, pieces: piecesWith({ kick: up.body.id }) } })
    const res = await c.del(`/admin/samples/${up.body.id}`, { cookie: admin })
    expect(res.status).toBe(409)
    expect(res.body.error.details).toEqual([{ usedIn: 'settings', count: 1 }])
  })
})

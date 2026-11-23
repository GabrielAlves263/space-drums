import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  client,
  piecesWith,
  registerUser,
  setupApp,
  uploadSample,
  type Client,
  type TestCtx,
} from './helpers'

let ctx: TestCtx
let c: Client
let cookie: string

const mapping = () => ({
  source: 'yaw',
  sectors: [
    { piece: 'snare', start: -20, end: 20 },
    { piece: 'tom', start: 20, end: 80 },
  ],
  pedalPiece: 'kick',
  lastCalibrationAt: 1_700_000_000_000,
  cameraZones: { dxSide: 0.5, dyHigh: -0.8, stickOffsetY: 0.1 },
})
const payload = (over: Record<string, unknown> = {}) => ({
  selectedKitId: null,
  pieces: piecesWith(),
  mapping: mapping(),
  ...over,
})

beforeAll(async () => {
  ctx = await setupApp()
  c = client(ctx)
  cookie = (await registerUser(c, 'ajustes')).cookie
})
afterAll(() => ctx.close())

describe('GET /me/settings', () => {
  it('401 sem sessão', async () => {
    expect((await c.get('/me/settings')).status).toBe(401)
  })

  it('usuário novo recebe os padrões do front, updatedAt null', async () => {
    const res = await c.get('/me/settings', { cookie })
    expect(res.status).toBe(200)
    expect(res.body.updatedAt).toBeNull()
    expect(res.body.selectedKitId).toBeNull()
    expect(res.body.pieces.kick).toEqual({ sampleId: 'kick-acoustic', volume: 75, threshold: 94, pitch: 0, pan: 0 })
    expect(Object.keys(res.body.pieces)).toHaveLength(6)
    expect(res.body.mapping).toEqual({
      source: 'selected',
      sectors: [
        { piece: 'crash', start: -180, end: -60 },
        { piece: 'hihat', start: -60, end: -20 },
        { piece: 'snare', start: -20, end: 20 },
        { piece: 'tom', start: 20, end: 80 },
        { piece: 'ride', start: 80, end: 180 },
      ],
      pedalPiece: 'kick',
      lastCalibrationAt: null,
      cameraZones: { dxSide: 0.6, dyHigh: -0.6, stickOffsetY: 0 },
    })
  })
})

describe('PUT /me/settings', () => {
  it('403 sem header CSRF', async () => {
    expect((await c.put('/me/settings', { cookie, csrf: false, body: payload() })).status).toBe(403)
  })

  it('PUT seguido de GET devolve os mesmos dados', async () => {
    const put = await c.put('/me/settings', { cookie, body: payload() })
    expect(put.status).toBe(200)
    expect(put.body.updatedAt).toEqual(expect.any(String))
    const got = await c.get('/me/settings', { cookie })
    expect(got.body).toEqual(put.body)
    expect(got.body.mapping).toEqual(mapping())
  })

  it('escritas repetidas (debounce do front) funcionam como upsert', async () => {
    for (let i = 0; i < 3; i++) {
      const pieces = piecesWith() as Record<string, { volume: number }>
      pieces.kick!.volume = 10 + i
      expect((await c.put('/me/settings', { cookie, body: payload({ pieces }) })).status).toBe(200)
    }
    expect((await c.get('/me/settings', { cookie })).body.pieces.kick.volume).toBe(12)
    expect(await ctx.db.userSettings.count()).toBe(1)
  })

  it('limites: volume 101 / pitch / pan / threshold -> 422', async () => {
    for (const [field, value] of [['volume', 101], ['threshold', -1], ['pitch', 33], ['pan', -65], ['volume', 1.5]] as const) {
      const pieces = piecesWith() as Record<string, Record<string, number>>
      pieces.snare![field] = value
      const res = await c.put('/me/settings', { cookie, body: payload({ pieces }) })
      expect(res.status, `${field}=${value}`).toBe(422)
      expect(res.body.error.code).toBe('VALIDATION_ERROR')
    }
  })

  it('peça faltando -> 422', async () => {
    const pieces = piecesWith() as Record<string, unknown>
    delete pieces.ride
    expect((await c.put('/me/settings', { cookie, body: payload({ pieces }) })).status).toBe(422)
  })

  it('RF-12: sampleId de outra peça -> 422; inexistente -> 404', async () => {
    const wrong = await c.put('/me/settings', {
      cookie,
      body: payload({ pieces: piecesWith({ kick: 'snare-crack' }) }),
    })
    expect(wrong.status).toBe(422)
    expect(wrong.body.error.details[0].path).toBe('pieces.kick.sampleId')

    const missing = await c.put('/me/settings', {
      cookie,
      body: payload({ pieces: piecesWith({ kick: 'nao-existe' }) }),
    })
    expect(missing.status).toBe(404)
  })

  it('RF-12: sample de outro usuário -> 404; o próprio funciona', async () => {
    const other = (await registerUser(c, 'outrodono')).cookie
    const up = await uploadSample(c, other, { piece: 'snare' })
    const res = await c.put('/me/settings', {
      cookie,
      body: payload({ pieces: piecesWith({ snare: up.body.id }) }),
    })
    expect(res.status).toBe(404)

    const mine = await uploadSample(c, cookie, { piece: 'snare' })
    const ok = await c.put('/me/settings', {
      cookie,
      body: payload({ pieces: piecesWith({ snare: mine.body.id }) }),
    })
    expect(ok.status).toBe(200)
    expect(ok.body.pieces.snare.sampleId).toBe(mine.body.id)
    await c.put('/me/settings', { cookie, body: payload() })
  })

  it('RF-13: setores sobrepostos, start>=end ou fora de ±180 -> 422', async () => {
    const bad = [
      [{ piece: 'snare', start: -20, end: 30 }, { piece: 'tom', start: 20, end: 80 }],
      [{ piece: 'snare', start: 20, end: 20 }],
      [{ piece: 'snare', start: 30, end: 10 }],
      [{ piece: 'snare', start: -181, end: 10 }],
      [{ piece: 'snare', start: 0, end: 181 }],
      [],
    ]
    for (const sectors of bad) {
      const res = await c.put('/me/settings', { cookie, body: payload({ mapping: { ...mapping(), sectors } }) })
      expect(res.status, JSON.stringify(sectors)).toBe(422)
    }
  })

  it('RF-13: setores adjacentes e fora de ordem são válidos', async () => {
    const sectors = [
      { piece: 'tom', start: 20, end: 80 },
      { piece: 'snare', start: -20, end: 20 },
    ]
    const res = await c.put('/me/settings', { cookie, body: payload({ mapping: { ...mapping(), sectors } }) })
    expect(res.status).toBe(200)
  })

  it('RF-13: cameraZones fora da faixa -> 422', async () => {
    for (const cameraZones of [
      { dxSide: 0.1, dyHigh: -0.6, stickOffsetY: 0 },
      { dxSide: 0.6, dyHigh: 0.5, stickOffsetY: 0 },
      { dxSide: 0.6, dyHigh: -0.6, stickOffsetY: 1.5 },
    ]) {
      const res = await c.put('/me/settings', { cookie, body: payload({ mapping: { ...mapping(), cameraZones } }) })
      expect(res.status).toBe(422)
    }
  })

  it('selectedKitId inexistente -> 404', async () => {
    const res = await c.put('/me/settings', {
      cookie,
      body: payload({ selectedKitId: '00000000-0000-4000-8000-000000000000' }),
    })
    expect(res.status).toBe(404)
  })
})

describe('POST /me/settings/select-kit', () => {
  it('copia os ajustes do kit, mantém o mapping e define selectedKitId', async () => {
    await c.put('/me/settings', { cookie, body: payload() })
    const kits = (await c.get('/kits', { cookie })).body as { id: string; name: string; pieces: unknown }[]
    const rock = kits.find((kit) => kit.name === 'Rock')!
    const res = await c.post('/me/settings/select-kit', { cookie, body: { kitId: rock.id } })
    expect(res.status).toBe(200)
    expect(res.body.selectedKitId).toBe(rock.id)
    expect(res.body.pieces).toEqual(rock.pieces)
    expect(res.body.mapping).toEqual(mapping())
  })

  it('kit inexistente, uuid inválido ou de outro usuário -> 404', async () => {
    expect((await c.post('/me/settings/select-kit', { cookie, body: { kitId: '00000000-0000-4000-8000-000000000000' } })).status).toBe(404)
    expect((await c.post('/me/settings/select-kit', { cookie, body: { kitId: 'system-rock' } })).status).toBe(404)

    const other = (await registerUser(c, 'donodokit')).cookie
    const created = await c.post('/kits', { cookie: other, body: { name: 'Privado', pieces: piecesWith() } })
    const res = await c.post('/me/settings/select-kit', { cookie, body: { kitId: created.body.id } })
    expect(res.status).toBe(404)
  })

  it('401 sem sessão e 403 sem CSRF', async () => {
    expect((await c.post('/me/settings/select-kit', { body: { kitId: 'x' } })).status).toBe(401)
    expect((await c.post('/me/settings/select-kit', { cookie, csrf: false, body: { kitId: 'x' } })).status).toBe(403)
  })
})

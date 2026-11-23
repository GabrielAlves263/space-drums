import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  client,
  loginAdmin,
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
let other: string

beforeAll(async () => {
  ctx = await setupApp({ MAX_USER_KITS: '8' })
  c = client(ctx)
  cookie = (await registerUser(c, 'kiteiro')).cookie
  other = (await registerUser(c, 'vizinho')).cookie
})
afterAll(() => ctx.close())

const kitBody = (name: string, over: Record<string, string> = {}) => ({ name, pieces: piecesWith(over) })

describe('listagem', () => {
  it('401 sem sessão', async () => {
    expect((await c.get('/kits')).status).toBe(401)
  })

  it('RF-20: kits do sistema primeiro, depois os do usuário por nome; não vaza kits alheios', async () => {
    await c.post('/kits', { cookie, body: kitBody('Zeta') })
    await c.post('/kits', { cookie, body: kitBody('Alfa') })
    await c.post('/kits', { cookie: other, body: kitBody('Segredo') })
    const res = await c.get('/kits', { cookie })
    expect(res.status).toBe(200)
    const names = res.body.map((k: { name: string }) => k.name)
    expect(names).toEqual(['Electronic', 'Jazz', 'Rock', 'Standard', 'Alfa', 'Zeta'])
    expect(res.body[0]).toMatchObject({ isSystem: true, ownerId: null })
    expect(Object.keys(res.body[0].pieces)).toHaveLength(6)
  })

  it('detalhe: sistema e próprio; de outro usuário -> 404', async () => {
    const mine = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Alfa')
    expect((await c.get(`/kits/${mine.id}`, { cookie })).status).toBe(200)
    expect((await c.get(`/kits/${mine.id}`, { cookie: other })).status).toBe(404)
    expect((await c.get('/kits/nao-e-uuid', { cookie })).status).toBe(404)
  })
})

describe('RF-22/23 criar, editar, excluir', () => {
  it('ciclo completo 201/200/204', async () => {
    const created = await c.post('/kits', { cookie, body: kitBody('Meu kit') })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ name: 'Meu kit', isSystem: false })
    const id = created.body.id

    const updated = await c.put(`/kits/${id}`, {
      cookie,
      body: kitBody('Renomeado', { kick: 'kick-deep' }),
    })
    expect(updated.status).toBe(200)
    expect(updated.body.name).toBe('Renomeado')
    expect(updated.body.pieces.kick.sampleId).toBe('kick-deep')
    expect((await c.get(`/kits/${id}`, { cookie })).body.pieces.kick.sampleId).toBe('kick-deep')

    expect((await c.del(`/kits/${id}`, { cookie })).status).toBe(204)
    expect((await c.get(`/kits/${id}`, { cookie })).status).toBe(404)
  })

  it('kit com 4 peças -> 422', async () => {
    const pieces = piecesWith() as Record<string, unknown>
    delete pieces.ride
    delete pieces.tom
    const res = await c.post('/kits', { cookie, body: { name: 'Incompleto', pieces } })
    expect(res.status).toBe(422)
  })

  it('nome vazio ou longo -> 422; nome repetido (outra caixa) -> 409', async () => {
    expect((await c.post('/kits', { cookie, body: kitBody('  ') })).status).toBe(422)
    expect((await c.post('/kits', { cookie, body: kitBody('x'.repeat(41)) })).status).toBe(422)
    const dup = await c.post('/kits', { cookie, body: kitBody('ALFA') })
    expect(dup.status).toBe(409)
    expect(dup.body.error.details[0].path).toBe('name')
    // Outro usuário pode usar o mesmo nome.
    expect((await c.post('/kits', { cookie: other, body: kitBody('Alfa') })).status).toBe(201)
  })

  it('sampleId de outra peça -> 422; de outro usuário -> 404', async () => {
    expect((await c.post('/kits', { cookie, body: kitBody('Errado', { kick: 'snare-crack' }) })).status).toBe(422)
    const up = await uploadSample(c, other, { piece: 'kick' })
    expect((await c.post('/kits', { cookie, body: kitBody('Roubo', { kick: up.body.id }) })).status).toBe(404)
  })

  it('editar/excluir kit do sistema -> 403; kit de outro usuário -> 404', async () => {
    const rock = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Rock')
    expect((await c.put(`/kits/${rock.id}`, { cookie, body: kitBody('Hack') })).status).toBe(403)
    expect((await c.del(`/kits/${rock.id}`, { cookie })).status).toBe(403)

    const mine = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Alfa')
    expect((await c.put(`/kits/${mine.id}`, { cookie: other, body: kitBody('Hack') })).status).toBe(404)
    expect((await c.del(`/kits/${mine.id}`, { cookie: other })).status).toBe(404)
  })

  it('403 sem header CSRF em POST/PUT/DELETE', async () => {
    const mine = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Alfa')
    expect((await c.post('/kits', { cookie, csrf: false, body: kitBody('Z1') })).status).toBe(403)
    expect((await c.put(`/kits/${mine.id}`, { cookie, csrf: false, body: kitBody('Z1') })).status).toBe(403)
    expect((await c.del(`/kits/${mine.id}`, { cookie, csrf: false })).status).toBe(403)
    expect((await c.post(`/kits/${mine.id}/clone`, { cookie, csrf: false })).status).toBe(403)
  })

  it('limite MAX_USER_KITS -> 409', async () => {
    const who = (await registerUser(c, 'limitado')).cookie
    for (let i = 0; i < 8; i++) expect((await c.post('/kits', { cookie: who, body: kitBody(`K${i}`) })).status).toBe(201)
    expect((await c.post('/kits', { cookie: who, body: kitBody('K9') })).status).toBe(409)
  })
})

describe('RF-24 clone', () => {
  it('clone de kit do sistema é do usuário e editável; nome padrão "<nome> (cópia)"', async () => {
    other = (await registerUser(c, 'clonador')).cookie
    const jazz = (await c.get('/kits', { cookie: other })).body.find((k: { name: string }) => k.name === 'Jazz')
    const clone = await c.post(`/kits/${jazz.id}/clone`, { cookie: other })
    expect(clone.status).toBe(201)
    expect(clone.body).toMatchObject({ name: 'Jazz (cópia)', isSystem: false })
    expect(clone.body.pieces).toEqual(jazz.pieces)
    expect(clone.body.id).not.toBe(jazz.id)

    const edit = await c.put(`/kits/${clone.body.id}`, { cookie: other, body: kitBody('Jazz meu') })
    expect(edit.status).toBe(200)

    // Segundo clone com o nome padrão ainda livre: ganha sufixo.
    const again = await c.post(`/kits/${jazz.id}/clone`, { cookie: other })
    expect(again.status).toBe(201)
    expect(again.body.name).toBe('Jazz (cópia)')
    const third = await c.post(`/kits/${jazz.id}/clone`, { cookie: other })
    expect(third.body.name).toBe('Jazz (cópia) 2')
  })

  it('clone com nome informado; conflito -> 409; kit alheio -> 404', async () => {
    const jazz = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Jazz')
    expect((await c.post(`/kits/${jazz.id}/clone`, { cookie, body: { name: 'Meu Jazz' } })).body.name).toBe('Meu Jazz')
    expect((await c.post(`/kits/${jazz.id}/clone`, { cookie, body: { name: 'meu jazz' } })).status).toBe(409)

    const mine = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Alfa')
    expect((await c.post(`/kits/${mine.id}/clone`, { cookie: other })).status).toBe(404)
  })
})

describe('RF-25 excluir o kit selecionado', () => {
  it('limpa selectedKitId e mantém os ajustes atuais', async () => {
    const created = await c.post('/kits', { cookie, body: kitBody('Selecionado', { kick: 'kick-deep' }) })
    await c.post('/me/settings/select-kit', { cookie, body: { kitId: created.body.id } })
    expect((await c.get('/me/settings', { cookie })).body.selectedKitId).toBe(created.body.id)

    expect((await c.del(`/kits/${created.body.id}`, { cookie })).status).toBe(204)
    const after = await c.get('/me/settings', { cookie })
    expect(after.body.selectedKitId).toBeNull()
    expect(after.body.pieces.kick.sampleId).toBe('kick-deep')
  })
})

describe('admin: kits do sistema', () => {
  it('admin cria, edita e exclui; usuários com o kit selecionado ficam com null', async () => {
    const admin = await loginAdmin(c)
    const created = await c.post('/admin/kits', { cookie: admin, body: kitBody('Funk') })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ isSystem: true, ownerId: null })

    // Aparece para todos, somente leitura.
    const seen = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Funk')
    expect(seen.isSystem).toBe(true)
    expect((await c.put(`/kits/${seen.id}`, { cookie, body: kitBody('X') })).status).toBe(403)

    const edited = await c.put(`/admin/kits/${created.body.id}`, {
      cookie: admin,
      body: kitBody('Funk 2', { kick: 'kick-deep' }),
    })
    expect(edited.status).toBe(200)
    expect(edited.body.name).toBe('Funk 2')

    // Kit do sistema não aceita sample de usuário.
    const up = await uploadSample(c, cookie, { piece: 'kick' })
    expect((await c.put(`/admin/kits/${created.body.id}`, { cookie: admin, body: kitBody('Funk 2', { kick: up.body.id }) })).status).toBe(404)

    await c.post('/me/settings/select-kit', { cookie, body: { kitId: created.body.id } })
    expect((await c.del(`/admin/kits/${created.body.id}`, { cookie: admin })).status).toBe(204)
    expect((await c.get('/me/settings', { cookie })).body.selectedKitId).toBeNull()
  })

  it('/admin/kits/:id em kit de usuário -> 404', async () => {
    const admin = await loginAdmin(c)
    const mine = (await c.get('/kits', { cookie })).body.find((k: { name: string }) => k.name === 'Alfa')
    expect((await c.put(`/admin/kits/${mine.id}`, { cookie: admin, body: kitBody('X') })).status).toBe(404)
    expect((await c.del(`/admin/kits/${mine.id}`, { cookie: admin })).status).toBe(404)
  })
})

import { z } from 'zod'
import { mappingSchema } from './shared/mapping'
import { pieceSettingsMapSchema, pieceSchema } from './shared/pieces'

const json = (schema: z.ZodType) => {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>
  return rest
}

const body = (schema: z.ZodType) => ({
  required: true,
  content: { 'application/json': { schema: json(schema) } },
})

const ok = (description: string, schema?: object) => ({
  description,
  ...(schema ? { content: { 'application/json': { schema } } } : {}),
})

const errorRef = { $ref: '#/components/schemas/Error' }
const errors = (...codes: number[]) =>
  Object.fromEntries(
    codes.map((code) => [String(code), { description: `Erro ${code}`, content: { 'application/json': { schema: errorRef } } }]),
  )

const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }

const user = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    nickname: { type: 'string' },
    email: { type: 'string' },
    role: { enum: ['user', 'admin'] },
  },
}
const sample = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    label: { type: 'string' },
    piece: json(pieceSchema),
    gain: { type: 'number' },
    isSystem: { type: 'boolean' },
    sizeBytes: { type: 'integer' },
    durationMs: { type: ['integer', 'null'] },
    fileUrl: { type: 'string' },
  },
}
const kit = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    isSystem: { type: 'boolean' },
    ownerId: { type: ['string', 'null'] },
    pieces: json(pieceSettingsMapSchema),
    updatedAt: { type: 'string', format: 'date-time' },
  },
}
const settings = {
  type: 'object',
  properties: {
    selectedKitId: { type: ['string', 'null'] },
    pieces: json(pieceSettingsMapSchema),
    mapping: json(mappingSchema),
    updatedAt: { type: ['string', 'null'], format: 'date-time' },
  },
}

const kitBody = z.object({ name: z.string().min(1).max(40), pieces: pieceSettingsMapSchema })
const multipart = {
  required: true,
  content: {
    'multipart/form-data': {
      schema: {
        type: 'object',
        required: ['file', 'label', 'piece'],
        properties: {
          file: { type: 'string', format: 'binary', description: 'WAV PCM 16/24 bits, até 48 kHz, 2 MB, 10 s' },
          label: { type: 'string', minLength: 1, maxLength: 40 },
          piece: json(pieceSchema),
        },
      },
    },
  },
}
const cookie = [{ cookieAuth: [] }]

export function buildOpenApi(): Record<string, unknown> {
  const authBody = (schema: z.ZodType) => body(schema)
  return {
    openapi: '3.0.3',
    info: {
      title: 'SpaceDrums API',
      version: '1.0.0',
      description:
        'Sessão por cookie httpOnly (`sd_session`). Toda requisição POST/PUT/DELETE exige o header `X-Requested-With: spacedrums`.',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'sd_session' } },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {},
              },
            },
          },
        },
        User: user,
        Sample: sample,
        Kit: kit,
        Settings: settings,
      },
    },
    paths: {
      '/health': { get: { tags: ['Plataforma'], summary: 'API e banco respondendo', responses: { 200: ok('ok'), ...errors(503) } } },
      '/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Cadastro (define o cookie de sessão)',
          requestBody: authBody(z.object({ nickname: z.string().min(3).max(24), email: z.string().email(), password: z.string().min(8).max(128) })),
          responses: { 201: ok('Criado', { type: 'object', properties: { user } }), ...errors(403, 409, 422, 429) },
        },
      },
      '/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Login por apelido ou e-mail (define o cookie)',
          requestBody: authBody(z.object({ identifier: z.string(), password: z.string() })),
          responses: { 200: ok('OK', { type: 'object', properties: { user } }), ...errors(401, 403, 422, 429) },
        },
      },
      '/auth/logout': { post: { tags: ['Auth'], summary: 'Apaga o cookie', responses: { 204: ok('Sem conteúdo'), ...errors(403) } } },
      '/auth/me': { get: { tags: ['Auth'], summary: 'Usuário da sessão', security: cookie, responses: { 200: ok('OK', { type: 'object', properties: { user } }), ...errors(401) } } },
      '/me': {
        delete: {
          tags: ['Auth'],
          summary: 'Exclui a conta e todos os dados',
          security: cookie,
          requestBody: authBody(z.object({ password: z.string() })),
          responses: { 204: ok('Sem conteúdo'), ...errors(401, 403, 422) },
        },
      },
      '/me/settings': {
        get: { tags: ['Configurações'], summary: 'Ajustes por peça, mapeamento e kit selecionado', security: cookie, responses: { 200: ok('OK', settings), ...errors(401) } },
        put: {
          tags: ['Configurações'],
          summary: 'Substitui o conjunto inteiro',
          security: cookie,
          requestBody: body(z.object({ selectedKitId: z.string().nullable().optional(), pieces: pieceSettingsMapSchema, mapping: mappingSchema })),
          responses: { 200: ok('OK', settings), ...errors(401, 403, 404, 422) },
        },
      },
      '/me/settings/select-kit': {
        post: {
          tags: ['Configurações'],
          summary: 'Copia os ajustes de um kit para a cópia de trabalho',
          security: cookie,
          requestBody: body(z.object({ kitId: z.string() })),
          responses: { 200: ok('OK', settings), ...errors(401, 403, 404, 422) },
        },
      },
      '/kits': {
        get: { tags: ['Kits'], summary: 'Kits do sistema e do usuário', security: cookie, responses: { 200: ok('OK', { type: 'array', items: kit }), ...errors(401) } },
        post: { tags: ['Kits'], summary: 'Cria kit', security: cookie, requestBody: body(kitBody), responses: { 201: ok('Criado', kit), ...errors(401, 403, 404, 409, 422) } },
      },
      '/kits/{id}': {
        get: { tags: ['Kits'], summary: 'Detalhe', security: cookie, parameters: [idParam], responses: { 200: ok('OK', kit), ...errors(401, 404) } },
        put: { tags: ['Kits'], summary: 'Substitui nome e peças', security: cookie, parameters: [idParam], requestBody: body(kitBody), responses: { 200: ok('OK', kit), ...errors(401, 403, 404, 409, 422) } },
        delete: { tags: ['Kits'], summary: 'Exclui (limpa a seleção se era o kit selecionado)', security: cookie, parameters: [idParam], responses: { 204: ok('Sem conteúdo'), ...errors(401, 403, 404) } },
      },
      '/kits/{id}/clone': {
        post: { tags: ['Kits'], summary: 'Clona um kit visível', security: cookie, parameters: [idParam], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' } } } } } }, responses: { 201: ok('Criado', kit), ...errors(401, 403, 404, 409, 422) } },
      },
      '/samples': {
        get: { tags: ['Samples'], summary: 'Samples do sistema e do usuário', security: cookie, parameters: [{ name: 'piece', in: 'query', schema: json(pieceSchema) }], responses: { 200: ok('OK', { type: 'array', items: sample }), ...errors(401, 422) } },
        post: { tags: ['Samples'], summary: 'Upload de .wav', security: cookie, requestBody: multipart, responses: { 201: ok('Criado', sample), ...errors(401, 403, 409, 413, 415, 422, 429) } },
      },
      '/samples/{id}/file': {
        get: { tags: ['Samples'], summary: 'Baixa o .wav (sistema: público; usuário: só o dono)', parameters: [idParam], responses: { 200: { description: 'audio/wav', content: { 'audio/wav': { schema: { type: 'string', format: 'binary' } } } }, 304: ok('Não modificado'), ...errors(401, 404) } },
      },
      '/samples/{id}': {
        delete: { tags: ['Samples'], summary: 'Exclui sample próprio', security: cookie, parameters: [idParam], responses: { 204: ok('Sem conteúdo'), ...errors(401, 403, 404, 409) } },
      },
      '/admin/kits': { post: { tags: ['Admin'], summary: 'Cria kit do sistema', security: cookie, requestBody: body(kitBody), responses: { 201: ok('Criado', kit), ...errors(401, 403, 409, 422) } } },
      '/admin/kits/{id}': {
        put: { tags: ['Admin'], summary: 'Edita kit do sistema', security: cookie, parameters: [idParam], requestBody: body(kitBody), responses: { 200: ok('OK', kit), ...errors(401, 403, 404, 409, 422) } },
        delete: { tags: ['Admin'], summary: 'Exclui kit do sistema', security: cookie, parameters: [idParam], responses: { 204: ok('Sem conteúdo'), ...errors(401, 403, 404) } },
      },
      '/admin/samples': { post: { tags: ['Admin'], summary: 'Upload de sample do sistema', security: cookie, requestBody: multipart, responses: { 201: ok('Criado', sample), ...errors(401, 403, 413, 415, 422) } } },
      '/admin/samples/{id}': { delete: { tags: ['Admin'], summary: 'Exclui sample do sistema (409 se em uso)', security: cookie, parameters: [idParam], responses: { 204: ok('Sem conteúdo'), ...errors(401, 403, 404, 409) } } },
    },
  }
}

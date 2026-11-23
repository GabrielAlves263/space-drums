import { api, ApiError } from '@/api/client'
import type { KitDto } from '@/api/types'
import { PIECES } from '@/settings/pieces'
import type { PieceSettingsMap } from '@/settings/sampleSettings'
import { clonePieces, SYSTEM_KITS, type KitDef } from './kits'

export const MAX_USER_KITS = 30
export const MAX_KIT_NAME = 40

export type KitErrorCode = 'CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR'

/** Mesmos códigos da API (7.1), para o front tratar local e remoto igual. */
export class KitError extends Error {
  readonly code: KitErrorCode

  constructor(code: KitErrorCode, message: string) {
    super(message)
    this.name = 'KitError'
    this.code = code
  }
}

/**
 * Persistência dos kits. `localKitRepository` guarda os kits do usuário no
 * localStorage (modo convidado/offline); `apiKitRepository` usa
 * `GET/POST/PUT/DELETE /kits` (docs/backend-requirements.md, 7.4) com sessão.
 * A UI não muda: `getKitRepository` escolhe pela autenticação.
 */
export interface KitRepository {
  /** true = kits no servidor (uuid); false = localStorage. */
  readonly isRemote: boolean
  /** Kits do sistema primeiro, depois os do usuário por nome. */
  list(): Promise<KitDef[]>
  create(name: string, pieces: PieceSettingsMap): Promise<KitDef>
  update(id: string, patch: { name?: string; pieces?: PieceSettingsMap }): Promise<KitDef>
  remove(id: string): Promise<void>
}

const STORAGE_KEY = 'spacedrums:kits:v1'

function normalizeName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length === 0) throw new KitError('VALIDATION_ERROR', 'Dê um nome ao kit')
  if (trimmed.length > MAX_KIT_NAME) {
    throw new KitError('VALIDATION_ERROR', `Nome com no máximo ${MAX_KIT_NAME} caracteres`)
  }
  return trimmed
}

function isKitLike(value: unknown): value is KitDef {
  if (typeof value !== 'object' || value === null) return false
  const kit = value as Partial<KitDef>
  const pieces = kit.pieces
  return (
    typeof kit.id === 'string' &&
    typeof kit.name === 'string' &&
    typeof pieces === 'object' &&
    pieces !== null &&
    PIECES.every((piece) => piece.id in pieces)
  )
}

function readUserKits(): KitDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isKitLike).map((kit) => ({ ...kit, isSystem: false }))
  } catch {
    return []
  }
}

function writeUserKits(kits: KitDef[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kits))
  } catch {
    throw new KitError(
      'VALIDATION_ERROR',
      'Não foi possível gravar (armazenamento cheio ou bloqueado)',
    )
  }
}

function assertUniqueName(name: string, kits: KitDef[], ignoreId?: string): void {
  const lower = name.toLowerCase()
  const clash = [...SYSTEM_KITS, ...kits].some(
    (kit) => kit.id !== ignoreId && kit.name.toLowerCase() === lower,
  )
  if (clash) throw new KitError('CONFLICT', 'Já existe um kit com esse nome')
}

function assertNotSystem(id: string): void {
  if (SYSTEM_KITS.some((kit) => kit.id === id)) {
    throw new KitError('FORBIDDEN', 'Kits do sistema são somente leitura')
  }
}

export const localKitRepository: KitRepository = {
  isRemote: false,

  async list() {
    const user = readUserKits().sort((a, b) => a.name.localeCompare(b.name))
    return [...SYSTEM_KITS.map((kit) => ({ ...kit, pieces: clonePieces(kit.pieces) })), ...user]
  },

  async create(name, pieces) {
    const kits = readUserKits()
    if (kits.length >= MAX_USER_KITS) {
      throw new KitError('CONFLICT', `Limite de ${MAX_USER_KITS} kits atingido`)
    }
    const clean = normalizeName(name)
    assertUniqueName(clean, kits)

    const kit: KitDef = {
      id: `user-${crypto.randomUUID()}`,
      name: clean,
      isSystem: false,
      pieces: clonePieces(pieces),
    }
    writeUserKits([...kits, kit])
    return kit
  },

  async update(id, patch) {
    assertNotSystem(id)
    const kits = readUserKits()
    const current = kits.find((kit) => kit.id === id)
    if (!current) throw new KitError('NOT_FOUND', 'Kit não encontrado')

    const next: KitDef = {
      ...current,
      name: patch.name === undefined ? current.name : normalizeName(patch.name),
      pieces: patch.pieces ? clonePieces(patch.pieces) : current.pieces,
    }
    assertUniqueName(next.name, kits, id)
    writeUserKits(kits.map((kit) => (kit.id === id ? next : kit)))
    return next
  },

  async remove(id) {
    assertNotSystem(id)
    const kits = readUserKits()
    if (!kits.some((kit) => kit.id === id)) throw new KitError('NOT_FOUND', 'Kit não encontrado')
    writeUserKits(kits.filter((kit) => kit.id !== id))
  },
}

const API_ERROR_CODES: Record<number, KitErrorCode> = {
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION_ERROR',
}

/** Erro da API vira KitError (mesmos códigos), mantendo a mensagem do servidor. */
function toKitError(error: unknown): unknown {
  if (error instanceof ApiError) {
    const code = API_ERROR_CODES[error.status]
    if (code) {
      const first = Array.isArray(error.details)
        ? (error.details as { message?: unknown }[])[0]?.message
        : undefined
      return new KitError(code, typeof first === 'string' ? first : error.message)
    }
  }
  return error
}

function fromDto(dto: KitDto): KitDef {
  return { id: dto.id, name: dto.name, isSystem: dto.isSystem, pieces: dto.pieces }
}

async function call<T>(task: Promise<T>): Promise<T> {
  try {
    return await task
  } catch (error) {
    throw toKitError(error)
  }
}

export const apiKitRepository: KitRepository = {
  isRemote: true,

  async list() {
    return (await call(api<KitDto[]>('/kits'))).map(fromDto)
  },

  async create(name, pieces) {
    const clean = normalizeName(name)
    const dto = await call(
      api<KitDto>('/kits', { method: 'POST', body: JSON.stringify({ name: clean, pieces }) }),
    )
    return fromDto(dto)
  },

  async update(id, patch) {
    // O PUT substitui nome e peças juntos: completa o que o patch não traz.
    const current = patch.name !== undefined && patch.pieces ? null : await call(api<KitDto>(`/kits/${id}`))
    const body = {
      name: patch.name === undefined ? current?.name : normalizeName(patch.name),
      pieces: patch.pieces ?? current?.pieces,
    }
    return fromDto(await call(api<KitDto>(`/kits/${id}`, { method: 'PUT', body: JSON.stringify(body) })))
  },

  async remove(id) {
    await call(api<void>(`/kits/${id}`, { method: 'DELETE' }))
  },
}

/** Com sessão, kits no servidor; sem ela (convidado/offline), no localStorage. */
export function getKitRepository(authenticated: boolean): KitRepository {
  return authenticated ? apiKitRepository : localKitRepository
}

/**
 * Persistência local da sessão. O token NUNCA passa por aqui: ele vive só no
 * cookie httpOnly. Guardamos apenas quem era o último usuário (para o modo
 * offline e para não vazar ajustes entre contas) e a flag de modo convidado.
 */
const HINT_KEY = 'spacedrums:session-hint:v1'
const GUEST_KEY = 'spacedrums:guest'
const LEGACY_TOKEN_KEY = 'sd-token'

export interface SessionHint {
  id: string
  nickname: string
}

export function readHint(): SessionHint | null {
  try {
    const raw = localStorage.getItem(HINT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SessionHint>
    return typeof parsed.id === 'string' && typeof parsed.nickname === 'string'
      ? { id: parsed.id, nickname: parsed.nickname }
      : null
  } catch {
    return null
  }
}

export function writeHint(hint: SessionHint): void {
  try {
    localStorage.setItem(HINT_KEY, JSON.stringify(hint))
  } catch {
    /* modo privado */
  }
}

export function clearHint(): void {
  try {
    localStorage.removeItem(HINT_KEY)
  } catch {
    /* modo privado */
  }
}

export function isGuestFlagged(): boolean {
  try {
    return sessionStorage.getItem(GUEST_KEY) === '1'
  } catch {
    return false
  }
}

export function setGuestFlag(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(GUEST_KEY, '1')
    else sessionStorage.removeItem(GUEST_KEY)
  } catch {
    /* modo privado */
  }
}

/** Migração de uma linha: o login simulado antigo gravava 'mock-token' aqui. */
export function dropLegacyToken(): void {
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY)
  } catch {
    /* modo privado */
  }
}

/** Dados que pertencem a um usuário e não podem passar para outro. */
const PER_USER_KEYS = [
  'spacedrums:settings:v1',
  'spacedrums:mapping:v2',
  'spacedrums:sync:v1',
  'spacedrums:kit:v1',
  'spacedrums:samples:v1',
]

export function clearPerUserData(): void {
  try {
    for (const key of PER_USER_KEYS) localStorage.removeItem(key)
  } catch {
    /* modo privado */
  }
}

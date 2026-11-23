/**
 * Cliente HTTP mínimo para o backend (docs/backend-requirements.md, seção 9.1).
 *
 * Sem `VITE_API_URL` o backend é considerado inexistente: `apiEnabled` fica
 * false e a UI desabilita o que depende dele (upload de samples, kits na nuvem).
 */
const rawBase = import.meta.env.VITE_API_URL as string | undefined

export const API_BASE: string | null = rawBase ? rawBase.replace(/\/+$/, '') : null
export const apiEnabled = API_BASE !== null

/** Disparado no `window` quando uma chamada autenticada volta 401. */
export const UNAUTHORIZED_EVENT = 'sd:unauthorized'
// /auth/me trata o próprio 401 (é assim que descobre que não há sessão).
const AUTH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/me'])

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

/** Resolve um caminho devolvido pela API (ex. `/api/v1/samples/x/file`) em URL absoluta. */
export function apiUrl(path: string): string {
  if (!API_BASE) throw new ApiError(0, 'API_DISABLED', 'Backend não configurado')
  return new URL(path, API_BASE + '/').href
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_BASE) throw new ApiError(0, 'API_DISABLED', 'Backend não configurado')

  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (method !== 'GET') headers.set('X-Requested-With', 'spacedrums')
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Sem conexão com o servidor')
  }

  if (response.status === 204) return undefined as T

  const body: unknown = await response.json().catch(() => null)
  if (response.status === 401 && !AUTH_PATHS.has(path)) {
    // Sessão expirada no meio do uso: o AuthProvider limpa o usuário e volta ao login.
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
  }
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string; details?: unknown } } | null)
      ?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? `Erro ${response.status}`,
      error?.details,
    )
  }
  return body as T
}

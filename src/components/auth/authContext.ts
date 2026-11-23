import { createContext } from 'react'
import type { User } from '@/api/types'

/**
 * - loading: ainda consultando `GET /auth/me`.
 * - authenticated: sessão válida no servidor.
 * - offline: API fora do ar, mas há dica de sessão salva (último usuário).
 * - guest: usando o app sem conta (modo Demo / sem backend configurado).
 * - anonymous: sem sessão e sem modo convidado; precisa entrar.
 */
export type AuthStatus = 'loading' | 'authenticated' | 'offline' | 'guest' | 'anonymous'

export interface AuthContextValue {
  status: AuthStatus
  /** Preenchido só com `authenticated`. */
  user: User | null
  login: (identifier: string, password: string) => Promise<void>
  register: (nickname: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** Abre o app sem conta (sem sincronização, kits do servidor ou upload). */
  enterAsGuest: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

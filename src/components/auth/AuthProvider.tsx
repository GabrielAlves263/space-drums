import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api, apiEnabled, ApiError, UNAUTHORIZED_EVENT } from '@/api/client'
import type { User } from '@/api/types'
import { resetSampleCatalog } from '@/audio/sampleCatalog'
import { syncStore } from '@/settings/syncStore'
import { AuthContext, type AuthContextValue, type AuthStatus } from './authContext'
import {
  clearHint,
  clearPerUserData,
  dropLegacyToken,
  isGuestFlagged,
  readHint,
  setGuestFlag,
  writeHint,
} from './sessionHint'

interface UserResponse {
  user: User
}

function initialStatus(): AuthStatus {
  // Sem backend configurado o app segue como antes: tudo local, sem login.
  return apiEnabled ? 'loading' : 'guest'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(initialStatus)
  const [user, setUser] = useState<User | null>(null)
  const statusRef = useRef(status)
  useEffect(() => {
    statusRef.current = status
  }, [status])

  /** Chamado a cada sessão confirmada. Troca de usuário: ajustes do anterior não passam. */
  const adopt = useCallback((next: User) => {
    const hint = readHint()
    if (hint && hint.id !== next.id) {
      clearPerUserData()
      syncStore.reset()
      resetSampleCatalog()
    }
    writeHint({ id: next.id, nickname: next.nickname })
    setGuestFlag(false)
    setUser(next)
    setStatus('authenticated')
  }, [])

  const checkSession = useCallback(async () => {
    try {
      const { user: me } = await api<UserResponse>('/auth/me')
      adopt(me)
    } catch (error) {
      setUser(null)
      if (error instanceof ApiError && error.status !== 0) {
        // Servidor respondeu: não há sessão.
        setStatus(isGuestFlagged() ? 'guest' : 'anonymous')
      } else {
        // API fora do ar: com dica de sessão, segue offline com o que há no localStorage.
        setStatus(readHint() ? 'offline' : isGuestFlagged() ? 'guest' : 'anonymous')
      }
    }
  }, [adopt])

  useEffect(() => {
    dropLegacyToken()
    if (!apiEnabled) return
    void checkSession()
  }, [checkSession])

  // Sessão expirada no meio do uso (qualquer chamada autenticada voltou 401).
  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null)
      setStatus(isGuestFlagged() ? 'guest' : 'anonymous')
      resetSampleCatalog()
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [])

  // API voltou: confirma a sessão e o sync retoma.
  useEffect(() => {
    if (!apiEnabled) return
    const onOnline = () => {
      if (statusRef.current === 'offline') void checkSession()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [checkSession])

  const login = useCallback(
    async (identifier: string, password: string) => {
      const { user: me } = await api<UserResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      })
      adopt(me)
    },
    [adopt],
  )

  const register = useCallback(
    async (nickname: string, email: string, password: string) => {
      const { user: me } = await api<UserResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ nickname, email, password }),
      })
      adopt(me)
    },
    [adopt],
  )

  const logout = useCallback(async () => {
    try {
      await api<void>('/auth/logout', { method: 'POST' })
    } catch {
      /* limpa o estado local mesmo se a rede falhar */
    }
    // Mantém as chaves spacedrums:* (uso offline/Demo); a troca de usuário limpa depois.
    clearHint()
    resetSampleCatalog()
    setUser(null)
    setStatus('anonymous')
  }, [])

  const enterAsGuest = useCallback(() => {
    setGuestFlag(true)
    setStatus('guest')
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, register, logout, enterAsGuest }),
    [status, user, login, register, logout, enterAsGuest],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

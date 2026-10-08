import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'

const TOKEN_KEY = 'sd-token'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function useFakeAuth() {
  const navigate = useNavigate()

  const login = useCallback(
    (_identifier: string, _password: string) => {
      localStorage.setItem(TOKEN_KEY, 'mock-token')
      navigate('/dashboard', { replace: true })
    },
    [navigate],
  )

  const register = useCallback(
    (_nickname: string, _email: string, _password: string) => {
      localStorage.setItem(TOKEN_KEY, 'mock-token')
      navigate('/dashboard', { replace: true })
    },
    [navigate],
  )

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    navigate('/login', { replace: true })
  }, [navigate])

  return { login, register, logout, isAuthenticated: !!getToken() }
}

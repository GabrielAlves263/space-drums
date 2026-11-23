import { Navigate, createBrowserRouter } from 'react-router-dom'
import { LoginPage } from '@/pages/LoginPage'
import { RegisterPage } from '@/pages/RegisterPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { AdminPage } from '@/pages/AdminPage'
import { CameraDemoPage } from '@/camera/CameraDemo'
import { useAuth } from '@/components/auth/useAuth'
import type { JSX } from 'react'

function Loading() {
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-neutral-500">
      Carregando…
    </div>
  )
}

/**
 * Dashboard e /camera-demo abrem com sessão válida, em modo offline (API fora do
 * ar com sessão anterior) ou como convidado. Sem nenhum dos três, vão ao login.
 */
function RequireAuth({ children }: { children: JSX.Element }) {
  const { status } = useAuth()
  if (status === 'loading') return <Loading />
  if (status === 'anonymous') return <Navigate to="/login" replace />
  return children
}

/** Só administradores com sessão válida; os demais voltam ao dashboard. */
function RequireAdmin({ children }: { children: JSX.Element }) {
  const { status, user } = useAuth()
  if (status === 'loading') return <Loading />
  if (status === 'authenticated' && user?.role === 'admin') return children
  return <Navigate to="/dashboard" replace />
}

/** Quem já tem sessão não precisa ver login/cadastro. */
function RedirectIfAuthenticated({ children }: { children: JSX.Element }) {
  const { status } = useAuth()
  if (status === 'loading') return <Loading />
  if (status === 'authenticated') return <Navigate to="/dashboard" replace />
  return children
}

export const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/dashboard" replace /> },
  {
    path: '/login',
    element: (
      <RedirectIfAuthenticated>
        <LoginPage />
      </RedirectIfAuthenticated>
    ),
  },
  {
    path: '/register',
    element: (
      <RedirectIfAuthenticated>
        <RegisterPage />
      </RedirectIfAuthenticated>
    ),
  },
  {
    path: '/dashboard',
    element: (
      <RequireAuth>
        <DashboardPage />
      </RequireAuth>
    ),
  },
  {
    path: '/admin',
    element: (
      <RequireAdmin>
        <AdminPage />
      </RequireAdmin>
    ),
  },
  {
    path: '/camera-demo',
    element: (
      <RequireAuth>
        <CameraDemoPage />
      </RequireAuth>
    ),
  },
  { path: '*', element: <Navigate to="/login" replace /> },
])

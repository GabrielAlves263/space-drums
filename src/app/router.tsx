import { Navigate, createBrowserRouter } from 'react-router-dom'
import { LoginPage } from '@/pages/LoginPage'
import { RegisterPage } from '@/pages/RegisterPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { CameraDemoPage } from '@/camera/CameraDemo'
import { getToken } from '@/components/auth/useFakeAuth'
import type { JSX } from 'react'

function RequireAuth({ children }: { children: JSX.Element }) {
  if (!getToken()) return <Navigate to="/login" replace />
  return children
}

export const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/dashboard" replace /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  {
    path: '/dashboard',
    element: (
      <RequireAuth>
        <DashboardPage />
      </RequireAuth>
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

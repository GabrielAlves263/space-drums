import { RouterProvider } from 'react-router-dom'
import { router } from '@/app/router'
import { AuthProvider } from '@/components/auth/AuthProvider'

function App() {
  return (
    <div className="min-h-dvh bg-black text-neutral-200 flex flex-col">
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </div>
  )
}

export default App

import { RouterProvider } from 'react-router-dom'
import { router } from '@/app/router'

function App() {
  return (
    <div className="min-h-dvh bg-black text-neutral-200 flex flex-col">
      <RouterProvider router={router} />
    </div>
  )
}

export default App

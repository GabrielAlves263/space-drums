import { useContext } from 'react'
import { CameraContext } from './CameraContext'
import type { CameraContextValue } from './CameraContext'

export function useCamera(): CameraContextValue {
  const ctx = useContext(CameraContext)
  if (!ctx) throw new Error('useCamera deve ser usado dentro de <CameraProvider>.')
  return ctx
}

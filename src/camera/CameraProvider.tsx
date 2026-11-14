import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CameraContext } from './CameraContext'
import type { CameraContextValue, CameraStatus } from './CameraContext'
import { createPoseCameraTracker } from './poseTracker'
import type { PoseCameraTracker } from './poseTracker'
import type { CameraTrackerOptions } from './types'

interface CameraProviderProps {
  children: ReactNode
  /** Lidas só na criação do tracker. */
  options?: CameraTrackerOptions
  /** Tracker pronto (ex.: replay de fixture em desenvolvimento/testes). */
  tracker?: PoseCameraTracker
}

export function CameraProvider({ children, options, tracker: injected }: CameraProviderProps) {
  const [tracker] = useState(() => injected ?? createPoseCameraTracker(options))
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const start = useCallback(
    async (video?: HTMLVideoElement) => {
      const element = video ?? videoRef.current
      if (!element) {
        setError('Elemento de vídeo indisponível.')
        setStatus('error')
        return
      }
      setStatus('starting')
      setError(null)
      try {
        await tracker.start(element)
        // stop() durante o start resolve sem erro e sem ready.
        setStatus(tracker.ready ? 'running' : 'idle')
      } catch {
        setError(tracker.error ?? 'Erro desconhecido ao iniciar a câmera.')
        setStatus('error')
      }
    },
    [tracker],
  )

  const stop = useCallback(() => {
    tracker.stop()
    setStatus('idle')
  }, [tracker])

  // Falhas depois do start (câmera desconectada, erro de inferência) não passam
  // pelo start(): sincroniza o status com o tracker.
  useEffect(() => {
    if (status !== 'running') return
    const timer = window.setInterval(() => {
      if (!tracker.ready) {
        setError(tracker.error ?? 'A câmera parou.')
        setStatus('error')
      }
    }, 500)
    return () => window.clearInterval(timer)
  }, [tracker, status])

  // Cleanup no unmount: para tracks, fecha o modelo e cancela o loop.
  useEffect(() => () => tracker.stop(), [tracker])

  const value = useMemo<CameraContextValue>(
    () => ({ tracker, status, error, videoRef, start, stop }),
    [tracker, status, error, start, stop],
  )

  return <CameraContext value={value}>{children}</CameraContext>
}

import { createContext } from 'react'
import type { RefObject } from 'react'
import type { PoseCameraTracker } from './poseTracker'

export type CameraStatus = 'idle' | 'starting' | 'running' | 'error'

export interface CameraContextValue {
  tracker: PoseCameraTracker
  status: CameraStatus
  error: string | null
  /** Elemento de vídeo persistente (CameraDock); `start()` sem argumento usa ele. */
  videoRef: RefObject<HTMLVideoElement | null>
  start: (video?: HTMLVideoElement) => Promise<void>
  stop: () => void
}

export const CameraContext = createContext<CameraContextValue | null>(null)

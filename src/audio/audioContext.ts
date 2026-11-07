import { createContext } from 'react'
import type { AudioEngine, PlayOptions } from './audioEngine'

export interface AudioContextValue {
  engine: AudioEngine
  /** true depois que o AudioContext entrou em 'running'. */
  ready: boolean
  unlock: () => Promise<void>
  preview: (
    sampleId: string,
    options: Omit<PlayOptions, 'whenPerfMs'>,
  ) => Promise<void>
}

export const AudioEngineContext = createContext<AudioContextValue | null>(null)

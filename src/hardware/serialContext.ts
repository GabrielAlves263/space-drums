import { createContext } from 'react'
import type { DeviceSessionStatus, HitEvent, LogEntry, Tuning } from './types'

export type TransportMode = 'usb' | 'demo'

export interface SerialContextValue {
  /** Web Serial disponível neste navegador. */
  supported: boolean
  mode: TransportMode
  setMode: (mode: TransportMode) => void
  sessions: Record<string, DeviceSessionStatus>
  log: LogEntry[]
  tuning: Tuning
  setTuning: (tuning: Tuning) => void
  connect: (slot: string, label: string) => Promise<void>
  disconnect: (slot: string) => Promise<void>
  /** Envia CAL para todas as placas prontas. Retorna quantas receberam. */
  calibrate: () => number
  simulateHit: (slot: string, velocity?: number) => void
  subscribeHits: (listener: (hit: HitEvent) => void) => () => void
}

export const SerialContext = createContext<SerialContextValue | null>(null)

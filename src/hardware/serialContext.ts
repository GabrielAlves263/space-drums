import { createContext } from 'react'
import type {
  CalibrationResult,
  DeviceSessionStatus,
  HitEvent,
  LogEntry,
  SimulateHitOptions,
  Tuning,
} from './types'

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
  /** Pede uma leitura de yaw/pitch a todas as placas prontas. */
  requestOrientation: () => number
  simulateHit: (slot: string, options?: SimulateHitOptions) => void
  subscribeHits: (listener: (hit: HitEvent) => void) => () => void
  /** Avisa quando um CAL termina de verdade (CAL ok). */
  subscribeCalibrations: (listener: (result: CalibrationResult) => void) => () => void
}

export const SerialContext = createContext<SerialContextValue | null>(null)

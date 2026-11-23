import { createContext } from 'react'
import type { PieceId } from './pieces'
import type { PieceSettings, PieceSettingsMap } from './sampleSettings'

export interface SampleSettingsContextValue {
  settings: PieceSettingsMap
  update: (piece: PieceId, patch: Partial<PieceSettings>) => void
  reset: (piece: PieceId) => void
  /** Troca todos os ajustes de uma vez (ex. ao selecionar um kit). */
  replaceAll: (next: PieceSettingsMap) => void
}

export const SampleSettingsContext = createContext<SampleSettingsContextValue | null>(null)

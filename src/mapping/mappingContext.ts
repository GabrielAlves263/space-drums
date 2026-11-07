import { createContext } from 'react'
import type { HitEvent } from '@/hardware/types'
import type { PieceId } from '@/settings/pieces'
import type { MappingDecision, MappingSource, YawSector } from './yawZones'

export interface MappingContextValue {
  source: MappingSource
  sectors: YawSector[]
  /** Date.now() do último CAL bem-sucedido, ou null. */
  lastCalibrationAt: number | null
  setSource: (source: MappingSource) => void
  setSectors: (sectors: YawSector[]) => void
  resetSectors: () => void
  classify: (hit: HitEvent, fallbackPiece: PieceId) => MappingDecision
}

export const MappingContext = createContext<MappingContextValue | null>(null)

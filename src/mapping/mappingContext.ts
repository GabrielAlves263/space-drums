import { createContext } from 'react'
import type { HitEvent } from '@/hardware/types'
import type { PieceId } from '@/settings/pieces'
import type { CameraZoneConfig } from './cameraZones'
import type { MappingDecision, MappingSettings, MappingSource, YawSector } from './yawZones'

export interface MappingContextValue {
  source: MappingSource
  sectors: YawSector[]
  /** Date.now() do último CAL bem-sucedido, ou null. */
  lastCalibrationAt: number | null
  /** Peça tocada pelo pedal em qualquer fonte (padrão: bumbo). */
  pedalPiece: PieceId
  setPedalPiece: (piece: PieceId) => void
  setSource: (source: MappingSource) => void
  setSectors: (sectors: YawSector[]) => void
  resetSectors: () => void
  /** Zonas do modo câmera (ajustadas pelos sliders do painel Câmera). */
  cameraZones: CameraZoneConfig
  setCameraZones: (patch: Partial<CameraZoneConfig>) => void
  resetCameraZones: () => void
  classify: (hit: HitEvent, fallbackPiece: PieceId) => MappingDecision
  /** Configuração completa (para sincronizar com o servidor). */
  snapshot: MappingSettings
  /** Troca tudo de uma vez (ex. ao aplicar o que veio do servidor). */
  replaceSettings: (next: MappingSettings) => void
}

export const MappingContext = createContext<MappingContextValue | null>(null)

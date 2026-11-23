import type { HitEvent } from '@/hardware/types'
import type { PieceId } from '@/settings/pieces'
import type {
  CameraClassifier,
  CameraReason,
  CameraZoneConfig,
  CameraZoneId,
} from './cameraZones'

/**
 * Fonte que decide qual peça toca.
 *
 * - `selected`: comportamento antigo, sempre a peça escolhida no seletor.
 * - `yaw`: modo temporário (A), usa o ângulo da baqueta enviado no HIT.
 * - `camera`: posição dos punhos/baquetas pela câmera (C), via `cameraZones.ts`.
 *   Sem câmera ativa, cai na peça selecionada.
 */
export type MappingSource = 'selected' | 'yaw' | 'camera'

/**
 * Setor angular de yaw. O firmware manda yaw em graus no intervalo
 * [-180, 180], crescente no sentido do eixo vertical da baqueta.
 */
export interface YawSector {
  piece: PieceId
  /** Início inclusivo, em graus. */
  start: number
  /** Fim exclusivo, em graus. */
  end: number
}

/**
 * Setores padrão do modo yaw (temporário, sofre drift). O ride ocupa o fim do
 * lado direito; a divisão tom/ride é uma estimativa inicial para calibrar com o
 * hardware.
 */
export const DEFAULT_YAW_SECTORS: YawSector[] = [
  { piece: 'crash', start: -180, end: -60 },
  { piece: 'hihat', start: -60, end: -20 },
  { piece: 'snare', start: -20, end: 20 },
  { piece: 'tom', start: 20, end: 80 },
  { piece: 'ride', start: 80, end: 180 },
]

export const DEFAULT_PEDAL_PIECE: PieceId = 'kick'

export interface MappingSettings {
  source: MappingSource
  sectors: YawSector[]
  /** Peça tocada pelo pedal, em qualquer fonte. Padrão: bumbo. */
  pedalPiece: PieceId
  /** Date.now() do último CAL bem-sucedido, ou null. */
  lastCalibrationAt: number | null
  /** Ajuste manual das zonas do modo câmera (sliders). */
  cameraZones: CameraZoneConfig
}

export interface MappingDecision {
  piece: PieceId
  source: MappingSource
  /** 0..1; distância ao centro do setor (1 = centro). */
  confidence: number
  yaw?: number
  pitch?: number
  reason: 'source-selected' | 'pedal' | 'sector' | 'no-yaw' | CameraReason
  /** Só no modo câmera: zona detectada, idade da amostra e qualidade. */
  zone?: CameraZoneId
  cameraAgeMs?: number
  degraded?: boolean
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** Normaliza para [-180, 180). */
export function normalizeYaw(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0
  return ((((degrees + 180) % 360) + 360) % 360) - 180
}

/** Menor distância angular entre dois ângulos, em graus. */
export function angularDistance(a: number, b: number): number {
  const delta = Math.abs(normalizeYaw(a) - normalizeYaw(b))
  return Math.min(delta, 360 - delta)
}

export function sectorCenter(sector: YawSector): number {
  return normalizeYaw(sector.start + (sector.end - sector.start) / 2)
}

function contains(sector: YawSector, yaw: number): boolean {
  return sector.start <= sector.end
    ? yaw >= sector.start && yaw < sector.end
    : yaw >= sector.start || yaw < sector.end
}

/**
 * Escolhe o setor que contém o yaw e devolve a confiança pela proximidade do
 * centro: 1 no meio do setor, 0 na borda. A borda é ambígua por definição,
 * então uma confiança baixa ali é intencional.
 */
export function classifyYaw(
  yaw: number,
  sectors: YawSector[] = DEFAULT_YAW_SECTORS,
): { piece: PieceId; confidence: number; sector: YawSector } | null {
  const value = normalizeYaw(yaw)
  const sector = sectors.find((candidate) => contains(candidate, value))
  if (!sector) return null

  const halfWidth = Math.abs(sector.end - sector.start) / 2
  if (halfWidth <= 0) return { piece: sector.piece, confidence: 0, sector }

  const distance = angularDistance(value, sectorCenter(sector))
  return {
    piece: sector.piece,
    confidence: clamp01(1 - distance / halfWidth),
    sector,
  }
}

export function sectorFor(
  piece: PieceId,
  sectors: YawSector[] = DEFAULT_YAW_SECTORS,
): YawSector | undefined {
  return sectors.find((sector) => sector.piece === piece)
}

/**
 * Decide a peça de um golpe. `fallbackPiece` é a peça do seletor e cobre HITs
 * de firmware antigo (sem yaw) e o modo câmera quando não há dado de câmera.
 * `camera` é injetado pelo MappingProvider; sem ele o modo câmera usa o fallback.
 */
export function classifyHit(
  hit: HitEvent,
  settings: Pick<MappingSettings, 'source' | 'sectors'> & Partial<Pick<MappingSettings, 'pedalPiece'>>,
  fallbackPiece: PieceId,
  camera?: CameraClassifier,
): MappingDecision {
  // O pedal vale em qualquer modo: é um acelerômetro no pé, então nem o yaw,
  // nem a câmera, nem o seletor de peça se aplicam. Toca a peça configurada
  // para ele (bumbo por padrão).
  if (hit.device === 'pedal') {
    return {
      piece: settings.pedalPiece ?? DEFAULT_PEDAL_PIECE,
      source: settings.source,
      confidence: 1,
      yaw: hit.yaw,
      pitch: hit.pitch,
      reason: 'pedal',
    }
  }

  if (settings.source === 'selected') {
    return {
      piece: fallbackPiece,
      source: settings.source,
      confidence: 1,
      yaw: hit.yaw,
      pitch: hit.pitch,
      reason: 'source-selected',
    }
  }

  if (settings.source === 'camera') {
    const result = camera?.(hit) ?? { reason: 'camera-unavailable' as const, confidence: 0 }
    return {
      piece: result.piece ?? fallbackPiece,
      source: settings.source,
      confidence: result.confidence,
      yaw: hit.yaw,
      pitch: hit.pitch,
      reason: result.reason,
      zone: result.zone,
      cameraAgeMs: result.ageMs,
      degraded: result.degraded,
    }
  }

  if (hit.yaw === undefined || !Number.isFinite(hit.yaw)) {
    return {
      piece: fallbackPiece,
      source: settings.source,
      confidence: 0,
      pitch: hit.pitch,
      reason: 'no-yaw',
    }
  }

  const match = classifyYaw(hit.yaw, settings.sectors)
  if (!match) {
    return {
      piece: fallbackPiece,
      source: settings.source,
      confidence: 0,
      yaw: hit.yaw,
      pitch: hit.pitch,
      reason: 'no-yaw',
    }
  }

  return {
    piece: match.piece,
    source: settings.source,
    confidence: match.confidence,
    yaw: hit.yaw,
    pitch: hit.pitch,
    reason: 'sector',
  }
}

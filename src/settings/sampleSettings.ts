import { defaultSampleId, sampleById } from '@/audio/samples'
import { DEFAULT_THRESHOLD_SLIDER } from '@/hardware/tuning'
import { PIECES, type PieceId } from './pieces'

export interface PieceSettings {
  sampleId: string
  /** 0..100 */
  volume: number
  /** Slider 0..100, onde 100 é o mais sensível. Vira thr em gramas no firmware. */
  threshold: number
  /** -32..+32 semitons */
  pitch: number
  /** -64..+64 */
  pan: number
}

export type PieceSettingsMap = Record<PieceId, PieceSettings>

export const DEFAULT_PIECE_SETTINGS: Omit<PieceSettings, 'sampleId'> = {
  volume: 75,
  threshold: DEFAULT_THRESHOLD_SLIDER,
  pitch: 0,
  pan: 0,
}

export function createDefaultSettings(): PieceSettingsMap {
  const map = {} as PieceSettingsMap
  for (const piece of PIECES) {
    map[piece.id] = { ...DEFAULT_PIECE_SETTINGS, sampleId: defaultSampleId(piece.id) }
  }
  return map
}

const STORAGE_KEY = 'spacedrums:settings:v1'

function pickNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function pickSampleId(value: unknown, piece: PieceId, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const def = sampleById(value)
  return def && def.piece === piece ? value : fallback
}

export function loadSettings(): PieceSettingsMap {
  const defaults = createDefaultSettings()

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults

    const parsed = JSON.parse(raw) as Record<string, Partial<PieceSettings> | undefined>
    for (const piece of PIECES) {
      const saved = parsed[piece.id]
      if (!saved) continue

      const base = defaults[piece.id]
      defaults[piece.id] = {
        sampleId: pickSampleId(saved.sampleId, piece.id, base.sampleId),
        volume: pickNumber(saved.volume, base.volume, 0, 100),
        threshold: pickNumber(saved.threshold, base.threshold, 0, 100),
        pitch: pickNumber(saved.pitch, base.pitch, -32, 32),
        pan: pickNumber(saved.pan, base.pan, -64, 64),
      }
    }
  } catch {
    // Storage bloqueado ou JSON inválido: segue com os padrões.
  }

  return defaults
}

export function saveSettings(settings: PieceSettingsMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* modo privado / storage cheio */
  }
}

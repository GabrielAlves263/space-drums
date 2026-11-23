import { defaultSampleId } from '@/audio/samples'
import { PIECES, type PieceId } from '@/settings/pieces'
import {
  DEFAULT_PIECE_SETTINGS,
  type PieceSettings,
  type PieceSettingsMap,
} from '@/settings/sampleSettings'

/** Espelha o `Kit` da API (docs/backend-requirements.md, 7.4). */
export interface KitDef {
  id: string
  name: string
  isSystem: boolean
  pieces: PieceSettingsMap
}

type Overrides = Partial<Record<PieceId, Partial<PieceSettings>>>

function preset(overrides: Overrides): PieceSettingsMap {
  const map = {} as PieceSettingsMap
  for (const piece of PIECES) {
    map[piece.id] = {
      ...DEFAULT_PIECE_SETTINGS,
      sampleId: defaultSampleId(piece.id),
      ...overrides[piece.id],
    }
  }
  return map
}

/**
 * Kits do sistema. No backend viram linhas `is_system` do seed; os ids são
 * estáveis para não quebrar a seleção salva (a API usa uuid, o seed pode
 * mapear estes ids).
 */
export const SYSTEM_KITS: KitDef[] = [
  { id: 'system-standard', name: 'Standard', isSystem: true, pieces: preset({}) },
  {
    id: 'system-rock',
    name: 'Rock',
    isSystem: true,
    pieces: preset({
      kick: { sampleId: 'kick-deep', volume: 85 },
      snare: { sampleId: 'snare-crack', volume: 85 },
      hihat: { sampleId: 'hihat-open', volume: 70 },
      crash: { volume: 82 },
      ride: { volume: 70 },
      tom: { pitch: -4, volume: 80 },
    }),
  },
  {
    id: 'system-jazz',
    name: 'Jazz',
    isSystem: true,
    pieces: preset({
      kick: { sampleId: 'kick-acoustic', volume: 60, pitch: 2 },
      snare: { sampleId: 'snare-rim', volume: 65 },
      hihat: { sampleId: 'hihat-closed', volume: 65 },
      crash: { volume: 60 },
      ride: { volume: 85 },
      tom: { pitch: 3, volume: 65 },
    }),
  },
  {
    id: 'system-electronic',
    name: 'Electronic',
    isSystem: true,
    pieces: preset({
      kick: { sampleId: 'kick-deep', pitch: 6 },
      snare: { sampleId: 'snare-rim', pitch: 5 },
      hihat: { sampleId: 'hihat-closed', pitch: 8 },
      crash: { pitch: 4 },
      ride: { pitch: 6 },
      tom: { pitch: -8 },
    }),
  },
]

export function clonePieces(pieces: PieceSettingsMap): PieceSettingsMap {
  const copy = {} as PieceSettingsMap
  for (const piece of PIECES) copy[piece.id] = { ...pieces[piece.id] }
  return copy
}

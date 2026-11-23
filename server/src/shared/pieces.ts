import { z } from 'zod'

/** Espelha src/settings/pieces.ts do front. Se divergirem, o front vence. */
export const PIECE_IDS = ['kick', 'snare', 'hihat', 'crash', 'ride', 'tom'] as const
export type PieceId = (typeof PIECE_IDS)[number]
export const pieceSchema = z.enum(PIECE_IDS)

export interface PieceSettings {
  sampleId: string
  volume: number
  threshold: number
  pitch: number
  pan: number
}
export type PieceSettingsMap = Record<PieceId, PieceSettings>

export const pieceSettingsSchema = z.object({
  sampleId: z.string().min(1).max(64),
  volume: z.number().int().min(0).max(100),
  threshold: z.number().int().min(0).max(100),
  pitch: z.number().int().min(-32).max(32),
  pan: z.number().int().min(-64).max(64),
})

export const pieceSettingsMapSchema = z.object({
  kick: pieceSettingsSchema,
  snare: pieceSettingsSchema,
  hihat: pieceSettingsSchema,
  crash: pieceSettingsSchema,
  ride: pieceSettingsSchema,
  tom: pieceSettingsSchema,
})

export const DEFAULT_SAMPLE_BY_PIECE: Record<PieceId, string> = {
  kick: 'kick-acoustic',
  snare: 'snare-crack',
  hihat: 'hihat-closed',
  crash: 'crash',
  ride: 'ride',
  tom: 'tom',
}

export const DEFAULT_PIECE_VALUES = { volume: 75, threshold: 94, pitch: 0, pan: 0 }

export function defaultPieces(): PieceSettingsMap {
  const map = {} as PieceSettingsMap
  for (const piece of PIECE_IDS) {
    map[piece] = { ...DEFAULT_PIECE_VALUES, sampleId: DEFAULT_SAMPLE_BY_PIECE[piece] }
  }
  return map
}

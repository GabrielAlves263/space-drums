import { z } from 'zod'
import { PIECE_IDS, pieceSchema, type PieceId } from './pieces'

export const MAPPING_SOURCES = ['selected', 'yaw', 'camera'] as const

export interface YawSector {
  piece: PieceId
  start: number
  end: number
}

export interface CameraZoneConfig {
  dxSide: number
  dyHigh: number
  stickOffsetY: number
}

export interface MappingSettings {
  source: (typeof MAPPING_SOURCES)[number]
  sectors: YawSector[]
  pedalPiece: PieceId
  lastCalibrationAt: number | null
  cameraZones: CameraZoneConfig
}

export const CAMERA_ZONE_LIMITS = {
  dxSide: { min: 0.2, max: 1.0 },
  dyHigh: { min: -1.5, max: 0.0 },
  stickOffsetY: { min: 0, max: 1.0 },
} as const

export const DEFAULT_YAW_SECTORS: YawSector[] = [
  { piece: 'crash', start: -180, end: -60 },
  { piece: 'hihat', start: -60, end: -20 },
  { piece: 'snare', start: -20, end: 20 },
  { piece: 'tom', start: 20, end: 80 },
  { piece: 'ride', start: 80, end: 180 },
]

export function defaultMapping(): MappingSettings {
  return {
    source: 'selected',
    sectors: DEFAULT_YAW_SECTORS.map((sector) => ({ ...sector })),
    pedalPiece: 'kick',
    lastCalibrationAt: null,
    cameraZones: { dxSide: 0.6, dyHigh: -0.6, stickOffsetY: 0 },
  }
}

const ranged = (field: keyof typeof CAMERA_ZONE_LIMITS) =>
  z.number().finite().min(CAMERA_ZONE_LIMITS[field].min).max(CAMERA_ZONE_LIMITS[field].max)

export const mappingSchema = z
  .object({
    source: z.enum(MAPPING_SOURCES),
    sectors: z
      .array(
        z.object({
          piece: pieceSchema,
          start: z.number().finite().min(-180).max(180),
          end: z.number().finite().min(-180).max(180),
        }),
      )
      .min(1)
      .max(PIECE_IDS.length * 2),
    pedalPiece: pieceSchema,
    lastCalibrationAt: z.number().finite().positive().nullable(),
    cameraZones: z.object({
      dxSide: ranged('dxSide'),
      dyHigh: ranged('dyHigh'),
      stickOffsetY: ranged('stickOffsetY'),
    }),
  })
  .superRefine((mapping, ctx) => {
    for (const [index, sector] of mapping.sectors.entries()) {
      if (sector.start >= sector.end) {
        ctx.addIssue({
          code: 'custom',
          path: ['sectors', index],
          message: 'start deve ser menor que end',
        })
      }
    }
    const sorted = mapping.sectors
      .map((sector, index) => ({ ...sector, index }))
      .sort((a, b) => a.start - b.start)
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!
      const cur = sorted[i]!
      if (cur.start < prev.end) {
        ctx.addIssue({
          code: 'custom',
          path: ['sectors', cur.index],
          message: 'Setores não podem se sobrepor',
        })
      }
    }
  })

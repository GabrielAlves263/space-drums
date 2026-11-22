import { isPieceId } from '@/settings/pieces'
import { defaultCameraZones, sanitizeCameraZones, type CameraZoneConfig } from './cameraZones'
import {
  DEFAULT_PEDAL_PIECE,
  DEFAULT_YAW_SECTORS,
  type MappingSettings,
  type MappingSource,
  type YawSector,
} from './yawZones'

// v2: o ride entrou nos setores de yaw; salvos da v1 ficariam sem a peça.
const STORAGE_KEY = 'spacedrums:mapping:v2'

const SOURCES: MappingSource[] = ['selected', 'yaw', 'camera']

export function createDefaultMappingSettings(): MappingSettings {
  return {
    source: 'selected',
    sectors: DEFAULT_YAW_SECTORS.map((sector) => ({ ...sector })),
    pedalPiece: DEFAULT_PEDAL_PIECE,
    lastCalibrationAt: null,
    cameraZones: defaultCameraZones(),
  }
}

function parseSector(value: unknown): YawSector | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Partial<YawSector>

  if (typeof candidate.piece !== 'string' || !isPieceId(candidate.piece)) return null
  if (typeof candidate.start !== 'number' || !Number.isFinite(candidate.start)) return null
  if (typeof candidate.end !== 'number' || !Number.isFinite(candidate.end)) return null
  if (candidate.start < -180 || candidate.end > 180 || candidate.start >= candidate.end) {
    return null
  }

  return { piece: candidate.piece, start: candidate.start, end: candidate.end }
}

function parseSectors(value: unknown): YawSector[] | null {
  if (!Array.isArray(value)) return null
  const sectors = value.map(parseSector)
  if (sectors.some((sector) => sector === null)) return null
  if (sectors.length === 0) return null
  return sectors as YawSector[]
}

export function loadMappingSettings(): MappingSettings {
  const defaults = createDefaultMappingSettings()

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults

    const parsed = JSON.parse(raw) as Partial<MappingSettings>

    const source = SOURCES.includes(parsed.source as MappingSource)
      ? (parsed.source as MappingSource)
      : defaults.source

    return {
      source,
      sectors: parseSectors(parsed.sectors) ?? defaults.sectors,
      pedalPiece:
        typeof parsed.pedalPiece === 'string' && isPieceId(parsed.pedalPiece)
          ? parsed.pedalPiece
          : defaults.pedalPiece,
      lastCalibrationAt:
        typeof parsed.lastCalibrationAt === 'number' &&
        Number.isFinite(parsed.lastCalibrationAt) &&
        parsed.lastCalibrationAt > 0
          ? parsed.lastCalibrationAt
          : null,
      // Salvos de antes dos sliders não têm o campo: caem no padrão.
      cameraZones: sanitizeCameraZones(parsed.cameraZones),
    }
  } catch {
    // Storage bloqueado ou JSON inválido: segue com os padrões.
    return defaults
  }
}

export function saveMappingSettings(settings: MappingSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* modo privado / storage cheio */
  }
}

/**
 * Grava só as zonas da câmera, preservando o resto do que está salvo. Usado
 * pela /camera-demo, que não tem MappingProvider.
 */
export function persistCameraZones(cameraZones: CameraZoneConfig): void {
  saveMappingSettings({ ...loadMappingSettings(), cameraZones: sanitizeCameraZones(cameraZones) })
}

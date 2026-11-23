import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CAMERA_ZONE_LIMITS,
  DEFAULT_CAMERA_ZONES,
  defaultCameraZones,
  patchCameraZones,
  sanitizeCameraZones,
} from '../cameraZones'
import {
  createDefaultMappingSettings,
  loadMappingSettings,
  persistCameraZones,
  saveMappingSettings,
} from '../mappingConfig'

function stubStorage(initial: Record<string, string> = {}) {
  const store = { ...initial }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value
    },
  })
  return store
}

const KEY = 'spacedrums:mapping:v2'

describe('sanitizeCameraZones / patchCameraZones', () => {
  it('mantém valores dentro das faixas', () => {
    const value = { dxSide: 0.7, dyHigh: -0.8, stickOffsetY: 0.3 }
    expect(sanitizeCameraZones(value)).toEqual(value)
  })

  it('limita (clamp) valores fora da faixa', () => {
    const { dxSide, dyHigh, stickOffsetY } = CAMERA_ZONE_LIMITS
    expect(sanitizeCameraZones({ dxSide: 9, dyHigh: -9, stickOffsetY: 9 })).toEqual({
      dxSide: dxSide.max,
      dyHigh: dyHigh.min,
      stickOffsetY: stickOffsetY.max,
    })
    expect(sanitizeCameraZones({ dxSide: -1, dyHigh: 5, stickOffsetY: -3 })).toEqual({
      dxSide: dxSide.min,
      dyHigh: dyHigh.max,
      stickOffsetY: stickOffsetY.min,
    })
  })

  it('campos inválidos ou ausentes caem no padrão', () => {
    expect(sanitizeCameraZones(undefined)).toEqual(DEFAULT_CAMERA_ZONES)
    expect(sanitizeCameraZones(null)).toEqual(DEFAULT_CAMERA_ZONES)
    expect(sanitizeCameraZones('x')).toEqual(DEFAULT_CAMERA_ZONES)
    expect(
      sanitizeCameraZones({ dxSide: 'abc', dyHigh: NaN, stickOffsetY: Infinity }),
    ).toEqual(DEFAULT_CAMERA_ZONES)
    expect(sanitizeCameraZones({ dxSide: 0.8 })).toEqual({ ...DEFAULT_CAMERA_ZONES, dxSide: 0.8 })
  })

  it('patch altera só o que foi pedido e mantém tudo válido', () => {
    const current = { dxSide: 0.7, dyHigh: -0.8, stickOffsetY: 0.3 }
    expect(patchCameraZones(current, { stickOffsetY: 0.5 })).toEqual({
      ...current,
      stickOffsetY: 0.5,
    })
    // patch inválido mantém o valor atual (não volta ao padrão)
    expect(patchCameraZones(current, { dxSide: Number.NaN })).toEqual(current)
    // patch fora da faixa é limitado
    expect(patchCameraZones(current, { dxSide: 5 }).dxSide).toBe(CAMERA_ZONE_LIMITS.dxSide.max)
  })

  it('defaultCameraZones devolve uma cópia dos valores do código ("restaurar padrão")', () => {
    const a = defaultCameraZones()
    expect(a).toEqual(DEFAULT_CAMERA_ZONES)
    a.dxSide = 0.99
    expect(DEFAULT_CAMERA_ZONES.dxSide).not.toBe(0.99)
    expect(defaultCameraZones()).toEqual(DEFAULT_CAMERA_ZONES)
  })

  it('os padrões estão dentro das próprias faixas', () => {
    expect(sanitizeCameraZones(DEFAULT_CAMERA_ZONES)).toEqual(DEFAULT_CAMERA_ZONES)
  })
})

describe('persistência das zonas da câmera', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sem nada salvo, usa o padrão', () => {
    stubStorage()
    expect(loadMappingSettings().cameraZones).toEqual(DEFAULT_CAMERA_ZONES)
    expect(createDefaultMappingSettings().cameraZones).toEqual(DEFAULT_CAMERA_ZONES)
  })

  it('salvo de antes dos sliders (sem cameraZones) cai no padrão e mantém o resto', () => {
    stubStorage({ [KEY]: JSON.stringify({ source: 'camera' }) })
    const loaded = loadMappingSettings()
    expect(loaded.source).toBe('camera')
    expect(loaded.cameraZones).toEqual(DEFAULT_CAMERA_ZONES)
  })

  it('valores inválidos ou fora da faixa no localStorage são limitados', () => {
    stubStorage({
      [KEY]: JSON.stringify({
        cameraZones: { dxSide: 50, dyHigh: 'x', stickOffsetY: -2 },
      }),
    })
    expect(loadMappingSettings().cameraZones).toEqual({
      dxSide: CAMERA_ZONE_LIMITS.dxSide.max,
      dyHigh: DEFAULT_CAMERA_ZONES.dyHigh,
      stickOffsetY: CAMERA_ZONE_LIMITS.stickOffsetY.min,
    })
  })

  it('cameraZones que não é objeto volta ao padrão', () => {
    stubStorage({ [KEY]: JSON.stringify({ cameraZones: 42 }) })
    expect(loadMappingSettings().cameraZones).toEqual(DEFAULT_CAMERA_ZONES)
  })

  it('salvar e recarregar preserva os valores (ida e volta)', () => {
    stubStorage()
    const zones = { dxSide: 0.72, dyHigh: -0.45, stickOffsetY: 0.18 }
    saveMappingSettings({ ...createDefaultMappingSettings(), cameraZones: zones })
    expect(loadMappingSettings().cameraZones).toEqual(zones)
  })

  it('persistCameraZones grava só as zonas e preserva o resto das settings', () => {
    stubStorage()
    saveMappingSettings({ ...createDefaultMappingSettings(), source: 'camera', pedalPiece: 'snare' })
    persistCameraZones({ dxSide: 0.5, dyHigh: -0.7, stickOffsetY: 0.1 })
    const loaded = loadMappingSettings()
    expect(loaded.source).toBe('camera')
    expect(loaded.pedalPiece).toBe('snare')
    expect(loaded.cameraZones).toEqual({ dxSide: 0.5, dyHigh: -0.7, stickOffsetY: 0.1 })
  })
})

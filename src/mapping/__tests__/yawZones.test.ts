import { afterEach, describe, expect, it, vi } from 'vitest'
import { PIECES } from '@/settings/pieces'
import { createDefaultMappingSettings, loadMappingSettings } from '../mappingConfig'
import { DEFAULT_YAW_SECTORS, classifyYaw, sectorFor } from '../yawZones'

describe('setores de yaw padrão', () => {
  it('cobrem [-180, 180) sem buracos nem sobreposição', () => {
    const sorted = [...DEFAULT_YAW_SECTORS].sort((a, b) => a.start - b.start)
    expect(sorted[0]?.start).toBe(-180)
    expect(sorted[sorted.length - 1]?.end).toBe(180)
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]?.start).toBe(sorted[i - 1]?.end)
    }
  })

  it('o fim do lado direito é ride e o tom fica antes dele', () => {
    expect(classifyYaw(100)?.piece).toBe('ride')
    expect(classifyYaw(179)?.piece).toBe('ride')
    expect(classifyYaw(50)?.piece).toBe('tom')
    expect(classifyYaw(0)?.piece).toBe('snare')
    expect(classifyYaw(-100)?.piece).toBe('crash')
    expect(sectorFor('ride')).toEqual({ piece: 'ride', start: 80, end: 180 })
  })

  it('só há setor para peças que existem no kit (exceto o bumbo, que vem do pedal)', () => {
    const ids = new Set(PIECES.map((piece) => piece.id))
    for (const sector of DEFAULT_YAW_SECTORS) expect(ids.has(sector.piece)).toBe(true)
  })
})

describe('persistência do mapeamento', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubStorage(entries: Record<string, string>) {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => entries[key] ?? null,
      setItem: () => {},
    })
  }

  it('ignora setores salvos pela versão antiga (sem ride)', () => {
    const oldSectors = [
      { piece: 'crash', start: -180, end: -60 },
      { piece: 'tom', start: 20, end: 180 },
    ]
    stubStorage({
      'spacedrums:mapping:v1': JSON.stringify({ source: 'yaw', sectors: oldSectors }),
    })
    const loaded = loadMappingSettings()
    expect(loaded.sectors).toEqual(createDefaultMappingSettings().sectors)
    expect(loaded.sectors.some((sector) => sector.piece === 'ride')).toBe(true)
  })

  it('lê normalmente o que foi salvo na versão atual', () => {
    stubStorage({
      'spacedrums:mapping:v2': JSON.stringify({
        source: 'camera',
        sectors: [{ piece: 'snare', start: -180, end: 180 }],
      }),
    })
    const loaded = loadMappingSettings()
    expect(loaded.source).toBe('camera')
    expect(loaded.sectors).toEqual([{ piece: 'snare', start: -180, end: 180 }])
  })
})

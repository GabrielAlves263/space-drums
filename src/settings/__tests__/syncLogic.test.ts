import { describe, expect, it } from 'vitest'
import { createDefaultMappingSettings } from '@/mapping/mappingConfig'
import { createDefaultSettings } from '../sampleSettings'
import {
  decideSync,
  EMPTY_SYNC_STATE,
  serializeSnapshot,
  serverKitId,
  type SyncSnapshot,
} from '../syncLogic'

const snapshot = (): SyncSnapshot => ({
  pieces: createDefaultSettings(),
  mapping: createDefaultMappingSettings(),
  selectedKitId: null,
})

describe('decideSync (passos 2–4 do 9.3)', () => {
  it('conta nova (updatedAt null): envia o local', () => {
    expect(decideSync(null, EMPTY_SYNC_STATE)).toBe('push-local')
    expect(decideSync(null, { serverUpdatedAt: 'x', dirty: false, syncedJson: null })).toBe('push-local')
  })

  it('local sujo sobre a mesma versão do servidor: envia o local', () => {
    const local = { serverUpdatedAt: '2026-01-01', dirty: true, syncedJson: null }
    expect(decideSync('2026-01-01', local)).toBe('push-local')
  })

  it('local sujo, mas o servidor andou (outro dispositivo): servidor vence', () => {
    const local = { serverUpdatedAt: '2026-01-01', dirty: true, syncedJson: null }
    expect(decideSync('2026-02-02', local)).toBe('apply-server')
  })

  it('local limpo: servidor vence', () => {
    const local = { serverUpdatedAt: '2026-01-01', dirty: false, syncedJson: null }
    expect(decideSync('2026-01-01', local)).toBe('apply-server')
    expect(decideSync('2026-02-02', local)).toBe('apply-server')
  })

  it('navegador novo (sem versão local) com conta existente: servidor vence', () => {
    expect(decideSync('2026-01-01', EMPTY_SYNC_STATE)).toBe('apply-server')
  })
})

describe('serializeSnapshot', () => {
  it('é estável e independe da ordem das chaves', () => {
    const a = snapshot()
    const b = snapshot()
    b.pieces = Object.fromEntries(Object.entries(b.pieces).reverse()) as typeof b.pieces
    expect(serializeSnapshot(a)).toBe(serializeSnapshot(b))
  })

  it('muda com qualquer ajuste', () => {
    const base = serializeSnapshot(snapshot())
    const volume = snapshot()
    volume.pieces.kick = { ...volume.pieces.kick, volume: 10 }
    expect(serializeSnapshot(volume)).not.toBe(base)

    const source = snapshot()
    source.mapping = { ...source.mapping, source: 'yaw' }
    expect(serializeSnapshot(source)).not.toBe(base)

    const kit = snapshot()
    kit.selectedKitId = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
    expect(serializeSnapshot(kit)).not.toBe(base)
  })
})

describe('serverKitId', () => {
  it('só uuid vai ao servidor (ids locais e system-* viram null)', () => {
    expect(serverKitId('3f2504e0-4f89-41d3-9a0c-0305e82c3301')).toBe('3f2504e0-4f89-41d3-9a0c-0305e82c3301')
    expect(serverKitId('system-rock')).toBeNull()
    expect(serverKitId('user-3f2504e0-4f89-41d3-9a0c-0305e82c3301')).toBeNull()
    expect(serverKitId(null)).toBeNull()
  })
})

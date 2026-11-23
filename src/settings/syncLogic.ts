import type { MappingSettings } from '@/mapping/yawZones'
import { PIECES } from './pieces'
import type { PieceSettingsMap } from './sampleSettings'

/**
 * Lógica pura da sincronização (docs/backend-requirements.md, 9.3), separada
 * do React para ser testável.
 */

export interface SyncSnapshot {
  pieces: PieceSettingsMap
  mapping: MappingSettings
  /** Só ids de kit do servidor (uuid); o resto vira null. */
  selectedKitId: string | null
}

export interface SyncState {
  /** `updatedAt` do servidor na última vez em que local e servidor concordaram. */
  serverUpdatedAt: string | null
  /** Há edição local ainda não confirmada pelo servidor. */
  dirty: boolean
  /** Serialização do último estado confirmado (para detectar edições). */
  syncedJson: string | null
}

export const EMPTY_SYNC_STATE: SyncState = { serverUpdatedAt: null, dirty: false, syncedJson: null }

export type SyncDecision = 'push-local' | 'apply-server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function serverKitId(id: string | null): string | null {
  return id && UUID.test(id) ? id : null
}

/** JSON com ordem de chaves fixa: dois estados iguais sempre geram a mesma string. */
export function serializeSnapshot(snapshot: SyncSnapshot): string {
  const pieces = PIECES.map(({ id }) => {
    const p = snapshot.pieces[id]
    return [id, p.sampleId, p.volume, p.threshold, p.pitch, p.pan]
  })
  const m = snapshot.mapping
  return JSON.stringify([
    snapshot.selectedKitId,
    pieces,
    [
      m.source,
      m.sectors.map((s) => [s.piece, s.start, s.end]),
      m.pedalPiece,
      m.lastCalibrationAt,
      [m.cameraZones.dxSide, m.cameraZones.dyHigh, m.cameraZones.stickOffsetY],
    ],
  ])
}

/**
 * Passos 2–4 do 9.3, ao entrar:
 * 2. Conta nova (servidor sem registro): envia o que há no navegador.
 * 3. Edição local pendente sobre a mesma versão do servidor: envia.
 * 4. Caso contrário o servidor vence.
 */
export function decideSync(serverUpdatedAt: string | null, local: SyncState): SyncDecision {
  if (serverUpdatedAt === null) return 'push-local'
  if (local.dirty && local.serverUpdatedAt === serverUpdatedAt) return 'push-local'
  return 'apply-server'
}

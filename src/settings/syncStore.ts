import type { SettingsDto } from '@/api/types'
import {
  EMPTY_SYNC_STATE,
  serializeSnapshot,
  serverKitId,
  type SyncState,
} from './syncLogic'

const STORAGE_KEY = 'spacedrums:sync:v1'

export type SyncStatus = 'idle' | 'syncing' | 'pending' | 'error'

function load(): SyncState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return EMPTY_SYNC_STATE
    const parsed = JSON.parse(raw) as Partial<SyncState>
    return {
      serverUpdatedAt: typeof parsed.serverUpdatedAt === 'string' ? parsed.serverUpdatedAt : null,
      dirty: parsed.dirty === true,
      syncedJson: typeof parsed.syncedJson === 'string' ? parsed.syncedJson : null,
    }
  } catch {
    return EMPTY_SYNC_STATE
  }
}

let state: SyncState = load()
let status: SyncStatus = 'idle'
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* modo privado */
  }
}

export const syncStore = {
  getState: (): SyncState => state,
  getStatus: (): SyncStatus => status,

  patch(next: Partial<SyncState>): void {
    state = { ...state, ...next }
    persist()
  },

  setStatus(next: SyncStatus): void {
    if (status === next) return
    status = next
    emit()
  },

  /** O servidor passou a ter exatamente estes dados: nada pendente. */
  acknowledge(dto: Pick<SettingsDto, 'pieces' | 'mapping' | 'selectedKitId' | 'updatedAt'>): void {
    state = {
      serverUpdatedAt: dto.updatedAt,
      dirty: false,
      syncedJson: serializeSnapshot({
        pieces: dto.pieces,
        mapping: dto.mapping,
        selectedKitId: serverKitId(dto.selectedKitId),
      }),
    }
    persist()
  },

  /** Troca de usuário: esquece a versão do servidor do anterior. */
  reset(): void {
    state = EMPTY_SYNC_STATE
    status = 'idle'
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* modo privado */
    }
    emit()
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

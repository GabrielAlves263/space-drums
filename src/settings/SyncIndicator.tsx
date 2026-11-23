import { useSyncExternalStore } from 'react'
import { useAuth } from '@/components/auth/useAuth'
import { syncStore } from './syncStore'

const LABELS = {
  syncing: 'Sincronizando…',
  pending: 'Não sincronizado',
  error: 'Erro ao sincronizar',
} as const

/** Indicador discreto: só aparece quando há algo a dizer. */
export function SyncIndicator() {
  const { status } = useAuth()
  const sync = useSyncExternalStore(syncStore.subscribe, syncStore.getStatus)

  if (status === 'offline') {
    return <span className="text-[11px] text-neutral-500">Offline</span>
  }
  if (status !== 'authenticated' || sync === 'idle') return null
  return (
    <span
      className={`text-[11px] ${sync === 'error' ? 'text-red-400' : 'text-neutral-500'}`}
      role="status"
    >
      {LABELS[sync]}
    </span>
  )
}

import { useEffect, useRef } from 'react'
import { api, ApiError } from '@/api/client'
import type { SettingsDto, SettingsPayload } from '@/api/types'
import { refreshSampleCatalog } from '@/audio/sampleCatalog'
import { useAuth } from '@/components/auth/useAuth'
import { useKits } from '@/kits/useKits'
import { useMapping } from '@/mapping/useMapping'
import { useSampleSettings } from './useSampleSettings'
import { decideSync, serializeSnapshot, serverKitId, type SyncSnapshot } from './syncLogic'
import { syncStore } from './syncStore'

const DEBOUNCE_MS = 800

/**
 * Sincroniza ajustes por peça e mapeamento com `/me/settings`
 * (docs/backend-requirements.md, 9.3). Offline-first: os providers seguem
 * gravando no localStorage; aqui só se envia/recebe. Não renderiza nada.
 */
export function SettingsSync() {
  const { status, user } = useAuth()
  const { settings, replaceAll } = useSampleSettings()
  const mapping = useMapping()
  const { selectedKitId, restoreSelection } = useKits()

  const snapshot: SyncSnapshot = {
    pieces: settings,
    mapping: mapping.snapshot,
    selectedKitId: serverKitId(selectedKitId),
  }
  const snapshotRef = useRef(snapshot)

  // Funções estáveis para os efeitos (os providers recriam os callbacks).
  const apply = useRef({ replaceAll, replaceMapping: mapping.replaceSettings, restoreSelection })
  useEffect(() => {
    snapshotRef.current = snapshot
    apply.current = { replaceAll, replaceMapping: mapping.replaceSettings, restoreSelection }
  })

  const initialized = useRef(false)
  const inFlight = useRef(false)
  const timer = useRef<number | null>(null)

  const push = useRef<() => Promise<void>>(async () => undefined)
  const doPush = async () => {
    if (inFlight.current) return
    const sent = snapshotRef.current
    const json = serializeSnapshot(sent)
    if (json === syncStore.getState().syncedJson) {
      syncStore.patch({ dirty: false })
      syncStore.setStatus('idle')
      return
    }

    inFlight.current = true
    syncStore.setStatus('syncing')
    try {
      const body: SettingsPayload = {
        selectedKitId: sent.selectedKitId,
        pieces: sent.pieces,
        mapping: sent.mapping,
      }
      const saved = await api<SettingsDto>('/me/settings', {
        method: 'PUT',
        body: JSON.stringify(body),
      })
      // Se o usuário mexeu durante o envio, continua pendente (o efeito reenvia).
      const stillCurrent = serializeSnapshot(snapshotRef.current) === json
      syncStore.patch({
        serverUpdatedAt: saved.updatedAt,
        syncedJson: json,
        dirty: !stillCurrent,
      })
      syncStore.setStatus('idle')
    } catch (error) {
      // Rede: tenta de novo ao voltar a conexão. Recusa do servidor (422/404): não adianta repetir.
      syncStore.setStatus(error instanceof ApiError && error.status !== 0 ? 'error' : 'pending')
    } finally {
      inFlight.current = false
    }
  }

  // Ao entrar: decide entre enviar o local e aplicar o servidor.
  const init = useRef<() => Promise<void>>(async () => undefined)
  const doInit = async () => {
    try {
      // Antes de aplicar ajustes: o catálogo precisa conhecer os samples do usuário.
      await refreshSampleCatalog()
      const server = await api<SettingsDto>('/me/settings')
      const decision = decideSync(server.updatedAt, syncStore.getState())

      if (decision === 'apply-server') {
        syncStore.acknowledge(server)
        apply.current.replaceAll(server.pieces)
        apply.current.replaceMapping(server.mapping)
        apply.current.restoreSelection(server.selectedKitId)
        syncStore.setStatus('idle')
        initialized.current = true
        return
      }

      // Envia o local sobre a versão atual do servidor.
      syncStore.patch({ serverUpdatedAt: server.updatedAt, dirty: true })
      initialized.current = true
      await push.current()
    } catch (error) {
      syncStore.setStatus(error instanceof ApiError && error.status !== 0 ? 'error' : 'pending')
    }
  }

  useEffect(() => {
    push.current = doPush
    init.current = doInit
  })

  const tracking = status === 'authenticated' || status === 'offline'
  const authenticated = status === 'authenticated'
  const userId = user?.id ?? null

  useEffect(() => {
    initialized.current = false
    if (!authenticated) return
    void init.current()
  }, [authenticated, userId])

  // Edição local: marca pendente na hora e agenda o envio.
  const json = serializeSnapshot(snapshot)
  useEffect(() => {
    if (!tracking) return
    // Antes do primeiro init, o estado local ainda não foi reconciliado com o servidor.
    if (authenticated && !initialized.current) return

    if (json === syncStore.getState().syncedJson) {
      if (syncStore.getState().dirty) syncStore.patch({ dirty: false })
      return
    }
    if (!syncStore.getState().dirty) syncStore.patch({ dirty: true })
    if (!authenticated) {
      syncStore.setStatus('pending')
      return
    }

    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void push.current(), DEBOUNCE_MS)
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [json, tracking, authenticated])

  // Conexão de volta: retoma o que ficou pendente.
  useEffect(() => {
    const onOnline = () => {
      if (!authenticated) return
      if (!initialized.current) void init.current()
      else if (syncStore.getState().dirty) void push.current()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [authenticated])

  return null
}

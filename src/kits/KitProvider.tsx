import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '@/api/client'
import type { SettingsDto } from '@/api/types'
import { useAuth } from '@/components/auth/useAuth'
import { useSampleSettings } from '@/settings/useSampleSettings'
import { syncStore } from '@/settings/syncStore'
import { KitContext, type KitContextValue } from './kitContext'
import { getKitRepository, localKitRepository } from './kitRepository'
import { clonePieces, SYSTEM_KITS, type KitDef } from './kits'

const SELECTED_KEY = 'spacedrums:kit:v1'

function loadSelectedId(): string | null {
  try {
    return localStorage.getItem(SELECTED_KEY)
  } catch {
    return null
  }
}

function saveSelectedId(id: string | null): void {
  try {
    if (id) localStorage.setItem(SELECTED_KEY, id)
    else localStorage.removeItem(SELECTED_KEY)
  } catch {
    /* modo privado */
  }
}

/**
 * O kit é um ponto de partida: selecioná-lo copia os ajustes para a cópia de
 * trabalho (SampleSettingsProvider). Mexer num slider depois não altera o kit;
 * só "salvar" grava. Mesmo modelo do backend (docs, seção 6).
 */
export function KitProvider({ children }: { children: ReactNode }) {
  const { settings, replaceAll } = useSampleSettings()
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const [kits, setKits] = useState<KitDef[]>(authenticated ? [] : SYSTEM_KITS)
  const [selectedId, setSelectedId] = useState<string | null>(loadSelectedId)
  // Kits do servidor valem enquanto a lista veio dele; se falhar, volta ao local.
  const [remote, setRemote] = useState(false)
  const repository = getKitRepository(authenticated && remote)

  useEffect(() => {
    let alive = true
    getKitRepository(authenticated)
      .list()
      .then((list) => {
        if (!alive) return
        setKits(list)
        setRemote(authenticated)
      })
      .catch(() => {
        if (!alive) return
        // Servidor inalcançável: trabalha com os kits locais.
        setRemote(false)
        void localKitRepository.list().then((list) => alive && setKits(list))
      })
    return () => {
      alive = false
    }
  }, [authenticated])

  const choose = useCallback((id: string | null) => {
    setSelectedId(id)
    saveSelectedId(id)
  }, [])

  // Id salvo que não existe mais (kit excluído): cai em "nenhum selecionado".
  // Ids antigos `system-rock` valem como o kit do sistema de mesmo nome (no servidor
  // os kits têm uuid).
  const selectedKit =
    kits.find((kit) => kit.id === selectedId) ??
    (selectedId?.startsWith('system-')
      ? kits.find((kit) => kit.isSystem && kit.name.toLowerCase() === selectedId.slice(7))
      : undefined) ??
    null

  const select = useCallback(
    (id: string) => {
      const kit = kits.find((item) => item.id === id)
      if (!kit) return
      replaceAll(clonePieces(kit.pieces))
      choose(kit.id)

      if (!repository.isRemote) return
      // Servidor copia os ajustes do kit para a cópia de trabalho dele; a resposta
      // confirma a versão. Se falhar, o sync normal reenvia como edição.
      api<SettingsDto>('/me/settings/select-kit', {
        method: 'POST',
        body: JSON.stringify({ kitId: kit.id }),
      })
        .then((dto) => syncStore.acknowledge(dto))
        .catch(() => undefined)
    },
    [kits, replaceAll, choose, repository],
  )

  const upsert = useCallback((kit: KitDef) => {
    setKits((prev) => {
      const exists = prev.some((item) => item.id === kit.id)
      const next = exists ? prev.map((item) => (item.id === kit.id ? kit : item)) : [...prev, kit]
      const system = next.filter((item) => item.isSystem)
      const user = next
        .filter((item) => !item.isSystem)
        .sort((a, b) => a.name.localeCompare(b.name))
      return [...system, ...user]
    })
  }, [])

  const requireUserKit = useCallback((): KitDef => {
    if (!selectedKit || selectedKit.isSystem) throw new Error('Selecione um kit seu primeiro')
    return selectedKit
  }, [selectedKit])

  const saveAsNew = useCallback(
    async (name: string) => {
      const kit = await repository.create(name, settings)
      upsert(kit)
      choose(kit.id)
    },
    [settings, upsert, choose, repository],
  )

  const saveToCurrent = useCallback(async () => {
    const kit = requireUserKit()
    upsert(await repository.update(kit.id, { pieces: settings }))
  }, [requireUserKit, settings, upsert, repository])

  const rename = useCallback(
    async (name: string) => {
      const kit = requireUserKit()
      upsert(await repository.update(kit.id, { name }))
    },
    [requireUserKit, upsert, repository],
  )

  const removeCurrent = useCallback(async () => {
    const kit = requireUserKit()
    await repository.remove(kit.id)
    setKits((prev) => prev.filter((item) => item.id !== kit.id))
    choose(null)
  }, [requireUserKit, choose, repository])

  const value = useMemo<KitContextValue>(
    () => ({
      kits,
      selectedKit,
      selectedKitId: selectedId,
      select,
      restoreSelection: choose,
      saveAsNew,
      saveToCurrent,
      rename,
      removeCurrent,
    }),
    [kits, selectedKit, selectedId, select, choose, saveAsNew, saveToCurrent, rename, removeCurrent],
  )

  return <KitContext.Provider value={value}>{children}</KitContext.Provider>
}

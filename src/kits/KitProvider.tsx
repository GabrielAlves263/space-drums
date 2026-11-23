import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useSampleSettings } from '@/settings/useSampleSettings'
import { KitContext, type KitContextValue } from './kitContext'
import { kitRepository } from './kitRepository'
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
  const [kits, setKits] = useState<KitDef[]>(SYSTEM_KITS)
  const [selectedId, setSelectedId] = useState<string | null>(loadSelectedId)

  useEffect(() => {
    let alive = true
    kitRepository
      .list()
      .then((list) => {
        if (alive) setKits(list)
      })
      .catch(() => {
        /* mantém só os do sistema */
      })
    return () => {
      alive = false
    }
  }, [])

  const choose = useCallback((id: string | null) => {
    setSelectedId(id)
    saveSelectedId(id)
  }, [])

  // Id salvo que não existe mais (kit excluído): cai em "nenhum selecionado".
  const selectedKit = kits.find((kit) => kit.id === selectedId) ?? null

  const select = useCallback(
    (id: string) => {
      const kit = kits.find((item) => item.id === id)
      if (!kit) return
      replaceAll(clonePieces(kit.pieces))
      choose(kit.id)
    },
    [kits, replaceAll, choose],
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
      const kit = await kitRepository.create(name, settings)
      upsert(kit)
      choose(kit.id)
    },
    [settings, upsert, choose],
  )

  const saveToCurrent = useCallback(async () => {
    const kit = requireUserKit()
    upsert(await kitRepository.update(kit.id, { pieces: settings }))
  }, [requireUserKit, settings, upsert])

  const rename = useCallback(
    async (name: string) => {
      const kit = requireUserKit()
      upsert(await kitRepository.update(kit.id, { name }))
    },
    [requireUserKit, upsert],
  )

  const removeCurrent = useCallback(async () => {
    const kit = requireUserKit()
    await kitRepository.remove(kit.id)
    setKits((prev) => prev.filter((item) => item.id !== kit.id))
    choose(null)
  }, [requireUserKit, choose])

  const value = useMemo<KitContextValue>(
    () => ({ kits, selectedKit, select, saveAsNew, saveToCurrent, rename, removeCurrent }),
    [kits, selectedKit, select, saveAsNew, saveToCurrent, rename, removeCurrent],
  )

  return <KitContext.Provider value={value}>{children}</KitContext.Provider>
}

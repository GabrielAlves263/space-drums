import { createContext } from 'react'
import type { KitDef } from './kits'

export interface KitContextValue {
  kits: KitDef[]
  selectedKit: KitDef | null
  /** Aplica os 6 ajustes do kit à cópia de trabalho e o marca como selecionado. */
  select: (id: string) => void
  /** Cria um kit do usuário com os ajustes atuais e o seleciona. */
  saveAsNew: (name: string) => Promise<void>
  /** Grava os ajustes atuais no kit selecionado (só kits do usuário). */
  saveToCurrent: () => Promise<void>
  rename: (name: string) => Promise<void>
  /** Exclui o kit selecionado (só do usuário). Mantém os ajustes atuais. */
  removeCurrent: () => Promise<void>
}

export const KitContext = createContext<KitContextValue | null>(null)

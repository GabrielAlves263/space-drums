import { createContext } from 'react'
import type { KitDef } from './kits'

export interface KitContextValue {
  kits: KitDef[]
  selectedKit: KitDef | null
  /** Id bruto da seleção (mesmo que o kit ainda não esteja na lista). */
  selectedKitId: string | null
  /** Aplica os 6 ajustes do kit à cópia de trabalho e o marca como selecionado. */
  select: (id: string) => void
  /** Só marca a seleção, sem aplicar ajustes (o servidor já mandou os dois). */
  restoreSelection: (id: string | null) => void
  /** Cria um kit do usuário com os ajustes atuais e o seleciona. */
  saveAsNew: (name: string) => Promise<void>
  /** Grava os ajustes atuais no kit selecionado (só kits do usuário). */
  saveToCurrent: () => Promise<void>
  rename: (name: string) => Promise<void>
  /** Exclui o kit selecionado (só do usuário). Mantém os ajustes atuais. */
  removeCurrent: () => Promise<void>
}

export const KitContext = createContext<KitContextValue | null>(null)

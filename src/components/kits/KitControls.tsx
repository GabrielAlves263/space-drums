import { Copy, Pencil, Save, Trash2 } from 'lucide-react'
import { useKits } from '@/kits/useKits'
import { MockSelect } from '@/shared/ui/select'

const NONE = ''

const iconButton =
  'flex h-9 w-9 items-center justify-center rounded-lg border border-card-border text-neutral-300 hover:bg-white/5 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-neutral-300'

/**
 * Seletor de kit + ações. Kits do sistema só podem ser selecionados (e
 * copiados com "Salvar como novo"); salvar, renomear e excluir valem só para
 * os do usuário.
 */
export function KitControls({ notify }: { notify: (message: string) => void }) {
  const { kits, selectedKit, select, saveAsNew, saveToCurrent, rename, removeCurrent } = useKits()

  const own = selectedKit !== null && !selectedKit.isSystem

  const run = async (task: () => Promise<void>, done: string) => {
    try {
      await task()
      notify(done)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível concluir')
    }
  }

  const onSaveAsNew = () => {
    const suggestion = selectedKit ? `${selectedKit.name} (cópia)` : 'Meu kit'
    const name = window.prompt('Nome do novo kit', suggestion)
    if (name === null) return
    void run(() => saveAsNew(name), 'Kit criado')
  }

  const onRename = () => {
    const name = window.prompt('Novo nome do kit', selectedKit?.name ?? '')
    if (name === null) return
    void run(() => rename(name), 'Kit renomeado')
  }

  const onRemove = () => {
    if (!selectedKit || !window.confirm(`Excluir o kit "${selectedKit.name}"?`)) return
    void run(removeCurrent, 'Kit excluído')
  }

  const options = [
    ...(selectedKit ? [] : [{ value: NONE, label: 'Personalizado' }]),
    ...kits.map((kit) => ({ value: kit.id, label: kit.name })),
  ]

  return (
    <div className="flex items-center gap-2">
      <MockSelect
        aria-label="Kit"
        className="w-36"
        options={options}
        value={selectedKit?.id ?? NONE}
        onChange={(e) => {
          if (e.target.value !== NONE) select(e.target.value)
        }}
      />
      <button
        type="button"
        className={iconButton}
        title="Salvar ajustes atuais no kit"
        aria-label="Salvar no kit atual"
        disabled={!own}
        onClick={() => void run(saveToCurrent, 'Kit salvo')}
      >
        <Save size={15} />
      </button>
      <button
        type="button"
        className={iconButton}
        title="Salvar ajustes atuais como novo kit"
        aria-label="Salvar como novo kit"
        onClick={onSaveAsNew}
      >
        <Copy size={15} />
      </button>
      <button
        type="button"
        className={iconButton}
        title="Renomear kit"
        aria-label="Renomear kit"
        disabled={!own}
        onClick={onRename}
      >
        <Pencil size={15} />
      </button>
      <button
        type="button"
        className={iconButton}
        title="Excluir kit"
        aria-label="Excluir kit"
        disabled={!own}
        onClick={onRemove}
      >
        <Trash2 size={15} />
      </button>
    </div>
  )
}

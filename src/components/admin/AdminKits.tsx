import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '@/api/client'
import type { KitDto, SampleDto } from '@/api/types'
import { MAX_KIT_NAME } from '@/kits/kitRepository'
import { clonePieces, SYSTEM_KITS } from '@/kits/kits'
import { PIECES, type PieceId } from '@/settings/pieces'
import type { PieceSettings, PieceSettingsMap } from '@/settings/sampleSettings'
import { Card } from '@/shared/ui/card'
import { MockSelect } from '@/shared/ui/select'
import { adminErrorMessage } from './adminErrors'

const FIELDS = [
  { key: 'volume', label: 'Volume', min: 0, max: 100 },
  { key: 'threshold', label: 'Threshold', min: 0, max: 100 },
  { key: 'pitch', label: 'Pitch', min: -32, max: 32 },
  { key: 'pan', label: 'Pan', min: -64, max: 64 },
] as const

interface Draft {
  /** null = kit novo. */
  id: string | null
  name: string
  pieces: PieceSettingsMap
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.round(value)))
}

const iconButton =
  'flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-white/5 hover:text-white cursor-pointer disabled:opacity-40'

export function AdminKits({
  kits,
  samples,
  reload,
}: {
  kits: KitDto[]
  samples: SampleDto[]
  reload: () => Promise<void>
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const system = kits.filter((kit) => kit.isSystem)
  // Kit do sistema só aceita samples do sistema (o servidor também confere).
  const systemSamples = samples.filter((sample) => sample.isSystem)

  const startNew = () =>
    setDraft({ id: null, name: '', pieces: clonePieces(SYSTEM_KITS[0]!.pieces) })
  const startEdit = (kit: KitDto) =>
    setDraft({ id: kit.id, name: kit.name, pieces: clonePieces(kit.pieces) })

  const patchPiece = (piece: PieceId, patch: Partial<PieceSettings>) =>
    setDraft((prev) =>
      prev
        ? { ...prev, pieces: { ...prev.pieces, [piece]: { ...prev.pieces[piece], ...patch } } }
        : prev,
    )

  const save = async () => {
    if (!draft) return
    const name = draft.name.trim()
    if (!name) return setMessage('Dê um nome ao kit')

    setBusy(true)
    try {
      const body = JSON.stringify({ name, pieces: draft.pieces })
      if (draft.id) await api<KitDto>(`/admin/kits/${draft.id}`, { method: 'PUT', body })
      else await api<KitDto>('/admin/kits', { method: 'POST', body })
      setMessage(draft.id ? 'Kit atualizado' : 'Kit criado')
      setDraft(null)
      await reload()
    } catch (error) {
      setMessage(adminErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (kit: KitDto) => {
    const ask = `Excluir o kit do sistema "${kit.name}"? Quem o tem selecionado fica sem kit.`
    if (!window.confirm(ask)) return
    setBusy(true)
    try {
      await api<void>(`/admin/kits/${kit.id}`, { method: 'DELETE' })
      setMessage(`"${kit.name}" excluído`)
      if (draft?.id === kit.id) setDraft(null)
      await reload()
    } catch (error) {
      setMessage(adminErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-[13px] font-extrabold tracking-widest text-white">
            KITS DO SISTEMA
          </h2>
          <p className="mt-1 text-[11px] text-neutral-500">
            Somente leitura para os usuários, que podem selecionar e clonar.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={startNew}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-card-border px-3 text-[12px] text-neutral-300 hover:bg-white/5 hover:text-white cursor-pointer disabled:opacity-40"
        >
          <Plus size={14} />
          Novo kit
        </button>
      </div>

      {message && (
        <p role="status" className="mt-3 text-[12px] text-neutral-300">
          {message}
        </p>
      )}

      <ul className="mt-4 divide-y divide-card-border text-[13px]">
        {system.map((kit) => (
          <li key={kit.id} className="flex items-center justify-between py-2 text-neutral-200">
            <span>{kit.name}</span>
            <span className="flex gap-1">
              <button
                type="button"
                title="Editar"
                aria-label={`Editar ${kit.name}`}
                disabled={busy}
                onClick={() => startEdit(kit)}
                className={iconButton}
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                title="Excluir"
                aria-label={`Excluir ${kit.name}`}
                disabled={busy}
                onClick={() => void remove(kit)}
                className={iconButton}
              >
                <Trash2 size={14} />
              </button>
            </span>
          </li>
        ))}
      </ul>

      {draft && (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-card-border p-4">
          <h3 className="text-[12px] font-bold tracking-wider text-white">
            {draft.id ? 'EDITAR KIT' : 'NOVO KIT'}
          </h3>
          <input
            aria-label="Nome do kit"
            placeholder="Nome do kit"
            value={draft.name}
            maxLength={MAX_KIT_NAME}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="mt-3 h-9 w-full max-w-xs rounded-lg border border-card-border bg-black/40 px-3 text-[13px] text-neutral-200 outline-none focus:border-gold/60"
          />

          <table className="mt-4 w-full text-left text-[12px]">
            <thead className="text-neutral-500">
              <tr>
                <th className="py-1.5 font-medium">Peça</th>
                <th className="font-medium">Sample</th>
                {FIELDS.map((field) => (
                  <th key={field.key} className="font-medium">
                    {field.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PIECES.map((piece) => {
                const config = draft.pieces[piece.id]
                const options = systemSamples
                  .filter((sample) => sample.piece === piece.id)
                  .map((sample) => ({ value: sample.id, label: sample.label }))
                return (
                  <tr key={piece.id} className="border-t border-card-border text-neutral-300">
                    <td className="py-1.5 pr-2">{piece.label}</td>
                    <td className="pr-2">
                      <MockSelect
                        aria-label={`Sample de ${piece.label}`}
                        className="w-52"
                        options={options}
                        value={config.sampleId}
                        onChange={(e) => patchPiece(piece.id, { sampleId: e.target.value })}
                      />
                    </td>
                    {FIELDS.map((field) => (
                      <td key={field.key} className="pr-2">
                        <input
                          type="number"
                          aria-label={`${field.label} de ${piece.label}`}
                          min={field.min}
                          max={field.max}
                          value={config[field.key]}
                          onChange={(e) =>
                            patchPiece(piece.id, {
                              [field.key]: clampInt(Number(e.target.value), field.min, field.max),
                            })
                          }
                          className="h-9 w-20 rounded-lg border border-card-border bg-black/40 px-2 text-[13px] text-neutral-200 outline-none focus:border-gold/60"
                        />
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              className="h-9 rounded-lg bg-accent px-4 text-[12px] font-bold text-black cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Salvando…' : 'Salvar'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraft(null)}
              className="h-9 rounded-lg border border-card-border px-4 text-[12px] text-neutral-300 hover:bg-white/5 cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}

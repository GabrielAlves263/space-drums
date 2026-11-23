import { useRef, useState } from 'react'
import { Trash2, Upload } from 'lucide-react'
import { api } from '@/api/client'
import type { SampleDto } from '@/api/types'
import { MAX_LABEL_LENGTH, MAX_UPLOAD_BYTES, validateUpload } from '@/audio/sampleRepository'
import { PIECES, pieceLabel, type PieceId } from '@/settings/pieces'
import { Card } from '@/shared/ui/card'
import { MockSelect } from '@/shared/ui/select'
import { adminErrorMessage } from './adminErrors'

const PIECE_OPTIONS = PIECES.map((piece) => ({ value: piece.id, label: piece.label }))

export function AdminSamples({
  samples,
  reload,
}: {
  samples: SampleDto[]
  reload: () => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('')
  const [piece, setPiece] = useState<PieceId>('snare')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const system = samples.filter((sample) => sample.isSystem)

  const pick = (next: File | null) => {
    setFile(next)
    setMessage(null)
    if (next && !label) setLabel(next.name.replace(/\.wav$/i, '').slice(0, MAX_LABEL_LENGTH))
  }

  const send = async () => {
    const invalid = validateUpload(file, label)
    if (invalid || !file) return setMessage(invalid)

    const form = new FormData()
    form.set('file', file)
    form.set('label', label.trim())
    form.set('piece', piece)

    setBusy(true)
    try {
      await api<SampleDto>('/admin/samples', { method: 'POST', body: form })
      setFile(null)
      setLabel('')
      if (inputRef.current) inputRef.current.value = ''
      setMessage('Sample do sistema enviado')
      await reload()
    } catch (error) {
      setMessage(adminErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (sample: SampleDto) => {
    if (!window.confirm(`Excluir o sample do sistema "${sample.label}"?`)) return
    setBusy(true)
    try {
      await api<void>(`/admin/samples/${encodeURIComponent(sample.id)}`, { method: 'DELETE' })
      setMessage(`"${sample.label}" excluído`)
      await reload()
    } catch (error) {
      setMessage(adminErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-6">
      <h2 className="text-[13px] font-extrabold tracking-widest text-white">SAMPLES DO SISTEMA</h2>
      <p className="mt-1 text-[11px] text-neutral-500">
        Aparecem para todos os usuários. Só dá para excluir os que nenhum kit nem ajuste usa.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept=".wav,audio/wav"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-card-border px-3 text-[12px] text-neutral-300 hover:bg-white/5 hover:text-white cursor-pointer disabled:opacity-40"
        >
          <Upload size={14} />
          {file ? file.name : `Escolher .wav (até ${MAX_UPLOAD_BYTES / 1024 / 1024} MB)`}
        </button>
        <input
          aria-label="Nome do sample"
          placeholder="Nome"
          value={label}
          maxLength={MAX_LABEL_LENGTH}
          onChange={(e) => setLabel(e.target.value)}
          className="h-9 w-48 rounded-lg border border-card-border bg-black/40 px-3 text-[13px] text-neutral-200 outline-none focus:border-gold/60"
        />
        <MockSelect
          aria-label="Peça"
          className="w-36"
          options={PIECE_OPTIONS}
          value={piece}
          onChange={(e) => setPiece(e.target.value as PieceId)}
        />
        <button
          type="button"
          disabled={busy || !file}
          onClick={() => void send()}
          className="h-9 rounded-lg bg-accent px-3 text-[12px] font-bold text-black cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Aguarde…' : 'Enviar'}
        </button>
      </div>
      {message && (
        <p role="status" className="mt-2 text-[12px] text-neutral-300">
          {message}
        </p>
      )}

      <table className="mt-4 w-full text-left text-[12px]">
        <thead className="text-neutral-500">
          <tr>
            <th className="py-1.5 font-medium">Nome</th>
            <th className="font-medium">Peça</th>
            <th className="font-medium">Duração</th>
            <th className="font-medium">Tamanho</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {system.map((sample) => (
            <tr key={sample.id} className="border-t border-card-border text-neutral-300">
              <td className="py-1.5">{sample.label}</td>
              <td>{pieceLabel(sample.piece)}</td>
              <td>
                {sample.durationMs === null ? '—' : `${(sample.durationMs / 1000).toFixed(1)} s`}
              </td>
              <td>{(sample.sizeBytes / 1024).toFixed(0)} KB</td>
              <td className="text-right">
                <button
                  type="button"
                  title="Excluir"
                  aria-label={`Excluir ${sample.label}`}
                  disabled={busy}
                  onClick={() => void remove(sample)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-white/5 hover:text-white cursor-pointer disabled:opacity-40"
                >
                  <Trash2 size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

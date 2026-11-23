import { useRef, useState } from 'react'
import { Play, RotateCcw, Trash2, Upload } from 'lucide-react'
import { ApiError } from '@/api/client'
import { sampleRepository, validateUpload } from '@/audio/sampleRepository'
import { refreshSampleCatalog } from '@/audio/sampleCatalog'
import { removeRemoteSample, sampleById, upsertRemoteSample } from '@/audio/samples'
import { useAuth } from '@/components/auth/useAuth'
import { useAudio } from '@/audio/useAudio'
import { useSamples } from '@/audio/useSamples'
import { thresholdFromSlider } from '@/hardware/tuning'
import { pieceLabel, type PieceId } from '@/settings/pieces'
import { useSampleSettings } from '@/settings/useSampleSettings'
import { Card } from '@/shared/ui/card'
import { MockSelect } from '@/shared/ui/select'

function Slider({
  label,
  min,
  max,
  step = 1,
  value,
  onChange,
  top,
  bottom,
  display,
}: {
  label: string
  min: number
  max: number
  step?: number
  value: number
  onChange: (v: number) => void
  top: string
  bottom: string
  display: string
}) {
  const fill = ((value - min) / (max - min)) * 100
  return (
    <div className="flex flex-col items-center gap-2">
      <span className="text-[13px] text-neutral-300">{label}</span>
      <div className="flex items-start gap-1.5">
        <input
          type="range"
          aria-label={label}
          className="vslider"
          min={min}
          max={max}
          step={step}
          value={value}
          style={{ ['--fill' as string]: `${fill}%` }}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div className="flex h-[220px] flex-col justify-between py-0.5 text-[10px] text-neutral-400">
          <span>{top}</span>
          <span className="opacity-0">·</span>
          <span>{bottom}</span>
        </div>
      </div>
      <span className="mt-1 text-sm font-bold text-white">{display}</span>
    </div>
  )
}

function panLabel(value: number) {
  if (value === 0) return 'Center'
  return value > 0 ? `R${value}` : `L${Math.abs(value)}`
}

function uploadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'Limite de samples atingido'
    if (error.status === 413) return 'O servidor recusou: arquivo grande demais'
    if (error.status === 415) return 'O servidor recusou: o arquivo não é um WAV válido'
    return error.message
  }
  return 'Não foi possível enviar'
}

function SampleUpload({ piece }: { piece: PieceId }) {
  const { settings, update } = useSampleSettings()
  const { engine } = useAudio()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const { status } = useAuth()
  const available = sampleRepository.available && status === 'authenticated'
  const selected = sampleById(settings[piece].sampleId)
  const removable = selected?.remote === true && selected.isSystem === false

  const pick = (next: File | null) => {
    setFile(next)
    setMessage(null)
    if (next && !label) setLabel(next.name.replace(/\.wav$/i, '').slice(0, 40))
  }

  const reset = () => {
    setFile(null)
    setLabel('')
    if (inputRef.current) inputRef.current.value = ''
  }

  const send = async () => {
    const invalid = validateUpload(file, label)
    if (invalid || !file) return setMessage(invalid)

    setBusy(true)
    try {
      const created = await sampleRepository.upload({ file, label, piece })
      upsertRemoteSample(created)
      void refreshSampleCatalog()
      reset()
      // Só troca a peça se o áudio baixar e decodificar; senão ela ficaria muda.
      await engine.unlock()
      const buffer = await engine.load(created.id)
      if (buffer) {
        update(piece, { sampleId: created.id })
        setMessage(`Sample "${created.label}" enviado e selecionado`)
      } else {
        setMessage('Sample enviado, mas não foi possível carregar o áudio. Veja o console.')
      }
    } catch (error) {
      setMessage(uploadErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!selected || !window.confirm(`Excluir "${selected.label}"?`)) return
    setBusy(true)
    try {
      await sampleRepository.remove(selected.id)
      removeRemoteSample(selected.id)
      void refreshSampleCatalog()
      setMessage('Sample excluído')
    } catch (error) {
      const usage =
        error instanceof ApiError && error.status === 409 && Array.isArray(error.details)
          ? (error.details as { kitName?: string; usedIn?: string }[])
          : []
      const kits = usage.map((d) => d.kitName).filter(Boolean)
      const inSettings = usage.some((d) => d.usedIn === 'settings')
      setMessage(
        kits.length > 0
          ? `Em uso nos kits: ${kits.join(', ')}`
          : inSettings
            ? 'Em uso nos seus ajustes: escolha outro sample antes de excluir'
            : uploadErrorMessage(error),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept=".wav,audio/wav"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          disabled={!available || busy}
          title={available ? 'Enviar um .wav (até 2 MB)' : 'Entre para usar'}
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-card-border px-3 text-[12px] text-neutral-300 hover:bg-white/5 hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
        >
          <Upload size={14} />
          Enviar sample
        </button>
        {removable && (
          <button
            type="button"
            disabled={busy}
            title="Excluir este sample"
            aria-label="Excluir sample"
            onClick={() => void remove()}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-card-border text-neutral-300 hover:bg-white/5 hover:text-white cursor-pointer disabled:opacity-40"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>

      {file && (
        <div className="mt-2 flex items-center gap-2">
          <input
            aria-label="Nome do sample"
            value={label}
            maxLength={40}
            onChange={(e) => setLabel(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-lg border border-card-border bg-black/40 px-3 text-[13px] text-neutral-200 outline-none focus:border-gold/60"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void send()}
            className="h-9 rounded-lg bg-accent px-3 text-[12px] font-bold text-black cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Enviando…' : 'Enviar'}
          </button>
          <button
            type="button"
            onClick={reset}
            className="h-9 rounded-lg border border-card-border px-3 text-[12px] text-neutral-300 hover:bg-white/5 cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}

      {message && <p className="mt-2 text-[11px] text-neutral-400">{message}</p>}
    </div>
  )
}

export function SamplePanel({ piece }: { piece: PieceId }) {
  const { settings, update, reset } = useSampleSettings()
  const { preview } = useAudio()
  const catalog = useSamples()

  const current = settings[piece]
  const samples = catalog.filter((sample) => sample.piece === piece)
  const thresholdG = thresholdFromSlider(current.threshold)

  const play = () =>
    void preview(current.sampleId, {
      velocity: 118,
      volume: current.volume,
      pitch: current.pitch,
      pan: current.pan,
    })

  return (
    <Card className="p-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-[13px] font-extrabold tracking-widest text-white">SAMPLE</h2>
          <p className="mt-1 text-[11px] text-neutral-500">{pieceLabel(piece)}</p>
        </div>
        <button
          type="button"
          onClick={() => reset(piece)}
          title="Restaurar padrões desta peça"
          aria-label="Restaurar padrões desta peça"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-card-border text-neutral-400 hover:bg-white/5 hover:text-white cursor-pointer"
        >
          <RotateCcw size={15} />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <MockSelect
          aria-label="Sample"
          className="flex-1"
          options={samples.map((sample) => ({
            value: sample.id,
            label: sample.label,
          }))}
          value={current.sampleId}
          onChange={(e) => update(piece, { sampleId: e.target.value })}
        />
        <button
          type="button"
          onClick={play}
          title="Ouvir"
          aria-label="Ouvir sample"
          className="flex h-9 w-10 items-center justify-center rounded-lg border border-card-border text-neutral-300 hover:bg-white/5 hover:text-white cursor-pointer"
        >
          <Play size={16} />
        </button>
      </div>

      <SampleUpload piece={piece} />

      <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-4">
        <Slider
          label="Volume"
          min={0}
          max={100}
          value={current.volume}
          onChange={(volume) => update(piece, { volume })}
          top="100"
          bottom="0"
          display={String(current.volume)}
        />
        <Slider
          label="Threshold"
          min={0}
          max={100}
          value={current.threshold}
          onChange={(threshold) => update(piece, { threshold })}
          top="0,5 g"
          bottom="3,0 g"
          display={`${thresholdG.toFixed(2)} g`}
        />
        <Slider
          label="Pitch"
          min={-32}
          max={32}
          value={current.pitch}
          onChange={(pitch) => update(piece, { pitch })}
          top="+32"
          bottom="-32"
          display={current.pitch > 0 ? `+${current.pitch}` : String(current.pitch)}
        />
        <Slider
          label="Panning"
          min={-64}
          max={64}
          value={current.pan}
          onChange={(pan) => update(piece, { pan })}
          top="R64"
          bottom="L64"
          display={panLabel(current.pan)}
        />
      </div>
    </Card>
  )
}

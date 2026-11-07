import { Play, RotateCcw } from 'lucide-react'
import { samplesForPiece } from '@/audio/samples'
import { useAudio } from '@/audio/useAudio'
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

export function SamplePanel({ piece }: { piece: PieceId }) {
  const { settings, update, reset } = useSampleSettings()
  const { preview } = useAudio()

  const current = settings[piece]
  const samples = samplesForPiece(piece)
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

      <p className="mt-4 text-[11px] leading-relaxed text-neutral-500">
        Threshold alto = mais sensível. O valor em gramas vai para o firmware via{' '}
        <code className="text-neutral-400">CFG thr=</code> em todas as placas conectadas.
      </p>
    </Card>
  )
}

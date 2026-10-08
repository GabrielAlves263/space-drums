import { useState } from 'react'
import { FolderUp, Play } from 'lucide-react'
import { defaultSampleSettings, mockSamples } from '@/mocks/devices'
import { Card } from '@/shared/ui/card'
import { MockSelect } from '@/shared/ui/select'
import { useSampleSettings } from './useSampleSettings'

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
          <span>— {top}</span>
          <span className="opacity-0">—</span>
          <span>— 50</span>
          <span className="opacity-0">—</span>
          <span>— {bottom}</span>
        </div>
      </div>
      <span className="mt-1 text-sm font-bold text-white">{display}</span>
    </div>
  )
}

function panLabel(v: number) {
  if (v === 0) return 'Center'
  return v > 0 ? `R${v}` : `L${Math.abs(v)}`
}

export function SamplePanel({ piece }: { piece: string }) {
  const [sample, setSample] = useState(mockSamples[0])
  const { settings, set } = useSampleSettings()

  return (
    <Card className="p-6">
      <h2 className="text-[13px] font-extrabold tracking-widest text-white">SAMPLE</h2>
      <p className="mt-1 text-[11px] text-neutral-500">{piece} (mock)</p>

      <div className="mt-3 flex items-center gap-2">
        <MockSelect
          aria-label="Sample"
          className="flex-1"
          options={mockSamples}
          value={sample}
          onChange={(e) => setSample(e.target.value)}
        />
        <button
          title="Trocar arquivo (mock)"
          className="flex h-9 w-10 items-center justify-center rounded-lg border border-card-border text-neutral-300 hover:bg-white/5 cursor-pointer"
        >
          <FolderUp size={16} />
        </button>
        <button
          title="Preview (mock)"
          className="flex h-9 w-10 items-center justify-center rounded-lg border border-card-border text-neutral-300 hover:bg-white/5 cursor-pointer"
        >
          <Play size={16} />
        </button>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-4 lg:grid-cols-4">
        <Slider
          label="Volume"
          min={0}
          max={100}
          value={settings.volume}
          onChange={set('volume')}
          top="100"
          bottom="0"
          display={String(settings.volume)}
        />
        <Slider
          label="Threshold"
          min={0}
          max={100}
          value={settings.threshold}
          onChange={set('threshold')}
          top="100"
          bottom="0"
          display={String(settings.threshold)}
        />
        <Slider
          label="Pitch"
          min={-32}
          max={32}
          value={settings.pitch}
          onChange={set('pitch')}
          top="+32"
          bottom="-32"
          display={String(settings.pitch)}
        />
        <Slider
          label="Panning"
          min={-64}
          max={64}
          value={settings.pan}
          onChange={set('pan')}
          top="R64"
          bottom="L64"
          display={panLabel(settings.pan)}
        />
      </div>

      <p className="mt-4 hidden text-[11px] text-neutral-600">
        defaults: {JSON.stringify(defaultSampleSettings)}
      </p>
    </Card>
  )
}

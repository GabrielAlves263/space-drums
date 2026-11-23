import { useId } from 'react'
import { RotateCcw } from 'lucide-react'
import {
  CAMERA_ZONE_LIMITS,
  DEFAULT_CAMERA_ZONES,
  type CameraZoneConfig,
} from '@/mapping/cameraZones'

interface ZoneSliderProps {
  label: string
  hint: string
  min: number
  max: number
  value: number
  display: string
  onChange: (value: number) => void
}

function ZoneSlider({ label, hint, min, max, value, display, onChange }: ZoneSliderProps) {
  const id = useId()
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[11px] text-neutral-300">
          {label}
        </label>
        <span className="font-mono text-[11px] tabular-nums text-white">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={value}
        aria-valuetext={display}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-1 h-4 w-full cursor-pointer accent-accent"
      />
      <p className="text-[10px] leading-relaxed text-neutral-500">{hint}</p>
    </div>
  )
}

interface CameraZoneSlidersProps {
  zones: CameraZoneConfig
  onChange: (patch: Partial<CameraZoneConfig>) => void
  onReset: () => void
}

const fmt = (value: number) => value.toFixed(2).replace('.', ',')

/**
 * Ajuste manual das zonas da câmera. As unidades são larguras de ombro. A
 * linha crash/ride é mostrada como altura ACIMA do peito (−dyHigh): mais à
 * direita = linha mais alta na tela.
 */
export function CameraZoneSliders({ zones, onChange, onReset }: CameraZoneSlidersProps) {
  const limits = CAMERA_ZONE_LIMITS
  const isDefault =
    zones.dxSide === DEFAULT_CAMERA_ZONES.dxSide &&
    zones.dyHigh === DEFAULT_CAMERA_ZONES.dyHigh &&
    zones.stickOffsetY === DEFAULT_CAMERA_ZONES.stickOffsetY

  return (
    <div className="space-y-3">
      <ZoneSlider
        label="Largura do snare"
        hint="Meia-largura da zona central. Maior = snare mais larga; hi-hat e tom encolhem."
        min={limits.dxSide.min}
        max={limits.dxSide.max}
        value={zones.dxSide}
        display={`±${fmt(zones.dxSide)}`}
        onChange={(dxSide) => onChange({ dxSide })}
      />
      <ZoneSlider
        label="Altura da linha crash/ride"
        hint="Ombros acima do peito. Menor = linha mais baixa (crash/ride começam antes)."
        min={-limits.dyHigh.max}
        max={-limits.dyHigh.min}
        value={-zones.dyHigh}
        display={fmt(-zones.dyHigh)}
        onChange={(height) => onChange({ dyHigh: -height })}
      />
      <ZoneSlider
        label="Compensação da ponta"
        hint="Quanto a ponta da baqueta fica acima da mão, em ombros. Maior = a baqueta conta como mais alta."
        min={limits.stickOffsetY.min}
        max={limits.stickOffsetY.max}
        value={zones.stickOffsetY}
        display={fmt(zones.stickOffsetY)}
        onChange={(stickOffsetY) => onChange({ stickOffsetY })}
      />
      <button
        type="button"
        onClick={onReset}
        disabled={isDefault}
        className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-card-border px-3 py-2 text-[11px] font-bold text-neutral-300 hover:bg-white/5 disabled:cursor-default disabled:opacity-40"
      >
        <RotateCcw size={12} />
        Restaurar padrão
      </button>
    </div>
  )
}

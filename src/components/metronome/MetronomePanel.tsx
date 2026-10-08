import { Minus, Music2, Pause, Play, RotateCcw } from 'lucide-react'
import { Plus } from 'lucide-react'
import { Card } from '@/shared/ui/card'
import { cn } from '@/shared/lib'
import { useMetronome } from './useMetronome'

export function MetronomePanel() {
  const { bpm, setBpm, playing, setPlaying, beat } = useMetronome()

  return (
    <Card className="p-6">
      <h2 className="text-[13px] font-bold tracking-wide text-white">Metronome</h2>

      <div className="mt-4 flex justify-center gap-4">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn(
              'h-8 w-8 rounded-full transition-colors',
              i === beat % 4 ? 'bg-accent' : 'bg-neutral-500/70',
            )}
          />
        ))}
      </div>

      <div className="mt-6 flex items-center justify-between">
        <button className="flex h-16 w-16 items-center justify-center rounded-full border border-card-border text-xl font-semibold text-white hover:bg-white/5 cursor-pointer">
          4/4
        </button>
        <button className="flex h-16 w-16 items-center justify-center rounded-full border border-card-border text-neutral-200 hover:bg-white/5 cursor-pointer">
          <Music2 size={22} />
        </button>
        <button className="flex h-16 w-16 items-center justify-center rounded-full border border-card-border text-sm tracking-widest text-neutral-200 hover:bg-white/5 cursor-pointer">
          ooo
        </button>
      </div>

      <div className="my-6 text-center text-6xl font-light tabular-nums text-white">{bpm}</div>

      <div className="flex items-center justify-between">
        <button
          aria-label={playing ? 'Pausar' : 'Tocar'}
          onClick={() => setPlaying((p) => !p)}
          className="flex h-14 w-14 items-center justify-center rounded-full border border-card-border text-white hover:bg-white/5 cursor-pointer"
        >
          {playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
        </button>
        <div className="flex items-center gap-3 rounded-full border border-card-border px-4 py-3">
          <button
            aria-label="Diminuir BPM"
            onClick={() => setBpm((b) => Math.max(30, b - 1))}
            className="text-neutral-200 hover:text-white cursor-pointer"
          >
            <Minus size={18} />
          </button>
          <span className="text-xs font-semibold tracking-widest text-neutral-200">BPM</span>
          <button
            aria-label="Aumentar BPM"
            onClick={() => setBpm((b) => Math.min(300, b + 1))}
            className="text-neutral-200 hover:text-white cursor-pointer"
          >
            <Plus size={18} />
          </button>
        </div>
        <button
          aria-label="Resetar"
          onClick={() => {
            setBpm(232)
            setPlaying(false)
          }}
          className="flex h-14 w-14 items-center justify-center rounded-full border border-card-border text-neutral-200 hover:bg-white/5 cursor-pointer"
        >
          <RotateCcw size={18} />
        </button>
      </div>
    </Card>
  )
}

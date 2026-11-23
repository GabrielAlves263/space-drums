import { useEffect, useRef, useState } from 'react'
import { Minus, MoreHorizontal, Music2, Pause, Play, Plus, RotateCcw } from 'lucide-react'
import { Card } from '@/shared/ui/card'
import { cn } from '@/shared/lib'
import { useAudio } from '@/audio/useAudio'
import {
  BPM_DEFAULT,
  BPM_MAX,
  BPM_MIN,
  TIMBRES,
  clampBpm,
  useMetronome,
} from './useMetronome'

const ROUND_BUTTON =
  'flex h-16 w-16 items-center justify-center rounded-full border border-card-border text-neutral-200 hover:bg-white/5 cursor-pointer'

function BpmDisplay({ bpm, onCommit }: { bpm: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false
      setDraft(null)
      return
    }
    const parsed = Number.parseInt(draft ?? '', 10)
    if (Number.isFinite(parsed)) onCommit(clampBpm(parsed))
    setDraft(null)
  }

  const shared = 'my-6 w-full text-center text-6xl font-light tabular-nums text-white'

  if (draft === null) {
    return (
      <button
        type="button"
        aria-label="Editar BPM"
        title="Clique para digitar o BPM"
        onClick={() => setDraft(String(bpm))}
        className={cn(shared, 'cursor-text rounded-xl hover:bg-white/5')}
      >
        {bpm}
      </button>
    )
  }

  return (
    <input
      autoFocus
      inputMode="numeric"
      aria-label="BPM"
      value={draft}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 3))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          cancelled.current = true
          e.currentTarget.blur()
        }
      }}
      className={cn(shared, 'rounded-xl bg-white/10 outline-none ring-1 ring-accent')}
    />
  )
}

export function MetronomePanel() {
  const {
    bpm,
    setBpm,
    playing,
    setPlaying,
    beat,
    signature,
    cycleSignature,
    timbre,
    setTimbre,
    volume,
    setVolume,
    accentFirst,
    setAccentFirst,
    tap,
  } = useMetronome()
  const { engine } = useAudio()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const timbreLabel = TIMBRES.find((t) => t.id === timbre)?.label ?? ''

  const cycleTimbre = () => {
    const next = TIMBRES[(TIMBRES.findIndex((t) => t.id === timbre) + 1) % TIMBRES.length].id
    setTimbre(next)
    void engine.unlock().then((ctx) => {
      if (ctx) engine.playClick(ctx.currentTime + 0.02, true, next, volume)
    })
  }

  return (
    <Card className="p-6">
      <h2 className="text-[13px] font-bold tracking-wide text-white">Metronome</h2>

      <div className="mt-4 flex justify-center gap-4">
        {Array.from({ length: signature.beats }, (_, i) => (
          <span
            key={i}
            className={cn(
              'rounded-full transition-colors',
              signature.beats > 4 ? 'h-6 w-6' : 'h-8 w-8',
              i === beat ? 'bg-accent' : 'bg-neutral-500/70',
            )}
          />
        ))}
      </div>

      <div className="mt-6 flex items-center justify-between">
        <button
          aria-label={`Compasso ${signature.label}`}
          title="Mudar compasso"
          onClick={cycleSignature}
          className={cn(ROUND_BUTTON, 'text-xl font-semibold text-white')}
        >
          {signature.label}
        </button>
        <button
          aria-label={`Som do clique: ${timbreLabel}`}
          title={`Som: ${timbreLabel}`}
          onClick={cycleTimbre}
          className={ROUND_BUTTON}
        >
          <Music2 size={22} />
        </button>
        <div ref={menuRef} className="relative">
          <button
            aria-label="Opções do metrônomo"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
            className={cn(ROUND_BUTTON, menuOpen && 'bg-white/10')}
          >
            <MoreHorizontal size={22} />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-full z-20 mt-2 w-60 space-y-4 rounded-2xl border border-card-border bg-neutral-900 p-4 shadow-2xl">
              <label className="block text-xs font-semibold tracking-wide text-neutral-300">
                Volume do clique
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(volume * 100)}
                  onChange={(e) => setVolume(Number(e.target.value) / 100)}
                  className="mt-2 w-full accent-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between text-xs font-semibold tracking-wide text-neutral-300">
                Acentuar primeiro tempo
                <input
                  type="checkbox"
                  checked={accentFirst}
                  onChange={(e) => setAccentFirst(e.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
              </label>
              <button
                onClick={tap}
                className="w-full cursor-pointer rounded-full border border-card-border py-2 text-xs font-semibold tracking-widest text-white hover:bg-white/5 active:bg-white/10"
              >
                TAP TEMPO
              </button>
            </div>
          )}
        </div>
      </div>

      <BpmDisplay bpm={bpm} onCommit={setBpm} />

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
            onClick={() => setBpm((b) => Math.max(BPM_MIN, b - 1))}
            className="text-neutral-200 hover:text-white cursor-pointer"
          >
            <Minus size={18} />
          </button>
          <span className="text-xs font-semibold tracking-widest text-neutral-200">BPM</span>
          <button
            aria-label="Aumentar BPM"
            onClick={() => setBpm((b) => Math.min(BPM_MAX, b + 1))}
            className="text-neutral-200 hover:text-white cursor-pointer"
          >
            <Plus size={18} />
          </button>
        </div>
        <button
          aria-label="Resetar"
          onClick={() => {
            setBpm(BPM_DEFAULT)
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

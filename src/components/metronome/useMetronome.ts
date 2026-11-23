import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClickTimbre } from '@/audio/audioEngine'
import { useAudio } from '@/audio/useAudio'

const LOOKAHEAD_S = 0.12
const TICK_MS = 25

export const BPM_MIN = 30
export const BPM_MAX = 300
export const BPM_DEFAULT = 90

export interface TimeSignature {
  label: string
  beats: number
  /** Tempos (a partir de 0) que recebem o clique forte. */
  accents: number[]
}

export const TIME_SIGNATURES: TimeSignature[] = [
  { label: '2/4', beats: 2, accents: [0] },
  { label: '3/4', beats: 3, accents: [0] },
  { label: '4/4', beats: 4, accents: [0] },
  { label: '5/4', beats: 5, accents: [0] },
  { label: '6/8', beats: 6, accents: [0, 3] },
]

export const TIMBRES: { id: ClickTimbre; label: string }[] = [
  { id: 'beep', label: 'Bip' },
  { id: 'wood', label: 'Madeira' },
  { id: 'click', label: 'Estalo' },
  { id: 'bell', label: 'Sino' },
]

const TAP_RESET_MS = 2000
const TAP_MAX_SAMPLES = 5

export const clampBpm = (value: number) =>
  Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(value)))

/**
 * Metrônomo com agendamento por look-ahead: o setInterval só empurra o
 * calendário; cada clique é agendado no currentTime do AudioContext, então
 * o tempo não depende da pontualidade do timer da janela.
 */
export function useMetronome() {
  const { engine } = useAudio()
  const [bpm, setBpmState] = useState(BPM_DEFAULT)
  const [playing, setPlaying] = useState(false)
  const [beat, setBeat] = useState(-1)
  const [signatureIndex, setSignatureIndex] = useState(2)
  const [timbre, setTimbre] = useState<ClickTimbre>('beep')
  const [volume, setVolume] = useState(0.8)
  const [accentFirst, setAccentFirst] = useState(true)
  const beatTimers = useRef(new Set<number>())
  const taps = useRef<number[]>([])

  const signature = TIME_SIGNATURES[signatureIndex]

  // Lidos dentro do agendador sem reiniciá-lo a cada ajuste.
  const live = useRef({ signature, timbre, volume, accentFirst })
  useEffect(() => {
    live.current = { signature, timbre, volume, accentFirst }
  }, [signature, timbre, volume, accentFirst])

  const setBpm = useCallback(
    (next: number | ((current: number) => number)) =>
      setBpmState((current) => clampBpm(typeof next === 'function' ? next(current) : next)),
    [],
  )

  const cycleSignature = useCallback(
    () => setSignatureIndex((i) => (i + 1) % TIME_SIGNATURES.length),
    [],
  )

  const tap = useCallback(() => {
    const now = performance.now()
    const list = taps.current
    if (list.length > 0 && now - list[list.length - 1] > TAP_RESET_MS) list.length = 0
    list.push(now)
    if (list.length > TAP_MAX_SAMPLES) list.shift()
    if (list.length < 2) return
    const average = (list[list.length - 1] - list[0]) / (list.length - 1)
    setBpm(60000 / average)
  }, [setBpm])

  useEffect(() => {
    if (!playing) return

    let cancelled = false
    let timer: number | null = null
    let nextTime = 0
    let nextBeat = 0
    const timers = beatTimers.current

    const schedule = () => {
      const context = engine.context
      if (!context) return

      const secondsPerBeat = 60 / bpm

      while (nextTime < context.currentTime + LOOKAHEAD_S) {
        const { signature, timbre, volume, accentFirst } = live.current
        const index = nextBeat % signature.beats
        const accent = accentFirst && signature.accents.includes(index)
        engine.playClick(nextTime, accent, timbre, volume)

        const delay = Math.max(0, (nextTime - context.currentTime) * 1000)
        const id = window.setTimeout(() => {
          timers.delete(id)
          if (!cancelled) setBeat(index)
        }, delay)
        timers.add(id)

        nextTime += secondsPerBeat
        nextBeat += 1
      }
    }

    void engine.unlock().then(() => {
      if (cancelled) return
      const context = engine.context
      if (!context) return

      nextTime = context.currentTime + 0.08
      nextBeat = 0
      schedule()
      timer = window.setInterval(schedule, TICK_MS)
    })

    return () => {
      cancelled = true
      if (timer !== null) window.clearInterval(timer)
      for (const id of timers) window.clearTimeout(id)
      timers.clear()
    }
  }, [playing, bpm, engine])

  return {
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
  }
}

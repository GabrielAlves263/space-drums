import { useEffect, useRef, useState } from 'react'
import { useAudio } from '@/audio/useAudio'

const LOOKAHEAD_S = 0.12
const TICK_MS = 25

/**
 * Metrônomo com agendamento por look-ahead: o setInterval só empurra o
 * calendário; cada clique é agendado no currentTime do AudioContext, então
 * o tempo não depende da pontualidade do timer da janela.
 */
export function useMetronome() {
  const { engine } = useAudio()
  const [bpm, setBpm] = useState(90)
  const [playing, setPlaying] = useState(false)
  const [beat, setBeat] = useState(-1)
  const beatTimers = useRef(new Set<number>())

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

      const secondsPerBeat = 60 / Math.max(30, bpm)

      while (nextTime < context.currentTime + LOOKAHEAD_S) {
        const index = nextBeat % 4
        engine.playClick(nextTime, index === 0)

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

  return { bpm, setBpm, playing, setPlaying, beat }
}

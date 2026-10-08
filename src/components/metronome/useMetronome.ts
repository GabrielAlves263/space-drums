import { useEffect, useRef, useState } from 'react'

export function useMetronome() {
  const [bpm, setBpm] = useState(232)
  const [playing, setPlaying] = useState(false)
  const [beat, setBeat] = useState(0)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    if (!playing) return
    const interval = 60000 / Math.max(30, bpm)
    timer.current = window.setInterval(() => {
      setBeat((b) => (b + 1) % 4)
      // beep mock via WebAudio
      try {
        const Ctx = window.AudioContext
        if (Ctx) {
          const ctx = new Ctx()
          const o = ctx.createOscillator()
          const g = ctx.createGain()
          o.connect(g)
          g.connect(ctx.destination)
          o.frequency.value = beat === 0 ? 880 : 440
          o.start()
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08)
          o.stop(ctx.currentTime + 0.09)
          window.setTimeout(() => ctx.close(), 150)
        }
      } catch {
        /* audio indisponível no mock */
      }
    }, interval)
    return () => {
      if (timer.current) window.clearInterval(timer.current)
    }
  }, [playing, bpm, beat])

  return { bpm, setBpm, playing, setPlaying, beat }
}

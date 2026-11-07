import { useEffect, useRef } from 'react'
import type { PieceId } from '@/settings/pieces'
import { useSampleSettings } from '@/settings/useSampleSettings'
import { useSerial } from '@/hardware/useSerial'
import { useAudio } from './useAudio'

/**
 * Liga os golpes que chegam da placa ao motor de áudio.
 * A inscrição é feita uma vez; peça e ajustes são lidos de um ref para não
 * reassinar a cada mudança de slider.
 */
export function useHitPlayback(piece: PieceId): void {
  const { engine } = useAudio()
  const { subscribeHits } = useSerial()
  const { settings } = useSampleSettings()

  const current = useRef({ piece, settings })
  useEffect(() => {
    current.current = { piece, settings }
  })

  useEffect(
    () =>
      subscribeHits((hit) => {
        const active = current.current
        const config = active.settings[active.piece]

        engine.play(config.sampleId, {
          velocity: hit.velocity,
          volume: config.volume,
          pitch: config.pitch,
          pan: config.pan,
          // Timestamp do firmware, já convertido para o relógio do host.
          whenPerfMs: hit.time,
        })
      }),
    [subscribeHits, engine],
  )
}

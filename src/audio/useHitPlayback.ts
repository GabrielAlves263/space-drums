import { useEffect, useRef } from 'react'
import type { PieceId } from '@/settings/pieces'
import { useSampleSettings } from '@/settings/useSampleSettings'
import { useSerial } from '@/hardware/useSerial'
import { useMapping } from '@/mapping/useMapping'
import { useAudio } from './useAudio'
import { defaultSampleId } from './samples'

/**
 * Liga os golpes que chegam da placa ao motor de áudio.
 * A inscrição é feita uma vez; peça, ajustes e fonte de mapeamento são lidos de
 * um ref para não reassinar a cada mudança de slider.
 */
export function useHitPlayback(piece: PieceId): void {
  const { engine } = useAudio()
  const { subscribeHits } = useSerial()
  const { settings } = useSampleSettings()
  const { classify } = useMapping()

  const current = useRef({ piece, settings, classify })
  useEffect(() => {
    current.current = { piece, settings, classify }
  })

  useEffect(
    () =>
      subscribeHits((hit) => {
        const active = current.current
        const decision = active.classify(hit, active.piece)
        const config = active.settings[decision.piece]

        // Sample que não carrega (excluído, arquivo ausente): toca o padrão da peça, nunca fica mudo.
        const sampleId = engine.hasFailed(config.sampleId)
          ? defaultSampleId(decision.piece)
          : config.sampleId

        engine.play(sampleId, {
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

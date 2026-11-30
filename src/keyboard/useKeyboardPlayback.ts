import { useEffect, useRef, useState } from 'react'
import { useAudio } from '@/audio/useAudio'
import { defaultSampleId } from '@/audio/samples'
import type { PieceId } from '@/settings/pieces'
import { useSampleSettings } from '@/settings/useSampleSettings'
import { isTypingTarget, resolveKeyHit, type FocusTarget } from './keymap'

/** Contador de batidas por peça: cada mudança reinicia o flash daquela peça. */
export type KeyboardPulses = Partial<Record<PieceId, number>>

/**
 * Toca a bateria pelo teclado enquanto o componente estiver montado.
 * A tecla define a peça diretamente: não passa pela fonte de mapeamento nem
 * muda a peça selecionada.
 */
export function useKeyboardPlayback(): KeyboardPulses {
  const { engine, preview } = useAudio()
  const { settings } = useSampleSettings()
  const [pulses, setPulses] = useState<KeyboardPulses>({})

  const settingsRef = useRef(settings)
  useEffect(() => {
    settingsRef.current = settings
  })

  useEffect(() => {
    // Teclas cujo keydown foi capturado; o keyup delas também precisa ser.
    const held = new Set<string>()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || isTypingTarget(event.target as FocusTarget | null)) return
      const hit = resolveKeyHit(event)
      if (!hit) return

      // Sem isto, Espaço rolaria a página ou acionaria o botão em foco.
      event.preventDefault()
      held.add(event.code)
      if (event.repeat) return

      const config = settingsRef.current[hit.piece]
      const sampleId = engine.hasFailed(config.sampleId)
        ? defaultSampleId(hit.piece)
        : config.sampleId
      const options = {
        velocity: hit.velocity,
        volume: config.volume,
        pitch: config.pitch,
        pan: config.pan,
      }

      // Só a primeira batida, com o áudio ainda bloqueado ou carregando, espera.
      if (!engine.play(sampleId, options)) void preview(sampleId, options)

      setPulses((prev) => ({ ...prev, [hit.piece]: (prev[hit.piece] ?? 0) + 1 }))
    }

    // O Firefox aciona botões e checkboxes no keyup do Espaço.
    const onKeyUp = (event: KeyboardEvent) => {
      if (held.delete(event.code)) event.preventDefault()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [engine, preview])

  return pulses
}

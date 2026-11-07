import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AudioEngine, type PlayOptions } from './audioEngine'
import { AudioEngineContext, type AudioContextValue } from './audioContext'

export function AudioProvider({ children }: { children: ReactNode }) {
  const [engine] = useState(() => new AudioEngine())

  const [ready, setReady] = useState(false)
  const preloaded = useRef(false)

  const unlock = useCallback(async () => {
    const context = await engine.unlock()
    setReady(context?.state === 'running')

    // Decodificar antes do primeiro golpe: um fetch durante a batida
    // atrasaria o som em centenas de milissegundos.
    if (context && !preloaded.current) {
      preloaded.current = true
      await engine.loadAll()
    }
  }, [engine])

  useEffect(() => {
    const handler = () => {
      void unlock()
    }

    window.addEventListener('pointerdown', handler)
    window.addEventListener('keydown', handler)
    return () => {
      window.removeEventListener('pointerdown', handler)
      window.removeEventListener('keydown', handler)
    }
  }, [unlock])

  const preview = useCallback(
    async (sampleId: string, options: Omit<PlayOptions, 'whenPerfMs'>) => {
      await unlock()
      if (!engine.play(sampleId, options)) {
        await engine.load(sampleId)
        engine.play(sampleId, options)
      }
    },
    [engine, unlock],
  )

  const value: AudioContextValue = { engine, ready, unlock, preview }

  return <AudioEngineContext.Provider value={value}>{children}</AudioEngineContext.Provider>
}

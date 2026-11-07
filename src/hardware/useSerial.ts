import { useContext, useEffect, useRef, useState } from 'react'
import { SerialContext, type SerialContextValue } from './serialContext'
import type { HitEvent } from './types'

export function useSerial(): SerialContextValue {
  const context = useContext(SerialContext)
  if (!context) throw new Error('useSerial precisa estar dentro de <SerialProvider>')
  return context
}

export interface HitPulse {
  velocity: number
  nonce: number
  /** Golpe completo: o mapeamento precisa de device/yaw/pitch. */
  hit: HitEvent
}

/**
 * Último golpe visto, como gatilho de animação.
 * O estado vive no componente que chama o hook: o provider não re-renderiza
 * a árvore inteira a cada batida.
 */
export function useHitPulse(deviceId?: string): HitPulse | null {
  const { subscribeHits } = useSerial()
  const [pulse, setPulse] = useState<HitPulse | null>(null)
  const nonce = useRef(0)

  useEffect(
    () =>
      subscribeHits((hit: HitEvent) => {
        if (deviceId && hit.device !== deviceId) return
        nonce.current += 1
        setPulse({ velocity: hit.velocity, nonce: nonce.current, hit })
      }),
    [subscribeHits, deviceId],
  )

  return pulse
}

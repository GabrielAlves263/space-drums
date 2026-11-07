import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { DeviceSession } from './DeviceSession'
import { SerialContext, type SerialContextValue, type TransportMode } from './serialContext'
import { DEFAULT_TUNING } from './tuning'
import type { CalibrationResult, DeviceSessionStatus, HitEvent, LogEntry, Tuning } from './types'
import { MockTransport } from './transports/mock'
import { WebSerialTransport } from './transports/webSerial'
import { isWebSerialSupported } from './transports/webSerialApi'

const MAX_LOG = 80
const TUNING_DEBOUNCE_MS = 70

export function SerialProvider({ children }: { children: ReactNode }) {
  const [supported] = useState(isWebSerialSupported)
  const [mode, setModeState] = useState<TransportMode>('usb')
  const [sessions, setSessions] = useState<Record<string, DeviceSessionStatus>>({})
  const [log, setLog] = useState<LogEntry[]>([])
  const [tuning, setTuningState] = useState<Tuning>({ ...DEFAULT_TUNING })

  const sessionMap = useRef(new Map<string, DeviceSession>())
  const hitListeners = useRef(new Set<(hit: HitEvent) => void>())
  const tuningRef = useRef(tuning)
  const tuningTimers = useRef(new Map<string, number>())

  const pushLog = useCallback(
    (slot: string, direction: LogEntry['direction'], text: string) => {
      setLog((prev) => {
        const entry: LogEntry = { at: Date.now(), slot, direction, text }
        const next = [entry, ...prev]
        return next.length > MAX_LOG ? next.slice(0, MAX_LOG) : next
      })
    },
    [],
  )

  const handleStatus = useCallback((status: DeviceSessionStatus) => {
    setSessions((prev) => ({ ...prev, [status.slot]: status }))
  }, [])

  const handleHit = useCallback((hit: HitEvent) => {
    for (const listener of hitListeners.current) listener(hit)
  }, [])

  const connect = useCallback(
    async (slot: string, label: string) => {
      const existing = sessionMap.current.get(slot)
      if (existing) {
        // Não esperar o close aqui: requestPort() exige ativação do usuário,
        // e um await longo faz o Chrome recusar o seletor de portas.
        sessionMap.current.delete(slot)
        void existing.close()
      }

      const transport =
        mode === 'demo' ? new MockTransport(slot) : new WebSerialTransport()

      const session = new DeviceSession(slot, label, transport, {
        onStatus: handleStatus,
        onHit: handleHit,
        onLog: (direction, text) => pushLog(slot, direction, text),
        onCalibration: (result: CalibrationResult) =>
          pushLog(slot, 'info', `calibração ok |g|=${result.normG.toFixed(3)}`),
      })

      sessionMap.current.set(slot, session)
      session.applyTuning(tuningRef.current)
      setSessions((prev) => ({ ...prev, [slot]: session.snapshot }))

      try {
        await session.open()
      } catch {
        // O status da sessão já carrega a mensagem de erro.
      }
    },
    [mode, handleStatus, handleHit, pushLog],
  )

  const disconnect = useCallback(async (slot: string) => {
    const session = sessionMap.current.get(slot)
    sessionMap.current.delete(slot)
    if (session) await session.close()
    setSessions((prev) => {
      const next = { ...prev }
      delete next[slot]
      return next
    })
  }, [])

  const setMode = useCallback(
    (next: TransportMode) => {
      if (next === mode) return
      setModeState(next)
      for (const slot of [...sessionMap.current.keys()]) void disconnect(slot)
    },
    [mode, disconnect],
  )

  const setTuning = useCallback((next: Tuning) => {
    tuningRef.current = next
    setTuningState(next)

    for (const session of sessionMap.current.values()) {
      const slot = session.slot
      const previous = tuningTimers.current.get(slot)
      if (previous !== undefined) window.clearTimeout(previous)

      // Arrastar o slider gera dezenas de eventos; o firmware não precisa
      // de todos — só do valor final.
      const timer = window.setTimeout(() => {
        tuningTimers.current.delete(slot)
        session.applyTuning(tuningRef.current)
      }, TUNING_DEBOUNCE_MS)
      tuningTimers.current.set(slot, timer)
    }
  }, [])

  const calibrate = useCallback(() => {
    let count = 0
    for (const session of sessionMap.current.values()) {
      if (session.calibrate()) count++
    }
    return count
  }, [])

  const simulateHit = useCallback((slot: string, velocity?: number) => {
    sessionMap.current.get(slot)?.simulateHit(velocity)
  }, [])

  const subscribeHits = useCallback((listener: (hit: HitEvent) => void) => {
    hitListeners.current.add(listener)
    return () => {
      hitListeners.current.delete(listener)
    }
  }, [])

  useEffect(() => {
    const map = sessionMap.current
    const timers = tuningTimers.current
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer)
      for (const session of map.values()) void session.close()
      map.clear()
    }
  }, [])

  const value = useMemo<SerialContextValue>(
    () => ({
      supported,
      mode,
      setMode,
      sessions,
      log,
      tuning,
      setTuning,
      connect,
      disconnect,
      calibrate,
      simulateHit,
      subscribeHits,
    }),
    [
      supported,
      mode,
      setMode,
      sessions,
      log,
      tuning,
      setTuning,
      connect,
      disconnect,
      calibrate,
      simulateHit,
      subscribeHits,
    ],
  )

  return <SerialContext.Provider value={value}>{children}</SerialContext.Provider>
}

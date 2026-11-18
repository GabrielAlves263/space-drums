import { DEFAULT_VIDEO_ASPECT } from './poseTracker'
import type { CameraDiagnostics, PoseCameraTracker } from './poseTracker'
import { estimateFps } from './fixture'
import type { CameraFixture } from './fixture'
import { percentile } from './stats'
import { TimeBuffer } from './timeBuffer'
import type { CameraFrame } from './types'

export interface FixtureTrackerOptions {
  /** Recomeça o fixture ao terminar. Padrão: true. */
  loop?: boolean
  /** Avança sozinho por timer. Testes desligam e chamam advanceTo(). Padrão: true. */
  autoAdvance?: boolean
  /** Relógio injetável (testes). Padrão: performance.now. */
  now?: () => number
}

/**
 * Reproduz um fixture como se fosse a câmera: os frames são re-datados para o
 * relógio atual (performance.now), então o app consegue casá-los com HITs.
 * Serve para desenvolver/testar a integração sem webcam.
 */
export function createFixtureCameraTracker(
  fixture: CameraFixture,
  options: FixtureTrackerOptions = {},
): PoseCameraTracker & { advanceTo(nowMs: number): void } {
  const loop = options.loop ?? true
  const autoAdvance = options.autoAdvance ?? true
  const clock = options.now ?? (() => performance.now())
  const source = fixture.frames
  const first = source[0]
  const last = source[source.length - 1]
  const duration = first && last ? last.timestampMs - first.timestampMs + 1000 / fixture.fps : 0

  const buffer = new TimeBuffer<CameraFrame>(1000)
  const listeners = new Set<(frame: CameraFrame) => void>()
  let ready = false
  let timer: number | null = null
  let startedAt = 0
  let cursor = 0
  let lap = 0
  const latencies: number[] = []

  function emit(frame: CameraFrame): void {
    buffer.push(frame)
    latencies.push(frame.latencyMs)
    if (latencies.length > 300) latencies.shift()
    for (const listener of listeners) listener(frame)
  }

  function advanceTo(nowMs: number): void {
    if (!ready || !first) return
    for (;;) {
      const next = source[cursor]
      if (!next) {
        if (!loop) {
          ready = false
          return
        }
        cursor = 0
        lap++
        continue
      }
      const at = startedAt + lap * duration + (next.timestampMs - first.timestampMs)
      if (at > nowMs) return
      cursor++
      emit({
        ...next,
        timestampMs: at,
        hands: next.hands.map((hand) => ({ ...hand, timestampMs: at })),
      })
    }
  }

  function stop(): void {
    ready = false
    if (timer !== null) {
      globalThis.clearInterval(timer)
      timer = null
    }
  }

  return {
    get ready() {
      return ready
    },
    error: null,
    start() {
      stop()
      buffer.clear()
      startedAt = clock()
      cursor = 0
      lap = 0
      ready = true
      if (autoAdvance) timer = globalThis.setInterval(() => advanceTo(clock()), 4) as unknown as number
      return Promise.resolve()
    },
    stop,
    advanceTo,
    getLatest: () => buffer.latest(),
    getFrameAt: (timestampMs, toleranceMs = 50) => buffer.nearest(timestampMs, toleranceMs),
    getHistory(durationMs) {
      const latest = buffer.latest()
      return latest ? buffer.since(latest.timestampMs - durationMs) : []
    },
    onFrame(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getVideoAspect: () => DEFAULT_VIDEO_ASPECT,
    getDiagnostics(): CameraDiagnostics {
      const recent = buffer.since((buffer.latest()?.timestampMs ?? 0) - 1000)
      return {
        fps: estimateFps(recent),
        latencyP50: percentile(latencies, 50),
        latencyP95: percentile(latencies, 95),
        latencySamples: latencies.length,
        luma: null,
        lowLight: false,
        delegate: null,
        videoWidth: 1280,
        videoHeight: 720,
      }
    },
  }
}

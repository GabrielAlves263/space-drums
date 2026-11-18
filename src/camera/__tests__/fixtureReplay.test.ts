import { describe, expect, it } from 'vitest'
import { validateFixture } from '../fixture'
import type { CameraFixture } from '../fixture'
import { createFixtureCameraTracker } from '../fixtureTracker'
import { classifyCameraHit } from '@/mapping/cameraZones'
import type { HitEvent } from '@/hardware/types'
import raw from '../../../public/fixtures/camera-session.json?raw'

const fixture = JSON.parse(raw) as CameraFixture

function replay() {
  let now = 1000
  const tracker = createFixtureCameraTracker(fixture, {
    loop: false,
    autoAdvance: false,
    now: () => now,
  })
  // O tracker de fixture ignora o elemento de vídeo.
  void tracker.start({} as HTMLVideoElement)
  const last = fixture.frames[fixture.frames.length - 1]
  const first = fixture.frames[0]
  const durationMs = last && first ? last.timestampMs - first.timestampMs : 0
  const emitted: number[] = []
  tracker.onFrame((f) => emitted.push(f.timestampMs))
  now = 1000 + durationMs + 100
  tracker.advanceTo(now)
  return { tracker, emitted, startedAt: 1000, durationMs }
}

describe('fixture real (public/fixtures/camera-session.json)', () => {
  it('segue o schema do Apêndice A', () => {
    expect(validateFixture(fixture)).toEqual([])
    expect(fixture.frames.length).toBeGreaterThan(200)
  })

  it('reproduz todos os frames em ordem cronológica', () => {
    const { emitted } = replay()
    expect(emitted).toHaveLength(fixture.frames.length)
    for (let i = 1; i < emitted.length; i++) {
      expect(emitted[i]).toBeGreaterThan(emitted[i - 1] ?? Infinity)
    }
  })

  it('getFrameAt devolve o frame mais próximo (≤ meio intervalo entre frames)', () => {
    const { tracker, startedAt, durationMs } = replay()
    const latest = tracker.getLatest()
    expect(latest).not.toBeNull()
    // O buffer guarda só os últimos 1000 ms: consulta dentro dessa janela.
    const end = startedAt + durationMs
    for (let t = end - 900; t <= end; t += 7) {
      const f = tracker.getFrameAt(t, 60)
      expect(f, `t=${t}`).not.toBeNull()
      expect(Math.abs((f?.timestampMs ?? 0) - t)).toBeLessThanOrEqual(30)
    }
  })

  it('classifica golpes dos dois lados sem erro', () => {
    const { tracker, startedAt, durationMs } = replay()
    const t = startedAt + durationMs - 200
    for (const device of ['left', 'right'] as const) {
      const hit = { device, time: t, velocity: 0.8 } as unknown as HitEvent
      const result = classifyCameraHit(hit, tracker, tracker.getVideoAspect())
      expect(result.reason).toBe('camera-zone')
      expect(result.piece).toBeDefined()
    }
  })
})

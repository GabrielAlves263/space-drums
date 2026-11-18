import { describe, expect, it } from 'vitest'
import { createFixtureCameraTracker } from '@/camera/fixtureTracker'
import type { CameraFixture } from '@/camera/fixture'
import type { CameraFrame, HandSample } from '@/camera/types'
import type { HitEvent } from '@/hardware/types'
import {
  classifyCameraHit,
  classifyZone,
  relativeToBody,
  zonePoint,
} from '../cameraZones'
import { classifyHit } from '../yawZones'

const ASPECT = 9 / 16
const BODY = { chest: { x: 0.5, y: 0.5 }, shoulderWidth: 0.2, confidence: 0.95 }

function hand(side: 'left' | 'right', x: number, y: number, t: number, vx = 0, vy = 0): HandSample {
  return {
    side,
    wrist: { x, y },
    elbow: { x, y: y + 0.1 },
    stickTip: { x, y },
    confidence: 0.9,
    timestampMs: t,
    vx,
    vy,
  }
}

function frame(t: number, hands: HandSample[], body = BODY): CameraFrame {
  return { timestampMs: t, hands, body, latencyMs: 60, degraded: false }
}

function hit(device: string, time: number): HitEvent {
  return { device, velocity: 100, time, deviceTimeUs: 0 }
}

/** Fixture com a mão esquerda parada num ponto, 30 fps. */
function stillFixture(side: 'left' | 'right', x: number, y: number): CameraFixture {
  const frames = Array.from({ length: 30 }, (_, i) => {
    const t = i * (1000 / 30)
    return frame(t, [hand(side, x, y, t)])
  })
  return { version: '1.0', fps: 30, frames }
}

function play(fixture: CameraFixture, ms: number) {
  const tracker = createFixtureCameraTracker(fixture, { now: () => 1000, loop: false, autoAdvance: false })
  void tracker.start(undefined as never)
  tracker.advanceTo(1000 + ms)
  return tracker
}

describe('relativeToBody / classifyZone', () => {
  it('dx > 0 é o lado direito do baterista (x cru menor); hi-hat à esquerda', () => {
    // Mão do baterista à esquerda dele = x cru MAIOR (câmera de frente).
    const leftSide = relativeToBody({ x: 0.7, y: 0.6 }, BODY, ASPECT)
    expect(leftSide.dx).toBeCloseTo(-1)
    expect(classifyZone(leftSide)).toBe('hihat')
    expect(classifyZone(relativeToBody({ x: 0.3, y: 0.6 }, BODY, ASPECT))).toBe('tom')
    expect(classifyZone(relativeToBody({ x: 0.5, y: 0.6 }, BODY, ASPECT))).toBe('snare')
  })

  it('converte dy pelo aspecto do vídeo (y normalizado ≠ x normalizado)', () => {
    // 0,2 de altura normalizada = 0,2 × 9/16 de largura = 0,5625 larguras de ombro
    const rel = relativeToBody({ x: 0.5, y: 0.3 }, BODY, ASPECT)
    expect(rel.dy).toBeCloseTo(-0.5625)
    // acima de -0,9 larguras: precisa subir mais que isso para virar crash
    expect(classifyZone(rel)).toBe('snare')
    const high = relativeToBody({ x: 0.5, y: 0.5 - 0.35 }, BODY, ASPECT)
    expect(classifyZone({ ...high, dx: -0.2 })).toBe('crash')
  })

  it('zonePoint é a inversa de relativeToBody', () => {
    const p = { x: 0.62, y: 0.41 }
    const back = zonePoint(relativeToBody(p, BODY, ASPECT), BODY, ASPECT)
    expect(back.x).toBeCloseTo(p.x)
    expect(back.y).toBeCloseTo(p.y)
  })
})

describe('classifyCameraHit', () => {
  it('classifica a ponta da baqueta da mão do dispositivo', () => {
    const tracker = play(stillFixture('left', 0.7, 0.6), 500)
    const result = classifyCameraHit(hit('left', 1000 + 480), tracker, ASPECT)
    expect(result.reason).toBe('camera-zone')
    expect(result.piece).toBe('hihat')
    expect(result.confidence).toBeGreaterThan(0.5)
  })

  it('extrapola pela velocidade até o instante do golpe', () => {
    const t = 0
    const tracker = createFixtureCameraTracker(
      {
        version: '1.0',
        fps: 30,
        // mão direita indo da caixa para o tom (x cru diminui) a 0,0004/ms
        frames: [frame(t, [hand('right', 0.46, 0.6, t, -0.0004, 0)])],
      },
      { now: () => 0, loop: false, autoAdvance: false },
    )
    void tracker.start(undefined as never)
    tracker.advanceTo(1)
    const atFrame = classifyCameraHit(hit('right', 1), tracker, ASPECT)
    expect(atFrame.piece).toBe('snare')
    // 120 ms depois do frame: 0,46 − 0,048 = 0,412 → dx ≈ 0,44 … 0,46 de ombro → tom
    const later = classifyCameraHit(hit('right', 150), tracker, ASPECT)
    expect(later.piece).toBe('tom')
  })

  it('devolve camera-unavailable sem frames ou com frame velho', () => {
    const empty = createFixtureCameraTracker(stillFixture('left', 0.5, 0.6), { autoAdvance: false })
    expect(classifyCameraHit(hit('left', 100), empty, ASPECT).reason).toBe('camera-unavailable')

    const tracker = play(stillFixture('left', 0.5, 0.6), 100)
    expect(classifyCameraHit(hit('left', 5000), tracker, ASPECT).reason).toBe('camera-unavailable')
  })

  it('camera-no-hand quando a mão do golpe não aparece', () => {
    const tracker = play(stillFixture('left', 0.5, 0.6), 300)
    expect(classifyCameraHit(hit('right', 1250), tracker, ASPECT).reason).toBe('camera-no-hand')
  })

  it('camera-no-body quando os ombros nunca apareceram', () => {
    const tracker = createFixtureCameraTracker(
      {
        version: '1.0',
        fps: 30,
        frames: [{ ...frame(0, [hand('left', 0.5, 0.6, 0)]), body: null }],
      },
      { now: () => 0, loop: false, autoAdvance: false },
    )
    void tracker.start(undefined as never)
    tracker.advanceTo(1)
    expect(classifyCameraHit(hit('left', 20), tracker, ASPECT).reason).toBe('camera-no-body')
  })

  it('cai perto da borda com confiança menor', () => {
    const center = play(stillFixture('left', 0.5, 0.6), 300)
    const edge = play(stillFixture('left', 0.5 + 0.2 * 0.45, 0.6), 300)
    const c = classifyCameraHit(hit('left', 1250), center, ASPECT)
    const e = classifyCameraHit(hit('left', 1250), edge, ASPECT)
    expect(e.confidence).toBeLessThan(c.confidence)
  })
})

describe('classifyHit (fonte câmera)', () => {
  const settings = { source: 'camera' as const, sectors: [] }

  it('pedal é sempre bumbo', () => {
    expect(classifyHit(hit('pedal', 0), settings, 'snare').piece).toBe('kick')
  })

  it('sem câmera, usa a peça selecionada com confiança 0', () => {
    const d = classifyHit(hit('left', 0), settings, 'tom')
    expect(d.piece).toBe('tom')
    expect(d.confidence).toBe(0)
    expect(d.reason).toBe('camera-unavailable')
  })

  it('usa a peça decidida pela câmera', () => {
    const d = classifyHit(hit('left', 0), settings, 'snare', () => ({
      reason: 'camera-zone',
      piece: 'crash',
      zone: 'crash',
      confidence: 0.8,
    }))
    expect(d.piece).toBe('crash')
    expect(d.zone).toBe('crash')
  })
})

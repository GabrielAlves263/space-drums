import { describe, expect, it } from 'vitest'
import { OneEuroFilter } from '../oneEuro'
import { HAND_FILTER, HandSmoother } from '../smoothing'
import { TimeBuffer } from '../timeBuffer'
import { LANDMARK, estimateStickTip, extractRawBody, extractRawHands } from '../poseMath'
import type { RawLandmark } from '../poseMath'
import { percentile } from '../stats'
import { buildFixture, validateFixture } from '../fixture'
import type { CameraFrame } from '../types'

function frame(t: number): CameraFrame {
  return { timestampMs: t, hands: [], body: null, latencyMs: 40, degraded: false }
}

function pose(overrides: Record<number, RawLandmark>): RawLandmark[] {
  const base: RawLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }))
  for (const [i, lm] of Object.entries(overrides)) base[Number(i)] = lm
  return base
}

describe('TimeBuffer', () => {
  it('devolve o frame mais próximo dentro da tolerância e null fora dela', () => {
    const b = new TimeBuffer<CameraFrame>(500)
    for (let t = 0; t <= 300; t += 33) b.push(frame(t))
    expect(b.nearest(100, 16)?.timestampMs).toBe(99)
    expect(b.nearest(120, 16)?.timestampMs).toBe(132)
    expect(b.nearest(5000, 120)).toBeNull()
    expect(b.nearest(-500, 120)).toBeNull()
  })

  it('retém pelo menos a janela pedida e descarta o resto', () => {
    const b = new TimeBuffer<CameraFrame>(500)
    for (let t = 0; t <= 3000; t += 16) b.push(frame(t))
    const all = b.since(0)
    const first = all[0]
    expect(first && first.timestampMs).toBeGreaterThanOrEqual(2496 - 16)
    expect(all.length).toBeGreaterThanOrEqual(500 / 16)
    expect(b.latest()?.timestampMs).toBe(3000 - (3000 % 16))
  })

  it('since devolve em ordem cronológica e clear esvazia', () => {
    const b = new TimeBuffer<CameraFrame>(1000)
    for (let t = 0; t < 10; t++) b.push(frame(t * 10))
    expect(b.since(50).map((f) => f.timestampMs)).toEqual([50, 60, 70, 80, 90])
    b.clear()
    expect(b.latest()).toBeNull()
    expect(b.nearest(0, 100)).toBeNull()
  })
})

describe('OneEuroFilter / HandSmoother', () => {
  it('reduz jitter com a mão parada', () => {
    const f = new OneEuroFilter(HAND_FILTER)
    let rawVar = 0
    let outVar = 0
    for (let i = 0; i < 100; i++) {
      const noise = (i % 2 === 0 ? 1 : -1) * 0.004
      const out = f.filter(0.5 + noise, i * 16.7)
      if (i > 20) {
        rawVar += noise * noise
        outVar += (out - 0.5) ** 2
      }
    }
    expect(outVar).toBeLessThan(rawVar * 0.5)
  })

  it('estima a velocidade (unid/ms) de um movimento linear', () => {
    const s = new HandSmoother()
    let last = { vx: 0, vy: 0 }
    for (let i = 0; i < 30; i++) {
      const t = i * 16.7
      const x = 0.2 + 0.0005 * t // 0,0005 unid/ms
      last = s.update('left', { x, y: 0.5 }, { x: x - 0.05, y: 0.6 }, t)
    }
    expect(last.vx).toBeGreaterThan(0.0003)
    expect(last.vx).toBeLessThan(0.0006)
    expect(Math.abs(last.vy)).toBeLessThan(0.0001)
  })
})

describe('poseMath', () => {
  const lm = pose({
    [LANDMARK.LEFT_SHOULDER]: { x: 0.6, y: 0.4, visibility: 0.9 },
    [LANDMARK.RIGHT_SHOULDER]: { x: 0.4, y: 0.4, visibility: 0.95 },
    [LANDMARK.LEFT_ELBOW]: { x: 0.65, y: 0.6, visibility: 0.8 },
    [LANDMARK.LEFT_WRIST]: { x: 0.7, y: 0.5, visibility: 0.6 },
    [LANDMARK.RIGHT_ELBOW]: { x: 0.35, y: 0.6, visibility: 0.9 },
    [LANDMARK.RIGHT_WRIST]: { x: 0.3, y: 0.5, visibility: 0.1 },
  })

  it('usa lados anatômicos (15/13 = left) e confiança = mínimo(cotovelo, punho)', () => {
    const hands = extractRawHands(lm, 0.2)
    expect(hands.map((h) => h.side)).toEqual(['left']) // a direita ficou < 0,2
    expect(hands[0]?.confidence).toBeCloseTo(0.6)
    expect(hands[0]?.wrist.x).toBe(0.7)
  })

  it('calcula âncora do corpo e devolve null com ombros invisíveis', () => {
    const body = extractRawBody(lm, 0.5)
    expect(body?.chest.x).toBeCloseTo(0.5)
    expect(body?.chest.y).toBeCloseTo(0.4)
    expect(body?.shoulderWidth).toBeCloseTo(0.2)
    expect(body?.confidence).toBeCloseTo(0.9)
    const hidden = pose({})
    expect(extractRawBody(hidden, 0.5)).toBeNull()
  })

  it('estende cotovelo→punho pelo fator (1,5 = meio antebraço além do punho)', () => {
    const tip = estimateStickTip({ x: 0.4, y: 0.6 }, { x: 0.3, y: 0.4 }, 1.5)
    expect(tip.x).toBeCloseTo(0.25)
    expect(tip.y).toBeCloseTo(0.3)
  })
})

describe('stats / fixture', () => {
  it('percentil', () => {
    expect(percentile([], 95)).toBe(0)
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30)
    expect(percentile([10, 20, 30, 40, 50], 95)).toBeCloseTo(48)
  })

  it('buildFixture gera o schema do Apêndice A e passa na validação', () => {
    const frames = Array.from({ length: 31 }, (_, i) => ({
      ...frame(1000 + (i * 1000) / 30),
      hands: [
        {
          side: 'left' as const,
          wrist: { x: 0.3, y: 0.5 },
          elbow: { x: 0.4, y: 0.6 },
          confidence: 0.9,
          timestampMs: 1000 + (i * 1000) / 30,
          vx: 0,
          vy: 0,
        },
      ],
      body: { chest: { x: 0.5, y: 0.5 }, shoulderWidth: 0.3, confidence: 0.9 },
    }))
    const fx = buildFixture(frames)
    expect(fx.version).toBe('1.0')
    expect(fx.fps).toBeCloseTo(30, 0)
    expect(validateFixture(JSON.parse(JSON.stringify(fx)))).toEqual([])
    expect(validateFixture({ version: '1.0', fps: 30 })).not.toEqual([])
    expect(validateFixture({ version: '1.0', fps: 30, frames: [{ timestampMs: 1 }] })).not.toEqual([])
  })
})

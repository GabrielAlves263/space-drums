import { describe, expect, it } from 'vitest'
import { drawCameraOverlay } from '@/camera/overlay'
import { createFixtureCameraTracker } from '@/camera/fixtureTracker'
import type { CameraFixture } from '@/camera/fixture'
import type { CameraFrame, HandSample } from '@/camera/types'
import type { HitEvent } from '@/hardware/types'
import {
  DEFAULT_CAMERA_ZONES,
  ZONE_PIECE,
  classifyCameraHit,
  classifyZone,
  compensate,
  relativeToBody,
  zoneOfPoint,
  zonePoint,
} from '../cameraZones'
import type { CameraZoneConfig } from '../cameraZones'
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
        // mão direita indo da caixa para o tom (x cru diminui) a 0,0006/ms
        frames: [frame(t, [hand('right', 0.44, 0.6, t, -0.0006, 0)])],
      },
      { now: () => 0, loop: false, autoAdvance: false },
    )
    void tracker.start(undefined as never)
    tracker.advanceTo(1)
    const atFrame = classifyCameraHit(hit('right', 1), tracker, ASPECT)
    expect(atFrame.piece).toBe('snare')
    // 150 ms depois do frame: x = 0,44 − 0,09 = 0,35 → dx = 0,75 ombro (> dxSide) → tom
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
    const edge = play(stillFixture('left', 0.5 + 0.2 * (DEFAULT_CAMERA_ZONES.dxSide - 0.05), 0.6), 300)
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

describe('ride (faixa alta à direita do crash)', () => {
  it('classifyZone: dx > 0 acima da linha é ride, dx < 0 é crash', () => {
    expect(classifyZone({ dx: 0.2, dy: -1.2 })).toBe('ride')
    expect(classifyZone({ dx: -0.2, dy: -1.2 })).toBe('crash')
  })

  it('a zona ride toca a peça ride; a crash toca a peça crash', () => {
    expect(ZONE_PIECE.ride).toBe('ride')
    expect(ZONE_PIECE.crash).toBe('crash')
  })

  it('classifyCameraHit com a ponta na faixa alta, lado direito do baterista, devolve ride', () => {
    // dy ≈ -1,2 larguras de ombro e x cru menor que o peito (lado direito)
    const tracker = play(stillFixture('right', 0.4, 0.07), 300)
    const result = classifyCameraHit(hit('right', 1250), tracker, ASPECT)
    expect(result.reason).toBe('camera-zone')
    expect(result.zone).toBe('ride')
    expect(result.piece).toBe('ride')
  })

  it('o lado esquerdo da faixa alta devolve crash', () => {
    const tracker = play(stillFixture('left', 0.6, 0.07), 300)
    const result = classifyCameraHit(hit('left', 1250), tracker, ASPECT)
    expect(result.zone).toBe('crash')
    expect(result.piece).toBe('crash')
  })

  it('a faixa alta só tem crash e ride, para qualquer dx', () => {
    const cfg = DEFAULT_CAMERA_ZONES
    for (const dx of [-2, -cfg.dxSide, -0.01, 0, 0.01, cfg.dxSide, 2]) {
      expect(['crash', 'ride']).toContain(classifyZone({ dx, dy: cfg.dyHigh - 0.01 }, cfg))
    }
  })
})

describe('compensação da ponta da baqueta (stickOffsetY)', () => {
  const base = { ...DEFAULT_CAMERA_ZONES, dxSide: 0.45, dyHigh: -0.6, stickOffsetY: 0 }

  it('compensate subtrai stickOffsetY do dy e preserva o dx', () => {
    expect(compensate({ dx: 0.3, dy: -0.2 }, { ...base, stickOffsetY: 0.25 })).toEqual({
      dx: 0.3,
      dy: -0.45,
    })
    expect(compensate({ dx: 0.3, dy: -0.2 }, base)).toEqual({ dx: 0.3, dy: -0.2 })
  })

  it('o padrão não compensa e a linha alta é mais baixa que a antiga (-0,9)', () => {
    expect(DEFAULT_CAMERA_ZONES.stickOffsetY).toBe(0)
    expect(DEFAULT_CAMERA_ZONES.dyHigh).toBeGreaterThan(-0.9)
  })

  it('dyHigh maior (menos negativo) baixa a linha: um ponto que era snare vira faixa alta', () => {
    const rel = { dx: 0, dy: -0.7 }
    expect(classifyZone(rel, { ...base, dyHigh: -0.9 })).toBe('snare')
    expect(classifyZone(rel, { ...base, dyHigh: -0.6 })).toBe('ride')
  })

  it('stickOffsetY > 0 leva um ponto logo abaixo da linha para a faixa alta', () => {
    // dy = -0,5 está abaixo de dyHigh (-0,6): snare sem compensação.
    const p = { x: 0.5, y: 0.5 + (-0.5 * 0.2) / ASPECT }
    expect(zoneOfPoint(p, BODY, ASPECT, base).zone).toBe('snare')
    const withOffset = zoneOfPoint(p, BODY, ASPECT, { ...base, stickOffsetY: 0.2 })
    expect(withOffset.rel.dy).toBeCloseTo(-0.7)
    expect(withOffset.zone).toBe('ride')
  })

  it('classifyCameraHit usa o ponto compensado na zona e na confiança', () => {
    const y = 0.5 + (-0.5 * 0.2) / ASPECT // dy bruto -0,5, a 0,1 da linha
    // x = 0,45 → dx = 0,25: longe da divisória crash|ride (dx = 0), que tem confiança 0
    const tracker = play(stillFixture('right', 0.45, y), 300)
    const plain = classifyCameraHit(hit('right', 1250), tracker, ASPECT, base)
    expect(plain.zone).toBe('snare')

    const lifted = classifyCameraHit(hit('right', 1250), tracker, ASPECT, {
      ...base,
      stickOffsetY: 0.5, // dy compensado -1,0 → bem dentro da faixa alta
    })
    expect(lifted.zone).toBe('ride')
    // Perto da linha a confiança é menor do que bem dentro da zona.
    expect(lifted.confidence).toBeGreaterThan(plain.confidence)
  })
})

describe('overlay: faixa alta só com crash e ride', () => {
  interface Call {
    op: 'move' | 'line'
    x: number
    y: number
  }

  function drawWith(cfg: CameraZoneConfig) {
    const calls: Call[] = []
    const noop = () => {}
    const ctx = {
      clearRect: noop,
      setLineDash: noop,
      beginPath: noop,
      stroke: noop,
      fill: noop,
      fillText: noop,
      arc: noop,
      moveTo: (x: number, y: number) => calls.push({ op: 'move', x, y }),
      lineTo: (x: number, y: number) => calls.push({ op: 'line', x, y }),
    }
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
    const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement
    drawCameraOverlay(canvas, video, frame(0, [], BODY), cfg)
    // Pares move→line = segmentos.
    const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
    for (let i = 0; i + 1 < calls.length; i++) {
      const a = calls[i]
      const b = calls[i + 1]
      if (a?.op === 'move' && b?.op === 'line') {
        segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
      }
    }
    return segments
  }

  const W = 1280
  const H = 720
  const cfg: CameraZoneConfig = { dxSide: 0.45, dyHigh: -0.6, stickOffsetY: 0 }
  const yHigh = (0.5 + (cfg.dyHigh * 0.2) / ASPECT) * H
  const vertical = (segs: ReturnType<typeof drawWith>) => segs.filter((s) => s.x1 === s.x2)

  it('desenha só a divisória central acima da linha e ±dxSide só abaixo dela', () => {
    const vertical_ = vertical(drawWith(cfg))
    expect(vertical_).toHaveLength(3)

    // centro (crash | ride): de 0 até a linha
    const centerX = (1 - 0.5) * W
    const center = vertical_.find((s) => Math.abs(s.x1 - centerX) < 0.5)
    expect(center).toBeDefined()
    expect(center?.y1).toBe(0)
    expect(center?.y2).toBeCloseTo(yHigh)

    // ±dxSide: da linha até a base do vídeo
    const sides = vertical_.filter((s) => s !== center)
    expect(sides).toHaveLength(2)
    for (const side of sides) {
      expect(side.y1).toBeCloseTo(yHigh)
      expect(side.y2).toBe(H)
    }
  })

  it('stickOffsetY desce a linha e as divisórias junto, como a classificação', () => {
    const shifted = drawWith({ ...cfg, stickOffsetY: 0.3 })
    const expectedY = (0.5 + ((cfg.dyHigh + 0.3) * 0.2) / ASPECT) * H
    const horizontal = shifted.find((s) => s.y1 === s.y2 && s.x1 === 0 && s.x2 === W)
    expect(horizontal?.y1).toBeCloseTo(expectedY)
    expect(expectedY).toBeGreaterThan(yHigh)
  })
})

describe('snare maior, tom menor (dxSide)', () => {
  const cfg = DEFAULT_CAMERA_ZONES

  it('o novo dxSide é maior que o antigo (0,45)', () => {
    expect(cfg.dxSide).toBeGreaterThan(0.45)
  })

  it('dx = 0,55 agora é snare (antes era tom) e dx = 0,65 continua tom', () => {
    expect(classifyZone({ dx: 0.55, dy: 0.5 }, { ...cfg, dxSide: 0.45 })).toBe('tom')
    expect(classifyZone({ dx: 0.55, dy: 0.5 }, cfg)).toBe('snare')
    expect(classifyZone({ dx: 0.65, dy: 0.5 }, cfg)).toBe('tom')
  })

  it('a zona é simétrica: o hi-hat encolhe junto com o tom', () => {
    expect(classifyZone({ dx: -0.55, dy: 0.5 }, cfg)).toBe('snare')
    expect(classifyZone({ dx: -0.65, dy: 0.5 }, cfg)).toBe('hihat')
  })

  it('classifyCameraHit: mão em dx = 0,55 toca snare com confiança razoável', () => {
    // dx = 0,55 → x cru = 0,5 − 0,55 × 0,2 = 0,39 (lado direito do baterista)
    const tracker = play(stillFixture('right', 0.39, 0.62), 300)
    const result = classifyCameraHit(hit('right', 1250), tracker, ASPECT)
    expect(result.piece).toBe('snare')
    expect(result.confidence).toBeGreaterThan(0.1)
  })

  it('o centro da snare tem confiança máxima numa faixa maior que antes', () => {
    // Com margem de 0,3 ombro, dx até ±(dxSide − 0,3) já tem confiança plena.
    const tracker = play(stillFixture('left', 0.5, 0.62), 300)
    const center = classifyCameraHit(hit('left', 1250), tracker, ASPECT)
    expect(center.piece).toBe('snare')
    expect(center.confidence).toBeCloseTo(0.9, 1) // hand.confidence = 0,9
  })
})

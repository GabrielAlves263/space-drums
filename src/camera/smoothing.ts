import { OneEuroFilter } from './oneEuro'
import type { OneEuroConfig } from './oneEuro'
import type { BodyAnchor, HandSide, Point2D } from './types'

/** Unidades normalizadas (0..1): mãos rápidas chegam a ~3–5 unid/s. */
export const HAND_FILTER: OneEuroConfig = { minCutoff: 2.0, beta: 12, dCutoff: 1.0 }
export const BODY_FILTER: OneEuroConfig = { minCutoff: 1.0, beta: 1, dCutoff: 1.0 }
/** Sem dados por mais que isso → filtros e histórico recomeçam. */
export const GAP_RESET_MS = 250

interface TimedPoint {
  t: number
  x: number
  y: number
}

interface SideState {
  wx: OneEuroFilter
  wy: OneEuroFilter
  ex: OneEuroFilter
  ey: OneEuroFilter
  hist: TimedPoint[]
  lastT: number
}

function makeState(cfg: OneEuroConfig): SideState {
  return {
    wx: new OneEuroFilter(cfg),
    wy: new OneEuroFilter(cfg),
    ex: new OneEuroFilter(cfg),
    ey: new OneEuroFilter(cfg),
    hist: [],
    lastT: Number.NEGATIVE_INFINITY,
  }
}

function resetState(s: SideState): void {
  s.wx.reset()
  s.wy.reset()
  s.ex.reset()
  s.ey.reset()
  s.hist = []
}

export interface HandSmoothResult {
  wrist: Point2D
  elbow: Point2D
  /** unidades normalizadas por ms */
  vx: number
  vy: number
}

/** Suaviza punho/cotovelo (One Euro) e estima velocidade com até 3 frames. */
export class HandSmoother {
  private readonly cfg: OneEuroConfig
  private readonly states: Record<HandSide, SideState>

  constructor(cfg: OneEuroConfig = HAND_FILTER) {
    this.cfg = cfg
    this.states = { left: makeState(cfg), right: makeState(cfg) }
  }

  update(side: HandSide, wrist: Point2D, elbow: Point2D, tMs: number): HandSmoothResult {
    const st = this.states[side]
    if (tMs - st.lastT > GAP_RESET_MS) resetState(st)
    st.lastT = tMs

    const wx = st.wx.filter(wrist.x, tMs)
    const wy = st.wy.filter(wrist.y, tMs)
    const ex = st.ex.filter(elbow.x, tMs)
    const ey = st.ey.filter(elbow.y, tMs)

    st.hist.push({ t: tMs, x: wx, y: wy })
    if (st.hist.length > 3) st.hist.shift()

    let vx = 0
    let vy = 0
    const first = st.hist[0]
    const last = st.hist[st.hist.length - 1]
    if (first && last && last.t > first.t) {
      const dt = last.t - first.t
      vx = (last.x - first.x) / dt
      vy = (last.y - first.y) / dt
    }
    return {
      wrist: { ...wrist, x: wx, y: wy },
      elbow: { ...elbow, x: ex, y: ey },
      vx,
      vy,
    }
  }

  /** Recomeça os filtros (ex.: ao reiniciar a câmera). */
  reset(): void {
    resetState(this.states.left)
    resetState(this.states.right)
    this.states.left.lastT = Number.NEGATIVE_INFINITY
    this.states.right.lastT = Number.NEGATIVE_INFINITY
  }

  get config(): OneEuroConfig {
    return this.cfg
  }
}

/** Suaviza peito e largura dos ombros (corpo quase parado: corte baixo). */
export class BodySmoother {
  private readonly cx: OneEuroFilter
  private readonly cy: OneEuroFilter
  private readonly w: OneEuroFilter
  private lastT = Number.NEGATIVE_INFINITY

  constructor(cfg: OneEuroConfig = BODY_FILTER) {
    this.cx = new OneEuroFilter(cfg)
    this.cy = new OneEuroFilter(cfg)
    this.w = new OneEuroFilter(cfg)
  }

  update(body: BodyAnchor, tMs: number): BodyAnchor {
    if (tMs - this.lastT > GAP_RESET_MS) {
      this.cx.reset()
      this.cy.reset()
      this.w.reset()
    }
    this.lastT = tMs
    return {
      chest: {
        ...body.chest,
        x: this.cx.filter(body.chest.x, tMs),
        y: this.cy.filter(body.chest.y, tMs),
      },
      shoulderWidth: this.w.filter(body.shoulderWidth, tMs),
      confidence: body.confidence,
    }
  }
}

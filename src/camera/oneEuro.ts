export interface OneEuroConfig {
  /** Frequência de corte mínima (Hz). Menor = mais suave parado. */
  minCutoff: number
  /** Ganho da velocidade. Maior = menos atraso em movimento rápido. */
  beta: number
  /** Corte do filtro da derivada (Hz). */
  dCutoff: number
}

function alpha(cutoffHz: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz)
  return 1 / (1 + tau / dtSec)
}

/** Filtro One Euro (Casiez et al., 2012) para um sinal escalar. Tempo em ms. */
export class OneEuroFilter {
  private readonly cfg: OneEuroConfig
  private xPrev: number | null = null
  private dxPrev = 0
  private tPrev = 0

  constructor(cfg: OneEuroConfig) {
    this.cfg = cfg
  }

  filter(x: number, tMs: number): number {
    if (this.xPrev === null) {
      this.xPrev = x
      this.tPrev = tMs
      this.dxPrev = 0
      return x
    }
    const dt = (tMs - this.tPrev) / 1000
    if (dt <= 0) return this.xPrev
    const dx = (x - this.xPrev) / dt
    const aD = alpha(this.cfg.dCutoff, dt)
    const dxHat = aD * dx + (1 - aD) * this.dxPrev
    const cutoff = this.cfg.minCutoff + this.cfg.beta * Math.abs(dxHat)
    const a = alpha(cutoff, dt)
    const xHat = a * x + (1 - a) * this.xPrev
    this.xPrev = xHat
    this.dxPrev = dxHat
    this.tPrev = tMs
    return xHat
  }

  reset(): void {
    this.xPrev = null
    this.dxPrev = 0
    this.tPrev = 0
  }
}

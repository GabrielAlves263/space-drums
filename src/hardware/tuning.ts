import type { Tuning } from './types'

/** Valores de fábrica do firmware (SpaceDrum.ino). */
export const DEFAULT_TUNING: Tuning = {
  thresholdG: 0.65,
  refractoryMs: 45,
  windowMs: 120,
  jerkG: 0.06,
}

// O slider vai de 0 (pouco sensível) a 100 (muito sensível).
const LEAST_SENSITIVE_G = 3.0
const MOST_SENSITIVE_G = 0.5

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * Slider alto = mais sensível = limiar menor.
 * slider 0 -> 3,0 g | slider 100 -> 0,5 g
 */
export function thresholdFromSlider(slider: number): number {
  const t = clamp01(slider / 100)
  const g = LEAST_SENSITIVE_G - t * (LEAST_SENSITIVE_G - MOST_SENSITIVE_G)
  return Math.round(g * 1000) / 1000
}

/** Inverso de thresholdFromSlider, para semear o slider a partir do firmware. */
export function sliderFromThreshold(g: number): number {
  const t = (LEAST_SENSITIVE_G - g) / (LEAST_SENSITIVE_G - MOST_SENSITIVE_G)
  return Math.round(clamp01(t) * 100)
}

export function tuningFromSlider(slider: number): Tuning {
  return { ...DEFAULT_TUNING, thresholdG: thresholdFromSlider(slider) }
}

/** Slider que reproduz o limiar padrão do firmware (0,65 g -> 94). */
export const DEFAULT_THRESHOLD_SLIDER = sliderFromThreshold(DEFAULT_TUNING.thresholdG)

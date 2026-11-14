import type { BodyAnchor, HandSide, Point2D } from './types'

/** Índices do MediaPipe Pose (33 landmarks). */
export const LANDMARK = {
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
} as const

export interface RawLandmark {
  x: number
  y: number
  z?: number
  visibility?: number
}

export interface RawHand {
  side: HandSide
  wrist: Point2D
  elbow: Point2D
  confidence: number
}

const SIDES: ReadonlyArray<{ side: HandSide; elbow: number; wrist: number }> = [
  { side: 'left', elbow: LANDMARK.LEFT_ELBOW, wrist: LANDMARK.LEFT_WRIST },
  { side: 'right', elbow: LANDMARK.RIGHT_ELBOW, wrist: LANDMARK.RIGHT_WRIST },
]

function toPoint(l: RawLandmark): Point2D {
  const p: Point2D = { x: l.x, y: l.y, visibility: l.visibility ?? 0 }
  if (l.z !== undefined) p.z = l.z
  return p
}

/**
 * Mãos a partir dos landmarks de pose.
 *
 * Os lados do MediaPipe Pose são ANATÔMICOS (landmark 15 = punho esquerdo da
 * pessoa), desde que o frame enviado ao modelo seja o cru da câmera. Como o
 * espelhamento é só CSS/desenho, `side` sai correto com vídeo espelhado.
 * Mãos com confiança < minConfidence são descartadas.
 */
export function extractRawHands(
  lm: readonly RawLandmark[],
  minConfidence: number,
): RawHand[] {
  const out: RawHand[] = []
  for (const s of SIDES) {
    const elbow = lm[s.elbow]
    const wrist = lm[s.wrist]
    if (!elbow || !wrist) continue
    const confidence = Math.min(elbow.visibility ?? 0, wrist.visibility ?? 0)
    if (confidence < minConfidence) continue
    out.push({ side: s.side, wrist: toPoint(wrist), elbow: toPoint(elbow), confidence })
  }
  return out
}

/** Âncora do corpo; null se algum ombro estiver pouco visível. */
export function extractRawBody(
  lm: readonly RawLandmark[],
  minVisibility: number,
): BodyAnchor | null {
  const l = lm[LANDMARK.LEFT_SHOULDER]
  const r = lm[LANDMARK.RIGHT_SHOULDER]
  if (!l || !r) return null
  const confidence = Math.min(l.visibility ?? 0, r.visibility ?? 0)
  const shoulderWidth = Math.abs(r.x - l.x)
  if (confidence < minVisibility || shoulderWidth < 1e-3) return null
  return {
    chest: { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2, visibility: confidence },
    shoulderWidth,
    confidence,
  }
}

/** Estende a linha cotovelo→punho: tip = cotovelo + (punho − cotovelo) × extension. */
export function estimateStickTip(elbow: Point2D, wrist: Point2D, extension: number): Point2D {
  return {
    x: elbow.x + (wrist.x - elbow.x) * extension,
    y: elbow.y + (wrist.y - elbow.y) * extension,
  }
}

import type {
  BodyAnchor,
  CameraFrame,
  CameraTracker,
  HandSample,
  HandSide,
  Point2D,
} from '@/camera/types'
import type { HitEvent } from '@/hardware/types'
import type { PieceId } from '@/settings/pieces'

/**
 * Zonas da câmera (modo C). O módulo de câmera só entrega posições; quem decide
 * a peça é o app (docs/camera-integration.md §5).
 */
export type CameraZoneId = 'hihat' | 'snare' | 'tom' | 'crash' | 'ride'

/**
 * O kit atual não tem ride: a zona alta do lado direito também toca crash.
 * Quando existir a peça, basta trocar `ride` aqui.
 */
export const ZONE_PIECE: Record<CameraZoneId, PieceId> = {
  hihat: 'hihat',
  snare: 'snare',
  tom: 'tom',
  crash: 'crash',
  ride: 'crash',
}

export interface CameraZoneConfig {
  /** Meia-largura da zona central, em larguras de ombro. */
  dxSide: number
  /** Limite da zona alta; negativo = acima do peito, em larguras de ombro. */
  dyHigh: number
}

export const DEFAULT_CAMERA_ZONES: CameraZoneConfig = { dxSide: 0.45, dyHigh: -0.9 }

/** Largura de ombro de folga para confiança 100% (perto da borda a confiança cai). */
const FULL_CONFIDENCE_MARGIN = 0.3
const DEGRADED_PENALTY = 0.7

/** Frame mais velho que isso (em relação ao golpe) é tratado como câmera parada. */
export const CAMERA_MAX_AGE_MS = 300
/** Máximo que a velocidade extrapola a posição até o instante do golpe. */
export const CAMERA_MAX_EXTRAPOLATION_MS = 200
const MAX_BACKWARD_MS = 100
const HAND_DROPOUT_MS = 300
const FRAME_LOOKUP_TOLERANCE_MS = 120

export interface BodyRelative {
  dx: number
  dy: number
}

/**
 * Posição relativa ao corpo, em larguras de ombro.
 *
 * - `dx > 0` é o lado DIREITO do baterista (como no espelho/selfie e na imagem
 *   do kit: hi-hat à esquerda, tom à direita). A câmera de frente vê esse lado
 *   com x cru MENOR, por isso o sinal é invertido em relação ao x cru.
 * - `dy` é positivo abaixo do peito. A diferença vertical é convertida para a
 *   mesma unidade do eixo x com `aspect` (altura/largura do vídeo): as
 *   coordenadas são normalizadas por eixo, então 1 unidade em y não equivale a
 *   1 unidade em x (em 16:9, y vale 9/16).
 */
export function relativeToBody(p: Point2D, body: BodyAnchor, aspect: number): BodyRelative {
  const w = Math.max(body.shoulderWidth, 1e-6)
  return {
    dx: (body.chest.x - p.x) / w,
    dy: ((p.y - body.chest.y) * aspect) / w,
  }
}

/** Inversa de `relativeToBody`, para desenhar zonas sobre o vídeo (coords cruas). */
export function zonePoint(rel: BodyRelative, body: BodyAnchor, aspect: number): Point2D {
  const w = body.shoulderWidth
  return { x: body.chest.x - rel.dx * w, y: body.chest.y + (rel.dy * w) / aspect }
}

export function classifyZone(
  { dx, dy }: BodyRelative,
  cfg: CameraZoneConfig = DEFAULT_CAMERA_ZONES,
): CameraZoneId {
  if (dy < cfg.dyHigh) return dx < 0 ? 'crash' : 'ride'
  if (dx < -cfg.dxSide) return 'hihat'
  if (dx > cfg.dxSide) return 'tom'
  return 'snare'
}

/** Distância (em larguras de ombro) até a borda de zona mais próxima. */
export function zoneMargin(
  { dx, dy }: BodyRelative,
  cfg: CameraZoneConfig = DEFAULT_CAMERA_ZONES,
): number {
  const toHeight = Math.abs(dy - cfg.dyHigh)
  if (dy < cfg.dyHigh) return Math.min(toHeight, Math.abs(dx))
  return Math.min(toHeight, Math.abs(dx - cfg.dxSide), Math.abs(dx + cfg.dxSide))
}

/** Pontos representativos de cada zona, só para rótulos no overlay. */
export const ZONE_ANCHOR: Record<CameraZoneId, BodyRelative> = {
  hihat: { dx: -0.85, dy: 0.5 },
  snare: { dx: 0, dy: 0.5 },
  tom: { dx: 0.85, dy: 0.5 },
  crash: { dx: -0.5, dy: -1.4 },
  ride: { dx: 0.5, dy: -1.4 },
}

/** `left`/`right` são os ids dos slots do firmware (`d=left`, `d=right`). */
export function sideForDevice(device: string): HandSide | null {
  return device === 'left' || device === 'right' ? device : null
}

export type CameraTrackerView = Pick<CameraTracker, 'getLatest' | 'getFrameAt' | 'getHistory'>

export type CameraReason =
  | 'camera-zone'
  | 'camera-unavailable'
  | 'camera-no-hand'
  | 'camera-no-body'

export interface CameraClassification {
  reason: CameraReason
  piece?: PieceId
  zone?: CameraZoneId
  /** 0..1 */
  confidence: number
  /** Idade da amostra da mão em relação ao golpe (ms). */
  ageMs?: number
  degraded?: boolean
}

export type CameraClassifier = (hit: HitEvent) => CameraClassification

function findHand(
  frame: CameraFrame,
  history: readonly CameraFrame[],
  side: HandSide,
): HandSample | null {
  const direct = frame.hands.find((hand) => hand.side === side)
  if (direct) return direct
  // A mão some por alguns frames com frequência (oclusão, baixa confiança):
  // usa a última amostra recente antes de desistir.
  for (let i = history.length - 1; i >= 0; i--) {
    const candidate = history[i]
    if (!candidate || candidate.timestampMs > frame.timestampMs) continue
    if (frame.timestampMs - candidate.timestampMs > HAND_DROPOUT_MS) break
    const hand = candidate.hands.find((h) => h.side === side)
    if (hand) return hand
  }
  return null
}

function findBody(frame: CameraFrame, history: readonly CameraFrame[]): BodyAnchor | null {
  if (frame.body) return frame.body
  for (let i = history.length - 1; i >= 0; i--) {
    const body = history[i]?.body
    if (body) return body
  }
  return null
}

/**
 * Onde a ponta da baqueta estava no instante do golpe.
 *
 * A câmera chega 50–150 ms atrasada em relação ao IMU. Usa o frame mais
 * próximo de `tHit` e, como o frame mais novo costuma ser anterior ao golpe,
 * extrapola a posição pela velocidade da mão até `tHit`.
 */
export function classifyCameraHit(
  hit: HitEvent,
  view: CameraTrackerView,
  aspect: number,
  cfg: CameraZoneConfig = DEFAULT_CAMERA_ZONES,
): CameraClassification {
  const latest = view.getLatest()
  if (!latest || hit.time - latest.timestampMs > CAMERA_MAX_AGE_MS) {
    return { reason: 'camera-unavailable', confidence: 0 }
  }

  const side = sideForDevice(hit.device)
  if (!side) return { reason: 'camera-no-hand', confidence: 0 }

  const frame = view.getFrameAt(hit.time, FRAME_LOOKUP_TOLERANCE_MS) ?? latest
  const history = view.getHistory(1000)

  const hand = findHand(frame, history, side)
  if (!hand) return { reason: 'camera-no-hand', confidence: 0, degraded: frame.degraded }

  const body = findBody(frame, history)
  if (!body) return { reason: 'camera-no-body', confidence: 0, degraded: frame.degraded }

  const dt = Math.min(
    CAMERA_MAX_EXTRAPOLATION_MS,
    Math.max(-MAX_BACKWARD_MS, hit.time - hand.timestampMs),
  )
  const tip = hand.stickTip ?? hand.wrist
  const point: Point2D = { x: tip.x + hand.vx * dt, y: tip.y + hand.vy * dt }

  const rel = relativeToBody(point, body, aspect)
  const zone = classifyZone(rel, cfg)
  const margin = Math.min(1, zoneMargin(rel, cfg) / FULL_CONFIDENCE_MARGIN)
  const confidence = margin * hand.confidence * (frame.degraded ? DEGRADED_PENALTY : 1)

  return {
    reason: 'camera-zone',
    piece: ZONE_PIECE[zone],
    zone,
    confidence: Math.min(1, Math.max(0, confidence)),
    ageMs: hit.time - hand.timestampMs,
    degraded: frame.degraded,
  }
}

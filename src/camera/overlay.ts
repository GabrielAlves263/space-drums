import { pieceLabel } from '@/settings/pieces'
import {
  DEFAULT_CAMERA_ZONES,
  ZONE_ANCHOR,
  ZONE_PIECE,
  zonePoint,
} from '@/mapping/cameraZones'
import type { CameraZoneConfig, CameraZoneId } from '@/mapping/cameraZones'
import type { CameraFrame, HandSide } from './types'

export const HAND_COLOR: Record<HandSide, string> = { left: '#4da3ff', right: '#ff9f43' }
export const SIDE_LABEL: Record<HandSide, string> = { left: 'ESQ', right: 'DIR' }
const ZONES: CameraZoneId[] = ['hihat', 'snare', 'tom', 'crash', 'ride']

/**
 * Desenha landmarks e zonas sobre o vídeo. Os dados são crus; o espelhamento
 * (x' = 1 − x) é aplicado só aqui, porque o preview é exibido como selfie.
 */
export function drawCameraOverlay(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  frame: CameraFrame,
  cfg: CameraZoneConfig = DEFAULT_CAMERA_ZONES,
): void {
  const w = video.videoWidth
  const h = video.videoHeight
  if (w === 0 || h === 0) return
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)

  const aspect = h / w
  const px = (x: number) => (1 - x) * w
  const py = (y: number) => y * h
  const unit = Math.max(1, w / 640) // escala de traço/fonte com a resolução

  const body = frame.body
  if (body) {
    // As zonas valem para o ponto COMPENSADO (dy − stickOffsetY). Desenhadas
    // sobre a ponta/punho "crus", todas as linhas descem stickOffsetY.
    const raw = (dx: number, dy: number) => zonePoint({ dx, dy: dy + cfg.stickOffsetY }, body, aspect)
    const xAt = (dx: number) => px(raw(dx, 0).x)
    const yHigh = py(raw(0, cfg.dyHigh).y)

    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 2 * unit
    ctx.setLineDash([8 * unit, 8 * unit])
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    // Faixa alta: só crash | ride, separados por dx = 0.
    line(xAt(0), 0, xAt(0), yHigh)
    // Abaixo da linha: hi-hat | snare | tom, separados por ±dxSide.
    line(xAt(-cfg.dxSide), yHigh, xAt(-cfg.dxSide), h)
    line(xAt(cfg.dxSide), yHigh, xAt(cfg.dxSide), h)
    line(0, yHigh, w, yHigh)
    ctx.setLineDash([])

    ctx.font = `600 ${14 * unit}px system-ui, sans-serif`
    ctx.textAlign = 'center'
    for (const zone of ZONES) {
      const a = raw(ZONE_ANCHOR[zone].dx, ZONE_ANCHOR[zone].dy)
      ctx.fillText(pieceLabel(ZONE_PIECE[zone]), px(a.x), py(a.y))
    }
    ctx.beginPath()
    ctx.arc(px(body.chest.x), py(body.chest.y), 5 * unit, 0, Math.PI * 2)
    ctx.fill()
  }

  for (const hand of frame.hands) {
    const color = HAND_COLOR[hand.side]
    const tip = hand.stickTip
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 4 * unit
    ctx.beginPath()
    ctx.moveTo(px(hand.elbow.x), py(hand.elbow.y))
    ctx.lineTo(px(hand.wrist.x), py(hand.wrist.y))
    if (tip) ctx.lineTo(px(tip.x), py(tip.y))
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(px(hand.wrist.x), py(hand.wrist.y), 7 * unit, 0, Math.PI * 2)
    ctx.fill()
    if (tip) {
      ctx.beginPath()
      ctx.arc(px(tip.x), py(tip.y), 9 * unit, 0, Math.PI * 2)
      ctx.stroke()
      ctx.font = `700 ${14 * unit}px system-ui, sans-serif`
      ctx.textAlign = 'left'
      ctx.fillText(SIDE_LABEL[hand.side], px(tip.x) + 12 * unit, py(tip.y) - 8 * unit)
    }
  }
}

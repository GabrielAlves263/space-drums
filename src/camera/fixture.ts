import type { CameraFrame } from './types'

export interface CameraFixtureLabel {
  timestampMs: number
  piece: string
}

/** Schema do Apêndice A. */
export interface CameraFixture {
  version: '1.0'
  fps: number
  frames: CameraFrame[]
  labels?: CameraFixtureLabel[]
}

export function estimateFps(frames: readonly CameraFrame[]): number {
  const first = frames[0]
  const last = frames[frames.length - 1]
  if (!first || !last || frames.length < 2 || last.timestampMs <= first.timestampMs) return 0
  return ((frames.length - 1) / (last.timestampMs - first.timestampMs)) * 1000
}

export function buildFixture(
  frames: readonly CameraFrame[],
  labels?: CameraFixtureLabel[],
): CameraFixture {
  const fixture: CameraFixture = {
    version: '1.0',
    fps: Math.round(estimateFps(frames) * 10) / 10,
    frames: [...frames],
  }
  if (labels && labels.length > 0) fixture.labels = labels
  return fixture
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function checkPoint(p: unknown, path: string, errors: string[]): void {
  if (!isRecord(p) || !isNum(p.x) || !isNum(p.y)) errors.push(`${path}: ponto inválido`)
}

/** Valida um fixture; devolve a lista de erros (vazia = válido). Máx. 10 erros. */
export function validateFixture(data: unknown): string[] {
  const errors: string[] = []
  if (!isRecord(data)) return ['fixture não é um objeto']
  if (typeof data.version !== 'string') errors.push('version ausente')
  if (!isNum(data.fps) || data.fps <= 0) errors.push('fps inválido')
  const frames = data.frames
  if (!Array.isArray(frames)) return [...errors, 'frames ausente']
  frames.forEach((f: unknown, i: number) => {
    if (errors.length >= 10) return
    const p = `frames[${i}]`
    if (!isRecord(f)) {
      errors.push(`${p}: não é objeto`)
      return
    }
    if (!isNum(f.timestampMs)) errors.push(`${p}.timestampMs inválido`)
    if (!isNum(f.latencyMs)) errors.push(`${p}.latencyMs inválido`)
    if (typeof f.degraded !== 'boolean') errors.push(`${p}.degraded inválido`)
    if (!Array.isArray(f.hands)) {
      errors.push(`${p}.hands inválido`)
    } else {
      f.hands.forEach((h: unknown, j: number) => {
        const hp = `${p}.hands[${j}]`
        if (!isRecord(h)) {
          errors.push(`${hp}: não é objeto`)
          return
        }
        if (h.side !== 'left' && h.side !== 'right') errors.push(`${hp}.side inválido`)
        checkPoint(h.wrist, `${hp}.wrist`, errors)
        checkPoint(h.elbow, `${hp}.elbow`, errors)
        if (!isNum(h.confidence) || !isNum(h.vx) || !isNum(h.vy) || !isNum(h.timestampMs)) {
          errors.push(`${hp}: confidence/vx/vy/timestampMs inválidos`)
        }
      })
    }
    if (f.body !== null) {
      if (!isRecord(f.body) || !isNum(f.body.shoulderWidth) || !isNum(f.body.confidence)) {
        errors.push(`${p}.body inválido`)
      } else {
        checkPoint(f.body.chest, `${p}.body.chest`, errors)
      }
    }
  })
  return errors
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

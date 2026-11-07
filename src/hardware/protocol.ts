import type { DeviceStats, Tuning } from './types'

// ---------------------------------------------------------------------------
// Mensagens device -> host
// ---------------------------------------------------------------------------

export type DeviceMessage =
  | { type: 'boot'; device: string; fw: string }
  | { type: 'hello'; device: string; fw: string }
  | {
      type: 'imu'
      whoAmI: number
      address: number
      accelG: number
      gyroDps: number
      sampleRate: number
    }
  | { type: 'ready' }
  | {
      type: 'hit'
      device: string
      velocity: number
      timeUs: number
      peakG?: number
      yaw?: number
      pitch?: number
    }
  | { type: 'calStart'; samples: number }
  | {
      type: 'calOk'
      g: [number, number, number]
      normG: number
      yaw?: number
      pitch?: number
    }
  | { type: 'orientation'; yaw: number; pitch: number; normG?: number; still: boolean }
  | { type: 'pong'; seq: string; timeUs: number }
  | { type: 'cfg'; tuning: Tuning }
  | { type: 'stat'; stats: DeviceStats }
  | { type: 'err'; message: string }
  | { type: 'unknown'; raw: string }

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

function parseKv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const token of text.split(/\s+/)) {
    const eq = token.indexOf('=')
    if (eq > 0) out[token.slice(0, eq)] = token.slice(eq + 1)
  }
  return out
}

function num(value: string | undefined, fallback = NaN): number {
  if (value === undefined) return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function hex(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value.replace(/^0x/i, ''), 16)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** `8g` -> 8, `250dps` -> 250, `400` -> 400 */
function suffixed(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function parseHit(line: string, fallbackDevice: string): DeviceMessage | null {
  // Formato legado: HIT,velocidade,tempo
  if (line.startsWith('HIT,')) {
    const [, velocity, time] = line.split(',')
    const vel = num(velocity)
    const timeUs = num(time)
    if (!Number.isFinite(vel) || !Number.isFinite(timeUs)) return null
    return {
      type: 'hit',
      device: fallbackDevice,
      velocity: clamp(Math.round(vel), 0, 127),
      timeUs: Math.max(0, timeUs),
    }
  }

  // Formato atual: HIT d=left v=112 t=503563 peak=4.98
  const kv = parseKv(line)
  const velocity = num(kv.v)
  const timeUs = num(kv.t)
  if (!Number.isFinite(velocity) || !Number.isFinite(timeUs)) return null

  const peak = num(kv.peak)
  const yaw = num(kv.yaw)
  const pitch = num(kv.pitch)
  return {
    type: 'hit',
    device: kv.d || fallbackDevice,
    velocity: clamp(Math.round(velocity), 0, 127),
    timeUs: Math.max(0, timeUs),
    peakG: Number.isFinite(peak) ? peak : undefined,
    yaw: Number.isFinite(yaw) ? yaw : undefined,
    pitch: Number.isFinite(pitch) ? pitch : undefined,
  }
}

/**
 * Interpreta uma linha completa (sem \r\n).
 * `fallbackDevice` cobre o protocolo legado, que não trazia o campo d=.
 */
export function parseLine(
  rawLine: string,
  fallbackDevice = 'left',
): DeviceMessage | null {
  const line = rawLine.trim()
  if (!line) return null

  if (line === 'SPACEDRUM_READY') return { type: 'ready' }

  if (line.startsWith('BOOT')) {
    const kv = parseKv(line)
    return { type: 'boot', device: kv.id || fallbackDevice, fw: kv.fw ?? '' }
  }

  if (line.startsWith('HELLO')) {
    const kv = parseKv(line)
    return { type: 'hello', device: kv.id || fallbackDevice, fw: kv.fw ?? '' }
  }

  if (line.startsWith('IMU')) {
    const kv = parseKv(line)
    return {
      type: 'imu',
      whoAmI: hex(kv.who) ?? 0,
      address: hex(kv.addr) ?? 0,
      accelG: suffixed(kv.accel) ?? 0,
      gyroDps: suffixed(kv.gyro) ?? 0,
      sampleRate: suffixed(kv.fs) ?? 0,
    }
  }

  if (line.startsWith('HIT')) return parseHit(line, fallbackDevice)

  if (line.startsWith('CAL start')) {
    const kv = parseKv(line)
    return { type: 'calStart', samples: num(kv.n, 0) }
  }

  if (line.startsWith('CAL ok')) {
    const kv = parseKv(line)
    const parts = (kv.g ?? '').split(',').map(Number)
    const g: [number, number, number] = [
      Number.isFinite(parts[0]) ? parts[0] : 0,
      Number.isFinite(parts[1]) ? parts[1] : 0,
      Number.isFinite(parts[2]) ? parts[2] : 0,
    ]
    const yaw = num(kv.yaw)
    const pitch = num(kv.pitch)
    return {
      type: 'calOk',
      g,
      normG: num(kv['|g|'], Math.hypot(...g)),
      yaw: Number.isFinite(yaw) ? yaw : undefined,
      pitch: Number.isFinite(pitch) ? pitch : undefined,
    }
  }

  if (line.startsWith('ORI')) {
    // ORI yaw=-12.4 pitch=3.1 |g|=0.998 still=0
    const kv = parseKv(line)
    const normG = num(kv['|g|'])
    return {
      type: 'orientation',
      yaw: num(kv.yaw, 0),
      pitch: num(kv.pitch, 0),
      normG: Number.isFinite(normG) ? normG : undefined,
      still: kv.still === '1' || kv.still === 'true',
    }
  }

  if (line.startsWith('PONG')) {
    const kv = parseKv(line)
    return { type: 'pong', seq: kv.n ?? '', timeUs: num(kv.t, 0) }
  }

  if (line.startsWith('CFG ok')) {
    const kv = parseKv(line)
    return {
      type: 'cfg',
      tuning: {
        thresholdG: num(kv.thr, 0.65),
        refractoryMs: num(kv.refr, 45),
        windowMs: num(kv.win, 120),
        jerkG: num(kv.jerk, 0.06),
      },
    }
  }

  if (line.startsWith('STAT')) {
    const kv = parseKv(line)
    return {
      type: 'stat',
      stats: {
        upSeconds: num(kv.up, 0),
        hits: num(kv.hits, 0),
        txDrop: num(kv.txdrop, 0),
        i2cErrors: num(kv.i2c, 0),
      },
    }
  }

  if (line.startsWith('ERR')) {
    return { type: 'err', message: line.slice(3).trim() }
  }

  return { type: 'unknown', raw: line }
}

// ---------------------------------------------------------------------------
// Comandos host -> device
// ---------------------------------------------------------------------------

export const commands = {
  ping: (seq: string | number) => `PING n=${seq}`,
  hello: () => 'HELLO',
  cfg: (tuning: Tuning) =>
    `CFG thr=${tuning.thresholdG.toFixed(3)} refr=${Math.round(tuning.refractoryMs)} ` +
    `win=${Math.round(tuning.windowMs)} jerk=${tuning.jerkG.toFixed(3)}`,
  calibrate: () => 'CAL',
  stat: () => 'STAT?',
  orientation: () => 'ORI?',
}

// ---------------------------------------------------------------------------
// Aritmética de clock
// ---------------------------------------------------------------------------

export interface UnwrapState {
  last: number
  started: boolean
}

export function createUnwrap(): UnwrapState {
  return { last: 0, started: false }
}

export function resetUnwrap(state: UnwrapState): void {
  state.last = 0
  state.started = false
}

const U32 = 0x1_0000_0000

/**
 * O firmware manda `micros()` como uint32, que dá a volta a cada ~71 min.
 * Reconstrói um contador monotônico escolhendo sempre o candidato mais
 * próximo da última leitura.
 */
export function unwrapMicros(state: UnwrapState, raw: number): number {
  if (!state.started) {
    state.started = true
    state.last = raw
    return raw
  }

  const base = state.last - (state.last % U32)
  let candidate = base + raw
  if (candidate - state.last > U32 / 2) candidate -= U32
  if (state.last - candidate > U32 / 2) candidate += U32

  state.last = candidate
  return candidate
}

// ---------------------------------------------------------------------------
// Quebra de chunks em linhas
// ---------------------------------------------------------------------------

export class LineSplitter {
  private buffer = ''

  push(chunk: string): string[] {
    this.buffer += chunk
    const lines: string[] = []

    for (;;) {
      const match = /[\r\n]/.exec(this.buffer)
      if (!match) break

      const index = match.index
      const line = this.buffer.slice(0, index)
      const skip =
        this.buffer[index] === '\r' && this.buffer[index + 1] === '\n' ? 2 : 1
      this.buffer = this.buffer.slice(index + skip)
      if (line.length > 0) lines.push(line)
    }

    // Linha sem terminador maior que isso é lixo: evita crescer sem limite.
    if (this.buffer.length > 512) this.buffer = ''
    return lines
  }

  reset(): void {
    this.buffer = ''
  }
}

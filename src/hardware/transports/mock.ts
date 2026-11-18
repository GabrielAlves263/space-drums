import type { SerialTransport, SimulateHitOptions } from '../types'
import { DEFAULT_TUNING } from '../tuning'
import type { Tuning } from '../types'

const FW_VERSION = '0.2.0'
const BOOT_DELAY_MS = 120
const REPLY_DELAY_MS = 4
const CAL_DURATION_MS = 1100

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Firmware falso que fala exatamente o mesmo protocolo do .ino, para
 * desenvolver e testar a interface sem a placa na mesa.
 */
export class MockTransport implements SerialTransport {
  readonly kind = 'mock' as const
  readonly device: string

  private opened = false
  private startMs = 0
  private dataListeners = new Set<(chunk: string) => void>()
  private closeListeners = new Set<(reason: string) => void>()
  private timers = new Set<number>()
  private tuning: Tuning = { ...DEFAULT_TUNING }
  private hits = 0
  private yaw = 0
  private pitch = 0

  constructor(device = 'left') {
    this.device = device
  }

  get writable(): boolean {
    return this.opened
  }

  async open(): Promise<void> {
    if (this.opened) return
    this.opened = true
    this.startMs = performance.now()
    this.later(() => this.sendBoot(), BOOT_DELAY_MS)
  }

  async close(): Promise<void> {
    this.opened = false
    for (const timer of this.timers) window.clearTimeout(timer)
    this.timers.clear()
    this.dataListeners.clear()
    this.closeListeners.clear()
  }

  async write(line: string): Promise<void> {
    if (!this.opened) throw new Error('dispositivo simulado desconectado')
    this.handleCommand(line.trim())
  }

  onData(listener: (chunk: string) => void): () => void {
    this.dataListeners.add(listener)
    return () => {
      this.dataListeners.delete(listener)
    }
  }

  onClose(listener: (reason: string) => void): () => void {
    this.closeListeners.add(listener)
    return () => {
      this.closeListeners.delete(listener)
    }
  }

  /** Injeta um golpe, como se a baqueta tivesse batido. */
  simulateHit(options: SimulateHitOptions = {}): void {
    if (!this.opened) return

    const v = clamp(
      Math.round(options.velocity ?? 28 + Math.random() * 95),
      1,
      127,
    )

    // Inverso da curva de velocity do firmware: 127 * t^0.6
    const t = Math.pow(v / 127, 1 / 0.6)
    const peak = this.tuning.thresholdG + t * (6.0 - this.tuning.thresholdG)

    if (options.yaw !== undefined) this.yaw = clamp(options.yaw, -180, 180)
    if (options.pitch !== undefined) this.pitch = clamp(options.pitch, -90, 90)

    this.hits++
    this.emit(
      `HIT d=${this.device} v=${v} t=${this.micros()} peak=${peak.toFixed(2)} ` +
        `yaw=${this.yaw.toFixed(1)} pitch=${this.pitch.toFixed(1)}`,
      false,
    )
  }

  private micros(): number {
    return Math.round((performance.now() - this.startMs) * 1000)
  }

  private sendBoot(): void {
    this.emit(`BOOT SPACEDRUM fw=${FW_VERSION} id=${this.device}`)
    this.emit(this.imuLine())
    this.emit('SPACEDRUM_READY')
  }

  private imuLine(): string {
    return 'IMU who=0x70 addr=0x68 accel=8g gyro=2000dps fs=400'
  }

  private cfgLine(): string {
    return (
      `CFG ok thr=${this.tuning.thresholdG.toFixed(3)} ` +
      `refr=${Math.round(this.tuning.refractoryMs)} ` +
      `win=${Math.round(this.tuning.windowMs)} ` +
      `jerk=${this.tuning.jerkG.toFixed(3)}`
    )
  }

  private handleCommand(line: string): void {
    const parts = line.split(/\s+/)
    const verb = (parts[0] ?? '').toUpperCase()

    switch (verb) {
      case 'PING': {
        const seq = /n=(\S+)/.exec(line)?.[1] ?? '0'
        this.emit(`PONG n=${seq} t=${this.micros()}`)
        return
      }

      case 'HELLO':
        this.emit(`HELLO id=${this.device} fw=${FW_VERSION}`)
        this.emit(this.imuLine())
        this.emit(this.cfgLine())
        this.emit('SPACEDRUM_READY')
        return

      case 'CFG':
        this.applyCfg(line)
        this.emit(this.cfgLine())
        return

      case 'CAL':
        this.emit('CAL start n=400')
        this.later(() => {
          this.yaw = 0
          this.pitch = 0
          this.emit('CAL ok g=0.021,-0.004,0.998 |g|=0.998 yaw=0.0 pitch=0.0')
        }, CAL_DURATION_MS)
        return

      case 'ORI?':
        this.emit(`ORI yaw=${this.yaw.toFixed(1)} pitch=${this.pitch.toFixed(1)} |g|=1.000`)
        return

      case 'STAT?': {
        const up = Math.round((performance.now() - this.startMs) / 1000)
        this.emit(`STAT up=${up} hits=${this.hits} txdrop=0 i2c=0`)
        return
      }

      default:
        this.emit(`ERR cmd ${verb}`)
    }
  }

  private applyCfg(line: string): void {
    const read = (key: string): number | undefined => {
      const match = new RegExp(`${key}=([-\\d.]+)`).exec(line)
      if (!match) return undefined
      const value = Number(match[1])
      return Number.isFinite(value) ? value : undefined
    }

    const thr = read('thr')
    const refr = read('refr')
    const win = read('win')
    const jerk = read('jerk')

    if (thr !== undefined) this.tuning.thresholdG = clamp(thr, 0.05, 8)
    if (refr !== undefined) this.tuning.refractoryMs = clamp(refr, 0, 1000)
    if (win !== undefined) this.tuning.windowMs = clamp(win, 10, 500)
    if (jerk !== undefined) this.tuning.jerkG = clamp(jerk, 0, 2)
  }

  private later(fn: () => void, delay: number): void {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer)
      if (this.opened) fn()
    }, delay)
    this.timers.add(timer)
  }

  private emit(line: string, delayed = true): void {
    if (!this.opened) return
    if (delayed) {
      this.later(() => this.emitNow(line), REPLY_DELAY_MS)
      return
    }
    this.emitNow(line)
  }

  private emitNow(line: string): void {
    const chunk = `${line}\r\n`
    for (const listener of this.dataListeners) listener(chunk)
  }
}

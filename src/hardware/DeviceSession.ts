import {
  LineSplitter,
  commands,
  createUnwrap,
  parseLine,
  resetUnwrap,
  unwrapMicros,
  type DeviceMessage,
  type UnwrapState,
} from './protocol'
import { DEFAULT_TUNING } from './tuning'
import type {
  CalibrationResult,
  CalibrationInfo,
  DeviceSessionStatus,
  HitEvent,
  SerialTransport,
  SimulateHitOptions,
  Tuning,
} from './types'

const PING_INTERVAL_MS = 4000
/** Depois de abrir a porta a placa reinicia; espera o boot antes de pingar. */
const PING_BURST_DELAYS = [900, 1800, 2800, 4000]
const STALE_AFTER_MS = 12000
const CAL_WATCHDOG_MS = 6000
/** Janela em que um ORI? antigo (enviado antes do CAL ok) é descartado. */
const CAL_ORI_SETTLE_MS = 300

export interface DeviceSessionCallbacks {
  onStatus: (status: DeviceSessionStatus) => void
  onHit: (hit: HitEvent) => void
  onLog?: (direction: 'in' | 'out' | 'info', text: string) => void
  onCalibration?: (result: CalibrationResult) => void
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Uma placa = uma sessão. Cuida do handshake, do sincronismo de clock
 * (PING/PONG) e traduz HIT (timestamp do device) para performance.now().
 */
export class DeviceSession {
  readonly slot: string
  readonly transport: SerialTransport

  private readonly label: string
  private readonly callbacks: DeviceSessionCallbacks
  private readonly splitter = new LineSplitter()
  private readonly unwrap: UnwrapState = createUnwrap()
  private unsubs: Array<() => void> = []
  private timers = new Set<number>()
  private heartbeat: number | null = null

  private status: DeviceSessionStatus
  private tuning: Tuning = { ...DEFAULT_TUNING }
  private opened = false
  private closing = false
  private closed = false

  private pingSeq = 0
  private pendingPings = new Map<string, number>()
  private clockSamples: Array<{ rtt: number; offset: number }> = []
  private clockOffsetMs = 0
  private clockSynced = false
  private lastPongAt = 0
  private openedAt = 0
  private helloRetries = 0
  private lastCalOkAt = 0

  constructor(
    slot: string,
    label: string,
    transport: SerialTransport,
    callbacks: DeviceSessionCallbacks,
  ) {
    this.slot = slot
    this.label = label
    this.transport = transport
    this.callbacks = callbacks
    this.status = {
      slot,
      label,
      device: slot,
      phase: 'connecting',
      transport: transport.kind,
      clockSynced: false,
    }
  }

  get snapshot(): DeviceSessionStatus {
    return this.status
  }

  get isReady(): boolean {
    return this.status.phase === 'ready' || this.status.phase === 'stale'
  }

  async open(): Promise<void> {
    if (this.opened) return
    this.opened = true
    this.closing = false
    this.closed = false

    this.unsubs.push(this.transport.onData((chunk) => this.handleChunk(chunk)))
    this.unsubs.push(this.transport.onClose((reason) => this.handleClose(reason)))

    try {
      await this.transport.open()
    } catch (error) {
      this.patch({ phase: 'error', error: messageOf(error) })
      this.cleanup()
      this.opened = false
      throw error
    }

    this.patch({ phase: 'connected', error: undefined })
    this.log('info', `porta aberta (${this.transport.kind}), pedindo HELLO`)

    this.openedAt = performance.now()
    this.helloRetries = 0
    this.send(commands.hello())
    for (const delay of PING_BURST_DELAYS) this.schedulePing(delay)

    this.heartbeat = window.setInterval(() => this.heartbeatTick(), PING_INTERVAL_MS)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.closing = true
    this.cleanup()
    this.opened = false
    try {
      await this.transport.close()
    } catch {
      /* já caiu */
    }
    this.patch({ phase: 'closed' })
  }

  /** Guarda o ajuste e envia ao firmware se ele já estiver pronto. */
  applyTuning(tuning: Tuning): void {
    this.tuning = { ...tuning }
    if (this.isReady) this.send(commands.cfg(this.tuning))
  }

  calibrate(): boolean {
    if (!this.isReady) return false
    // Erro de uma tentativa anterior não pode continuar aparecendo no painel.
    this.patch({ calibration: { active: true }, error: undefined })
    this.send(commands.calibrate())
    this.schedule(() => {
      if (!this.status.calibration?.active) return
      this.patch({ calibration: { active: false }, error: 'calibração sem resposta' })
      this.log('info', 'calibração abortada por timeout')
    }, CAL_WATCHDOG_MS)
    return true
  }

  requestStats(): void {
    if (this.isReady) this.send(commands.stat())
  }

  /** Leitura pontual de yaw/pitch para o painel de mapeamento. */
  requestOrientation(): void {
    if (this.isReady) this.send(commands.orientation())
  }

  simulateHit(options?: SimulateHitOptions): boolean {
    if (!this.transport.simulateHit) return false
    this.transport.simulateHit(options)
    return true
  }

  // -------------------------------------------------------------------------
  // Recepção
  // -------------------------------------------------------------------------

  private handleChunk(chunk: string): void {
    for (const line of this.splitter.push(chunk)) {
      this.log('in', line)
      const message = parseLine(line, this.slot)
      if (message) this.handleMessage(message)
    }
  }

  private handleMessage(message: DeviceMessage): void {
    switch (message.type) {
      case 'boot':
        // Placa reiniciou (a abertura da porta derruba o C3): zera o clock.
        this.resetClock()
        this.openedAt = performance.now()
        this.helloRetries = 0
        this.patch({ device: message.device, fw: message.fw || this.status.fw })
        break

      case 'hello':
        this.patch({ device: message.device, fw: message.fw || this.status.fw })
        break

      case 'imu':
        this.patch({
          whoAmI: message.whoAmI,
          address: message.address,
          accelG: message.accelG,
          sampleRate: message.sampleRate,
        })
        break

      case 'ready':
        this.helloRetries = 0
        this.patch({
          phase: 'ready',
          error: undefined,
          calibration: this.status.calibration?.active
            ? this.status.calibration
            : { active: false },
        })
        this.lastPongAt = performance.now()
        // Reaplica o ajuste do host: a placa pode ter reiniciado.
        this.send(commands.cfg(this.tuning))
        this.schedulePing(150)
        break

      case 'hit':
        this.handleHit(message)
        break

      case 'calStart':
        this.patch({ calibration: { active: true }, error: undefined })
        this.log('info', `calibrando com ${message.samples} amostras`)
        break

      case 'calOk': {
        const calibration: CalibrationInfo = {
          active: false,
          g: message.g,
          normG: message.normG,
          yaw: message.yaw,
          pitch: message.pitch,
        }
        const now = performance.now()
        this.lastCalOkAt = now
        // O firmware zerou a referência: reflete isso na hora no painel, sem
        // esperar o próximo ORI? (que pode levar até 250 ms).
        this.patch({
          calibration,
          error: undefined,
          ...(message.yaw !== undefined && message.pitch !== undefined
            ? {
                orientation: {
                  yaw: message.yaw,
                  pitch: message.pitch,
                  normG: message.normG,
                  at: now,
                },
              }
            : {}),
        })
        this.callbacks.onCalibration?.({
          device: this.status.device,
          g: message.g,
          normG: message.normG,
          yaw: message.yaw,
          pitch: message.pitch,
        })
        break
      }

      case 'orientation':
        // Uma resposta ORI? enviada antes do CAL ok pode chegar depois dele e
        // devolver o yaw antigo por um instante. Ignora essa janela curta.
        if (performance.now() - this.lastCalOkAt < CAL_ORI_SETTLE_MS) break
        this.patch({
          orientation: {
            yaw: message.yaw,
            pitch: message.pitch,
            normG: message.normG,
            still: message.still,
            at: performance.now(),
          },
        })
        break

      case 'pong':
        this.handlePong(message.seq, message.timeUs)
        break

      case 'cfg':
        this.tuning = { ...message.tuning }
        break

      case 'stat':
        this.patch({ stats: message.stats })
        break

      case 'err':
        this.log('info', `erro: ${message.message}`)
        if (message.message.includes('cal')) {
          this.patch({ calibration: { active: false }, error: message.message })
        }
        break

      case 'unknown':
        break
    }
  }

  private handleHit(message: Extract<DeviceMessage, { type: 'hit' }>): void {
    const deviceTimeUs = unwrapMicros(this.unwrap, message.timeUs)
    const now = performance.now()

    // Sem sincronismo, o melhor palpite é a chegada. Com sincronismo, usa o
    // timestamp do firmware para descontar o atraso da USB.
    let time = now
    if (this.clockSynced) {
      const predicted = deviceTimeUs / 1000 - this.clockOffsetMs
      time = Math.min(now + 20, Math.max(now - 250, predicted))
    }

    const hit: HitEvent = {
      // O slot escolhido na interface manda: o id do firmware (`d=`) vem
      // compilado e toda placa gravada com o padrão se anuncia como "left".
      device: this.slot,
      velocity: message.velocity,
      time,
      peakG: message.peakG,
      yaw: message.yaw,
      pitch: message.pitch,
      deviceTimeUs,
    }

    this.callbacks.onHit(hit)
  }

  // -------------------------------------------------------------------------
  // Sincronismo de clock
  // -------------------------------------------------------------------------

  private schedulePing(delay: number): void {
    this.schedule(() => this.ping(), delay)
  }

  private ping(): void {
    if (!this.opened) return

    const seq = String(++this.pingSeq)
    this.pendingPings.set(seq, performance.now())
    this.send(commands.ping(seq))

    if (this.pendingPings.size > 8) {
      const oldest = this.pendingPings.keys().next().value
      if (oldest !== undefined) this.pendingPings.delete(oldest)
    }
  }

  private handlePong(seq: string, rawTimeUs: number): void {
    const sentAt = this.pendingPings.get(seq)
    if (sentAt === undefined) return
    this.pendingPings.delete(seq)

    const now = performance.now()
    const rtt = now - sentAt
    const deviceUs = unwrapMicros(this.unwrap, rawTimeUs)

    // O device carimbou o PONG a meio caminho do round trip.
    const offset = deviceUs / 1000 - (sentAt + rtt / 2)

    this.lastPongAt = now
    this.clockSamples.push({ rtt, offset })
    // Só as amostras de menor RTT: as atrasadas pela USB só pioram a estimativa.
    this.clockSamples.sort((a, b) => a.rtt - b.rtt)
    if (this.clockSamples.length > 8) this.clockSamples.length = 8

    const offsets = this.clockSamples.map((sample) => sample.offset).sort((a, b) => a - b)
    this.clockOffsetMs = offsets[Math.floor(offsets.length / 2)]
    this.clockSynced = this.clockSamples.length >= 3

    this.patch({
      rttMs: Math.round(rtt * 10) / 10,
      clockSynced: this.clockSynced,
      phase: this.status.phase === 'stale' ? 'ready' : this.status.phase,
    })

    // Um PONG prova que a placa está viva. Se o READY do boot passou antes de
    // a porta ficar pronta, pede o estado de novo em vez de ficar esperando.
    if (this.status.phase === 'connected' && this.helloRetries < 4) {
      this.helloRetries++
      this.send(commands.hello())
    }
  }

  private heartbeatTick(): void {
    if (!this.opened) return
    if (this.status.phase === 'closed' || this.status.phase === 'error') return

    this.ping()

    const now = performance.now()
    const silentFor = now - this.lastPongAt

    if (this.status.phase === 'ready' && this.lastPongAt > 0 && silentFor > STALE_AFTER_MS) {
      this.patch({ phase: 'stale' })
      this.log('info', 'firmware parou de responder ao PING')
    }

    // Nada de spinner eterno: se nem o PING volta, a porta está errada.
    if (
      this.status.phase === 'connected' &&
      this.lastPongAt === 0 &&
      now - this.openedAt > 10000
    ) {
      this.patch({
        phase: 'error',
        error: 'firmware não respondeu ao PING/HELLO (confira USB CDC On Boot)',
      })
      this.log('info', 'sem resposta após 10 s')
    }
  }

  private resetClock(): void {
    resetUnwrap(this.unwrap)
    this.pendingPings.clear()
    this.clockSamples = []
    this.clockOffsetMs = 0
    this.clockSynced = false
    // Zero = "ainda não recebi PONG desde o boot", usado pelo watchdog.
    this.lastPongAt = 0
    this.patch({ rttMs: undefined, clockSynced: false })
  }

  // -------------------------------------------------------------------------
  // Infra
  // -------------------------------------------------------------------------

  private send(command: string): void {
    this.log('out', command)
    void this.transport.write(command).catch((error: unknown) => {
      this.log('info', `falha ao enviar: ${messageOf(error)}`)
    })
  }

  private schedule(fn: () => void, delay: number): void {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer)
      fn()
    }, delay)
    this.timers.add(timer)
  }

  private handleClose(reason: string): void {
    if (this.closing) return
    this.closing = true
    this.cleanup()
    this.opened = false
    this.patch({ phase: 'error', error: reason })
  }

  private cleanup(): void {
    for (const unsubscribe of this.unsubs) unsubscribe()
    this.unsubs = []
    for (const timer of this.timers) window.clearTimeout(timer)
    this.timers.clear()
    if (this.heartbeat !== null) {
      window.clearInterval(this.heartbeat)
      this.heartbeat = null
    }
    this.splitter.reset()
  }

  private patch(partial: Partial<DeviceSessionStatus>): void {
    this.status = { ...this.status, ...partial, label: this.label }
    this.callbacks.onStatus(this.status)
  }

  private log(direction: 'in' | 'out' | 'info', text: string): void {
    // PONG a cada 4 s e ORI? a cada 250 ms poluem o painel sem informar nada.
    if (direction === 'in' && text.startsWith('PONG')) return
    if (direction === 'in' && text.startsWith('ORI ')) return
    if (direction === 'out' && text === 'ORI?') return
    this.callbacks.onLog?.(direction, text)
  }
}

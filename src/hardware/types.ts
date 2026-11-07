/** Contrato comum a qualquer transporte de bytes do dispositivo. */
export type TransportKind = 'web-serial' | 'mock'

export interface SerialTransport {
  readonly kind: TransportKind
  readonly writable: boolean
  open(): Promise<void>
  close(): Promise<void>
  /** Envia uma linha (o transporte acrescenta o \n). */
  write(line: string): Promise<void>
  /** Bytes recebidos. Podem chegar em pedaços: quem escuta deve acumular. */
  onData(listener: (chunk: string) => void): () => void
  onClose(listener: (reason: string) => void): () => void
  /** Só o transporte de demonstração implementa. */
  simulateHit?(velocity?: number): void
}

export type SessionPhase =
  | 'connecting'
  | 'connected'
  | 'ready'
  | 'stale'
  | 'error'
  | 'closed'

export interface CalibrationInfo {
  active: boolean
  g?: [number, number, number]
  normG?: number
}

export interface DeviceStats {
  upSeconds: number
  hits: number
  txDrop: number
  i2cErrors: number
}

export interface DeviceSessionStatus {
  /** Posição na interface: left/right/pedal. */
  slot: string
  label: string
  /** Id que o firmware reporta (pode divergir do slot). */
  device: string
  phase: SessionPhase
  transport: TransportKind
  fw?: string
  whoAmI?: number
  address?: number
  accelG?: number
  sampleRate?: number
  rttMs?: number
  clockSynced: boolean
  error?: string
  calibration?: CalibrationInfo
  stats?: DeviceStats
}

export interface HitEvent {
  device: string
  /** 0..127 */
  velocity: number
  /**
   * Instante do golpe no relógio do host (performance.now), já compensado
   * pelo sincronismo PING/PONG. Sem sincronismo, é o instante de chegada.
   */
  time: number
  peakG?: number
  /** Timestamp do firmware em µs, com o wrap de 32 bits desembrulhado. */
  deviceTimeUs: number
}

export interface Tuning {
  /** Limiar em g sobre |a - gravidade|. */
  thresholdG: number
  refractoryMs: number
  windowMs: number
  jerkG: number
}

export interface LogEntry {
  at: number
  slot: string
  direction: 'in' | 'out' | 'info'
  text: string
}

export interface CalibrationResult {
  device: string
  g: [number, number, number]
  normG: number
}

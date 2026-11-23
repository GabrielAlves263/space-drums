import type { PieceId } from '@/settings/pieces'
import { getSamples, sampleById } from './samples'

export interface PlayOptions {
  /** 0..127, como o firmware manda. */
  velocity: number
  /** 0..100 (slider de volume). */
  volume: number
  /** -32..+32 semitons. */
  pitch: number
  /** -64..+64 (esquerda..direita). */
  pan: number
  /** Instante desejado no relógio do host (performance.now). */
  whenPerfMs?: number
}

export type ClickTimbre = 'beep' | 'wood' | 'click' | 'bell'

interface Voice {
  source: AudioBufferSourceNode
  gain: GainNode
}

const MAX_VOICES_PER_SAMPLE = 8
const CHOKE_SECONDS = 0.03
const MAX_LOOKAHEAD_SECONDS = 0.5

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

type AudioContextCtor = typeof AudioContext

function audioContextCtor(): AudioContextCtor | undefined {
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext
  )
}

/**
 * Um único AudioContext para toda a aplicação, criado só depois de um gesto
 * do usuário (política de autoplay dos navegadores).
 *
 * Golpe -> AudioBufferSourceNode agendado no instante do dispositivo, com
 * playbackRate para pitch e StereoPanner para pan. Um compressor no master
 * evita clipping quando várias peças soam juntas.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null
  private compressor: DynamicsCompressorNode | null = null
  private unlockTask: Promise<AudioContext | null> | null = null

  private buffers = new Map<string, AudioBuffer>()
  private loading = new Map<string, Promise<AudioBuffer | null>>()
  /** Ids que já falharam ao carregar: quem toca pode cair no padrão da peça. */
  private failed = new Set<string>()
  private voices = new Map<string, Voice[]>()

  private perfAnchor = 0
  private ctxAnchor = 0

  get context(): AudioContext | null {
    return this.ctx
  }

  get currentTime(): number {
    return this.ctx?.currentTime ?? 0
  }

  get ready(): boolean {
    return this.ctx?.state === 'running'
  }

  async unlock(): Promise<AudioContext | null> {
    if (this.ctx?.state === 'closed') {
      this.ctx = null
      this.compressor = null
      this.unlockTask = null
      this.buffers.clear()
    }

    if (this.unlockTask) {
      await this.unlockTask
      if (this.ctx?.state === 'suspended') {
        try {
          await this.ctx.resume()
        } catch {
          /* sem gesto do usuário ainda */
        }
      }
      this.anchor()
      return this.ctx
    }

    this.unlockTask = this.createContext()
    return this.unlockTask
  }

  private async createContext(): Promise<AudioContext | null> {
    const Ctor = audioContextCtor()
    if (!Ctor) return null

    const ctx = new Ctor({ latencyHint: 'interactive' })

    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.knee.value = 12
    compressor.ratio.value = 4
    compressor.attack.value = 0.003
    compressor.release.value = 0.18

    const master = ctx.createGain()
    master.gain.value = 0.85

    compressor.connect(master)
    master.connect(ctx.destination)

    this.ctx = ctx
    this.compressor = compressor
    this.anchor()

    ctx.onstatechange = () => this.anchor()

    try {
      await ctx.resume()
    } catch {
      /* o próximo gesto tenta de novo */
    }

    return ctx
  }

  /** true se o último carregamento deste sample falhou (ou ele não existe no catálogo). */
  hasFailed(sampleId: string): boolean {
    return this.failed.has(sampleId)
  }

  async loadAll(): Promise<void> {
    await Promise.all(getSamples().map((sample) => this.load(sample.id)))
  }

  async load(sampleId: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(sampleId)
    if (cached) return cached

    const pending = this.loading.get(sampleId)
    if (pending) return pending

    const def = sampleById(sampleId)
    if (!def) {
      // Pode ser só o catálogo ainda não ter chegado da API: não marca como falha.
      console.warn('[audio] sample fora do catálogo:', sampleId)
      return null
    }

    const task = (async () => {
      const ctx = await this.unlock()
      if (!ctx) {
        console.warn('[audio] AudioContext indisponível; não carreguei', sampleId)
        return null
      }

      const response = await fetch(def.file, def.remote ? { credentials: 'include' } : undefined)
      if (!response.ok) throw new Error(`HTTP ${response.status} em ${def.file}`)

      const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
      this.buffers.set(sampleId, buffer)
      this.failed.delete(sampleId)
      return buffer
    })().catch((error: unknown) => {
      console.warn('[audio] falha ao carregar', def.file, error)
      this.failed.add(sampleId)
      return null
    })

    this.loading.set(sampleId, task)
    try {
      return await task
    } finally {
      this.loading.delete(sampleId)
    }
  }

  /**
   * Toca a amostra agora ou no instante pedido.
   * Retorna false quando a amostra ainda não está decodificada.
   */
  play(sampleId: string, options: PlayOptions): boolean {
    const ctx = this.ctx
    const bus = this.compressor
    if (!ctx || !bus || ctx.state !== 'running') return false

    const buffer = this.buffers.get(sampleId)
    const def = sampleById(sampleId)
    if (!buffer || !def) {
      void this.load(sampleId)
      return false
    }

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = 2 ** (clamp(options.pitch, -32, 32) / 12)

    const velocity = clamp(options.velocity, 0, 127) / 127
    const volume = clamp(options.volume, 0, 100) / 100

    const gain = ctx.createGain()
    // Curva perceptual: golpe leve precisa sumir de verdade, não só baixar 10%.
    gain.gain.value = Math.pow(velocity, 1.45) * volume * def.gain

    const panner = ctx.createStereoPanner()
    panner.pan.value = clamp(options.pan, -64, 64) / 64

    source.connect(gain)
    gain.connect(panner)
    panner.connect(bus)

    // Chimbal abafado: o novo golpe corta o anterior (open/closed).
    if (def.piece === 'hihat') this.choke('hihat')

    const voice: Voice = { source, gain }
    const list = this.voices.get(sampleId) ?? []
    while (list.length >= MAX_VOICES_PER_SAMPLE) {
      const oldest = list.shift()
      if (oldest) this.stop(oldest, 0)
    }
    list.push(voice)
    this.voices.set(sampleId, list)

    source.onended = () => {
      const current = this.voices.get(sampleId)
      if (current) this.voices.set(sampleId, current.filter((item) => item !== voice))
      try {
        panner.disconnect()
      } catch {
        /* já desconectado */
      }
    }

    try {
      source.start(this.timeFor(options.whenPerfMs))
      return true
    } catch {
      return false
    }
  }

  /** Clique do metrônomo, agendado no tempo do AudioContext. */
  playClick(
    when: number,
    accent: boolean,
    timbre: ClickTimbre = 'beep',
    volume = 1,
  ): void {
    const ctx = this.ctx
    const bus = this.compressor
    if (!ctx || !bus) return

    const start = Math.max(ctx.currentTime, when)
    const level = (accent ? 1 : 0.5) * volume
    const out = ctx.createGain()
    out.connect(bus)

    const tone = (type: OscillatorType, freq: number, peak: number, decay: number) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = type
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.linearRampToValueAtTime(peak * level, start + 0.002)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + decay)
      osc.connect(gain)
      gain.connect(out)
      osc.start(start)
      osc.stop(start + decay + 0.015)
    }

    switch (timbre) {
      case 'wood':
        tone('sine', accent ? 1000 : 700, 0.5, 0.07)
        break
      case 'bell':
        tone('square', accent ? 800 : 540, 0.1, 0.18)
        tone('square', accent ? 1200 : 810, 0.08, 0.14)
        break
      case 'click': {
        const length = Math.ceil(ctx.sampleRate * 0.03)
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
        const data = buffer.getChannelData(0)
        for (let i = 0; i < length; i += 1) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3)
        }
        const source = ctx.createBufferSource()
        const filter = ctx.createBiquadFilter()
        filter.type = 'bandpass'
        filter.frequency.value = accent ? 3200 : 2200
        filter.Q.value = 1.2
        source.buffer = buffer
        source.connect(filter)
        filter.connect(out)
        source.start(start)
        out.gain.value = 1.4 * level
        break
      }
      default:
        tone('square', accent ? 1500 : 950, 0.18, 0.045)
    }
  }

  // -------------------------------------------------------------------------

  /** Converte performance.now() em currentTime do AudioContext. */
  private timeFor(whenPerfMs?: number): number {
    const ctx = this.ctx
    if (!ctx) return 0

    const now = ctx.currentTime
    if (whenPerfMs === undefined) return now

    // O que se ouve em T é o que foi agendado em T - outputLatency.
    const latency = ctx.outputLatency || ctx.baseLatency || 0
    const target = this.ctxAnchor + (whenPerfMs - this.perfAnchor) / 1000 - latency
    return Math.min(now + MAX_LOOKAHEAD_SECONDS, Math.max(now, target))
  }

  private anchor(): void {
    if (!this.ctx) return
    this.perfAnchor = performance.now()
    this.ctxAnchor = this.ctx.currentTime
  }

  private choke(piece: PieceId): void {
    const ctx = this.ctx
    if (!ctx) return

    const now = ctx.currentTime
    for (const [sampleId, list] of this.voices) {
      if (sampleById(sampleId)?.piece !== piece) continue
      for (const voice of list) this.stop(voice, CHOKE_SECONDS, now)
    }
  }

  private stop(voice: Voice, fade: number, now = this.ctx?.currentTime ?? 0): void {
    try {
      const gain = voice.gain.gain
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(gain.value, now)
      gain.linearRampToValueAtTime(0, now + fade)
      voice.source.stop(now + fade + 0.01)
    } catch {
      /* já parado */
    }
  }
}

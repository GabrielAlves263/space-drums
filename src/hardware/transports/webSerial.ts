import type { SerialTransport } from '../types'
import { getSerial, type SerialPortLike } from './webSerialApi'

const BAUD_RATE = 115200
// VID da Espressif. Filtra o seletor para as placas ESP32.
const ESPRESSIF_VID = 0x303a

const encoder = new TextEncoder()

function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/**
 * Transporte real, via Web Serial (Chrome/Edge no desktop).
 *
 * Abrir a porta alterna DTR/RTS e reinicia o ESP32-C3. O host precisa
 * aguentar o ciclo: o dispositivo responde HELLO/READY de novo e a sessão
 * reinicia o sincronismo de clock.
 */
export class WebSerialTransport implements SerialTransport {
  readonly kind = 'web-serial' as const

  private port: SerialPortLike | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private decoder = new TextDecoder()
  private dataListeners = new Set<(chunk: string) => void>()
  private closeListeners = new Set<(reason: string) => void>()
  private readTask: Promise<void> | null = null
  private closing = false
  private closeEmitted = false
  private onDisconnect = (event: Event) => {
    if (event.target !== this.port) return
    this.emitClose('dispositivo desconectado')
  }

  get writable(): boolean {
    return this.port?.writable != null
  }

  async open(): Promise<void> {
    if (this.port) return

    const serial = getSerial()
    if (!serial) {
      throw new Error(
        'Web Serial não está disponível. Use Chrome ou Edge no desktop, em localhost ou HTTPS.',
      )
    }

    let port: SerialPortLike
    try {
      port = await serial.requestPort({ filters: [{ usbVendorId: ESPRESSIF_VID }] })
    } catch (error) {
      // "No port selected" = o usuário fechou a janela; não insistir.
      if (/no port selected/i.test(describe(error))) throw error
      // Nenhum ESP32 reconhecido: deixa escolher qualquer porta manualmente.
      port = await serial.requestPort()
    }

    this.port = port
    this.closing = false
    this.closeEmitted = false

    try {
      await port.open({ baudRate: BAUD_RATE, bufferSize: 4096 })
    } catch (error) {
      this.port = null
      throw new Error(
        `Não foi possível abrir a porta: ${describe(error)}. ` +
          'Confira se outro programa (Serial Monitor, Arduino IDE) está usando a placa.',
      )
    }

    serial.addEventListener('disconnect', this.onDisconnect)
    this.readTask = this.readLoop(port)
  }

  async close(): Promise<void> {
    this.closing = true
    this.detachDisconnect()
    this.closeEmitted = true

    const reader = this.reader
    this.reader = null
    if (reader) {
      try {
        await reader.cancel()
      } catch {
        /* a porta pode já ter sumido */
      }
    }

    if (this.readTask) {
      await this.readTask.catch(() => undefined)
      this.readTask = null
    }

    const port = this.port
    this.port = null
    if (port) {
      try {
        await port.close()
      } catch {
        /* idem */
      }
    }
  }

  async write(line: string): Promise<void> {
    const port = this.port
    if (!port?.writable) {
      throw new Error('Porta serial não está gravável')
    }

    const writer = port.writable.getWriter()
    try {
      await writer.write(encoder.encode(line + '\n'))
    } finally {
      writer.releaseLock()
    }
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

  private async readLoop(port: SerialPortLike): Promise<void> {
    if (!port.readable) return

    const reader = port.readable.getReader()
    this.reader = reader

    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        if (value && value.length > 0) {
          const text = this.decoder.decode(value, { stream: true })
          if (text) this.emitData(text)
        }
      }
    } catch (error) {
      if (!this.closing) this.emitClose(describe(error))
    } finally {
      try {
        reader.releaseLock()
      } catch {
        /* já liberado */
      }
      if (this.reader === reader) this.reader = null
      if (!this.closing) this.emitClose('conexão encerrada')
    }
  }

  private detachDisconnect(): void {
    const serial = getSerial()
    if (serial) serial.removeEventListener('disconnect', this.onDisconnect)
  }

  private emitData(chunk: string): void {
    for (const listener of this.dataListeners) listener(chunk)
  }

  private emitClose(reason: string): void {
    if (this.closeEmitted) return
    this.closeEmitted = true
    this.detachDisconnect()
    for (const listener of this.closeListeners) listener(reason)
  }
}

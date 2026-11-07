/**
 * Tipos mínimos da Web Serial API. O TypeScript ainda não os traz no lib.dom,
 * e instalar @types/w3c-web-serial só por isso não se paga.
 */
export interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>
  close(): Promise<void>
  getInfo(): { usbVendorId?: number; usbProductId?: number }
}

export interface SerialLike {
  requestPort(options?: {
    filters?: Array<{ usbVendorId?: number; usbProductId?: number }>
  }): Promise<SerialPortLike>
  getPorts(): Promise<SerialPortLike[]>
  addEventListener(type: 'disconnect', listener: (event: Event) => void): void
  removeEventListener(type: 'disconnect', listener: (event: Event) => void): void
}

export function getSerial(): SerialLike | undefined {
  return (navigator as unknown as { serial?: SerialLike }).serial
}

export function isWebSerialSupported(): boolean {
  return getSerial() !== undefined
}

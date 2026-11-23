export interface WavInfo {
  channels: number
  sampleRate: number
  bitsPerSample: number
  durationMs: number
}

export class WavError extends Error {}

export const MAX_WAV_SECONDS = 10

/**
 * Valida o conteúdo (não o MIME): RIFF/WAVE, chunk `fmt ` PCM 16/24 bits,
 * 1 ou 2 canais, até 48 kHz, e um chunk `data` coerente.
 */
export function parseWav(buf: Buffer): WavInfo {
  if (buf.length < 44) throw new WavError('Arquivo pequeno demais para ser WAV')
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new WavError('Cabeçalho RIFF/WAVE ausente')
  }

  let fmt: { channels: number; sampleRate: number; bits: number } | null = null
  let dataSize: number | null = null
  let offset = 12
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4)
    const size = buf.readUInt32LE(offset + 4)
    const body = offset + 8
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > buf.length) throw new WavError('Chunk fmt inválido')
      if (buf.readUInt16LE(body) !== 1) throw new WavError('Somente WAV PCM é aceito')
      fmt = {
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14),
      }
    } else if (id === 'data') {
      dataSize = Math.min(size, buf.length - body)
      break
    }
    offset = body + size + (size % 2)
  }

  if (!fmt) throw new WavError('Chunk fmt ausente')
  if (dataSize === null || dataSize === 0) throw new WavError('Chunk data ausente ou vazio')
  if (fmt.bits !== 16 && fmt.bits !== 24) throw new WavError('Somente 16 ou 24 bits')
  if (fmt.channels !== 1 && fmt.channels !== 2) throw new WavError('Somente mono ou estéreo')
  if (fmt.sampleRate < 8000 || fmt.sampleRate > 48000) {
    throw new WavError('Taxa de amostragem fora de 8–48 kHz')
  }

  const bytesPerSecond = fmt.sampleRate * fmt.channels * (fmt.bits / 8)
  const durationMs = Math.round((dataSize / bytesPerSecond) * 1000)
  if (durationMs > MAX_WAV_SECONDS * 1000) {
    throw new WavError(`Duração acima de ${MAX_WAV_SECONDS} s`)
  }
  return { channels: fmt.channels, sampleRate: fmt.sampleRate, bitsPerSample: fmt.bits, durationMs }
}

// Gera as amostras de bateria usadas pela interface (public/samples/*.wav).
// São sintéticas: o objetivo é ter timbre e dinâmica críveis sem depender de
// arquivos de terceiros. Rodar: node scripts/gen-samples.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SR = 44100
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'samples')

const TAU = Math.PI * 2

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function render(durationSec, fn) {
  const length = Math.ceil(durationSec * SR)
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) out[i] = fn(i / SR, i)
  return out
}

/** Filtro de um polo. type: 'low' | 'high' */
function onePole(type, cutoff) {
  const a = 1 - Math.exp((-TAU * cutoff) / SR)
  let y = 0
  return (x) => {
    y += a * (x - y)
    return type === 'low' ? y : x - y
  }
}

function noiseGen(seed) {
  const rand = mulberry32(seed)
  return () => rand() * 2 - 1
}

function normalize(samples, peak = 0.89) {
  let max = 0
  for (const sample of samples) max = Math.max(max, Math.abs(sample))
  if (max === 0) return samples

  const gain = peak / max
  const fade = Math.floor(SR * 0.002)
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= gain
    if (i < fade) samples[i] *= i / fade
  }
  return samples
}

function toWav(samples) {
  const length = samples.length
  const dataSize = length * 2
  const buffer = Buffer.alloc(44 + dataSize)

  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20) // PCM
  buffer.writeUInt16LE(1, 22) // mono
  buffer.writeUInt32LE(SR, 24)
  buffer.writeUInt32LE(SR * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)

  for (let i = 0; i < length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2)
  }
  return buffer
}

// ---------------------------------------------------------------------------
// Instrumentos
// ---------------------------------------------------------------------------

function kick({ startFreq, endFreq, pitchTau, bodyTau, duration }) {
  const noise = noiseGen(11)
  let phase = 0
  return render(duration, (t) => {
    const freq = endFreq + (startFreq - endFreq) * Math.exp(-t / pitchTau)
    phase += (TAU * freq) / SR

    const body = Math.sin(phase) * Math.exp(-t / bodyTau)
    const click = noise() * Math.exp(-t / 0.0035) * 0.45
    const sub = Math.sin(phase * 0.5) * Math.exp(-t / (bodyTau * 1.4)) * 0.25
    return Math.tanh((body + click + sub) * 1.35)
  })
}

function snare({ crack = 0.9, tone = 1, duration = 0.42, gentle = false }) {
  const noise = noiseGen(23)
  const highpass = onePole('high', 1400)
  return render(duration, (t) => {
    const body =
      (Math.sin(TAU * 185 * t) + 0.6 * Math.sin(TAU * 331 * t)) *
      Math.exp(-t / (gentle ? 0.12 : 0.085)) *
      0.45 *
      tone
    const hiss = highpass(noise()) * Math.exp(-t / (gentle ? 0.26 : 0.17)) * crack
    return Math.tanh((body + hiss) * 1.5)
  })
}

function hihat({ open = false }) {
  const noise = noiseGen(37)
  const highpass = onePole('high', 6800)
  const highpass2 = onePole('high', 5200)
  const tau = open ? 0.3 : 0.035
  const duration = open ? 0.9 : 0.22
  return render(duration, (t) => {
    const n = highpass(noise())
    const n2 = highpass2(noise())
    const metal =
      Math.sin(TAU * 5400 * t) * 0.18 + Math.sin(TAU * 7150 * t) * 0.12
    return Math.tanh((n * 0.9 + n2 * 0.5 + metal) * Math.exp(-t / tau) * 1.1)
  })
}

function crash() {
  const noise = noiseGen(53)
  const highpass = onePole('high', 3800)
  const bandpass = (() => {
    const hp = onePole('high', 2500)
    const lp = onePole('low', 9000)
    return (x) => lp(hp(x))
  })()
  return render(1.9, (t) => {
    const n = highpass(noise()) * 0.7 + bandpass(noise()) * 0.8
    const shimmer =
      Math.sin(TAU * 4200 * t + 1.3) * 0.08 +
      Math.sin(TAU * 6300 * t + 0.7) * 0.06
    const attack = Math.min(1, t / 0.004)
    return Math.tanh((n + shimmer) * Math.exp(-t / 0.85) * attack * 1.2)
  })
}

function ride() {
  const noise = noiseGen(89)
  const wash = (() => {
    const hp = onePole('high', 4200)
    const lp = onePole('low', 11000)
    return (x) => lp(hp(x))
  })()
  return render(1.2, (t) => {
    // Ping metálico curto (a "bolinha" do ride) + wash baixo que some rápido.
    const ping =
      (Math.sin(TAU * 3150 * t) * 0.22 + Math.sin(TAU * 4720 * t + 0.6) * 0.16 +
        Math.sin(TAU * 6890 * t + 1.1) * 0.1) *
      Math.exp(-t / 0.11)
    const body = wash(noise()) * 0.38 * Math.exp(-t / 0.42)
    const attack = Math.min(1, t / 0.002)
    return Math.tanh((ping + body) * attack * 1.3)
  })
}

function tom() {
  let phase = 0
  const noise = noiseGen(71)
  return render(0.55, (t) => {
    const freq = 108 + 96 * Math.exp(-t / 0.045)
    phase += (TAU * freq) / SR
    const body = Math.sin(phase) * Math.exp(-t / 0.34)
    const overtone = Math.sin(phase * 1.52) * Math.exp(-t / 0.12) * 0.22
    const hit = noise() * Math.exp(-t / 0.006) * 0.25
    return Math.tanh((body + overtone + hit) * 1.2)
  })
}

// ---------------------------------------------------------------------------

const samples = {
  'kick-acoustic.wav': normalize(
    kick({ startFreq: 165, endFreq: 48, pitchTau: 0.024, bodyTau: 0.19, duration: 0.55 }),
  ),
  'kick-deep.wav': normalize(
    kick({ startFreq: 120, endFreq: 40, pitchTau: 0.04, bodyTau: 0.31, duration: 0.8 }),
  ),
  'snare-crack.wav': normalize(snare({ crack: 1, tone: 1 })),
  'snare-rim.wav': normalize(snare({ crack: 1.5, tone: 0.45, duration: 0.18, gentle: true })),
  'hihat-closed.wav': normalize(hihat({ open: false })),
  'hihat-open.wav': normalize(hihat({ open: true })),
  'crash.wav': normalize(crash(), 0.82),
  'ride.wav': normalize(ride(), 0.8),
  'tom.wav': normalize(tom()),
}

mkdirSync(OUT_DIR, { recursive: true })
for (const [name, data] of Object.entries(samples)) {
  const wav = toWav(data)
  writeFileSync(join(OUT_DIR, name), wav)
  console.log(`${name.padEnd(20)} ${(wav.length / 1024).toFixed(1)} kB  ${(data.length / SR).toFixed(2)} s`)
}

// Gera as amostras de bateria usadas pela interface (public/samples/*.wav).
// São sintéticas: o objetivo é ter timbre e dinâmica críveis sem depender de
// arquivos de terceiros. crash.wav, ride.wav, snare-vinyl01.wav e tom-short.wav
// são arquivos manuais e NÃO são gerados aqui. Rodar: node scripts/gen-samples.mjs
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

/** Passa-banda simples (passa-alta em cascata com passa-baixa). */
function bandpass(low, high) {
  const hp = onePole('high', low)
  const hp2 = onePole('high', low)
  const lp = onePole('low', high)
  const lp2 = onePole('low', high)
  return (x) => lp2(lp(hp2(hp(x))))
}

function snare({
  pitch = 190,
  bodyTau = 0.07,
  bodyLevel = 0.7,
  wireTau = 0.13,
  wireLevel = 0.85,
  duration = 0.4,
  seed = 23,
}) {
  const noise = noiseGen(seed)
  const clickNoise = noiseGen(seed + 1)
  const wires = bandpass(1500, 9500)
  const clickFilter = onePole('high', 2500)
  let phase = 0
  return render(duration, (t) => {
    // Pele: queda rápida de afinação no ataque + segundo modo do casco.
    const freq = pitch * (1 + 0.45 * Math.exp(-t / 0.011))
    phase += (TAU * freq) / SR
    const body =
      (Math.sin(phase) + 0.45 * Math.sin(phase * 1.59 + 0.4)) *
      Math.exp(-t / bodyTau) *
      bodyLevel
    // Esteira: ruído filtrado com leve ataque e decaimento em duas etapas.
    const env = 0.65 * Math.exp(-t / wireTau) + 0.35 * Math.exp(-t / (wireTau * 0.3))
    const hiss = wires(noise()) * env * wireLevel * 2.2
    const click = clickFilter(clickNoise()) * Math.exp(-t / 0.0018) * 0.7
    return Math.tanh((body + hiss + click) * 1.25)
  })
}

/** Aro: "tock" seco e agudo, quase sem esteira. */
function rimshot() {
  const noise = noiseGen(31)
  const band = bandpass(1800, 7500)
  return render(0.22, (t) => {
    const tones =
      Math.sin(TAU * 455 * t) * Math.exp(-t / 0.045) * 0.6 +
      Math.sin(TAU * 1180 * t + 0.5) * Math.exp(-t / 0.028) * 0.45 +
      Math.sin(TAU * 1930 * t + 1.2) * Math.exp(-t / 0.02) * 0.3
    const burst = band(noise()) * Math.exp(-t / 0.03) * 1.1
    const tick = noise() * Math.exp(-t / 0.0012) * 0.6
    return Math.tanh((tones + burst + tick) * 1.6)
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
  'snare-crack.wav': normalize(snare({})),
  'snare-rim.wav': normalize(rimshot()),
  'hihat-closed.wav': normalize(hihat({ open: false })),
  'hihat-open.wav': normalize(hihat({ open: true })),
  'tom.wav': normalize(tom()),
}

mkdirSync(OUT_DIR, { recursive: true })
for (const [name, data] of Object.entries(samples)) {
  const wav = toWav(data)
  writeFileSync(join(OUT_DIR, name), wav)
  console.log(`${name.padEnd(20)} ${(wav.length / 1024).toFixed(1)} kB  ${(data.length / SR).toFixed(2)} s`)
}

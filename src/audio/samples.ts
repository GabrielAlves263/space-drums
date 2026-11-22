import type { PieceId } from '@/settings/pieces'

export interface SampleDef {
  id: string
  label: string
  piece: PieceId
  file: string
  /** Ajuste fino de nível, para as amostras soarem equilibradas. */
  gain: number
}

/**
 * Amostras sintéticas geradas por scripts/gen-samples.mjs.
 * Trocar por gravações reais é só substituir os .wav e os rótulos aqui.
 */
export const SAMPLES: SampleDef[] = [
  {
    id: 'kick-acoustic',
    label: 'Kick_Acoustic_01.wav',
    piece: 'kick',
    file: '/samples/kick-acoustic.wav',
    gain: 1,
  },
  {
    id: 'kick-deep',
    label: 'Kick_Deep_02.wav',
    piece: 'kick',
    file: '/samples/kick-deep.wav',
    gain: 1,
  },
  {
    id: 'snare-crack',
    label: 'Snare_Crack_01.wav',
    piece: 'snare',
    file: '/samples/snare-crack.wav',
    gain: 0.85,
  },
  {
    id: 'snare-rim',
    label: 'Snare_Rim_01.wav',
    piece: 'snare',
    file: '/samples/snare-rim.wav',
    gain: 0.8,
  },
  {
    id: 'hihat-closed',
    label: 'HiHat_Closed_01.wav',
    piece: 'hihat',
    file: '/samples/hihat-closed.wav',
    gain: 0.55,
  },
  {
    id: 'hihat-open',
    label: 'HiHat_Open_01.wav',
    piece: 'hihat',
    file: '/samples/hihat-open.wav',
    gain: 0.5,
  },
  {
    id: 'crash',
    label: 'Crash_01.wav',
    piece: 'crash',
    file: '/samples/crash.wav',
    gain: 0.6,
  },
  {
    id: 'ride',
    label: 'Ride_01.wav',
    piece: 'ride',
    file: '/samples/ride.wav',
    gain: 0.6,
  },
  {
    id: 'tom',
    label: 'Tom_01.wav',
    piece: 'tom',
    file: '/samples/tom.wav',
    gain: 0.9,
  },
]

const byId = new Map(SAMPLES.map((sample) => [sample.id, sample]))

export function sampleById(id: string): SampleDef | undefined {
  return byId.get(id)
}

export function samplesForPiece(piece: PieceId): SampleDef[] {
  return SAMPLES.filter((sample) => sample.piece === piece)
}

export function defaultSampleId(piece: PieceId): string {
  return samplesForPiece(piece)[0]?.id ?? SAMPLES[0].id
}

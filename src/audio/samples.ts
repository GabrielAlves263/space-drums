import type { PieceId } from '@/settings/pieces'

export interface SampleDef {
  id: string
  label: string
  piece: PieceId
  file: string
  /** Ajuste fino de nível, para as amostras soarem equilibradas. */
  gain: number
  /** Vem da API (URL absoluta). Samples de usuário exigem cookie de sessão no fetch. */
  remote?: boolean
  /** Só para `remote`: true = sample do sistema (somente leitura, download público). */
  isSystem?: boolean
}

/**
 * Amostras embutidas (fallback offline). Kick, snare-crack/rim, hi-hats e tom são
 * sintéticos (scripts/gen-samples.mjs); crash, ride, snare-vinyl01 e tom-short
 * são arquivos fornecidos manualmente.
 *
 * Para trocar um timbre: substitua o .wav em public/samples/ mantendo o `id`
 * (ele fica gravado nos ajustes e kits dos usuários). Para adicionar um:
 * coloque o .wav em public/samples/ e acrescente uma entrada abaixo; ele já
 * aparece no seletor da peça. Ajuste `gain` ouvindo ao lado dos demais.
 */
export const BUILTIN_SAMPLES: SampleDef[] = [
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
    id: 'snare-vinyl01',
    label: 'Snare_Vinyl_01.wav',
    piece: 'snare',
    file: '/samples/snare-vinyl01.wav',
    gain: 0.65,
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
    gain: 1,
  },
  {
    id: 'ride',
    label: 'Ride_01.wav',
    piece: 'ride',
    file: '/samples/ride.wav',
    gain: 1.2,
  },
  {
    id: 'tom',
    label: 'Tom_01.wav',
    piece: 'tom',
    file: '/samples/tom.wav',
    gain: 0.9,
  },
  {
    id: 'tom-short',
    label: 'Tom_Short_01.wav',
    piece: 'tom',
    file: '/samples/tom-short.wav',
    gain: 0.9,
  },
]

// ---------------------------------------------------------------------------
// Catálogo = embutidos + samples vindos da API (upload do usuário / sistema).
// Store mínima para a UI reagir sem Context; o snapshot só muda por referência.
// ---------------------------------------------------------------------------

const BUILTIN_IDS = new Set(BUILTIN_SAMPLES.map((sample) => sample.id))

let remoteSamples: SampleDef[] = []
let catalog: SampleDef[] = BUILTIN_SAMPLES
let byId = new Map(catalog.map((sample) => [sample.id, sample]))
const listeners = new Set<() => void>()

function publish(): void {
  catalog = [...BUILTIN_SAMPLES, ...remoteSamples]
  byId = new Map(catalog.map((sample) => [sample.id, sample]))
  listeners.forEach((listener) => listener())
}

/** Substitui a lista vinda da API. Ids que colidem com os embutidos são ignorados. */
export function setRemoteSamples(list: SampleDef[]): void {
  remoteSamples = list
    .filter((sample) => !BUILTIN_IDS.has(sample.id))
    .map((sample) => ({ ...sample, remote: true }))
  publish()
}

export function upsertRemoteSample(sample: SampleDef): void {
  setRemoteSamples([...remoteSamples.filter((item) => item.id !== sample.id), sample])
}

export function removeRemoteSample(id: string): void {
  setRemoteSamples(remoteSamples.filter((item) => item.id !== id))
}

export function getSamples(): SampleDef[] {
  return catalog
}

export function subscribeSamples(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function sampleById(id: string): SampleDef | undefined {
  return byId.get(id)
}

export function samplesForPiece(piece: PieceId): SampleDef[] {
  return catalog.filter((sample) => sample.piece === piece)
}

/** Padrão da peça: sempre um embutido, para existir mesmo sem API. */
export function defaultSampleId(piece: PieceId): string {
  return (
    BUILTIN_SAMPLES.find((sample) => sample.piece === piece)?.id ?? BUILTIN_SAMPLES[0].id
  )
}

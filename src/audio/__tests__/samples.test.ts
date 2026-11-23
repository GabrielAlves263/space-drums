import { describe, expect, it } from 'vitest'
import { PIECES } from '@/settings/pieces'
import {
  BUILTIN_SAMPLES as SAMPLES,
  defaultSampleId,
  sampleById,
  samplesForPiece,
  setRemoteSamples,
} from '../samples'

describe('samples', () => {
  it('toda peça tem ao menos um sample (senão cai no kick, em silêncio)', () => {
    for (const piece of PIECES) {
      expect(samplesForPiece(piece.id).length, piece.id).toBeGreaterThan(0)
      expect(sampleById(defaultSampleId(piece.id))?.piece, piece.id).toBe(piece.id)
    }
  })

  it('o ride tem o seu próprio arquivo', () => {
    expect(sampleById('ride')?.file).toBe('/samples/ride.wav')
  })

  it('não há ids repetidos', () => {
    expect(new Set(SAMPLES.map((sample) => sample.id)).size).toBe(SAMPLES.length)
  })

  it('samples remotos entram no catálogo, mas nunca sobrescrevem embutidos', () => {
    setRemoteSamples([
      { id: 'u-1', label: 'Meu_Kick.wav', piece: 'kick', file: 'http://x/u-1', gain: 1 },
      { id: 'kick-deep', label: 'Falso', piece: 'kick', file: 'http://x/f', gain: 1 },
    ])
    expect(sampleById('u-1')?.remote).toBe(true)
    expect(sampleById('kick-deep')?.label).toBe('Kick_Deep_02.wav')
    expect(samplesForPiece('kick').some((sample) => sample.id === 'u-1')).toBe(true)

    setRemoteSamples([])
    expect(sampleById('u-1')).toBeUndefined()
  })
})

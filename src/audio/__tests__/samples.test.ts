import { describe, expect, it } from 'vitest'
import { PIECES } from '@/settings/pieces'
import { SAMPLES, defaultSampleId, sampleById, samplesForPiece } from '../samples'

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
})

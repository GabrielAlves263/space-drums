export type PieceId = 'kick' | 'snare' | 'hihat' | 'crash' | 'ride' | 'tom'

export interface PieceDef {
  id: PieceId
  label: string
  /** Hotspot em % da imagem public/bateria.png (440x440). */
  hotspot: { x: number; y: number; r: number }
}

export const PIECES: PieceDef[] = [
  { id: 'kick', label: 'KICK 1', hotspot: { x: 50.5, y: 54, r: 8 } },
  { id: 'snare', label: 'SNARE 1', hotspot: { x: 28, y: 47.5, r: 7.5 } },
  { id: 'hihat', label: 'HI-HAT', hotspot: { x: 14, y: 29.5, r: 7 } },
  { id: 'crash', label: 'CRASH 1', hotspot: { x: 41, y: 13, r: 9 } },
  { id: 'ride', label: 'RIDE 1', hotspot: { x: 81.5, y: 27, r: 10 } },
  { id: 'tom', label: 'TOM 1', hotspot: { x: 82, y: 57, r: 9 } },
]

export function pieceLabel(id: PieceId): string {
  return PIECES.find((piece) => piece.id === id)?.label ?? id
}

export function isPieceId(value: string): value is PieceId {
  return PIECES.some((piece) => piece.id === value)
}

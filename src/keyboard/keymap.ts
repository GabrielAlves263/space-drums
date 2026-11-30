import type { PieceId } from '@/settings/pieces'

export interface KeyBinding {
  /** `KeyboardEvent.code`: posição física, não muda com Shift ou Caps Lock. */
  code: string
  /** Texto mostrado na bateria. */
  label: string
  piece: PieceId
}

export const KEY_BINDINGS: KeyBinding[] = [
  { code: 'Space', label: 'ESPAÇO', piece: 'kick' },
  { code: 'KeyS', label: 'S', piece: 'snare' },
  { code: 'KeyJ', label: 'J', piece: 'snare' },
  { code: 'KeyA', label: 'A', piece: 'hihat' },
  { code: 'KeyW', label: 'W', piece: 'crash' },
  { code: 'KeyO', label: 'O', piece: 'ride' },
  { code: 'KeyK', label: 'K', piece: 'tom' },
]

/** O teclado não mede força: velocity fixa (0..127), com acento no Shift. */
export const KEY_VELOCITY = 100
export const KEY_ACCENT_VELOCITY = 127

export function keysForPiece(piece: PieceId): KeyBinding[] {
  return KEY_BINDINGS.filter((binding) => binding.piece === piece)
}

export interface KeyPress {
  code: string
  shiftKey: boolean
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
}

/**
 * Golpe correspondente à tecla, ou null. Ctrl, Alt (inclui AltGr) e Win ficam
 * com o navegador/sistema.
 */
export function resolveKeyHit(press: KeyPress): { piece: PieceId; velocity: number } | null {
  if (press.ctrlKey || press.altKey || press.metaKey) return null

  const binding = KEY_BINDINGS.find((candidate) => candidate.code === press.code)
  if (!binding) return null

  return {
    piece: binding.piece,
    velocity: press.shiftKey ? KEY_ACCENT_VELOCITY : KEY_VELOCITY,
  }
}

/** `<input>` que não recebe texto: as teclas continuam tocando com ele em foco. */
const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'reset', 'submit'])

export interface FocusTarget {
  tagName?: string
  type?: string
  isContentEditable?: boolean
}

/** Campos de texto e listas de seleção ficam com o teclado só para eles. */
export function isTypingTarget(target: FocusTarget | null): boolean {
  if (!target) return false
  if (target.isContentEditable) return true
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true
  return target.tagName === 'INPUT' && !NON_TEXT_INPUTS.has(target.type ?? 'text')
}

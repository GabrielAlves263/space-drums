import { describe, expect, it } from 'vitest'
import { PIECES } from '@/settings/pieces'
import {
  KEY_ACCENT_VELOCITY,
  KEY_BINDINGS,
  KEY_VELOCITY,
  isTypingTarget,
  resolveKeyHit,
  type KeyPress,
} from '../keymap'

const press = (code: string, modifiers: Partial<KeyPress> = {}): KeyPress => ({
  code,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...modifiers,
})

describe('mapa de teclas', () => {
  it('toca a peça de cada tecla', () => {
    const expected = {
      Space: 'kick',
      KeyS: 'snare',
      KeyJ: 'snare',
      KeyA: 'hihat',
      KeyW: 'crash',
      KeyO: 'ride',
      KeyK: 'tom',
    }
    for (const [code, piece] of Object.entries(expected)) {
      expect(resolveKeyHit(press(code))).toEqual({ piece, velocity: KEY_VELOCITY })
    }
  })

  it('cobre todas as peças sem repetir teclas', () => {
    expect(new Set(KEY_BINDINGS.map((binding) => binding.piece)).size).toBe(PIECES.length)
    expect(new Set(KEY_BINDINGS.map((binding) => binding.code)).size).toBe(KEY_BINDINGS.length)
  })

  it('acentua com Shift', () => {
    expect(resolveKeyHit(press('KeyS', { shiftKey: true }))?.velocity).toBe(KEY_ACCENT_VELOCITY)
  })

  it('ignora teclas sem peça e atalhos do navegador', () => {
    expect(resolveKeyHit(press('KeyQ'))).toBeNull()
    expect(resolveKeyHit(press('Enter'))).toBeNull()
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey'] as const) {
      expect(resolveKeyHit(press('KeyW', { [modifier]: true }))).toBeNull()
    }
  })
})

describe('foco em campos', () => {
  it('não toca em campos de texto e listas de seleção', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' })).toBe(true)
    expect(isTypingTarget({ tagName: 'INPUT', type: 'number' })).toBe(true)
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true)
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
  })

  it('toca com botões e controles deslizantes em foco', () => {
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false)
    expect(isTypingTarget({ tagName: 'INPUT', type: 'range' })).toBe(false)
    expect(isTypingTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false)
    expect(isTypingTarget({ tagName: 'BODY' })).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})

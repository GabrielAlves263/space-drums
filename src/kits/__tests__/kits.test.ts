import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sampleById } from '@/audio/samples'
import { PIECES } from '@/settings/pieces'
import { KitError, localKitRepository } from '../kitRepository'
import { SYSTEM_KITS } from '../kits'

function stubStorage() {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  })
}

describe('kits do sistema', () => {
  it('têm as 6 peças, com sample da própria peça', () => {
    for (const kit of SYSTEM_KITS) {
      for (const piece of PIECES) {
        const config = kit.pieces[piece.id]
        expect(sampleById(config.sampleId)?.piece, `${kit.name}/${piece.id}`).toBe(piece.id)
      }
    }
  })

  it('não repetem nome nem id', () => {
    expect(new Set(SYSTEM_KITS.map((kit) => kit.id)).size).toBe(SYSTEM_KITS.length)
    expect(new Set(SYSTEM_KITS.map((kit) => kit.name.toLowerCase())).size).toBe(SYSTEM_KITS.length)
  })
})

describe('localKitRepository', () => {
  beforeEach(stubStorage)

  it('cria, atualiza, lista e exclui kits do usuário', async () => {
    const base = SYSTEM_KITS[0].pieces
    const created = await localKitRepository.create('  Meu kit ', base)
    expect(created.name).toBe('Meu kit')
    expect(created.isSystem).toBe(false)

    const edited = { ...base, kick: { ...base.kick, volume: 10 } }
    await localKitRepository.update(created.id, { name: 'Renomeado', pieces: edited })

    const list = await localKitRepository.list()
    expect(list.slice(0, SYSTEM_KITS.length).every((kit) => kit.isSystem)).toBe(true)
    const stored = list.find((kit) => kit.id === created.id)
    expect(stored?.name).toBe('Renomeado')
    expect(stored?.pieces.kick.volume).toBe(10)

    await localKitRepository.remove(created.id)
    expect((await localKitRepository.list()).some((kit) => kit.id === created.id)).toBe(false)
  })

  it('recusa nome repetido (sem diferenciar maiúsculas), inclusive o de kits do sistema', async () => {
    const base = SYSTEM_KITS[0].pieces
    await localKitRepository.create('Meu kit', base)
    await expect(localKitRepository.create('MEU KIT', base)).rejects.toMatchObject({
      code: 'CONFLICT',
    })
    await expect(localKitRepository.create('rock', base)).rejects.toBeInstanceOf(KitError)
  })

  it('kits do sistema são somente leitura', async () => {
    await expect(localKitRepository.remove('system-rock')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    await expect(
      localKitRepository.update('system-rock', { name: 'x' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('valida o nome', async () => {
    await expect(localKitRepository.create('   ', SYSTEM_KITS[0].pieces)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    })
  })
})

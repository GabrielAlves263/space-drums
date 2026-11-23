import { sampleRepository } from './sampleRepository'
import { setRemoteSamples, type SampleDef } from './samples'

const CACHE_KEY = 'spacedrums:samples:v1'

function readCache(): SampleDef[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SampleDef[]) : []
  } catch {
    return []
  }
}

function writeCache(list: SampleDef[]): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(list))
  } catch {
    /* modo privado / storage cheio */
  }
}

/**
 * Catálogo vindo da API (sistema + do usuário). Sem sessão ou com a API fora do
 * ar, mantém o que já havia em cache; os 11 embutidos nunca saem.
 * Devolve true se a lista veio do servidor.
 */
export async function refreshSampleCatalog(): Promise<boolean> {
  if (!sampleRepository.available) return false
  try {
    const list = await sampleRepository.list()
    setRemoteSamples(list)
    writeCache(list)
    return true
  } catch {
    setRemoteSamples(readCache())
    return false
  }
}

/** Sessão anterior: usa a última lista salva antes mesmo de falar com a API. */
export function hydrateSampleCatalogFromCache(): void {
  setRemoteSamples(readCache())
}

/** Logout / sessão expirada: só os embutidos, e sem cache de samples do usuário. */
export function resetSampleCatalog(): void {
  setRemoteSamples([])
  try {
    localStorage.removeItem(CACHE_KEY)
  } catch {
    /* modo privado */
  }
}

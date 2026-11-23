import { useSyncExternalStore } from 'react'
import { getSamples, subscribeSamples, type SampleDef } from './samples'

/** Catálogo atual (embutidos + remotos); re-renderiza quando a API muda a lista. */
export function useSamples(): SampleDef[] {
  return useSyncExternalStore(subscribeSamples, getSamples)
}

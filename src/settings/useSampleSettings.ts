import { useContext } from 'react'
import {
  SampleSettingsContext,
  type SampleSettingsContextValue,
} from './sampleSettingsContext'

export function useSampleSettings(): SampleSettingsContextValue {
  const context = useContext(SampleSettingsContext)
  if (!context) {
    throw new Error('useSampleSettings precisa estar dentro de <SampleSettingsProvider>')
  }
  return context
}

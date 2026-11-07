import { useContext } from 'react'
import { MappingContext, type MappingContextValue } from './mappingContext'

export function useMapping(): MappingContextValue {
  const context = useContext(MappingContext)
  if (!context) {
    throw new Error('useMapping precisa estar dentro de <MappingProvider>')
  }
  return context
}

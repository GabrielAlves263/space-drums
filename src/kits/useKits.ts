import { useContext } from 'react'
import { KitContext, type KitContextValue } from './kitContext'

export function useKits(): KitContextValue {
  const context = useContext(KitContext)
  if (!context) throw new Error('useKits precisa estar dentro de <KitProvider>')
  return context
}

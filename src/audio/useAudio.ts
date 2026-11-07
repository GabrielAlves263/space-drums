import { useContext } from 'react'
import { AudioEngineContext, type AudioContextValue } from './audioContext'

export function useAudio(): AudioContextValue {
  const context = useContext(AudioEngineContext)
  if (!context) throw new Error('useAudio precisa estar dentro de <AudioProvider>')
  return context
}

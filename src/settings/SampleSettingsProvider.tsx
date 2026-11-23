import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { PieceId } from './pieces'
import {
  createDefaultSettings,
  loadSettings,
  saveSettings,
  type PieceSettings,
  type PieceSettingsMap,
} from './sampleSettings'
import { SampleSettingsContext, type SampleSettingsContextValue } from './sampleSettingsContext'

export function SampleSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PieceSettingsMap>(loadSettings)

  useEffect(() => {
    saveSettings(settings)
  }, [settings])

  const update = useCallback((piece: PieceId, patch: Partial<PieceSettings>) => {
    setSettings((prev) => ({
      ...prev,
      [piece]: { ...prev[piece], ...patch },
    }))
  }, [])

  const reset = useCallback((piece: PieceId) => {
    setSettings((prev) => ({
      ...prev,
      [piece]: createDefaultSettings()[piece],
    }))
  }, [])

  const replaceAll = useCallback((next: PieceSettingsMap) => setSettings(next), [])

  const value = useMemo<SampleSettingsContextValue>(
    () => ({ settings, update, reset, replaceAll }),
    [settings, update, reset, replaceAll],
  )

  return (
    <SampleSettingsContext.Provider value={value}>{children}</SampleSettingsContext.Provider>
  )
}

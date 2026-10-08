import { useState } from 'react'
import { defaultSampleSettings } from '@/mocks/devices'

export function useSampleSettings() {
  const [settings, setSettings] = useState({ ...defaultSampleSettings })
  const set = (key: keyof typeof settings) => (value: number) =>
    setSettings((s) => ({ ...s, [key]: value }))
  const reset = () => setSettings({ ...defaultSampleSettings })
  return { settings, set, reset }
}

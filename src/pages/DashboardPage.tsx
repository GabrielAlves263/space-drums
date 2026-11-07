import { DashboardLayout } from '@/components/dashboard/DashboardLayout'
import { AudioProvider } from '@/audio/AudioProvider'
import { SerialProvider } from '@/hardware/SerialProvider'
import { SampleSettingsProvider } from '@/settings/SampleSettingsProvider'

export function DashboardPage() {
  return (
    <SampleSettingsProvider>
      <AudioProvider>
        <SerialProvider>
          <DashboardLayout />
        </SerialProvider>
      </AudioProvider>
    </SampleSettingsProvider>
  )
}

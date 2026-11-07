import { DashboardLayout } from '@/components/dashboard/DashboardLayout'
import { AudioProvider } from '@/audio/AudioProvider'
import { SerialProvider } from '@/hardware/SerialProvider'
import { MappingProvider } from '@/mapping/MappingProvider'
import { SampleSettingsProvider } from '@/settings/SampleSettingsProvider'

export function DashboardPage() {
  return (
    <SampleSettingsProvider>
      <AudioProvider>
        <SerialProvider>
          <MappingProvider>
            <DashboardLayout />
          </MappingProvider>
        </SerialProvider>
      </AudioProvider>
    </SampleSettingsProvider>
  )
}

import { DashboardLayout } from '@/components/dashboard/DashboardLayout'
import { AudioProvider } from '@/audio/AudioProvider'
import { CameraProvider } from '@/camera/CameraProvider'
import { SerialProvider } from '@/hardware/SerialProvider'
import { MappingProvider } from '@/mapping/MappingProvider'
import { SampleSettingsProvider } from '@/settings/SampleSettingsProvider'

export function DashboardPage() {
  return (
    <SampleSettingsProvider>
      <AudioProvider>
        <SerialProvider>
          <CameraProvider>
            <MappingProvider>
              <DashboardLayout />
            </MappingProvider>
          </CameraProvider>
        </SerialProvider>
      </AudioProvider>
    </SampleSettingsProvider>
  )
}

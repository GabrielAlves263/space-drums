import { DashboardLayout } from '@/components/dashboard/DashboardLayout'
import { AudioProvider } from '@/audio/AudioProvider'
import { CameraProvider } from '@/camera/CameraProvider'
import { SerialProvider } from '@/hardware/SerialProvider'
import { KitProvider } from '@/kits/KitProvider'
import { MappingProvider } from '@/mapping/MappingProvider'
import { SampleSettingsProvider } from '@/settings/SampleSettingsProvider'

export function DashboardPage() {
  return (
    <SampleSettingsProvider>
      <KitProvider>
        <AudioProvider>
          <SerialProvider>
            <CameraProvider>
              <MappingProvider>
                <DashboardLayout />
              </MappingProvider>
            </CameraProvider>
          </SerialProvider>
        </AudioProvider>
      </KitProvider>
    </SampleSettingsProvider>
  )
}

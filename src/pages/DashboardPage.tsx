import { DashboardLayout } from '@/components/dashboard/DashboardLayout'
import { AudioProvider } from '@/audio/AudioProvider'
import { CameraProvider } from '@/camera/CameraProvider'
import { SerialProvider } from '@/hardware/SerialProvider'
import { KitProvider } from '@/kits/KitProvider'
import { MappingProvider } from '@/mapping/MappingProvider'
import { SampleSettingsProvider } from '@/settings/SampleSettingsProvider'
import { SettingsSync } from '@/settings/SettingsSync'

export function DashboardPage() {
  return (
    <SampleSettingsProvider>
      <KitProvider>
        <AudioProvider>
          <SerialProvider>
            <CameraProvider>
              <MappingProvider>
                <SettingsSync />
                <DashboardLayout />
              </MappingProvider>
            </CameraProvider>
          </SerialProvider>
        </AudioProvider>
      </KitProvider>
    </SampleSettingsProvider>
  )
}

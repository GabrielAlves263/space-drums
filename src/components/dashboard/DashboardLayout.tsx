import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { mockKits, mockPieces } from '@/mocks/devices'
import { MockSelect } from '@/shared/ui/select'
import { TopBar, type PanelId } from './TopBar'
import { DrumKitView } from './DrumKitView'
import { ConnectPanel } from '@/components/connect/ConnectPanel'
import { SamplePanel } from '@/components/sample/SamplePanel'
import { MetronomePanel } from '@/components/metronome/MetronomePanel'

export function DashboardLayout() {
  const [panel, setPanel] = useState<PanelId>('connect')
  const [kit, setKit] = useState(mockKits[0])
  const [piece, setPiece] = useState(mockPieces[0])
  const [toast, setToast] = useState<string | null>(null)

  const recalibrate = () => {
    setToast('Posição recalibrada (mock)')
    window.setTimeout(() => setToast(null), 1800)
  }

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-void">
      <TopBar active={panel} onChange={setPanel} />

      {/* device bar — oculta no modo connect, como nos prints */}
      {panel !== 'connect' && (
        <div className="flex items-center justify-between gap-3 border-b border-card-border px-4 py-2.5 sm:px-6">
          <div className="flex gap-2">
            <MockSelect
              aria-label="Kit"
              className="w-32"
              options={mockKits}
              value={kit}
              onChange={(e) => setKit(e.target.value)}
            />
            <MockSelect
              aria-label="Peça"
              className="w-32"
              options={mockPieces}
              value={piece}
              onChange={(e) => setPiece(e.target.value)}
            />
          </div>
          <span className="rounded-md border border-card-border bg-card px-3 py-1.5 text-xs font-bold text-gold">
            Default
          </span>
        </div>
      )}

      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-[1fr_400px]">
        <section className="relative flex flex-col rounded-3xl">
          <DrumKitView dimmed={panel === 'connect'} />
          <div className="flex justify-center pb-4">
            <button
              onClick={recalibrate}
              className="inline-flex items-center gap-2 rounded-lg border border-card-border bg-card/60 px-4 py-2 text-[13px] text-neutral-200 hover:bg-white/5 cursor-pointer"
            >
              <RotateCcw size={15} />
              Recalibrar Posição
            </button>
          </div>
          {toast && (
            <div className="absolute bottom-16 left-1/2 -translate-x-1/2 rounded-lg bg-black/80 px-4 py-2 text-xs text-white">
              {toast}
            </div>
          )}
        </section>

        <aside className="w-full lg:max-w-[400px]">
          {panel === 'connect' && <ConnectPanel />}
          {panel === 'sample' && <SamplePanel piece={piece} />}
          {panel === 'metronome' && <MetronomePanel />}
        </aside>
      </main>
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { KitControls } from '@/components/kits/KitControls'
import { MockSelect } from '@/shared/ui/select'
import { TopBar, type PanelId } from './TopBar'
import { DrumKitView } from './DrumKitView'
import { ConnectPanel } from '@/components/connect/ConnectPanel'
import { SamplePanel } from '@/components/sample/SamplePanel'
import { MetronomePanel } from '@/components/metronome/MetronomePanel'
import { MappingPanel } from '@/components/mapping/MappingPanel'
import { CameraPanel } from '@/components/camera/CameraPanel'
import { CameraDock } from '@/components/camera/CameraDock'
import { useSerial } from '@/hardware/useSerial'
import { tuningFromSlider } from '@/hardware/tuning'
import { useSampleSettings } from '@/settings/useSampleSettings'
import { PIECES, type PieceId } from '@/settings/pieces'
import { useHitPlayback } from '@/audio/useHitPlayback'
import { useAudio } from '@/audio/useAudio'
import { useKeyboardPlayback } from '@/keyboard/useKeyboardPlayback'
import { cn } from '@/shared/lib'

const PIECE_OPTIONS = PIECES.map((piece) => ({ value: piece.id, label: piece.label }))

export function DashboardLayout() {
  const [panel, setPanel] = useState<PanelId>('connect')
  const [piece, setPiece] = useState<PieceId>('snare')
  const [toast, setToast] = useState<string | null>(null)

  const { sessions, calibrate, setTuning } = useSerial()
  const { settings } = useSampleSettings()
  const { preview } = useAudio()

  useHitPlayback(piece)
  const keyboardPulses = useKeyboardPlayback()
  // Quem já tocou pelo teclado está usando o kit, mesmo sem dispositivo.
  const playedByKeyboard = Object.keys(keyboardPulses).length > 0

  const devices = useMemo(
    () =>
      Object.values(sessions).filter(
        (session) => session.phase === 'ready' || session.phase === 'stale',
      ),
    [sessions],
  )
  const connected = devices.length > 0
  const calibrating = devices.some((device) => device.calibration?.active)

  // O limiar mora no firmware; a peça selecionada define qual valor enviar.
  const threshold = settings[piece].threshold
  useEffect(() => {
    setTuning(tuningFromSlider(threshold))
  }, [threshold, setTuning])

  const toastTimer = useRef<number | null>(null)
  const notify = (message: string) => {
    setToast(message)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 1800)
  }

  const recalibrate = () => {
    const count = calibrate()
    notify(
      count === 0
        ? 'Conecte uma baqueta para recalibrar'
        : `Calibrando ${count} dispositivo${count > 1 ? 's' : ''}…`,
    )
  }

  const selectPiece = (next: PieceId) => {
    setPiece(next)
    const config = settings[next]
    void preview(config.sampleId, {
      velocity: 118,
      volume: config.volume,
      pitch: config.pitch,
      pan: config.pan,
    })
  }

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-void">
      <TopBar active={panel} onChange={setPanel} />

      {/* device bar — oculta no modo connect, como nos prints */}
      {panel !== 'connect' && (
        <div className="flex items-center justify-between gap-3 border-b border-card-border px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap gap-2">
            <KitControls notify={notify} />
            <MockSelect
              aria-label="Peça"
              className="w-32"
              options={PIECE_OPTIONS}
              value={piece}
              onChange={(e) => selectPiece(e.target.value as PieceId)}
            />
          </div>
          <span
            className={cn(
              'rounded-md border bg-card px-3 py-1.5 text-xs font-bold',
              connected
                ? 'border-accent/40 text-accent'
                : 'border-card-border text-neutral-500',
            )}
          >
            {connected
              ? `${devices.length} ativo${devices.length > 1 ? 's' : ''}`
              : 'Sem dispositivo'}
          </span>
        </div>
      )}

      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-[1fr_400px]">
        <section className="relative flex flex-col rounded-3xl">
          <DrumKitView
            dimmed={!connected && !playedByKeyboard}
            keyboardPulses={keyboardPulses}
            selected={piece}
            onSelect={selectPiece}
          />

          <div className="flex justify-center pb-4">
            <button
              onClick={recalibrate}
              className="inline-flex items-center gap-2 rounded-lg border border-card-border bg-card/60 px-4 py-2 text-[13px] text-neutral-200 hover:bg-white/5 cursor-pointer"
            >
              <RotateCcw size={15} className={cn(calibrating && 'animate-spin')} />
              {calibrating ? 'Calibrando…' : 'Recalibrar Posição'}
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
          {panel === 'mapping' && <MappingPanel piece={piece} />}
          {panel === 'camera' && <CameraPanel />}
        </aside>
      </main>

      <CameraDock />
    </div>
  )
}

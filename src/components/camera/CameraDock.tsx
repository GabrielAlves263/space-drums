import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useCamera } from '@/camera/useCamera'
import { drawCameraOverlay } from '@/camera/overlay'
import { useMapping } from '@/mapping/useMapping'
import { cn } from '@/shared/lib'

/**
 * Preview da câmera, sempre montado no dashboard.
 *
 * O <video> precisa continuar no DOM e visível enquanto a câmera roda: se ele
 * fosse desmontado junto com o painel, o loop de frames pararia e o modo
 * câmera deixaria de funcionar ao trocar de painel. Fica oculto só quando
 * a câmera está desligada.
 */
export function CameraDock() {
  const { tracker, status, videoRef, stop } = useCamera()
  const { cameraZones } = useMapping()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  // O callback de frame lê a config por ref: mexer num slider move as linhas no
  // próximo frame, sem reassinar o tracker.
  const zonesRef = useRef(cameraZones)
  useEffect(() => {
    zonesRef.current = cameraZones
  }, [cameraZones])

  useEffect(
    () =>
      tracker.onFrame((frame) => {
        const video = videoRef.current
        const canvas = canvasRef.current
        if (video && canvas) drawCameraOverlay(canvas, video, frame, zonesRef.current)
      }),
    [tracker, videoRef],
  )

  useEffect(() => {
    if (status === 'running') return
    const canvas = canvasRef.current
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
  }, [status])

  const visible = status === 'starting' || status === 'running'

  return (
    <div
      className={cn(
        'fixed bottom-4 right-4 z-40 w-52 overflow-hidden rounded-xl border border-card-border bg-black shadow-2xl sm:w-72',
        !visible && 'hidden',
      )}
    >
      <div className="relative">
        <video ref={videoRef} muted playsInline className="block w-full -scale-x-100" />
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        {status === 'starting' && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-[11px] text-neutral-300">
            Iniciando câmera…
          </div>
        )}
      </div>
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <span className="text-[10px] font-bold tracking-widest text-neutral-400">CÂMERA</span>
        <button
          type="button"
          onClick={stop}
          title="Desligar câmera"
          aria-label="Desligar câmera"
          className="flex h-5 w-5 items-center justify-center rounded text-neutral-400 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  )
}

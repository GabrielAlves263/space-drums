import { useEffect, useState } from 'react'
import { Camera, CameraOff } from 'lucide-react'
import { useCamera } from '@/camera/useCamera'
import type { CameraDiagnostics } from '@/camera/poseTracker'
import { useMapping } from '@/mapping/useMapping'
import { ZONE_PIECE, zoneOfPoint } from '@/mapping/cameraZones'
import type { CameraZoneId } from '@/mapping/cameraZones'
import { pieceLabel } from '@/settings/pieces'
import { Button } from '@/shared/ui/button'
import { Card } from '@/shared/ui/card'
import { CameraZoneSliders } from './CameraZoneSliders'
import { cn } from '@/shared/lib'

interface Live {
  diag: CameraDiagnostics
  stale: boolean
  degraded: boolean
  bodyVisible: boolean
  hands: Array<{ side: 'left' | 'right'; zone: CameraZoneId | null }>
}

const STATUS_LABEL = {
  idle: 'DESLIGADA',
  starting: 'INICIANDO',
  running: 'ATIVA',
  error: 'ERRO',
} as const

export function CameraPanel() {
  const { tracker, status, error, start, stop } = useCamera()
  const { source, setSource, cameraZones, setCameraZones, resetCameraZones } = useMapping()
  const [live, setLive] = useState<Live | null>(null)

  // Estatísticas a 4 Hz: o painel não re-renderiza a cada frame.
  useEffect(() => {
    if (status !== 'running') return
    const timer = window.setInterval(() => {
      const latest = tracker.getLatest()
      const stale = !latest || performance.now() - latest.timestampMs > 500
      const aspect = tracker.getVideoAspect()
      setLive({
        diag: tracker.getDiagnostics(),
        stale,
        degraded: latest?.degraded ?? false,
        bodyVisible: !stale && latest?.body != null,
        hands:
          !stale && latest
            ? latest.hands.map((hand) => ({
                side: hand.side,
                zone: latest.body
                  ? zoneOfPoint(
                      hand.stickTip ?? hand.wrist,
                      latest.body,
                      aspect,
                      cameraZones,
                    ).zone
                  : null,
              }))
            : [],
      })
    }, 250)
    return () => window.clearInterval(timer)
  }, [tracker, status, cameraZones])

  const running = status === 'running'
  const diag = running ? live?.diag : undefined

  return (
    <Card className="p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-extrabold tracking-widest text-white">CÂMERA</h2>
          <p className="mt-1 text-[11px] text-neutral-500">
            Descobre onde estão suas mãos para decidir qual peça cada golpe toca.
          </p>
        </div>
        <span
          className={cn(
            'rounded-md border px-2 py-1 text-[10px] font-bold tracking-wide',
            running
              ? 'border-accent/40 text-accent'
              : status === 'error'
                ? 'border-red-500/40 text-red-400'
                : 'border-card-border text-neutral-400',
          )}
        >
          {STATUS_LABEL[status]}
        </span>
      </div>

      <div className="mt-4 flex gap-2">
        {running || status === 'starting' ? (
          <Button variant="ghost" size="md" onClick={stop} className="flex-1 justify-center text-[12px]">
            <CameraOff size={14} />
            Desligar câmera
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="md"
            onClick={() => void start()}
            className="flex-1 justify-center text-[12px]"
          >
            <Camera size={14} />
            Ligar câmera
          </Button>
        )}
      </div>

      {status === 'error' && error && (
        <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-2 text-[11px] leading-relaxed text-red-400">
          {error}
        </p>
      )}

      {running && live?.diag.lowLight && (
        <p className="mt-3 rounded-lg border border-gold/40 bg-gold/5 px-3 py-2 text-[11px] leading-relaxed text-gold">
          Pouca luz: o rastreamento pode falhar. Ilumine você de frente (evite janela atrás).
        </p>
      )}

      {running && live && !live.stale && !live.bodyVisible && (
        <p className="mt-3 rounded-lg border border-gold/40 bg-gold/5 px-3 py-2 text-[11px] leading-relaxed text-gold">
          Ombros não visíveis. Enquadre o tronco inteiro, a 1,5–2,5 m da câmera.
        </p>
      )}

      <section className="mt-5">
        <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">AO VIVO</h3>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[11px]">
          <dt className="text-neutral-500">FPS</dt>
          <dd className="text-right font-mono tabular-nums text-neutral-300">
            {diag ? diag.fps.toFixed(0) : '—'}
          </dd>
          <dt className="text-neutral-500">Latência p50 / p95</dt>
          <dd className="text-right font-mono tabular-nums text-neutral-300">
            {diag && diag.latencySamples > 0
              ? `${diag.latencyP50.toFixed(0)} / ${diag.latencyP95.toFixed(0)} ms`
              : '—'}
          </dd>
          <dt className="text-neutral-500">Processamento</dt>
          <dd className="text-right font-mono text-neutral-300">{diag?.delegate ?? '—'}</dd>
          <dt className="text-neutral-500">Qualidade</dt>
          <dd className="text-right font-mono text-neutral-300">
            {running && live ? (live.degraded ? 'degradada' : 'boa') : '—'}
          </dd>
          <dt className="text-neutral-500">Mãos</dt>
          <dd className="text-right font-mono text-neutral-300">
            {running && live && live.hands.length > 0
              ? live.hands
                  .map(
                    (hand) =>
                      `${hand.side === 'left' ? 'ESQ' : 'DIR'}→${
                        hand.zone ? pieceLabel(ZONE_PIECE[hand.zone]) : '?'
                      }`,
                  )
                  .join(' · ')
              : '—'}
          </dd>
        </dl>
      </section>

      <section className="mt-5">
        <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">AJUSTE DAS ZONAS</h3>
        <p className="mt-1 mb-3 text-[10px] leading-relaxed text-neutral-500">
          As linhas no preview se movem na hora e ficam salvas neste navegador. Com as baquetas na
          mão, ajuste até a ponta cair onde você espera.
        </p>
        <CameraZoneSliders
          zones={cameraZones}
          onChange={setCameraZones}
          onReset={resetCameraZones}
        />
      </section>

      <section className="mt-5">
        <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">COMO USAR</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-neutral-400">
          <li>Ligue a câmera e permita o acesso quando o navegador pedir.</li>
          <li>Fique de frente, com o tronco e os braços enquadrados (1,5–2,5 m), câmera parada e luz na frente.</li>
          <li>
            Em <strong className="text-neutral-200">Mapeamento</strong>, escolha a fonte{' '}
            <strong className="text-neutral-200">Câmera (C)</strong>.
          </li>
          <li>Golpeie: a peça é escolhida pela posição da baqueta no instante do golpe.</li>
        </ol>
        <p className="mt-2 text-[10px] leading-relaxed text-neutral-500">
          Hi-hat à sua esquerda, caixa no centro, tom à direita; mãos bem acima da cabeça tocam
          crash (esquerda) ou ride (direita). O bumbo vem sempre do pedal. A imagem fica só no seu computador: nada é gravado
          nem enviado.
        </p>
        {source !== 'camera' && (
          <Button
            variant="ghost"
            size="md"
            onClick={() => setSource('camera')}
            className="mt-3 w-full justify-center text-[12px]"
          >
            Usar a câmera para mapear as peças
          </Button>
        )}
      </section>
    </Card>
  )
}

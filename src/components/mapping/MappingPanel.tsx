import { useEffect, useMemo, useState } from 'react'
import { Crosshair, RotateCcw, Zap } from 'lucide-react'
import { useCamera } from '@/camera/useCamera'
import { useHitPulse, useSerial } from '@/hardware/useSerial'
import { useMapping } from '@/mapping/useMapping'
import {
  normalizeYaw,
  sectorCenter,
  sectorFor,
  type MappingDecision,
  type MappingSource,
} from '@/mapping/yawZones'
import { pieceLabel, PIECES, type PieceId } from '@/settings/pieces'
import { Button } from '@/shared/ui/button'
import { Card } from '@/shared/ui/card'
import { cn } from '@/shared/lib'

const SOURCE_OPTIONS: { id: MappingSource; label: string; hint: string }[] = [
  {
    id: 'selected',
    label: 'Peça selecionada',
    hint: 'Sempre toca a peça do seletor. Comportamento antigo.',
  },
  {
    id: 'yaw',
    label: 'Orientação (A)',
    hint: 'Usa o yaw da baqueta enviado no HIT. Modo temporário.',
  },
  {
    id: 'camera',
    label: 'Câmera (C)',
    hint: 'Usa a posição das baquetas vista pela webcam. Sem câmera ligada, toca a peça selecionada.',
  },
]

const PIECE_COLORS: Record<PieceId, string> = {
  kick: 'bg-neutral-500',
  snare: 'bg-accent',
  hihat: 'bg-gold',
  crash: 'bg-sky-500',
  ride: 'bg-violet-500',
  tom: 'bg-emerald-500',
}

function formatAgo(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes} min ${seconds % 60}s`
}

const ZONE_TEXT: Record<string, string> = {
  hihat: 'hi-hat',
  snare: 'caixa',
  tom: 'tom',
  crash: 'crash (alto, esq.)',
  ride: 'ride (alto, dir.)',
}

function reasonText(decision: MappingDecision): string {
  switch (decision.reason) {
    case 'source-selected':
      return 'Fonte: peça selecionada'
    case 'pedal':
      return 'Pedal: peça fixa do pedal'
    case 'no-yaw':
      return 'Sem yaw no HIT: usando a peça selecionada'
    case 'sector':
      return 'Fonte: setor de yaw'
    case 'camera-zone':
      return decision.degraded
        ? 'Fonte: câmera (qualidade degradada)'
        : 'Fonte: zona da câmera'
    case 'camera-unavailable':
      return 'Câmera desligada ou parada: usando a peça selecionada'
    case 'camera-no-hand':
      return 'A câmera não viu esta mão: usando a peça selecionada'
    case 'camera-no-body':
      return 'A câmera não viu seus ombros: usando a peça selecionada'
  }
}

function yawToPercent(yaw: number): number {
  return ((normalizeYaw(yaw) + 180) / 360) * 100
}

function calibrationErrorText(error: string): string {
  const text = error.toLowerCase()
  if (text.includes('moving')) {
    return 'A baqueta se moveu durante a calibração. Aponte para a caixa, fique imóvel e clique de novo.'
  }
  if (text.includes('few samples')) {
    return 'O IMU enviou poucas amostras. Confira a conexão e tente de novo.'
  }
  if (text.includes('timeout')) {
    return 'A calibração não terminou a tempo. Confira o IMU/conexão e tente de novo.'
  }
  if (text.includes('sem resposta')) {
    return 'A placa não respondeu à calibração. Confira a conexão USB.'
  }
  return error
}

export function MappingPanel({ piece }: { piece: PieceId }) {
  const { sessions, mode, calibrate, requestOrientation, simulateHit, subscribeCalibrations } =
    useSerial()
  const {
    source,
    sectors,
    lastCalibrationAt,
    setSource,
    resetSectors,
    classify,
    pedalPiece,
    setPedalPiece,
  } = useMapping()

  const { status: cameraStatus, error: cameraError, start: startCamera } = useCamera()

  const [notice, setNotice] = useState<string | null>(null)
  const [calibrationNotice, setCalibrationNotice] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const devices = useMemo(
    () =>
      Object.values(sessions).filter(
        (session) => session.phase === 'ready' || session.phase === 'stale',
      ),
    [sessions],
  )
  const readySlots = devices.map((device) => device.slot)
  const calibrating = devices.some((device) => device.calibration?.active)
  const failedDevice = devices.find(
    (device) => device.error !== undefined && /cal/i.test(device.error),
  )
  const calibrationError = failedDevice?.error ?? null

  const pulse = useHitPulse()
  const decision = pulse ? classify(pulse.hit, piece) : null

  // Confirmação só quando o firmware responde CAL ok; erros vêm do status.
  useEffect(
    () =>
      subscribeCalibrations((result) => {
        if (result.yaw === undefined) return
        setCalibrationNotice(
          `Orientação zerada — yaw ${result.yaw.toFixed(1)}° · pitch ${(result.pitch ?? 0).toFixed(1)}°.`,
        )
      }),
    [subscribeCalibrations],
  )

  // A confirmação não precisa ficar na tela para sempre.
  useEffect(() => {
    if (calibrationNotice === null) return
    const timer = window.setTimeout(() => setCalibrationNotice(null), 8000)
    return () => window.clearTimeout(timer)
  }, [calibrationNotice])

  // Relógio só para "calibrado há X min".
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  // Leitura de orientação ao vivo. O painel só existe quando está aberto.
  useEffect(() => {
    if (devices.length === 0) return
    requestOrientation()
    const timer = window.setInterval(() => requestOrientation(), 250)
    return () => window.clearInterval(timer)
  }, [requestOrientation, devices.length])

  const runCalibration = () => {
    setCalibrationNotice(null)
    const count = calibrate()
    if (count === 0) {
      setNotice('Conecte uma baqueta (ou use o modo Demo) para calibrar.')
      return
    }
    setNotice(null)
  }

  const simulate = (target: PieceId) => {
    if (mode !== 'demo' || readySlots.length === 0) {
      setNotice('Para simular, conecte um dispositivo no modo Demo.')
      return
    }

    const sector = sectorFor(target, sectors)
    const slot =
      target === 'kick'
        ? readySlots.includes('pedal')
          ? 'pedal'
          : readySlots[0]
        : readySlots.includes('right')
          ? 'right'
          : readySlots.includes('left')
            ? 'left'
            : readySlots[0]

    simulateHit(slot, {
      velocity: 100,
      yaw: sector ? sectorCenter(sector) : 0,
      pitch: 0,
    })
  }

  const sinceCalibration =
    lastCalibrationAt === null ? null : Math.max(0, now - lastCalibrationAt)
  const driftWarning = sinceCalibration !== null && sinceCalibration > 3 * 60 * 1000

  return (
    <Card className="p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-extrabold tracking-widest text-white">
            MAPEAMENTO
          </h2>
          <p className="mt-1 text-[11px] text-neutral-500">
            Como o app decide qual peça cada golpe toca.
          </p>
        </div>
        <span
          className={cn(
            'rounded-md border px-2 py-1 text-[10px] font-bold tracking-wide',
            mode === 'demo'
              ? 'border-gold/40 text-gold'
              : 'border-card-border text-neutral-400',
          )}
        >
          {mode === 'demo' ? 'DEMO' : 'USB'}
        </span>
      </div>

      <section className="mt-5">
        <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">FONTE</h3>
        <div className="mt-2 space-y-1.5">
          {SOURCE_OPTIONS.map((option) => {
            const active = option.id === source
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setSource(option.id)}
                className={cn(
                  'w-full cursor-pointer rounded-xl border px-3 py-2 text-left transition-colors',
                  active
                    ? 'border-accent/60 bg-accent/[0.08]'
                    : 'border-card-border bg-black/20 hover:bg-white/[0.03]',
                )}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      'text-[12px] font-semibold',
                      active ? 'text-accent' : 'text-neutral-200',
                    )}
                  >
                    {option.label}
                  </span>
                  {active && (
                    <span className="text-[10px] font-bold tracking-widest text-accent">
                      ATIVO
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] leading-relaxed text-neutral-500">
                  {option.hint}
                </p>
              </button>
            )
          })}
        </div>
      </section>

      <section className="mt-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">PEDAL</h3>
          <select
            value={pedalPiece}
            onChange={(event) => setPedalPiece(event.target.value as PieceId)}
            aria-label="Peça tocada pelo pedal"
            className="cursor-pointer rounded-md border border-card-border bg-black/40 px-2 py-1 text-[11px] text-neutral-200"
          >
            {PIECES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">
          O pedal toca sempre esta peça, em qualquer fonte de mapeamento. Padrão: bumbo.
        </p>
      </section>

      {source === 'camera' ? (
        <section className="mt-5">
          <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">CÂMERA</h3>
          <div className="mt-2 rounded-xl border border-card-border bg-black/20 px-3 py-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-neutral-300">
                {cameraStatus === 'running'
                  ? 'Câmera ativa'
                  : cameraStatus === 'starting'
                    ? 'Iniciando…'
                    : cameraStatus === 'error'
                      ? 'Erro na câmera'
                      : 'Câmera desligada'}
              </span>
              {cameraStatus !== 'running' && cameraStatus !== 'starting' && (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="cursor-pointer rounded-md border border-card-border px-2 py-1 text-[10px] font-bold text-neutral-200 hover:bg-white/5"
                >
                  Ligar
                </button>
              )}
            </div>
            {cameraStatus === 'error' && cameraError && (
              <p className="mt-1 text-[10px] leading-relaxed text-red-400">{cameraError}</p>
            )}
          </div>
          <p className="mt-2 rounded-lg border border-card-border bg-black/20 px-3 py-2 text-[10px] leading-relaxed text-neutral-500">
            A peça vem da posição da ponta da baqueta em relação ao seu peito: hi-hat à esquerda,
            caixa no centro, tom à direita; com a mão bem acima da cabeça, crash à esquerda e ride à
            direita. A câmera chega
            50–150 ms atrasada; o app compensa pela velocidade da mão. Sem recalibração: o corpo
            é a referência. Detalhes no painel Câmera.
          </p>
        </section>
      ) : (
        <>
      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">
            CALIBRAÇÃO
          </h3>
          <span
            className={cn(
              'text-[10px]',
              driftWarning ? 'text-gold' : 'text-neutral-500',
            )}
          >
            {sinceCalibration === null
              ? 'não calibrado'
              : `há ${formatAgo(sinceCalibration)}`}
          </span>
        </div>

        <Button
          variant="ghost"
          size="md"
          onClick={runCalibration}
          disabled={calibrating}
          className="mt-2 w-full justify-center text-[12px]"
        >
          <Crosshair size={14} />
          {calibrating ? 'Calibrando…' : 'Centralizar na caixa'}
        </Button>

        <p
          className={cn(
            'mt-2 rounded-lg border px-3 py-2 text-[10px] leading-relaxed',
            driftWarning
              ? 'border-gold/40 bg-gold/5 text-gold'
              : 'border-card-border bg-black/20 text-neutral-500',
          )}
        >
          O yaw deriva com o tempo — é a limitação do modo A. Recalibre a cada 2–3
          min. Aponte as baquetas para a caixa e pare: o CAL espera a imobilidade e só
          então coleta 1 s; movimento durante a coleta aborta.
        </p>

        {calibrating && (
          <p className="mt-2 rounded-lg border border-accent/40 bg-accent/5 px-3 py-2 text-[10px] leading-relaxed text-accent">
            Calibrando… mantenha a baqueta imóvel por cerca de 1 s.
          </p>
        )}

        {!calibrating && calibrationError && (
          <p className="mt-2 rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-2 text-[10px] leading-relaxed text-red-400">
            {calibrationErrorText(calibrationError)}
            {devices.length > 1 && failedDevice ? ` (${failedDevice.label})` : ''}
          </p>
        )}

        {!calibrating && !calibrationError && calibrationNotice && (
          <p className="mt-2 rounded-lg border border-accent/40 bg-accent/5 px-3 py-2 text-[10px] leading-relaxed text-accent">
            {calibrationNotice}
          </p>
        )}

        {notice && !calibrating && (
          <p className="mt-2 text-[10px] leading-relaxed text-neutral-300">{notice}</p>
        )}
      </section>

      <section className="mt-5">
        <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">
          ORIENTAÇÃO AO VIVO
        </h3>

        {devices.length === 0 ? (
          <p className="mt-2 text-[11px] text-neutral-500">
            Nenhum dispositivo pronto. Conecte uma baqueta para ver yaw/pitch.
          </p>
        ) : (
          <div className="mt-2 space-y-1.5">
            {devices.map((device) => (
              <div
                key={device.slot}
                className="flex items-center justify-between rounded-lg border border-card-border bg-black/20 px-3 py-1.5"
              >
                <span className="text-[11px] text-neutral-300">{device.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-neutral-400">
                  {device.calibration?.active
                    ? 'calibrando…'
                    : device.orientation
                      ? `yaw ${device.orientation.yaw.toFixed(1)}° · pitch ${device.orientation.pitch.toFixed(1)}°${
                          device.orientation.still ? ' · parado' : ''
                        }`
                      : '—'}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="relative mt-3 h-7 overflow-hidden rounded-lg border border-card-border bg-black/30">
          {sectors.map((sector) => {
            const left = ((sector.start + 180) / 360) * 100
            const width = ((sector.end - sector.start) / 360) * 100
            return (
              <div
                key={sector.piece}
                title={`${pieceLabel(sector.piece)}: ${sector.start}° a ${sector.end}°`}
                className={cn('absolute inset-y-0 opacity-35', PIECE_COLORS[sector.piece])}
                style={{ left: `${left}%`, width: `${width}%` }}
              />
            )
          })}

          {devices.map((device) =>
            device.orientation && !device.calibration?.active ? (
              <div
                key={`marker-${device.slot}`}
                title={`${device.label}: ${device.orientation.yaw.toFixed(1)}°`}
                className="absolute inset-y-0 w-0.5 bg-white transition-[left] duration-150"
                style={{ left: `${yawToPercent(device.orientation.yaw)}%` }}
              />
            ) : null,
          )}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[10px] text-neutral-600">
          <span>-180°</span>
          <span>0°</span>
          <span>+180°</span>
        </div>
      </section>

      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">
            SETORES
          </h3>
          <button
            type="button"
            onClick={resetSectors}
            title="Restaurar setores padrão"
            aria-label="Restaurar setores padrão"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-card-border text-neutral-400 hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <RotateCcw size={13} />
          </button>
        </div>

        <div className="mt-2 space-y-1">
          {sectors.map((sector) => (
            <div
              key={sector.piece}
              className="flex items-center gap-2 rounded-lg border border-card-border bg-black/20 px-3 py-1.5"
            >
              <span className={cn('h-2 w-2 rounded-full', PIECE_COLORS[sector.piece])} />
              <span className="flex-1 text-[11px] text-neutral-300">
                {pieceLabel(sector.piece)}
              </span>
              <span className="font-mono text-[10px] tabular-nums text-neutral-500">
                {sector.start}° … {sector.end}°
              </span>
            </div>
          ))}
          <div className="flex items-center gap-2 rounded-lg border border-card-border bg-black/20 px-3 py-1.5">
            <span className={cn('h-2 w-2 rounded-full', PIECE_COLORS.kick)} />
            <span className="flex-1 text-[11px] text-neutral-300">{pieceLabel('kick')}</span>
            <span className="text-[10px] text-neutral-500">pedal (sem yaw)</span>
          </div>
        </div>
      </section>

        </>
      )}

      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">
            ÚLTIMO GOLPE
          </h3>
          {decision && (
            <span className="text-[10px] text-neutral-500">
              {Math.round(decision.confidence * 100)}% de confiança
            </span>
          )}
        </div>

        {decision && pulse ? (
          <div className="mt-2 rounded-xl border border-card-border bg-black/20 px-3 py-2">
            <div className="flex items-center gap-2">
              <span className={cn('h-2.5 w-2.5 rounded-full', PIECE_COLORS[decision.piece])} />
              <span className="text-[12px] font-semibold text-white">
                {pieceLabel(decision.piece)}
              </span>
              <span className="ml-auto font-mono text-[10px] text-neutral-500">
                {pulse.hit.device}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-neutral-500">
              {decision.source === 'camera' ? (
                <>
                  {decision.zone ? `zona ${ZONE_TEXT[decision.zone] ?? decision.zone}` : 'sem zona'}
                  {decision.cameraAgeMs !== undefined
                    ? ` · mão de ${Math.round(decision.cameraAgeMs)} ms atrás`
                    : ''}
                </>
              ) : (
                <>
                  {pulse.hit.yaw !== undefined
                    ? `yaw ${pulse.hit.yaw.toFixed(1)}°`
                    : 'sem yaw'}
                  {pulse.hit.pitch !== undefined
                    ? ` · pitch ${pulse.hit.pitch.toFixed(1)}°`
                    : ''}
                </>
              )}
              {' · '}
              v{pulse.hit.velocity}
            </div>
            <p className="mt-1 text-[10px] text-neutral-600">{reasonText(decision)}</p>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-neutral-500">
            Toque uma baqueta (ou simule abaixo) para ver a classificação.
          </p>
        )}
      </section>

      <section className="mt-5">
        <h3 className="text-[11px] font-bold tracking-widest text-neutral-400">
          SIMULAR GOLPES
        </h3>
        <p className="mt-1 text-[10px] leading-relaxed text-neutral-500">
          {source === 'camera'
            ? 'Envia um HIT (o yaw não é usado): a peça é decidida pela posição da sua baqueta na câmera. '
            : 'Envia um HIT no centro do setor de cada peça. '}
          Só funciona no modo Demo com um dispositivo conectado.
        </p>
        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {PIECES.map((target) => (
            <button
              key={target.id}
              type="button"
              onClick={() => simulate(target.id)}
              disabled={mode !== 'demo' || readySlots.length === 0}
              className={cn(
                'flex items-center gap-2 rounded-lg border border-card-border px-3 py-2 text-left text-[11px] transition-colors',
                mode === 'demo' && readySlots.length > 0
                  ? 'cursor-pointer text-neutral-200 hover:bg-white/5'
                  : 'cursor-not-allowed text-neutral-600',
              )}
            >
              <Zap size={13} className="shrink-0" />
              {target.label}
            </button>
          ))}
        </div>
      </section>
    </Card>
  )
}

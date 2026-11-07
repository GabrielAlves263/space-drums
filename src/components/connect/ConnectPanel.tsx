import { useState } from 'react'
import { Cable, FlaskConical, Loader2, Plug, Unplug, Zap } from 'lucide-react'
import { mockDevices } from '@/mocks/devices'
import { Card } from '@/shared/ui/card'
import { Button } from '@/shared/ui/button'
import { cn } from '@/shared/lib'
import { useHitPulse, useSerial, type HitPulse } from '@/hardware/useSerial'
import type { DeviceSessionStatus, SessionPhase } from '@/hardware/types'

const PHASE_LABEL: Record<SessionPhase, string> = {
  connecting: 'abrindo porta…',
  connected: 'aguardando SPACEDRUM_READY…',
  ready: 'pronto',
  stale: 'sem resposta ao PING',
  error: 'erro',
  closed: 'desconectado',
}

function describe(status: DeviceSessionStatus): string {
  const parts: string[] = []

  if (status.phase === 'ready' || status.phase === 'stale') {
    if (status.fw) parts.push(`fw ${status.fw}`)
    if (status.whoAmI) parts.push(`IMU 0x${status.whoAmI.toString(16).toUpperCase()}`)
    if (status.accelG) parts.push(`±${status.accelG} g`)
    if (status.sampleRate) parts.push(`${status.sampleRate} Hz`)
    if (status.rttMs !== undefined) parts.push(`rtt ${status.rttMs} ms`)
    if (!status.clockSynced) parts.push('clock não sincronizado')
  }

  if (status.phase === 'stale') parts.push(PHASE_LABEL.stale)
  if (status.phase === 'error' && status.error) parts.push(status.error)
  if (status.calibration?.active) parts.push('calibrando…')

  return parts.length > 0 ? parts.join(' · ') : PHASE_LABEL[status.phase]
}

function SignalDot({ status, pulse }: { status?: DeviceSessionStatus; pulse: HitPulse | null }) {
  const on = status?.phase === 'ready'
  const stale = status?.phase === 'stale' || status?.phase === 'error'

  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
      <span
        className={cn(
          'absolute inset-0 rounded-full',
          on ? 'bg-accent' : stale ? 'bg-red-500/80' : 'bg-neutral-600',
        )}
      />
      {pulse && on && (
        <span
          key={pulse.nonce}
          className="absolute inset-0 rounded-full bg-accent animate-ping"
        />
      )}
    </span>
  )
}

function DeviceRow({
  id,
  label,
  demo,
}: {
  id: string
  label: string
  demo: boolean
}) {
  const { sessions, connect, disconnect, simulateHit } = useSerial()
  const status = sessions[id]
  const pulse = useHitPulse(status?.device ?? id)
  const connected = status !== undefined && status.phase !== 'closed'
  const busy = status?.phase === 'connecting'

  return (
    <div
      className={cn(
        'rounded-xl border px-3 py-2.5 transition-colors',
        connected ? 'border-accent/40 bg-accent/[0.06]' : 'border-card-border bg-black/20',
      )}
    >
      <div className="flex items-center gap-2.5">
        <SignalDot status={status} pulse={pulse} />

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] text-neutral-100">{label}</div>
          <div className="truncate text-[11px] text-neutral-500">
            {status ? describe(status) : 'desconectado'}
          </div>
        </div>

        {demo && connected && (
          <button
            type="button"
            title="Simular um golpe"
            aria-label="Simular um golpe"
            onClick={() => simulateHit(id)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-card-border text-neutral-300 hover:bg-white/5 cursor-pointer"
          >
            <Zap size={14} />
          </button>
        )}

        <Button
          variant={connected ? 'ghost' : 'primary'}
          size="md"
          disabled={busy}
          onClick={() => (connected ? void disconnect(id) : void connect(id, label))}
          className="h-8 shrink-0 px-3 text-[11px]"
        >
          {busy ? (
            <Loader2 size={13} className="animate-spin" />
          ) : connected ? (
            <Unplug size={13} />
          ) : (
            <Plug size={13} />
          )}
          {connected ? 'Sair' : 'Conectar'}
        </Button>
      </div>

      {status?.calibration?.g && status.calibration.normG !== undefined && (
        <div className="mt-1.5 font-mono text-[10px] text-neutral-500">
          calibração |g| = {status.calibration.normG.toFixed(3)}
          {Math.abs(status.calibration.normG - 1) > 0.05 && (
            <span className="ml-1 text-gold">(fora do esperado)</span>
          )}
        </div>
      )}
    </div>
  )
}

export function ConnectPanel() {
  const { supported, mode, setMode, log } = useSerial()
  const [showLog, setShowLog] = useState(false)

  return (
    <Card className="p-6">
      <h2 className="text-[13px] font-extrabold tracking-widest text-white">
        CONECTAR DISPOSITIVOS
      </h2>

      <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-card-border bg-black/30 p-1">
        <button
          type="button"
          onClick={() => setMode('usb')}
          className={cn(
            'flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold tracking-wide transition-colors cursor-pointer',
            mode === 'usb' ? 'bg-card text-white' : 'text-neutral-400 hover:text-white',
          )}
        >
          <Cable size={13} /> USB Serial
        </button>
        <button
          type="button"
          onClick={() => setMode('demo')}
          className={cn(
            'flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold tracking-wide transition-colors cursor-pointer',
            mode === 'demo' ? 'bg-card text-white' : 'text-neutral-400 hover:text-white',
          )}
        >
          <FlaskConical size={13} /> Demo
        </button>
      </div>

      {!supported && mode === 'usb' && (
        <p className="mt-3 rounded-lg border border-gold/30 bg-gold/5 px-3 py-2 text-[11px] leading-relaxed text-gold">
          Este navegador não tem Web Serial. Use Chrome ou Edge no desktop (localhost ou
          HTTPS) — ou troque para <strong>Demo</strong>.
        </p>
      )}

      <div className="mt-4 space-y-2">
        {mockDevices.map((device) => (
          <DeviceRow
            key={device.id}
            id={device.id}
            label={device.label}
            demo={mode === 'demo'}
          />
        ))}
      </div>

      <p className="mt-4 text-[11px] leading-relaxed text-neutral-500">
        {mode === 'demo'
          ? 'Firmware simulado: mesmos comandos e mesmo formato de HIT do ESP32. Use o raio para simular golpes.'
          : 'Abrir a porta reinicia o ESP32-C3; o handshake recomeça sozinho. Feche o Serial Monitor da Arduino IDE antes.'}
      </p>

      <button
        type="button"
        onClick={() => setShowLog((value) => !value)}
        className="mt-3 text-[11px] font-semibold tracking-wide text-neutral-400 hover:text-white cursor-pointer"
      >
        {showLog ? 'ocultar' : 'mostrar'} diagnóstico ({log.length})
      </button>

      {showLog && (
        <div className="mt-2 max-h-44 overflow-auto rounded-lg border border-card-border bg-black/40 p-2 font-mono text-[10px] leading-relaxed">
          {log.length === 0 && <div className="text-neutral-600">sem mensagens</div>}
          {log.map((entry, index) => (
            <div
              key={`${entry.at}-${index}`}
              className={cn(
                'truncate',
                entry.direction === 'in'
                  ? 'text-neutral-300'
                  : entry.direction === 'out'
                    ? 'text-accent/80'
                    : 'text-neutral-500',
              )}
              title={entry.text}
            >
              <span className="text-neutral-600">{entry.slot} </span>
              {entry.direction === 'out' ? '> ' : entry.direction === 'in' ? '< ' : '* '}
              {entry.text}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

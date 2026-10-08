import { useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { mockDevices } from '@/mocks/devices'
import { Card } from '@/shared/ui/card'
import { cn } from '@/shared/lib'

export function ConnectPanel() {
  const [connected, setConnected] = useState<Record<string, boolean>>({})

  return (
    <Card className="p-6">
      <h2 className="text-[13px] font-extrabold tracking-widest text-white">
        CONECTAR DISPOSITIVOS
      </h2>
      <div className="mt-4 space-y-3">
        {mockDevices.map((d) => {
          const on = !!connected[d.id]
          return (
            <div key={d.id} className="flex items-center gap-2">
              <button
                onClick={() => setConnected((s) => ({ ...s, [d.id]: !s[d.id] }))}
                className={cn(
                  'h-10 flex-1 rounded-lg border px-4 text-left text-[13px] transition-colors cursor-pointer',
                  on
                    ? 'border-accent/60 bg-accent/10 text-white'
                    : 'border-card-border bg-black/30 text-neutral-300 hover:bg-white/5',
                )}
              >
                {d.label}
              </button>
              <span
                title={on ? 'sinal ativo (mock)' : 'sem sinal (mock)'}
                className={cn(
                  'flex h-10 w-12 items-center justify-center rounded-lg border',
                  on ? 'border-accent/60 text-accent' : 'border-card-border text-neutral-400',
                )}
              >
                <BarChart3 size={17} />
              </span>
            </div>
          )
        })}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-neutral-500">
        Toque para simular conexão (mock). O estado fica só em memória.
      </p>
    </Card>
  )
}

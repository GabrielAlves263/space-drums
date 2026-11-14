import { AudioLines, Bluetooth, Camera, Settings, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/shared/lib'

export type PanelId = 'connect' | 'sample' | 'metronome' | 'mapping' | 'camera'

const items: { id: PanelId; icon: typeof Bluetooth; label: string }[] = [
  { id: 'connect', icon: Bluetooth, label: 'Conectar' },
  { id: 'sample', icon: SlidersHorizontal, label: 'Sample' },
  { id: 'metronome', icon: AudioLines, label: 'Metrônomo' },
  { id: 'mapping', icon: Settings, label: 'Mapeamento' },
  { id: 'camera', icon: Camera, label: 'Câmera' },
]

export function TopBar({
  active,
  onChange,
}: {
  active: PanelId
  onChange: (p: PanelId) => void
}) {
  return (
    <header className="flex h-16 items-center justify-between border-b border-card-border px-4 sm:px-6">
      <div className="text-sm font-extrabold tracking-wider">
        <span className="text-white">SPACE</span> <span className="text-accent">DRUMS</span>
      </div>
      <nav className="flex items-center gap-1.5">
        {items.map(({ id, icon: Icon, label }) => {
          const isActive = id === active
          return (
            <button
              key={id}
              title={label}
              aria-label={label}
              onClick={() => onChange(id)}
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded-lg border text-neutral-400 transition-colors cursor-pointer',
                isActive
                  ? 'border-card-border bg-card text-white'
                  : 'border-transparent hover:bg-white/5 hover:text-white',
              )}
            >
              <Icon size={17} />
            </button>
          )
        })}
      </nav>
    </header>
  )
}

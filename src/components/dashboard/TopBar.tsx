import { Link, useNavigate } from 'react-router-dom'
import {
  AudioLines,
  Bluetooth,
  Camera,
  LogOut,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { useAuth } from '@/components/auth/useAuth'
import { SyncIndicator } from '@/settings/SyncIndicator'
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
  const { status, user, logout } = useAuth()
  const navigate = useNavigate()

  const signOut = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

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
      <div className="flex items-center gap-3">
        <SyncIndicator />
        {status === 'authenticated' && (
          <>
            {user?.role === 'admin' && (
              <Link
                to="/admin"
                title="Administração"
                aria-label="Administração"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-gold hover:bg-white/5"
              >
                <ShieldCheck size={16} />
              </Link>
            )}
            <span className="hidden text-[12px] text-neutral-400 sm:inline">{user?.nickname}</span>
            <button
              type="button"
              title="Sair"
              aria-label="Sair da conta"
              onClick={() => void signOut()}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-neutral-400 hover:bg-white/5 hover:text-white cursor-pointer"
            >
              <LogOut size={16} />
            </button>
          </>
        )}
        {status === 'guest' && (
          <Link to="/login" className="text-[12px] font-semibold text-gold hover:underline">
            Entrar
          </Link>
        )}
      </div>
    </header>
  )
}

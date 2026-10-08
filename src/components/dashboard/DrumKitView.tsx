import { cn } from '@/shared/lib'

export function DrumKitView({ dimmed }: { dimmed: boolean }) {
  return (
    <div className="flex min-h-[320px] flex-1 items-center justify-center p-4 sm:p-8">
      <img
        src="/bateria.png"
        alt="Bateria eletrônica Space Drums"
        className={cn(
          'w-full max-w-[640px] select-none object-contain transition-all duration-500',
          dimmed && 'opacity-40 brightness-50 saturate-50',
        )}
        draggable={false}
      />
    </div>
  )
}

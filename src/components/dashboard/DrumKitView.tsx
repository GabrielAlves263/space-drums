import { useHitPulse } from '@/hardware/useSerial'
import { useMapping } from '@/mapping/useMapping'
import { PIECES, type PieceId } from '@/settings/pieces'
import { cn } from '@/shared/lib'

export function DrumKitView({
  dimmed,
  selected,
  onSelect,
}: {
  dimmed: boolean
  selected: PieceId
  onSelect: (piece: PieceId) => void
}) {
  const pulse = useHitPulse()
  const { classify } = useMapping()

  // O flash segue a peça identificada pelo mapeamento, não a peça do seletor.
  const flashPiece = pulse ? classify(pulse.hit, selected).piece : null

  return (
    <div className="flex min-h-[320px] flex-1 items-center justify-center p-4 sm:p-8">
      <div className="relative w-full max-w-[640px]">
        <img
          src="/bateria.png"
          alt="Bateria eletrônica Space Drums"
          className={cn(
            'w-full select-none object-contain transition-all duration-500',
            dimmed && 'opacity-40 brightness-50 saturate-50',
          )}
          draggable={false}
        />

        {PIECES.map((piece) => {
          const isSelected = piece.id === selected

          return (
            <button
              key={piece.id}
              type="button"
              onClick={() => onSelect(piece.id)}
              aria-label={`Tocar ${piece.label}`}
              aria-pressed={isSelected}
              title={piece.label}
              style={{
                left: `${piece.hotspot.x}%`,
                top: `${piece.hotspot.y}%`,
                width: `${piece.hotspot.r * 2}%`,
              }}
              className={cn(
                'group absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors cursor-pointer',
                dimmed ? 'opacity-60' : 'opacity-100',
                isSelected
                  ? 'border-accent/80 bg-accent/15'
                  : 'border-white/0 bg-white/0 hover:border-white/30 hover:bg-white/10',
              )}
            >
              {piece.id === flashPiece && pulse && (
                <span
                  key={pulse.nonce}
                  className={cn(
                    'hit-flash pointer-events-none absolute -inset-2 rounded-full border-2',
                    isSelected ? 'border-accent' : 'border-gold',
                  )}
                />
              )}

              <span
                className={cn(
                  'pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap text-[10px] font-bold tracking-widest transition-colors',
                  isSelected ? 'text-accent' : 'text-white/0 group-hover:text-white/70',
                )}
              >
                {piece.label}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

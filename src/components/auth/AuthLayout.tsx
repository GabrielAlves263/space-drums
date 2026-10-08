import * as React from 'react'
import { cn } from '@/shared/lib'
import { Card } from '@/shared/ui/card'

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center overflow-hidden bg-black px-4 py-10">
      {/* fundo: bateria escurecida */}
      <img
        src="/bateria.png"
        alt=""
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15 grayscale brightness-50"
      />
      <div className="absolute inset-0 bg-black/70" />
      <Card className={cn('relative w-full max-w-[560px] p-8 sm:p-10')}>{children}</Card>
    </div>
  )
}

export function BrandTitle({ subtitle }: { subtitle: string }) {
  return (
    <div className="mb-6 text-center">
      <h1 className="text-4xl font-extrabold tracking-wide">
        <span className="text-white">SPACE</span> <span className="text-accent">DRUMS</span>
      </h1>
      <p className="mt-2 text-sm text-neutral-300">{subtitle}</p>
    </div>
  )
}

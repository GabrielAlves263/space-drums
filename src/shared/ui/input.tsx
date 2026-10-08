import * as React from 'react'
import { cn } from '@/shared/lib'

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-12 w-full rounded-lg border border-card-border bg-black/40 px-4 pl-11 text-sm text-neutral-200 placeholder:text-neutral-500 outline-none focus:border-gold/60',
        className,
      )}
      {...props}
    />
  )
}

export function Field({
  icon,
  children,
}: {
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-300">
        {icon}
      </span>
      {children}
    </div>
  )
}

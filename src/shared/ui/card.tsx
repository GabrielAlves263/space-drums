import * as React from 'react'
import { cn } from '@/shared/lib'

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-3xl border border-card-border bg-card/90 shadow-2xl backdrop-blur',
        className,
      )}
      {...props}
    />
  )
}

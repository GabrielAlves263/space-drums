import * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/shared/lib'

interface MockSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  options: string[]
}

export function MockSelect({ options, className, ...props }: MockSelectProps) {
  return (
    <div className={cn('relative', className)}>
      <select
        className="h-9 w-full appearance-none rounded-lg border border-card-border bg-black/40 pl-3 pr-8 text-[13px] text-neutral-200 outline-none focus:border-gold/60 cursor-pointer"
        {...props}
      >
        {options.map((o) => (
          <option key={o} value={o} className="bg-card">
            {o}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
    </div>
  )
}

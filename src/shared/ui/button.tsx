import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/shared/lib'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold tracking-wide transition-colors focus:outline-none disabled:opacity-50 disabled:pointer-events-none cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-gold text-black hover:brightness-110 uppercase',
        ghost: 'border border-card-border text-neutral-300 hover:bg-white/5',
        icon: 'border border-card-border text-neutral-400 hover:bg-white/5 rounded-lg',
      },
      size: {
        lg: 'h-12 px-6',
        md: 'h-10 px-4',
        icon: 'h-9 w-9',
        circle: 'h-14 w-14 rounded-full',
      },
    },
    defaultVariants: { variant: 'primary', size: 'lg' },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />
}

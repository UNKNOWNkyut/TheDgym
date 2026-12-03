import type { ReactNode } from 'react'
import type { BadgeVariant } from '@/types'

interface BadgeProps {
  children: ReactNode
  variant?: BadgeVariant
  size?: 'sm' | 'md'
  dot?: boolean
  onDark?: boolean
  className?: string
}

const variantClasses: Record<BadgeVariant, string> = {
  default: 'bg-transparent border-0 text-zinc-700 dark:text-neutral-200',
  primary: 'bg-transparent border-0 text-red-700 dark:text-red-300',
  accent: 'bg-transparent border-0 text-zinc-900 dark:text-white',
  secondary: 'bg-transparent border-0 text-red-700 dark:text-red-200',
  success: 'bg-transparent border-0 text-emerald-700 dark:text-emerald-300',
  warning: 'bg-transparent border-0 text-amber-700 dark:text-amber-300',
  danger: 'bg-transparent border-0 text-red-700 dark:text-red-300',
  info: 'bg-transparent border-0 text-blue-700 dark:text-blue-300',
  red: 'bg-transparent border-0 text-red-700 dark:text-red-300',
}

const dotColors: Record<BadgeVariant, string> = {
  default: 'bg-zinc-500 dark:bg-neutral-400',
  primary: 'bg-red-600 dark:bg-primary-400',
  accent: 'bg-zinc-900 dark:bg-white',
  secondary: 'bg-red-600 dark:bg-red-300',
  success: 'bg-emerald-600 dark:bg-emerald-300',
  warning: 'bg-amber-600 dark:bg-amber-300',
  danger: 'bg-red-600 dark:bg-red-300',
  info: 'bg-blue-600 dark:bg-blue-300',
  red: 'bg-red-600 dark:bg-primary-400',
}

const darkSurfaceVariantClasses: Record<BadgeVariant, string> = {
  default: 'bg-transparent border-0 text-zinc-300',
  primary: 'bg-transparent border-0 text-red-400',
  accent: 'bg-transparent border-0 text-white',
  secondary: 'bg-transparent border-0 text-red-300',
  success: 'bg-transparent border-0 text-emerald-300',
  warning: 'bg-transparent border-0 text-amber-300',
  danger: 'bg-transparent border-0 text-red-400',
  info: 'bg-transparent border-0 text-blue-300',
  red: 'bg-transparent border-0 text-red-400',
}

const darkSurfaceDotColors: Record<BadgeVariant, string> = {
  default: 'bg-zinc-300',
  primary: 'bg-red-400',
  accent: 'bg-white',
  secondary: 'bg-red-300',
  success: 'bg-emerald-400',
  warning: 'bg-amber-300',
  danger: 'bg-red-400',
  info: 'bg-blue-300',
  red: 'bg-red-400',
}

export function Badge({
  children,
  variant = 'default',
  size = 'sm',
  dot = false,
  onDark = false,
  className = '',
}: BadgeProps) {
  const activeVariantClasses = onDark ? darkSurfaceVariantClasses : variantClasses
  const activeDotColors = onDark ? darkSurfaceDotColors : dotColors

  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-none bg-transparent border-0 px-0 py-0 font-body font-medium',
        size === 'sm' ? 'text-xs' : 'text-sm',
        activeVariantClasses[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeDotColors[variant]}`}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  )
}

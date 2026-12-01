import type { ReactNode, HTMLAttributes } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  /** Adds a subtle red glow on hover — use for featured/hero cards */
  featured?: boolean
  /** Remove padding for custom layout inside */
  noPadding?: boolean
  /** Use transparent background for role-based portal surfaces */
  transparent?: boolean
}

export function Card({
  children,
  featured = false,
  noPadding = false,
  transparent = false,
  className = '',
  ...props
}: CardProps) {
  return (
    <div
      className={[
        transparent
          ? 'bg-transparent rounded-2xl border border-white/[0.08] shadow-none'
          : 'bg-surface rounded-2xl border border-white/10 shadow-md',
        'cinema-card-motion',
        featured
          ? transparent
            ? 'hover:border-red/45'
            : 'hover:border-red/45 hover:shadow-[0_0_28px_rgba(229,9,19,0.18)]'
          : transparent
            ? 'hover:border-white/20'
            : 'hover:border-white/20 hover:shadow-[0_8px_24px_rgba(0,0,0,0.45)]',
        noPadding ? '' : 'p-6',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    >
      {children}
    </div>
  )
}

import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { ButtonVariant, ButtonSize } from '@/types'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  children: ReactNode
  fullWidth?: boolean
  loading?: boolean
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: [
    'bg-red text-white',
    'hover:bg-red-hover active:bg-red-active shadow-sm hover:shadow-[0_0_20px_rgba(229,9,19,0.35)]',
    'active:scale-[0.98]',
    'disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:shadow-none',
  ].join(' '),

  secondary: [
    'bg-surface-2 text-white border border-white/12',
    'hover:bg-surface-3 hover:border-white/20',
    'active:scale-[0.98]',
    'disabled:opacity-45 disabled:cursor-not-allowed',
  ].join(' '),

  outline: [
    'bg-transparent text-primary-400 border border-red',
    'hover:bg-red/15 hover:text-white',
    'active:scale-[0.98]',
    'disabled:opacity-45 disabled:cursor-not-allowed',
  ].join(' '),

  ghost: [
    'text-neutral-200 bg-transparent',
    'hover:text-white hover:bg-white/8',
    'active:scale-[0.98]',
    'disabled:opacity-45 disabled:cursor-not-allowed',
  ].join(' '),

  danger: [
    'bg-danger text-white',
    'hover:brightness-110',
    'active:scale-[0.98]',
    'disabled:opacity-45 disabled:cursor-not-allowed',
  ].join(' '),

  pill: [
    'bg-[#f8f3f3] text-[#09080a] rounded-full',
    'hover:bg-red hover:text-white hover:-translate-y-0.5 hover:shadow-[0_0_24px_rgba(229,9,19,0.45)]',
    'active:scale-[0.98]',
    'disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:transform-none',
  ].join(' '),
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'text-sm px-4 py-2 min-h-[36px]',
  md: 'text-sm px-5 py-2.5 min-h-[44px]',
  lg: 'text-base px-7 py-3.5 min-h-[52px]',
}

export function Button({
  variant = 'primary',
  size = 'md',
  children,
  fullWidth = false,
  loading = false,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={[
        'inline-flex items-center justify-center gap-2',
        'font-body font-semibold',
        variant === 'pill' ? 'rounded-full' : 'rounded-lg',
        'transition-all duration-150 cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        variantClasses[variant],
        sizeClasses[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      disabled={disabled || loading}
      {...props}
    >
      {loading && (
        <span
          className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  )
}

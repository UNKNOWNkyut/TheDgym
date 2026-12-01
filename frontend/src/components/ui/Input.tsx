import type { InputHTMLAttributes, ReactNode } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  labelClassName?: string
  error?: string
  hint?: string
  leftIcon?: ReactNode
  rightIcon?: ReactNode
}

export function Input({
  label,
  labelClassName = 'text-neutral-200',
  error,
  hint,
  leftIcon,
  rightIcon,
  id,
  className = '',
  ...props
}: InputProps) {
  const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-')

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className={`font-body text-sm font-medium ${labelClassName}`}
        >
          {label}
        </label>
      )}

      <div className="relative flex items-center">
        {leftIcon && (
          <span className="absolute left-3 text-neutral-400 pointer-events-none" aria-hidden="true">
            {leftIcon}
          </span>
        )}

        <input
          id={inputId}
          className={[
            'w-full bg-surface text-white',
            'border rounded-lg px-4 py-3',
            'font-body text-sm placeholder:text-neutral-400',
            'transition-all duration-150',
            error
              ? 'border-danger focus:border-danger focus:ring-2 focus:ring-danger/25'
              : 'border-white/15 focus:border-red focus:ring-2 focus:ring-red/25',
            'focus:outline-none',
            leftIcon ? 'pl-10' : '',
            rightIcon ? 'pr-10' : '',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          aria-describedby={
            error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined
          }
          aria-invalid={error ? true : undefined}
          {...props}
        />

        {rightIcon && (
          <span className="absolute right-3 text-neutral-400" aria-hidden="true">
            {rightIcon}
          </span>
        )}
      </div>

      {error && (
        <p id={`${inputId}-error`} className="font-body text-xs text-danger" role="alert">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={`${inputId}-hint`} className="font-body text-xs text-neutral-400">
          {hint}
        </p>
      )}
    </div>
  )
}

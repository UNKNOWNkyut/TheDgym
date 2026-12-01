import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'

interface GlowGlassCardProps {
  children: ReactNode
  className?: string
  innerClassName?: string
  to?: string
  surfaceVariant?: 'dark' | 'adaptive'
}

export function GlowGlassCard({
  children,
  className,
  innerClassName,
  to,
  surfaceVariant = 'dark',
}: GlowGlassCardProps) {
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
      }
    }
  }, [])

  const updatePointerCoords = (el: HTMLElement, clientX: number, clientY: number) => {
    el.dataset.glowActive = 'true'
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      const rect = el.getBoundingClientRect()
      el.style.setProperty('--mouse-x', `${clientX - rect.left}px`)
      el.style.setProperty('--mouse-y', `${clientY - rect.top}px`)
    })
  }

  const handlePointerEnter = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return
    updatePointerCoords(e.currentTarget, e.clientX, e.clientY)
  }

  const handlePointerMove = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return
    updatePointerCoords(e.currentTarget, e.clientX, e.clientY)
  }

  const handlePointerLeave = (e: PointerEvent<HTMLElement>) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    delete e.currentTarget.dataset.glowActive
  }

  const cardClassName = cn(
    'glass-glow-card',
    surfaceVariant === 'adaptive' && 'glass-glow-card--adaptive',
    className,
  )

  const content = (
    <div className={cn('glass-glow-card__inner', innerClassName)}>{children}</div>
  )

  if (to) {
    return (
      <Link
        to={to}
        onPointerEnter={handlePointerEnter}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={cardClassName}
      >
        {content}
      </Link>
    )
  }

  return (
    <div
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cardClassName}
    >
      {content}
    </div>
  )
}

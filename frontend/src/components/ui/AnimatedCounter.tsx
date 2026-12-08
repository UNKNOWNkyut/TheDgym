import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '@/utils/motion'

interface AnimatedCounterProps {
  value: number
  duration?: number
  format?: (value: number) => string
  className?: string
}

const DEFAULT_FORMATTER = (n: number) => Math.round(n).toLocaleString('en-PH')

export function AnimatedCounter({
  value,
  duration = 750,
  format = DEFAULT_FORMATTER,
  className = '',
}: AnimatedCounterProps) {
  const safeTarget = Number.isFinite(value) ? value : 0
  const reduced = prefersReducedMotion()
  const [displayValue, setDisplayValue] = useState<number>(() => (reduced ? safeTarget : 0))
  const currentRef = useRef<number>(reduced ? safeTarget : 0)

  useEffect(() => {
    if (reduced) {
      currentRef.current = safeTarget
      return
    }

    const startValue = currentRef.current
    if (Math.abs(safeTarget - startValue) < 0.0001) {
      return
    }

    let rafId = 0
    let startTs: number | null = null

    const tick = (now: number) => {
      if (startTs === null) startTs = now
      const elapsed = now - startTs
      const progress = Math.min(1, duration > 0 ? elapsed / duration : 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = startValue + (safeTarget - startValue) * eased

      currentRef.current = next
      setDisplayValue(next)

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick)
      } else {
        currentRef.current = safeTarget
        setDisplayValue(safeTarget)
      }
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [safeTarget, duration, reduced])

  const renderedValue = reduced ? safeTarget : displayValue
  const finalFormatted = format(safeTarget)
  const displayFormatted = format(renderedValue)

  return (
    <span className={`tabular-nums ${className}`}>
      <span className="sr-only">{finalFormatted}</span>
      <span aria-hidden="true">{displayFormatted}</span>
    </span>
  )
}

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface CursorCoords {
  x: number
  y: number
  containerWidth: number
  containerHeight: number
}

interface CursorTooltipProps {
  visible: boolean
  coords: CursorCoords | null
  children: ReactNode
  offsetX?: number
  offsetY?: number
  className?: string
}

const EDGE_PAD = 8

export function CursorTooltip({
  visible,
  coords,
  children,
  offsetX = 14,
  offsetY = 14,
  className = '',
}: CursorTooltipProps) {
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 })

  useLayoutEffect(() => {
    if (!visible || !coords) return
    const el = tooltipRef.current
    const width = el?.offsetWidth || 210
    const height = el?.offsetHeight || 96

    const maxLeft = Math.max(EDGE_PAD, coords.containerWidth - width - EDGE_PAD)
    const maxTop = Math.max(EDGE_PAD, coords.containerHeight - height - EDGE_PAD)

    const preferLeft = coords.x + offsetX + width > coords.containerWidth - EDGE_PAD
    const rawLeft = preferLeft ? coords.x - offsetX - width : coords.x + offsetX

    const preferBelow = coords.y - offsetY - height < EDGE_PAD
    const rawTop = preferBelow ? coords.y + offsetY : coords.y - height - offsetY

    setPos({
      left: Math.max(EDGE_PAD, Math.min(maxLeft, rawLeft)),
      top: Math.max(EDGE_PAD, Math.min(maxTop, rawTop)),
    })
  }, [visible, coords, offsetX, offsetY, children])

  if (!visible || !coords) return null

  return (
    <div
      ref={tooltipRef}
      role="status"
      aria-live="polite"
      style={{ transform: `translate3d(${pos.left}px, ${pos.top}px, 0)` }}
      className={`pointer-events-none absolute left-0 top-0 z-30 rounded-xl border border-black/12 dark:border-white/15 bg-white/95 dark:bg-[#141317]/95 text-zinc-900 dark:text-white px-3.5 py-2.5 shadow-[0_12px_30px_rgba(0,0,0,0.12)] dark:shadow-[0_16px_38px_rgba(0,0,0,0.6)] backdrop-blur-md transition-[transform] duration-75 ease-out will-change-transform ${className}`}
    >
      {children}
    </div>
  )
}

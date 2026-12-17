import { useRef, useState, type MouseEvent } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { CursorTooltip, type CursorCoords } from '@/components/ui/CursorTooltip'
import { Skeleton } from '@/components/ui/Skeleton'
import type { AnalyticsOverview } from '@/types/auth'
import { prefersReducedMotion } from '@/utils/motion'

gsap.registerPlugin(ScrollTrigger)

type HourlyItem = AnalyticsOverview['hourly_distribution'][number]

interface AnalyticsHourlyMiniChartProps {
  distribution: HourlyItem[]
  peakHourLabel?: string
  loading?: boolean
  periodLabel?: string
}

/**
 * Compact monochrome hourly check-in histogram (6 AM - 9 PM) with strictly the
 * single peak bar highlighted in brand crimson and a cursor-following tooltip.
 */
export function AnalyticsHourlyMiniChart({
  distribution,
  peakHourLabel,
  loading = false,
  periodLabel,
}: AnalyticsHourlyMiniChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [hoverState, setHoverState] = useState<{
    idx: number
    coords: CursorCoords
  } | null>(null)

  const maxHourlyCount = Math.max(...distribution.map((item) => item.count), 1)
  const hasAnyVisits = distribution.some((item) => item.count > 0)
  const matchedPeakIdx = hasAnyVisits
    ? distribution.findIndex((item) => peakHourLabel && item.hour_label === peakHourLabel)
    : -1
  const peakIdx =
    matchedPeakIdx >= 0
      ? matchedPeakIdx
      : hasAnyVisits
        ? distribution.findIndex((item) => item.count === maxHourlyCount)
        : -1

  useGSAP(
    () => {
      if (loading || distribution.length === 0 || !containerRef.current) return
      const bars = containerRef.current.querySelectorAll<HTMLElement>('.hourly-mini-bar')
      if (!bars.length) return

      if (prefersReducedMotion()) {
        gsap.set(bars, { scaleY: 1 })
        return
      }

      gsap.fromTo(
        bars,
        { scaleY: 0, transformOrigin: 'bottom center' },
        {
          scaleY: 1,
          duration: 0.42,
          stagger: 0.024,
          ease: 'power3.out',
          clearProps: 'transform',
        },
      )
    },
    { scope: containerRef, dependencies: [distribution, loading, periodLabel] },
  )

  if (loading) {
    return <Skeleton className="h-24 w-full rounded-lg" />
  }

  if (distribution.length === 0) {
    return (
      <div className="h-24 flex items-center justify-center text-xs text-neutral-400">
        No hourly check-ins recorded.
      </div>
    )
  }

  const activeItem =
    hoverState !== null && hoverState.idx >= 0 && hoverState.idx < distribution.length
      ? distribution[hoverState.idx]
      : null
  const activeIsPeak = hoverState !== null && hoverState.idx === peakIdx

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const box = containerRef.current
    if (!box || distribution.length === 0) return
    const rect = box.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const relX = e.clientX - rect.left
    const relY = e.clientY - rect.top
    const rawIdx = Math.floor((relX / rect.width) * distribution.length)
    const idx = Math.max(0, Math.min(distribution.length - 1, rawIdx))

    setHoverState({
      idx,
      coords: {
        x: relX,
        y: relY,
        containerWidth: rect.width,
        containerHeight: rect.height,
      },
    })
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverState(null)}
      className="relative select-none"
      role="img"
      aria-label={`Hourly check-in distribution for ${periodLabel ?? 'selected period'}`}
    >
      <CursorTooltip
        visible={activeItem !== null && hoverState !== null}
        coords={hoverState?.coords ?? null}
        className="min-w-[144px]"
      >
        {activeItem && (
          <div className="space-y-0.5 font-body text-xs tabular-nums">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-neutral-300">{activeItem.hour_label}</span>
              {activeIsPeak && (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-red-400">
                  Peak
                </span>
              )}
            </div>
            <p className="font-bold text-white">
              {activeItem.count} check-in{activeItem.count === 1 ? '' : 's'}
            </p>
          </div>
        )}
      </CursorTooltip>

      <div className="h-[68px] w-full flex items-end gap-1">
        {distribution.map((item, idx) => {
          const heightPct =
            item.count > 0 ? Math.max(16, Math.round((item.count / maxHourlyCount) * 100)) : 6
          const isPeak = idx === peakIdx
          const isHovered = hoverState?.idx === idx

          const barToneClass = isPeak
            ? 'bg-red'
            : item.count > 0
              ? isHovered
                ? 'bg-white/30 opacity-100'
                : 'bg-white/30 opacity-75'
              : isHovered
                ? 'bg-white/10 opacity-100'
                : 'bg-white/10 opacity-75'

          return (
            <div key={item.hour} className="flex-1 h-full flex items-end cursor-pointer">
              <div
                style={{ height: `${heightPct}%` }}
                className={`hourly-mini-bar w-full rounded-t-xs transition-colors duration-150 ${barToneClass}`}
              />
            </div>
          )
        })}
      </div>

      {/* Compact Hour Axis */}
      <div className="w-full flex items-center gap-1 mt-1.5 pt-1.5 border-t border-white/[0.08]">
        {distribution.map((item, idx) => {
          const showTick = idx === 0 || idx === distribution.length - 1 || item.hour % 4 === 2
          const compactHour = `${String(item.hour).padStart(2, '0')}:00`
          return (
            <div key={item.hour} className="flex-1 text-center">
              <span className="font-body text-[10px] text-neutral-400 tabular-nums block whitespace-nowrap">
                {showTick ? compactHour : ''}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

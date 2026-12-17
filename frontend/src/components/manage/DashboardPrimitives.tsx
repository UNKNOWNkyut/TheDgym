import {
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { Card } from '@/components/ui/Card'
import { Skeleton } from '@/components/ui/Skeleton'
import { prefersReducedMotion } from '@/utils/motion'
import { CursorTooltip, type CursorCoords } from '@/components/ui/CursorTooltip'

gsap.registerPlugin(ScrollTrigger)

export interface CurvePoint {
  x: number
  y: number
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

/**
 * Build a monotone-clamped cubic Bezier SVG path so curves never overshoot below
 * the baseline axis after sharp rises or drops.
 */
function buildSmoothCurvePath(
  points: CurvePoint[],
  baselineY: number,
  padTop = 4,
): string {
  if (points.length === 0) return ''
  if (points.length === 1) {
    const y = clamp(points[0].y, padTop, baselineY)
    return `M ${points[0].x.toFixed(1)} ${y.toFixed(1)} L ${(points[0].x + 1).toFixed(1)} ${y.toFixed(1)}`
  }

  const safe = points.map((p) => ({
    x: p.x,
    y: clamp(Number.isFinite(p.y) ? p.y : baselineY, padTop, baselineY),
  }))

  let d = `M ${safe[0].x.toFixed(1)} ${safe[0].y.toFixed(1)}`
  for (let i = 0; i < safe.length - 1; i += 1) {
    const p0 = safe[Math.max(0, i - 1)]
    const p1 = safe[i]
    const p2 = safe[i + 1]
    const p3 = safe[Math.min(safe.length - 1, i + 2)]

    const segMinY = Math.min(p1.y, p2.y)
    const segMaxY = Math.max(p1.y, p2.y)

    const dx1 = (p2.x - p1.x) / 3
    const dy1 = Math.abs(p2.y - p1.y) < 0.001 ? 0 : (p2.y - p0.y) / 6
    const dy2 = Math.abs(p2.y - p1.y) < 0.001 ? 0 : (p3.y - p1.y) / 6

    const c1x = p1.x + dx1
    const c1y = clamp(p1.y + dy1, Math.max(padTop, segMinY), Math.min(baselineY, segMaxY))
    const c2x = p2.x - dx1
    const c2y = clamp(p2.y - dy2, Math.max(padTop, segMinY), Math.min(baselineY, segMaxY))

    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

function buildSmoothAreaPath(
  points: CurvePoint[],
  baselineY: number,
  padTop = 4,
): string {
  if (points.length === 0) return ''
  const line = buildSmoothCurvePath(points, baselineY, padTop)
  const first = points[0]
  const last = points[points.length - 1]
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`
}

interface MiniAreaSparklineProps {
  values: number[]
  color?: string
  labels?: string[]
  className?: string
  ariaLabel?: string
}

export function MiniAreaSparkline({
  values,
  color = '#10B981',
  labels = [],
  className = '',
  ariaLabel = 'Metric trend sparkline',
}: MiniAreaSparklineProps) {
  const gradId = useId().replace(/:/g, '_')
  const vw = 220
  const vh = 44
  const padTop = 5
  const baselineY = 40

  const normalized = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0]
  const minVal = Math.min(...normalized)
  const maxVal = Math.max(...normalized)
  const span = maxVal - minVal

  const pts: CurvePoint[] = normalized.map((val, idx) => {
    const x = normalized.length === 1 ? vw / 2 : (idx / (normalized.length - 1)) * vw
    const ratio = span > 0 ? (val - minVal) / span : maxVal > 0 ? 0.55 : 0.12
    const y = baselineY - ratio * (baselineY - padTop)
    return { x, y }
  })

  const strokePath = buildSmoothCurvePath(pts, baselineY, padTop)
  const areaPath = buildSmoothAreaPath(pts, baselineY, padTop)

  const tickLabels =
    labels.length >= 3
      ? [labels[0], labels[Math.floor((labels.length - 1) / 2)], labels[labels.length - 1]]
      : labels

  return (
    <div className={`space-y-1.5 ${className}`}>
      <svg
        viewBox={`0 0 ${vw} ${vh}`}
        className="w-full h-11 overflow-visible"
        preserveAspectRatio="none"
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={strokePath}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {tickLabels.length > 0 && (
        <div className="flex items-center justify-between font-body text-[10px] text-neutral-500 tabular-nums">
          {tickLabels.map((lbl, idx) => (
            <span key={`${lbl}-${idx}`} className="truncate max-w-[70px]">
              {lbl}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export interface PerformancePoint {
  label: string
  primary: number
  secondary?: number
  tertiary?: number
}

export interface TooltipSummaryRow {
  label: string
  value: string
  tone?: 'emerald' | 'red' | 'amber' | 'neutral'
}

interface PerformanceAreaChartProps {
  points: PerformancePoint[]
  primaryLabel: string
  secondaryLabel?: string
  tertiaryLabel?: string
  primaryColor?: string
  secondaryColor?: string
  tertiaryColor?: string
  secondaryDashed?: boolean
  formatValue: (n: number) => string
  formatCompact: (n: number) => string
  tooltipSummary?: (pt: PerformancePoint) => TooltipSummaryRow | null
  animateKey?: string | number
  emptyMessage?: string
  loading?: boolean
  multiAreaFill?: boolean
  hideLegend?: boolean
}

const SUMMARY_TONE_CLASSES: Record<'emerald' | 'red' | 'amber' | 'neutral', string> = {
  emerald: 'text-emerald-300',
  red: 'text-red-300',
  amber: 'text-amber-300',
  neutral: 'text-neutral-200',
}

export function PerformanceAreaChart({
  points,
  primaryLabel,
  secondaryLabel,
  tertiaryLabel,
  primaryColor = '#10B981',
  secondaryColor = '#E50913',
  tertiaryColor = '#E50913',
  secondaryDashed = true,
  formatValue,
  formatCompact,
  tooltipSummary,
  animateKey,
  emptyMessage = 'No activity recorded for the selected period.',
  loading = false,
  multiAreaFill = false,
  hideLegend = false,
}: PerformanceAreaChartProps) {
  const uid = useId().replace(/:/g, '_')
  const gradId = `area_${uid}`
  const clipId = `clip_${uid}`

  const containerRef = useRef<HTMLDivElement>(null)
  const chartBoxRef = useRef<HTMLDivElement>(null)
  const revealRectRef = useRef<SVGRectElement>(null)

  const [hoverState, setHoverState] = useState<{
    idx: number
    coords: CursorCoords
  } | null>(null)

  const hasSecondary = points.some((pt) => pt.secondary !== undefined)
  const hasTertiary = points.some((pt) => pt.tertiary !== undefined)
  const hasAnyNonZero = points.some(
    (pt) => pt.primary > 0 || (pt.secondary ?? 0) > 0 || (pt.tertiary ?? 0) > 0,
  )

  const vw = 680
  const vh = 230
  const padLeft = 50
  const padRight = 14
  const padTop = 16
  const baselineY = 200
  const plotW = vw - padLeft - padRight
  const plotH = baselineY - padTop

  useGSAP(
    () => {
      const rectEl = revealRectRef.current
      if (loading || !hasAnyNonZero || points.length === 0 || !rectEl) return
      const fullWidth = plotW + padRight
      if (prefersReducedMotion()) {
        gsap.set(rectEl, { attr: { width: fullWidth } })
        return
      }
      gsap.fromTo(
        rectEl,
        { attr: { width: 0 } },
        {
          attr: { width: fullWidth },
          duration: 0.74,
          ease: 'power3.out',
        },
      )
    },
    { scope: containerRef, dependencies: [animateKey, points.length, loading, hasAnyNonZero] },
  )

  if (loading) {
    return <Skeleton className="h-64 w-full rounded-xl" />
  }

  if (points.length === 0 || !hasAnyNonZero) {
    return (
      <div className="h-64 rounded-xl bg-transparent border border-white/[0.08] flex items-center justify-center px-6 text-center font-body text-xs text-neutral-400">
        {emptyMessage}
      </div>
    )
  }

  const plotPoints =
    points.length === 1
      ? [
          { ...points[0], label: points[0].label },
          { ...points[0], label: points[0].label },
        ]
      : points

  const maxVal = Math.max(
    1,
    ...plotPoints.map((pt) => Math.max(pt.primary, pt.secondary ?? 0, pt.tertiary ?? 0)),
  )

  const toCoords = (vals: number[]): CurvePoint[] =>
    vals.map((val, idx) => ({
      x: padLeft + (vals.length === 1 ? plotW / 2 : (idx / (vals.length - 1)) * plotW),
      y: baselineY - clamp(val / maxVal, 0, 1) * plotH,
    }))

  const seriesList = [
    {
      key: 'primary' as const,
      label: primaryLabel,
      color: primaryColor,
      dashed: false,
      strokeWidth: 2.25,
      dotRadius: 4.5,
      coords: toCoords(plotPoints.map((pt) => pt.primary)),
      getValue: (pt: PerformancePoint) => pt.primary,
    },
    ...(hasSecondary && secondaryLabel
      ? [
          {
            key: 'secondary' as const,
            label: secondaryLabel,
            color: secondaryColor,
            dashed: secondaryDashed,
            strokeWidth: 1.9,
            dotRadius: 4,
            coords: toCoords(plotPoints.map((pt) => pt.secondary ?? 0)),
            getValue: (pt: PerformancePoint) => pt.secondary ?? 0,
          },
        ]
      : []),
    ...(hasTertiary && tertiaryLabel
      ? [
          {
            key: 'tertiary' as const,
            label: tertiaryLabel,
            color: tertiaryColor,
            dashed: false,
            strokeWidth: 1.9,
            dotRadius: 4,
            coords: toCoords(plotPoints.map((pt) => pt.tertiary ?? 0)),
            getValue: (pt: PerformancePoint) => pt.tertiary ?? 0,
          },
        ]
      : []),
  ]

  const primaryArea = !multiAreaFill && !hasTertiary
    ? buildSmoothAreaPath(seriesList[0].coords, baselineY, padTop)
    : ''

  const yTicks = [1, 0.66, 0.33, 0].map((ratio, idx) => ({
    id: idx,
    y: baselineY - ratio * plotH,
    label: ratio === 0 ? '0' : formatCompact(maxVal * ratio),
  }))

  const activeIdx =
    hoverState && hoverState.idx >= 0 && hoverState.idx < plotPoints.length
      ? hoverState.idx
      : null
  const activePoint = activeIdx !== null ? plotPoints[activeIdx] : null
  const activeX = activeIdx !== null ? seriesList[0].coords[activeIdx]?.x : undefined
  const summaryRow = activePoint && tooltipSummary ? tooltipSummary(activePoint) : null

  const xTickIndices =
    points.length <= 12
      ? points.map((_, idx) => idx)
      : Array.from(
          new Set([
            0,
            Math.floor((points.length - 1) * 0.25),
            Math.floor((points.length - 1) * 0.5),
            Math.floor((points.length - 1) * 0.75),
            points.length - 1,
          ]),
        )

  const handleChartMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const box = chartBoxRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const relX = e.clientX - rect.left
    const relY = e.clientY - rect.top
    const svgX = (relX / rect.width) * vw
    const step = plotPoints.length > 1 ? plotW / (plotPoints.length - 1) : plotW
    const rawIdx = plotPoints.length > 1 ? Math.round((svgX - padLeft) / step) : 0
    const idx = clamp(rawIdx, 0, plotPoints.length - 1)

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
    <div ref={containerRef} className="space-y-3">
      <div
        ref={chartBoxRef}
        onMouseMove={handleChartMouseMove}
        onMouseLeave={() => setHoverState(null)}
        className="relative h-60 w-full select-none cursor-crosshair"
      >
        <CursorTooltip
          visible={activePoint !== null && hoverState !== null}
          coords={hoverState?.coords ?? null}
          className="min-w-[184px]"
        >
          {activePoint && (
            <div className="space-y-1.5 font-body text-xs tabular-nums">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                {activePoint.label}
              </p>
              <div className="space-y-1">
                {seriesList.map((series) => (
                  <div key={series.key} className="flex items-center justify-between gap-4">
                    <span className="inline-flex items-center gap-1.5 text-neutral-300">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: series.color }}
                      />
                      <span>{series.label}</span>
                    </span>
                    <span className="font-semibold text-white">
                      {formatValue(series.getValue(activePoint))}
                    </span>
                  </div>
                ))}
              </div>
              {summaryRow && (
                <div className="flex items-center justify-between gap-4 pt-1.5 mt-1 border-t border-white/10">
                  <span className="text-neutral-400">{summaryRow.label}</span>
                  <span className={`font-bold ${SUMMARY_TONE_CLASSES[summaryRow.tone ?? 'neutral']}`}>
                    {summaryRow.value}
                  </span>
                </div>
              )}
            </div>
          )}
        </CursorTooltip>

        <svg
          viewBox={`0 0 ${vw} ${vh}`}
          className="w-full h-full overflow-visible"
          preserveAspectRatio="none"
          role="img"
          aria-label={`${seriesList.map((s) => s.label).join(', ')} performance chart`}
        >
          <defs>
            {multiAreaFill ? (
              seriesList.map((series) => (
                <linearGradient
                  key={series.key}
                  id={`${gradId}_${series.key}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={series.color} stopOpacity="0.18" />
                  <stop offset="100%" stopColor={series.color} stopOpacity="0.0" />
                </linearGradient>
              ))
            ) : (
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={primaryColor} stopOpacity="0.26" />
                <stop offset="100%" stopColor={primaryColor} stopOpacity="0.0" />
              </linearGradient>
            )}
            <clipPath id={clipId}>
              <rect
                ref={revealRectRef}
                x={padLeft}
                y={0}
                width={plotW + padRight}
                height={vh}
              />
            </clipPath>
          </defs>

          {/* Horizontal Y-Axis Gridlines & Labels */}
          {yTicks.map((tick) => (
            <g key={tick.id}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={vw - padRight}
                y2={tick.y}
                stroke="var(--portal-chart-grid)"
                strokeDasharray="3 4"
              />
              <text
                x={padLeft - 8}
                y={tick.y + 3.5}
                textAnchor="end"
                fill="var(--portal-chart-axis)"
                fontSize="10"
                className="font-body tabular-nums"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Left-to-right animated Area & Curves */}
          <g clipPath={`url(#${clipId})`}>
            {multiAreaFill
              ? [...seriesList]
                  .reverse()
                  .map((series) => (
                    <path
                      key={`${series.key}-area`}
                      d={buildSmoothAreaPath(series.coords, baselineY, padTop)}
                      fill={`url(#${gradId}_${series.key})`}
                    />
                  ))
              : primaryArea && <path d={primaryArea} fill={`url(#${gradId})`} />}
            {[...seriesList].reverse().map((series) => (
              <path
                key={series.key}
                d={buildSmoothCurvePath(series.coords, baselineY, padTop)}
                fill="none"
                stroke={series.color}
                strokeWidth={series.strokeWidth}
                strokeDasharray={series.dashed ? '5 4' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </g>

          {/* Active Crosshair & Dots */}
          {activeIdx !== null && activeX !== undefined && (
            <g className="pointer-events-none">
              <line
                x1={activeX}
                y1={padTop}
                x2={activeX}
                y2={baselineY}
                stroke="var(--portal-chart-crosshair)"
                strokeDasharray="3 3"
              />
              {seriesList.map((series) => {
                const coord = series.coords[activeIdx]
                if (!coord) return null
                return (
                  <circle
                    key={series.key}
                    cx={coord.x}
                    cy={coord.y}
                    r={series.dotRadius}
                    fill={series.color}
                    stroke="var(--portal-chart-dot-stroke)"
                    strokeWidth="1.75"
                  />
                )
              })}
            </g>
          )}
        </svg>
      </div>

      {/* X-Axis Labels + Series Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-white/8">
        <div className="flex items-center justify-between flex-1 gap-1.5 font-body text-[10px] sm:text-[11px] text-neutral-400 tabular-nums">
          {xTickIndices.map((idx) => (
            <span key={`${points[idx]?.label}-${idx}`} className="truncate">
              {points[idx]?.label}
            </span>
          ))}
        </div>

        {!hideLegend && (
          <div className="flex items-center flex-wrap gap-3.5 shrink-0 font-body text-xs text-neutral-300">
            {seriesList.map((series) => (
              <span key={series.key} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: series.color }} />
                <span>{series.label}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export interface DonutSegment {
  label: string
  displayValue: string
  numericValue: number
  pct: number
  color: string
}

interface AllocationDonutCardProps {
  title: string
  subtitle?: string
  statusBadge?: {
    label: string
    tone: 'emerald' | 'amber' | 'red' | 'neutral'
  }
  tabs?: { id: string; label: string }[]
  activeTab?: string
  onTabChange?: (id: string) => void
  centerValue: string
  centerLabel: string
  segments: DonutSegment[]
  loading?: boolean
  emptyMessage?: string
  footerContent?: ReactNode
  bottomFooter?: ReactNode
}

const BADGE_TONE_CLASSES: Record<'emerald' | 'amber' | 'red' | 'neutral', string> = {
  emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
  red: 'bg-red/15 text-red-300 border-red/30',
  neutral: 'bg-white/8 text-neutral-200 border-white/12',
}

export function AllocationDonutCard({
  title,
  subtitle,
  statusBadge,
  tabs,
  activeTab,
  onTabChange,
  centerValue,
  centerLabel,
  segments,
  loading = false,
  emptyMessage = 'No breakdown data recorded yet.',
  footerContent,
  bottomFooter,
}: AllocationDonutCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null)
  const [cursor, setCursor] = useState<CursorCoords | null>(null)

  const totalNumeric = segments.reduce((sum, seg) => sum + Math.max(0, seg.numericValue), 0)
  const radius = 56
  const circumference = 2 * Math.PI * radius
  const activeCount = segments.filter((s) => s.numericValue > 0).length
  const gapPx = activeCount > 1 ? 3 : 0

  const arcOffsets = segments.reduce<{ offset: number; length: number }[]>((acc, seg) => {
    const prev = acc[acc.length - 1]
    const nextOffset = prev ? prev.offset + prev.length : 0
    const rawLen = totalNumeric > 0 ? (Math.max(0, seg.numericValue) / totalNumeric) * circumference : 0
    acc.push({ offset: nextOffset, length: rawLen })
    return acc
  }, [])

  const safePinned = pinnedIdx !== null && pinnedIdx < segments.length ? pinnedIdx : null
  const activeIdx =
    hoveredIdx !== null && hoveredIdx < segments.length ? hoveredIdx : safePinned
  const activeSeg = activeIdx !== null ? segments[activeIdx] ?? null : null
  const hoveredSeg =
    hoveredIdx !== null && hoveredIdx < segments.length ? segments[hoveredIdx] ?? null : null

  useGSAP(
    () => {
      if (loading || footerContent || totalNumeric <= 0 || !cardRef.current) return
      const circles = cardRef.current.querySelectorAll<SVGCircleElement>('.donut-arc-segment')
      if (!circles.length || prefersReducedMotion()) return

      circles.forEach((circle) => {
        const targetDash = circle.getAttribute('data-target-dash') || `0 ${circumference}`
        gsap.fromTo(
          circle,
          { attr: { 'stroke-dasharray': `0 ${circumference}` } },
          {
            attr: { 'stroke-dasharray': targetDash },
            duration: 0.76,
            ease: 'power3.out',
          },
        )
      })
    },
    { scope: cardRef, dependencies: [activeTab, totalNumeric, loading, Boolean(footerContent)] },
  )

  const handleCardMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return
    const rect = cardRef.current.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    setCursor({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      containerWidth: rect.width,
      containerHeight: rect.height,
    })
  }

  const handleCardMouseLeave = () => {
    setHoveredIdx(null)
    setCursor(null)
  }

  return (
    <div
      ref={cardRef}
      onMouseMove={handleCardMouseMove}
      onMouseLeave={handleCardMouseLeave}
      className="relative h-full"
    >
      <CursorTooltip
        visible={!footerContent && hoveredSeg !== null && cursor !== null}
        coords={cursor}
        className="min-w-[176px]"
      >
        {hoveredSeg && (
          <div className="space-y-1 font-body text-xs tabular-nums">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: hoveredSeg.color }}
                />
                <span>{hoveredSeg.label}</span>
              </span>
              <span className="text-[11px] font-semibold text-neutral-400">
                {hoveredSeg.pct}%
              </span>
            </div>
            <p className="text-sm font-bold text-white">{hoveredSeg.displayValue}</p>
            <p className="text-[10px] text-neutral-400">
              {safePinned === hoveredIdx ? 'Pinned · click to unpin' : 'Click slice or row to pin'}
            </p>
          </div>
        )}
      </CursorTooltip>

      <Card transparent className="h-full flex flex-col justify-between gap-4 p-5">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-body text-sm font-semibold text-white truncate">{title}</h3>
              {subtitle && (
                <p className="font-body text-xs text-neutral-400 mt-0.5 truncate">{subtitle}</p>
              )}
            </div>
            {statusBadge && (
              <span
                className={`shrink-0 px-2.5 py-0.5 rounded-full border font-body text-[11px] font-semibold ${BADGE_TONE_CLASSES[statusBadge.tone]}`}
              >
                {statusBadge.label}
              </span>
            )}
          </div>

          {tabs && tabs.length > 0 && onTabChange && (
            <div className="inline-flex items-center p-1 rounded-xl bg-transparent border border-white/[0.08] w-full">
              {tabs.map((tab) => {
                const active = tab.id === activeTab
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setPinnedIdx(null)
                      setHoveredIdx(null)
                      onTabChange(tab.id)
                    }}
                    className={`flex-1 px-2.5 py-1 rounded-lg font-body text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white/12 text-white'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {loading ? (
          <Skeleton className="h-56 w-full rounded-xl" />
        ) : footerContent ? (
          <div className="flex-1 flex flex-col justify-between">{footerContent}</div>
        ) : (
          <div className="flex-1 flex flex-col justify-between gap-5">
            {/* Ring Donut */}
            <div className="relative w-40 h-40 mx-auto flex items-center justify-center">
              <svg
                viewBox="0 0 144 144"
                className="w-full h-full -rotate-90 overflow-visible"
                role="img"
                aria-label={`${title} donut chart`}
              >
                <circle
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke="var(--portal-donut-track)"
                  strokeWidth="14"
                />
                {totalNumeric > 0 &&
                  segments.map((seg, idx) => {
                    const len = arcOffsets[idx]?.length ?? 0
                    if (len <= 0) return null
                    const drawLen = Math.max(0, len - gapPx)
                    const dashTarget = `${drawLen} ${circumference}`
                    const isFocused = activeIdx === idx
                    const sliceOpacity = activeIdx === null ? 1 : isFocused ? 1 : 0.26

                    return (
                      <circle
                        key={seg.label}
                        cx="72"
                        cy="72"
                        r={radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isFocused ? 17 : 14}
                        strokeDasharray={dashTarget}
                        strokeDashoffset={-(arcOffsets[idx]?.offset ?? 0)}
                        data-target-dash={dashTarget}
                        opacity={sliceOpacity}
                        tabIndex={0}
                        role="button"
                        aria-pressed={safePinned === idx}
                        aria-label={`${seg.label}: ${seg.displayValue} (${seg.pct}%)`}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                        onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setPinnedIdx((prev) => (prev === idx ? null : idx))
                          }
                        }}
                        className="donut-arc-segment cursor-pointer transition-[opacity,stroke-width] duration-200 focus:outline-none"
                      />
                    )
                  })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                <span className="font-body text-xl font-bold text-white tabular-nums truncate max-w-full transition-colors">
                  {activeSeg ? activeSeg.displayValue : centerValue}
                </span>
                <span className="font-body text-[11px] text-neutral-400 truncate max-w-full">
                  {activeSeg ? activeSeg.label : centerLabel}
                </span>
                {activeSeg && (
                  <span className="font-body text-[10px] font-semibold text-neutral-300 tabular-nums mt-0.5">
                    {activeSeg.pct}% share
                  </span>
                )}
              </div>
            </div>

            {/* Interactive Itemized Legend */}
            {segments.length === 0 ? (
              <p className="text-center font-body text-xs text-neutral-400 py-2">{emptyMessage}</p>
            ) : (
              <div className="space-y-1 pt-2 border-t border-white/8">
                {segments.map((seg, idx) => {
                  const isFocused = activeIdx === idx
                  const rowDimmed = activeIdx !== null && !isFocused
                  return (
                    <button
                      key={seg.label}
                      type="button"
                      aria-pressed={safePinned === idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                      onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
                      className={`w-full flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left font-body text-xs transition-all cursor-pointer ${
                        isFocused
                          ? 'bg-white/[0.08] ring-1 ring-white/15'
                          : rowDimmed
                            ? 'opacity-45 hover:opacity-80'
                            : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: seg.color }}
                          aria-hidden="true"
                        />
                        <span
                          className={`truncate ${
                            isFocused ? 'text-white font-semibold' : 'text-neutral-300'
                          }`}
                        >
                          {seg.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <span className="font-semibold text-white">{seg.displayValue}</span>
                        <span className="text-neutral-400 w-9 text-right">{seg.pct}%</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
            {bottomFooter}
          </div>
        )}
      </Card>
    </div>
  )
}

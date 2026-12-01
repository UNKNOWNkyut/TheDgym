import { useId, useState, type ReactNode } from 'react'
import { Card } from '@/components/ui/Card'
import { Skeleton } from '@/components/ui/Skeleton'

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
}

interface PerformanceAreaChartProps {
  points: PerformancePoint[]
  primaryLabel: string
  secondaryLabel?: string
  primaryColor?: string
  secondaryColor?: string
  formatValue: (n: number) => string
  formatCompact: (n: number) => string
  emptyMessage?: string
  loading?: boolean
}

export function PerformanceAreaChart({
  points,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#10B981',
  secondaryColor = '#E50913',
  formatValue,
  formatCompact,
  emptyMessage = 'No activity recorded for the selected period.',
  loading = false,
}: PerformanceAreaChartProps) {
  const gradId = useId().replace(/:/g, '_')
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  if (loading) {
    return <Skeleton className="h-64 w-full rounded-xl" />
  }

  const hasSecondary = points.some((pt) => pt.secondary !== undefined)
  const hasAnyNonZero = points.some((pt) => pt.primary > 0 || (pt.secondary ?? 0) > 0)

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
    ...plotPoints.map((pt) => Math.max(pt.primary, pt.secondary ?? 0)),
  )

  const vw = 680
  const vh = 230
  const padLeft = 50
  const padRight = 14
  const padTop = 16
  const baselineY = 200
  const plotW = vw - padLeft - padRight
  const plotH = baselineY - padTop

  const toCoords = (vals: number[]): CurvePoint[] =>
    vals.map((val, idx) => ({
      x: padLeft + (vals.length === 1 ? plotW / 2 : (idx / (vals.length - 1)) * plotW),
      y: baselineY - clamp(val / maxVal, 0, 1) * plotH,
    }))

  const primaryCoords = toCoords(plotPoints.map((pt) => pt.primary))
  const secondaryCoords = hasSecondary
    ? toCoords(plotPoints.map((pt) => pt.secondary ?? 0))
    : []

  const primaryStroke = buildSmoothCurvePath(primaryCoords, baselineY, padTop)
  const primaryArea = buildSmoothAreaPath(primaryCoords, baselineY, padTop)
  const secondaryStroke = hasSecondary
    ? buildSmoothCurvePath(secondaryCoords, baselineY, padTop)
    : ''

  const yTicks = [1, 0.66, 0.33, 0].map((ratio, idx) => ({
    id: idx,
    y: baselineY - ratio * plotH,
    label: ratio === 0 ? '0' : formatCompact(maxVal * ratio),
  }))

  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < plotPoints.length ? hoveredIdx : null
  const activePoint = activeIdx !== null ? plotPoints[activeIdx] : null
  const activeCoord = activeIdx !== null ? primaryCoords[activeIdx] : null
  const activeSecCoord =
    activeIdx !== null && hasSecondary ? secondaryCoords[activeIdx] : null

  const xTickIndices =
    points.length <= 5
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

  const slotW = plotW / plotPoints.length
  const tooltipLeftPct =
    activeCoord !== null ? clamp((activeCoord.x / vw) * 100, 14, 86) : 50

  return (
    <div className="space-y-3">
      <div className="relative h-60 w-full select-none">
        {activePoint && (
          <div
            style={{ left: `${tooltipLeftPct}%` }}
            className="pointer-events-none absolute top-1 -translate-x-1/2 z-20 rounded-xl border border-white/15 bg-surface-2/95 px-3 py-1.5 shadow-xl backdrop-blur-xs whitespace-nowrap"
          >
            <p className="font-body text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
              {activePoint.label}
            </p>
            <div className="flex items-center gap-3 font-body text-xs tabular-nums mt-0.5">
              <span className="inline-flex items-center gap-1.5 text-white font-semibold">
                <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: primaryColor }} />
                {primaryLabel}: {formatValue(activePoint.primary)}
              </span>
              {hasSecondary && activePoint.secondary !== undefined && (
                <span className="inline-flex items-center gap-1.5 text-neutral-200">
                  <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: secondaryColor }} />
                  {secondaryLabel}: {formatValue(activePoint.secondary)}
                </span>
              )}
            </div>
          </div>
        )}

        <svg
          viewBox={`0 0 ${vw} ${vh}`}
          className="w-full h-full overflow-visible"
          preserveAspectRatio="none"
          role="img"
          aria-label={`${primaryLabel}${secondaryLabel ? ` and ${secondaryLabel}` : ''} performance chart`}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primaryColor} stopOpacity="0.26" />
              <stop offset="100%" stopColor={primaryColor} stopOpacity="0.0" />
            </linearGradient>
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

          {/* Area & Curves */}
          <path d={primaryArea} fill={`url(#${gradId})`} />
          {hasSecondary && secondaryStroke && (
            <path
              d={secondaryStroke}
              fill="none"
              stroke={secondaryColor}
              strokeWidth="1.75"
              strokeDasharray="5 4"
              strokeLinecap="round"
            />
          )}
          <path
            d={primaryStroke}
            fill="none"
            stroke={primaryColor}
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Active Crosshair & Dots */}
          {activeCoord && (
            <g>
              <line
                x1={activeCoord.x}
                y1={padTop}
                x2={activeCoord.x}
                y2={baselineY}
                stroke="var(--portal-chart-crosshair)"
                strokeDasharray="3 3"
              />
              {activeSecCoord && (
                <circle
                  cx={activeSecCoord.x}
                  cy={activeSecCoord.y}
                  r="4"
                  fill={secondaryColor}
                  stroke="var(--portal-chart-dot-stroke)"
                  strokeWidth="1.5"
                />
              )}
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r="4.5"
                fill={primaryColor}
                stroke="var(--portal-chart-dot-stroke)"
                strokeWidth="2"
              />
            </g>
          )}

          {/* Hover Hit Targets */}
          {plotPoints.map((pt, idx) => {
            const x = primaryCoords[idx].x - slotW / 2
            return (
              <rect
                key={`${pt.label}-${idx}`}
                x={Math.max(padLeft, x)}
                y={padTop}
                width={slotW}
                height={plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            )
          })}
        </svg>
      </div>

      {/* X-Axis Labels + Series Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-white/8">
        <div className="flex items-center justify-between flex-1 gap-2 font-body text-[11px] text-neutral-400 tabular-nums">
          {xTickIndices.map((idx) => (
            <span key={`${points[idx]?.label}-${idx}`} className="truncate">
              {points[idx]?.label}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-4 shrink-0 font-body text-xs text-neutral-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: primaryColor }} />
            <span>{primaryLabel}</span>
          </span>
          {hasSecondary && secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: secondaryColor }} />
              <span>{secondaryLabel}</span>
            </span>
          )}
        </div>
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
}: AllocationDonutCardProps) {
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

  return (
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
                  onClick={() => onTabChange(tab.id)}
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
              className="w-full h-full -rotate-90"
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
                  return (
                    <circle
                      key={seg.label}
                      cx="72"
                      cy="72"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={`${drawLen} ${circumference}`}
                      strokeDashoffset={-(arcOffsets[idx]?.offset ?? 0)}
                    />
                  )
                })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
              <span className="font-body text-xl font-bold text-white tabular-nums truncate max-w-full">
                {centerValue}
              </span>
              <span className="font-body text-[11px] text-neutral-400 truncate max-w-full">
                {centerLabel}
              </span>
            </div>
          </div>

          {/* Itemized Legend */}
          {segments.length === 0 ? (
            <p className="text-center font-body text-xs text-neutral-400 py-2">{emptyMessage}</p>
          ) : (
            <div className="space-y-2.5 pt-2 border-t border-white/8">
              {segments.map((seg) => (
                <div
                  key={seg.label}
                  className="flex items-center justify-between gap-3 font-body text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <span className="text-neutral-300 truncate">{seg.label}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    <span className="font-semibold text-white">{seg.displayValue}</span>
                    <span className="text-neutral-400 w-9 text-right">{seg.pct}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

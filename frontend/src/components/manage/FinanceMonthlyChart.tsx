import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { useDotTheme } from '@/components/ui/dot-pattern'
import { CursorTooltip, type CursorCoords } from '@/components/ui/CursorTooltip'
import { prefersReducedMotion } from '@/utils/motion'

gsap.registerPlugin(ScrollTrigger)

export interface AnnualMonthPoint {
  month: number
  month_name: string
  revenue: number
  expenses: number
  net_income: number
}

interface FinanceMonthlyChartProps {
  data: AnnualMonthPoint[]
  activeYear: number
  selectedMonth: number | null
  onSelectMonth: (month: number) => void
  formatCurrency: (value: number) => string
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function formatCompactPhp(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `₱${(value / 1_000_000).toFixed(1)}M`
  if (Math.abs(value) >= 1_000) return `₱${(value / 1_000).toFixed(1)}k`
  return `₱${Math.round(value)}`
}

function buildSmoothCurvePath(
  points: { x: number; y: number }[],
  minY: number,
  maxY: number,
): string {
  if (points.length === 0) return ''
  if (points.length === 1) {
    const y = clamp(points[0].y, minY, maxY)
    return `M ${points[0].x.toFixed(1)} ${y.toFixed(1)} L ${(points[0].x + 1).toFixed(1)} ${y.toFixed(1)}`
  }

  let d = `M ${points[0].x.toFixed(1)} ${clamp(points[0].y, minY, maxY).toFixed(1)}`
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]

    const segMinY = Math.min(p1.y, p2.y)
    const segMaxY = Math.max(p1.y, p2.y)
    const dx1 = (p2.x - p1.x) / 3
    const dy1 = Math.abs(p2.y - p1.y) < 0.001 ? 0 : (p2.y - p0.y) / 6
    const dy2 = Math.abs(p2.y - p1.y) < 0.001 ? 0 : (p3.y - p1.y) / 6

    const c1x = p1.x + dx1
    const c1y = clamp(p1.y + dy1, Math.max(minY, segMinY), Math.min(maxY, segMaxY))
    const c2x = p2.x - dx1
    const c2y = clamp(p2.y - dy2, Math.max(minY, segMinY), Math.min(maxY, segMaxY))

    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

export function FinanceMonthlyChart({
  data,
  activeYear,
  selectedMonth,
  onSelectMonth,
  formatCurrency,
}: FinanceMonthlyChartProps) {
  const uid = useId().replace(/:/g, '_')
  const clipId = `fin_line_${uid}`
  const wrapRef = useRef<HTMLDivElement>(null)
  const lineClipRectRef = useRef<SVGRectElement>(null)
  const { theme } = useDotTheme()
  const isLight = theme === 'light'

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 280,
  })
  const [hoverState, setHoverState] = useState<{
    idx: number
    coords: CursorCoords
  } | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return

    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
      }
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const padLeft = 56
  const padRight = 16
  const padTop = 18
  const padBottom = 32
  const width = Math.max(320, size.width)
  const height = Math.max(240, size.height)
  const plotW = Math.max(120, width - padLeft - padRight)
  const plotH = Math.max(120, height - padTop - padBottom)

  const hasActivity = data.some((d) => d.revenue !== 0 || d.expenses !== 0 || d.net_income !== 0)

  useGSAP(
    () => {
      if (!wrapRef.current || data.length === 0) return
      const bars = wrapRef.current.querySelectorAll('.finance-month-bar')
      const clipRect = lineClipRectRef.current

      if (prefersReducedMotion()) {
        if (bars.length) gsap.set(bars, { scaleY: 1 })
        if (clipRect) gsap.set(clipRect, { clearProps: 'transform' })
        return
      }

      if (bars.length) {
        gsap.fromTo(
          bars,
          { scaleY: 0, transformOrigin: '50% 100%' },
          {
            scaleY: 1,
            duration: 0.46,
            stagger: 0.025,
            ease: 'power3.out',
            clearProps: 'transform',
          },
        )
      }
      if (clipRect) {
        gsap.fromTo(
          clipRect,
          { scaleX: 0, svgOrigin: '0 0' },
          {
            scaleX: 1,
            duration: 0.74,
            ease: 'power3.out',
            clearProps: 'transform',
          },
        )
      }
    },
    { scope: wrapRef, dependencies: [activeYear, data.length, hasActivity] },
  )

  const safeNum = (n: number) => (Number.isFinite(n) ? n : 0)
  const maxTopVal = Math.max(
    1,
    ...data.map((d) => Math.max(safeNum(d.revenue), safeNum(d.expenses), safeNum(d.net_income))),
  )
  const minNetVal = Math.min(0, ...data.map((d) => safeNum(d.net_income)))
  const valueSpan = Math.max(1, maxTopVal - minNetVal)
  const yOf = (val: number) =>
    clamp(padTop + ((maxTopVal - safeNum(val)) / valueSpan) * plotH, padTop, padTop + plotH)
  const zeroY = yOf(0)

  const tickValues =
    minNetVal < 0
      ? [maxTopVal, maxTopVal * 0.5, 0, minNetVal]
      : [maxTopVal, maxTopVal * 0.66, maxTopVal * 0.33, 0]

  const count = Math.max(1, data.length)
  const slotW = plotW / count
  const barW = Math.max(7, Math.min(18, slotW * 0.24))
  const barGap = Math.max(3, Math.min(6, slotW * 0.06))

  const netLineColor = isLight ? '#0284C7' : '#38BDF8'
  const netPoints = data.map((d, idx) => ({
    x: padLeft + idx * slotW + slotW / 2,
    y: yOf(d.net_income),
  }))
  const netPath = buildSmoothCurvePath(netPoints, padTop, padTop + plotH)

  const hoveredIdx =
    hoverState && hoverState.idx >= 0 && hoverState.idx < data.length ? hoverState.idx : null
  const hoveredPoint = hoveredIdx !== null ? data[hoveredIdx] : null
  const hoveredMarginPct =
    hoveredPoint && hoveredPoint.revenue > 0
      ? ((hoveredPoint.net_income / hoveredPoint.revenue) * 100).toFixed(1)
      : '0.0'

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = wrapRef.current
    if (!el || data.length === 0) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const relX = e.clientX - rect.left
    const relY = e.clientY - rect.top
    const idx = clamp(Math.floor((relX - padLeft) / slotW), 0, data.length - 1)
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
      ref={wrapRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverState(null)}
      className="relative h-64 sm:h-72 w-full select-none cursor-pointer"
    >
      <CursorTooltip
        visible={hoveredPoint !== null && hoverState !== null}
        coords={hoverState?.coords ?? null}
        className="min-w-[196px]"
      >
        {hoveredPoint && (
          <div className="space-y-1.5 font-body text-xs tabular-nums">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1">
              <span className="font-semibold text-white">
                {hoveredPoint.month_name} {activeYear}
              </span>
              <span className="text-[10px] text-neutral-400">
                Margin {hoveredMarginPct}%
              </span>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-neutral-300">
                  <span className="w-2 h-2 rounded-xs bg-emerald-500 shrink-0" />
                  <span>Revenue</span>
                </span>
                <span className="font-semibold text-emerald-300">
                  {formatCurrency(hoveredPoint.revenue)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-neutral-300">
                  <span className="w-2 h-2 rounded-xs bg-red shrink-0" />
                  <span>Expenses</span>
                </span>
                <span className="font-semibold text-red-300">
                  {formatCurrency(hoveredPoint.expenses)}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-4 pt-1 border-t border-white/10">
              <span className="inline-flex items-center gap-1.5 text-neutral-300">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: netLineColor }}
                />
                <span>Net Income</span>
              </span>
              <span
                className={`font-bold ${
                  hoveredPoint.net_income >= 0 ? 'text-emerald-300' : 'text-red-300'
                }`}
              >
                {hoveredPoint.net_income >= 0 ? '+' : ''}
                {formatCurrency(hoveredPoint.net_income)}
              </span>
            </div>
            <p className="text-[10px] text-neutral-400 pt-0.5">Click column to filter month</p>
          </div>
        )}
      </CursorTooltip>

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full overflow-visible"
        role="img"
        aria-label={`Monthly revenue, expenses, and net income chart for ${activeYear}`}
      >
        <defs>
          <clipPath id={clipId}>
            <rect
              ref={lineClipRectRef}
              x={0}
              y={0}
              width={width}
              height={height}
            />
          </clipPath>
        </defs>

        {/* Horizontal Y-Axis Gridlines & Compact Labels */}
        {tickValues.map((val, idx) => {
          const y = yOf(val)
          const isZero = Math.abs(val) < 0.001
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={isZero ? 'var(--portal-chart-axis)' : 'var(--portal-chart-grid)'}
                strokeOpacity={isZero ? 0.25 : 1}
                strokeDasharray={isZero ? undefined : '3 4'}
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--portal-chart-axis)"
                fontSize="10"
                className="font-body tabular-nums"
              >
                {val === 0 ? '₱0' : formatCompactPhp(val)}
              </text>
            </g>
          )
        })}

        {/* Month Column Highlights & Grouped Revenue / Expenses Bars */}
        {data.map((d, idx) => {
          const slotX = padLeft + idx * slotW
          const cx = slotX + slotW / 2
          const isSelected = selectedMonth === d.month
          const isHovered = hoveredIdx === idx
          const isFocus = isSelected || isHovered
          const barDimmed = hoveredIdx !== null && !isHovered

          const revTop = yOf(Math.max(0, d.revenue))
          const revHeight = d.revenue > 0 ? Math.max(3, zeroY - revTop) : 0
          const expTop = yOf(Math.max(0, d.expenses))
          const expHeight = d.expenses > 0 ? Math.max(3, zeroY - expTop) : 0

          return (
            <g
              key={d.month}
              onClick={() => onSelectMonth(d.month)}
              className="cursor-pointer"
            >
              {/* Hover / Selected column background band */}
              {isFocus && (
                <rect
                  x={slotX + 2}
                  y={padTop}
                  width={Math.max(0, slotW - 4)}
                  height={plotH}
                  rx="6"
                  fill={isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.05)'}
                />
              )}

              {/* Revenue Bar */}
              {revHeight > 0 && (
                <rect
                  x={cx - barW - barGap / 2}
                  y={zeroY - revHeight}
                  width={barW}
                  height={revHeight}
                  rx="3"
                  fill="#10B981"
                  opacity={barDimmed ? 0.35 : isFocus ? 1 : 0.88}
                  style={{ transformBox: 'fill-box' }}
                  className="finance-month-bar transition-opacity duration-150"
                />
              )}

              {/* Expenses Bar */}
              {expHeight > 0 && (
                <rect
                  x={cx + barGap / 2}
                  y={zeroY - expHeight}
                  width={barW}
                  height={expHeight}
                  rx="3"
                  fill="#E50913"
                  opacity={barDimmed ? 0.35 : isFocus ? 1 : 0.88}
                  style={{ transformBox: 'fill-box' }}
                  className="finance-month-bar transition-opacity duration-150"
                />
              )}

              {/* Month X-Axis Label */}
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                fill={
                  isFocus
                    ? isLight
                      ? '#111113'
                      : '#ffffff'
                    : 'var(--portal-chart-axis)'
                }
                fontSize="11"
                fontWeight={isSelected ? '700' : isHovered ? '600' : '500'}
                className="font-body"
              >
                {d.month_name}
              </text>

              {/* Transparent full-column click target */}
              <rect
                x={slotX}
                y={padTop}
                width={slotW}
                height={plotH + padBottom}
                fill="transparent"
              />
            </g>
          )
        })}

        {/* Animated Smooth Net Income Overlay Line & Nodes */}
        {netPoints.length > 0 && (
          <g clipPath={`url(#${clipId})`} className="pointer-events-none">
            <path
              d={netPath}
              fill="none"
              stroke={netLineColor}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {netPoints.map((pt, idx) => {
              const isFocus = hoveredIdx === idx || selectedMonth === data[idx]?.month
              return (
                <circle
                  key={data[idx]?.month ?? idx}
                  cx={pt.x}
                  cy={pt.y}
                  r={isFocus ? 5.5 : 3.5}
                  fill={netLineColor}
                  stroke="var(--portal-chart-dot-stroke)"
                  strokeWidth={isFocus ? 2.25 : 1.75}
                />
              )
            })}
          </g>
        )}
      </svg>
    </div>
  )
}

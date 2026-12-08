import { useEffect, useMemo, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { Sparkles, X } from 'lucide-react'
import { AnimatedCounter } from '@/components/ui/AnimatedCounter'
import { useDotTheme } from '@/components/ui/dot-pattern'
import { PALETTES, dayMs } from '@/components/visits/visitsSkylineMath'
import {
  buildMemberDiagnosis,
  buildMonthOptions,
  computeBehaviorActivity,
  type BehaviorHeatmapCell,
} from '@/components/manage/memberBehaviorUtils'
import { api } from '@/services/api'
import { prefersReducedMotion } from '@/utils/motion'
import type {
  AtRiskMemberItem,
  DailyVisitCount,
  MemberChurnDetail,
} from '@/types/auth'

gsap.registerPlugin(ScrollTrigger)

interface MemberBehaviorModalProps {
  member: AtRiskMemberItem
  onClose: () => void
  onOpenAiStrategy?: (memberId: number) => void
}

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const SHORT_DAY_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

const COMPACT_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

function resolveRiskMeta(tier: AtRiskMemberItem['risk_tier']): {
  label: string
  textClass: string
  dotClass: string
  barClass: string
} {
  switch (tier) {
    case 'HIGH':
      return {
        label: 'High Risk',
        textClass: 'text-red-300',
        dotClass: 'bg-red',
        barClass: 'bg-red',
      }
    case 'MEDIUM':
      return {
        label: 'Medium Risk',
        textClass: 'text-amber-300',
        dotClass: 'bg-amber-400',
        barClass: 'bg-amber-400',
      }
    default:
      return {
        label: 'Low Risk',
        textClass: 'text-emerald-300',
        dotClass: 'bg-emerald-500',
        barClass: 'bg-emerald-500',
      }
  }
}

export function MemberBehaviorModal({
  member,
  onClose,
  onOpenAiStrategy,
}: MemberBehaviorModalProps) {
  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const panelRef = useRef<HTMLDivElement>(null)

  const [fallbackTodayIso] = useState<string>(() => {
    const now = new Date()
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, '0')
    const d = String(now.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  })

  const [dailyVisits, setDailyVisits] = useState<DailyVisitCount[]>([])
  const [summaryEndIso, setSummaryEndIso] = useState<string>(fallbackTodayIso)
  const [detail, setDetail] = useState<MemberChurnDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedView, setSelectedView] = useState<string>('last-26-weeks')
  const [inspectedCell, setInspectedCell] = useState<BehaviorHeatmapCell | null>(null)
  const [pinnedCell, setPinnedCell] = useState<BehaviorHeatmapCell | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.getVisitsDailySummary({ days: 365, member_id: member.member_id }),
      api.getMemberChurnDetail(member.member_id).catch(() => null),
    ])
      .then(([summaryRes, detailRes]) => {
        if (cancelled) return
        setDailyVisits(summaryRes.days ?? [])
        if (summaryRes.end_date) setSummaryEndIso(summaryRes.end_date)
        setDetail(detailRes)
      })
      .catch(() => {
        if (!cancelled) {
          setDailyVisits([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [member.member_id])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useGSAP(
    () => {
      if (!panelRef.current || prefersReducedMotion()) return
      gsap.fromTo(
        panelRef.current,
        { opacity: 0, y: 12, scale: 0.985 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.24,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        },
      )
    },
    { scope: panelRef },
  )

  const monthOptions = useMemo(
    () => buildMonthOptions(summaryEndIso, 12),
    [summaryEndIso],
  )
  const summary = useMemo(
    () => computeBehaviorActivity(dailyVisits, summaryEndIso, selectedView),
    [dailyVisits, summaryEndIso, selectedView],
  )

  const emptyHex = isLight ? '#e4e4e7' : '#1d1c22'
  const paletteRamp = useMemo(
    () => [emptyHex, ...PALETTES.crimson[isLight ? 'light' : 'dark']],
    [emptyHex, isLight],
  )

  const activeReadoutCell =
    inspectedCell ??
    pinnedCell ??
    summary.cells.find((c) => c.inPeriod && c.date === summary.bestDay.date) ??
    summary.cells[summary.cells.length - 1] ??
    null

  const readoutText = activeReadoutCell
    ? `${
        activeReadoutCell.count === 0
          ? 'No visits'
          : `${activeReadoutCell.count} ${activeReadoutCell.count === 1 ? 'visit' : 'visits'}`
      } · ${SHORT_DAY_DATE_FMT.format(new Date(dayMs(activeReadoutCell.date)))}`
    : 'Hover or click a day for details'

  const riskMeta = resolveRiskMeta(member.risk_tier)
  const riskPct = Math.round((detail?.churn_probability ?? member.churn_probability) * 100)
  const signals =
    detail?.top_risk_factors && detail.top_risk_factors.length > 0
      ? detail.top_risk_factors
      : member.top_risk_factors
  const diagnosis = useMemo(
    () => buildMemberDiagnosis(member, detail),
    [member, detail],
  )

  const bestDaySub = summary.bestDay.date
    ? COMPACT_DATE_FMT.format(new Date(dayMs(summary.bestDay.date)))
    : 'No visits'

  const handleViewChange = (nextView: string) => {
    setSelectedView(nextView)
    setInspectedCell(null)
    setPinnedCell(null)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-behavior-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
    >
      <div
        ref={panelRef}
        className="relative w-full max-w-2xl rounded-2xl border border-black/12 dark:border-white/15 bg-white dark:bg-[#131216] p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto font-body"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="text-[10px] font-bold uppercase tracking-widest text-neutral-400">
                Member Behavior Analytics
              </span>
              <span className={`text-[10px] font-bold uppercase tracking-wider ${riskMeta.textClass}`}>
                • {riskMeta.label}
              </span>
            </div>
            <h3
              id="member-behavior-title"
              className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate"
            >
              {member.full_name}
            </h3>
            <p className="text-xs text-neutral-400 tabular-nums mt-0.5">
              {member.member_code}
              {member.active_plan_name ? ` • ${member.active_plan_name}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close member behavior modal"
            className="p-1.5 rounded-lg border border-white/10 hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Top Section: Gym Visit Activity Heatmap Card */}
        <section className="rounded-2xl border border-white/[0.08] bg-transparent p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="font-body text-sm sm:text-base font-bold text-white">
                Gym Visit Activity
              </h4>
              <p className="text-xs text-neutral-400 tabular-nums mt-0.5">
                {loading
                  ? 'Loading check-in history…'
                  : `${summary.periodLabel} • ${summary.totalVisits} ${summary.totalVisits === 1 ? 'visit' : 'visits'}`}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="member-activity-month" className="sr-only">
                Select calendar month or rolling window
              </label>
              <select
                id="member-activity-month"
                value={selectedView}
                onChange={(e) => handleViewChange(e.target.value)}
                className="rounded-xl border border-white/14 bg-background px-3 py-1.5 text-xs font-medium text-white focus:outline-none focus:border-red transition-colors cursor-pointer"
              >
                {monthOptions.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-surface text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Calendar or 26-Week Rounded Heatmap Grid */}
          {loading ? (
            <div className="h-32 rounded-xl border border-white/[0.08] flex items-center justify-center text-xs text-neutral-400">
              Loading workout check-ins…
            </div>
          ) : summary.mode === 'rolling' ? (
            <div className="overflow-x-auto pb-1">
              <div
                style={{
                  gridTemplateColumns: `repeat(${summary.weeks}, minmax(10px, 1fr))`,
                }}
                className="grid grid-rows-7 grid-flow-col gap-1 min-w-[440px]"
              >
                {summary.cells.map((cell) => {
                  const isActive =
                    inspectedCell?.date === cell.date || pinnedCell?.date === cell.date
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onMouseEnter={() => setInspectedCell(cell)}
                      onMouseLeave={() => setInspectedCell(null)}
                      onClick={() =>
                        setPinnedCell((prev) => (prev?.date === cell.date ? null : cell))
                      }
                      aria-label={`${cell.count} visit(s) on ${cell.date}`}
                      style={{ backgroundColor: paletteRamp[cell.level] ?? emptyHex }}
                      className={`aspect-square w-full rounded-[4px] transition-transform cursor-pointer ${
                        isActive ? 'ring-2 ring-zinc-900 dark:ring-white scale-110 z-10' : 'hover:scale-105'
                      }`}
                    />
                  )
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                {WEEKDAY_HEADERS.map((wd) => (
                  <span key={wd}>{wd}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {summary.cells.map((cell) => {
                  const bgHex = cell.inPeriod
                    ? paletteRamp[cell.level] ?? emptyHex
                    : 'transparent'
                  const textHex = !cell.inPeriod
                    ? 'transparent'
                    : cell.level >= 3
                      ? '#ffffff'
                      : isLight
                        ? '#18181b'
                        : '#e4e4e7'
                  const isActive =
                    cell.inPeriod &&
                    (inspectedCell?.date === cell.date || pinnedCell?.date === cell.date)

                  if (!cell.inPeriod) {
                    return <div key={cell.date} className="h-9 rounded-lg" aria-hidden="true" />
                  }

                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onMouseEnter={() => setInspectedCell(cell)}
                      onMouseLeave={() => setInspectedCell(null)}
                      onClick={() =>
                        setPinnedCell((prev) => (prev?.date === cell.date ? null : cell))
                      }
                      aria-label={`${cell.count} visit(s) on ${cell.date}`}
                      style={{ backgroundColor: bgHex, color: textHex }}
                      className={`h-9 rounded-lg text-xs font-semibold tabular-nums flex items-center justify-center transition-transform cursor-pointer ${
                        isActive
                          ? 'ring-2 ring-zinc-900 dark:ring-white scale-[1.04]'
                          : 'hover:scale-[1.03]'
                      }`}
                    >
                      {cell.dayNum}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Readout + Intensity Scale Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400 pt-1">
            <span className="font-medium text-neutral-200 tabular-nums">{readoutText}</span>
            <div className="inline-flex items-center gap-1.5 select-none">
              <span className="text-[11px]">Less</span>
              {paletteRamp.map((hex, lvl) => (
                <span
                  key={lvl}
                  style={{ backgroundColor: hex }}
                  className="w-3 h-3 rounded-[3px] inline-block"
                  aria-hidden="true"
                />
              ))}
              <span className="text-[11px]">More</span>
            </div>
          </div>

          {/* 3 Compact Summary Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3.5 py-3 space-y-0.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-400">
                STREAK
              </p>
              <p className="text-xl font-bold text-white tabular-nums">
                <AnimatedCounter value={summary.longestStreak} />d
              </p>
              <p className="text-[11px] text-neutral-400 tabular-nums truncate">
                {summary.currentStreak > 0
                  ? `${summary.currentStreak}d active streak`
                  : `${summary.activeDays} active day${summary.activeDays === 1 ? '' : 's'}`}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3.5 py-3 space-y-0.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-400">
                BEST DAY
              </p>
              <p className="text-xl font-bold text-white tabular-nums">
                <AnimatedCounter value={summary.bestDay.count} />
              </p>
              <p className="text-[11px] text-neutral-400 tabular-nums truncate">{bestDaySub}</p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3.5 py-3 space-y-0.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-400">
                PEAK
              </p>
              <p className="text-xl font-bold text-white truncate">
                {summary.peakWeekday ? summary.peakWeekday.label : '—'}
              </p>
              <p className="text-[11px] text-neutral-400 tabular-nums truncate">
                {summary.peakWeekday
                  ? `${summary.peakWeekday.count} visits on weekday`
                  : 'No workouts in period'}
              </p>
            </div>
          </div>
        </section>

        {/* Bottom Section: Complete Churn & Retention Diagnostics */}
        <section className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3 py-2.5 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Plan
              </p>
              <p className="text-xs font-semibold text-white truncate mt-1">
                {member.active_plan_name || 'No Active Plan'}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3 py-2.5 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Recency
              </p>
              <p className="text-xs font-semibold text-white tabular-nums mt-1">
                {member.days_since_last_checkin === 0
                  ? 'Today'
                  : `${member.days_since_last_checkin}d ago`}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3 py-2.5 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Velocity
              </p>
              <p className="text-xs font-semibold text-white tabular-nums mt-1">
                {member.visit_frequency_weekly}x / wk
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3 py-2.5 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Risk Prob.
              </p>
              <p className={`text-xs font-bold tabular-nums mt-1 ${riskMeta.textClass}`}>
                <AnimatedCounter value={riskPct} format={(n) => `${Math.round(n)}%`} />
              </p>
              <div className="h-1 w-full bg-white/10 rounded-full overflow-hidden mt-1.5">
                <div style={{ width: `${riskPct}%` }} className={`h-full rounded-full ${riskMeta.barClass}`} />
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-transparent px-3 py-2.5 min-w-0 col-span-2 sm:col-span-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                Risk Tier
              </p>
              <p className={`text-xs font-bold uppercase tracking-wider mt-1 ${riskMeta.textClass}`}>
                {riskMeta.label}
              </p>
            </div>
          </div>

          {/* Key Signals */}
          <div className="rounded-xl border border-white/[0.08] bg-transparent p-4 space-y-2.5">
            <h5 className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
              Key Signals
            </h5>
            {signals.length === 0 ? (
              <p className="text-xs text-neutral-400">No elevated churn signals detected.</p>
            ) : (
              <ul className="space-y-1.5">
                {signals.map((signal, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs text-neutral-200">
                    <span
                      className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${riskMeta.dotClass}`}
                      aria-hidden="true"
                    />
                    <span>{signal}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Diagnosis + Retention Shortcut */}
          <div className="rounded-xl border border-white/[0.08] bg-transparent p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h5 className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                Diagnosis
              </h5>
              {onOpenAiStrategy && (
                <button
                  type="button"
                  onClick={() => onOpenAiStrategy(member.member_id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-red/35 bg-red/15 hover:bg-red/25 text-red-300 dark:text-white text-[11px] font-semibold transition-colors cursor-pointer self-start sm:self-auto"
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>Open AI Retention Strategy &rarr;</span>
                </button>
              )}
            </div>
            <p className="text-xs text-neutral-200 leading-relaxed">{diagnosis.summary}</p>
            <p className="text-xs text-neutral-400 leading-relaxed border-t border-white/[0.08] pt-2.5">
              <span className="font-semibold text-white">Recommended Action: </span>
              {diagnosis.action}
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}

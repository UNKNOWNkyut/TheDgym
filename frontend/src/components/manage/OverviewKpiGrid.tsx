import { useRef } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { Card } from '@/components/ui/Card'
import { AnimatedCounter } from '@/components/ui/AnimatedCounter'
import { prefersReducedMotion } from '@/utils/motion'
import type {
  AnalyticsOverview,
  ChurnOverview,
  MemberStats,
} from '@/types/auth'

gsap.registerPlugin(ScrollTrigger)

export type OverviewChartMode = 'financial' | 'members' | 'visits' | 'retention'

interface OverviewKpiGridProps {
  stats: MemberStats | null
  analytics: AnalyticsOverview | null
  churn: ChurnOverview | null
  loading: boolean
  showFinancials: boolean
  selectedMode: OverviewChartMode
  onSelectMode: (mode: OverviewChartMode) => void
}

function formatPhp(value: number, decimals = 0): string {
  const safeAmount = Number.isFinite(value) ? value : 0
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safeAmount)
}

function resolveRiskMeta(score: number): { text: string; toneClass: string } {
  if (score <= 35) return { text: 'Low risk', toneClass: 'text-emerald-400' }
  if (score <= 65) return { text: 'Moderate risk', toneClass: 'text-amber-300' }
  return { text: 'High risk', toneClass: 'text-red-400' }
}

interface KpiSelectorCard {
  mode: OverviewChartMode
  label: string
  renderValue: () => React.ReactNode
  badgeText: string
  badgeClass: string
  subtitleText: string
}

export function OverviewKpiGrid({
  stats,
  analytics,
  churn,
  loading,
  showFinancials,
  selectedMode,
  onSelectMode,
}: OverviewKpiGridProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const isInitialLoading = loading && stats === null

  useGSAP(
    () => {
      if (isInitialLoading || !containerRef.current || prefersReducedMotion()) return
      const cards = containerRef.current.querySelectorAll('.kpi-card')
      if (!cards.length) return
      gsap.fromTo(
        cards,
        { opacity: 0, y: 18 },
        {
          opacity: 1,
          y: 0,
          duration: 0.5,
          stagger: 0.045,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        },
      )
    },
    { scope: containerRef, dependencies: [isInitialLoading, showFinancials] },
  )

  const totalMembers = stats?.total ?? 0
  const activeMembers = stats?.active ?? 0
  const newMembers = stats?.new_members_this_month ?? 0
  const activePct = totalMembers > 0 ? Math.round((activeMembers / totalMembers) * 100) : 0

  const totalIncome = Number(stats?.monthly_income ?? 0)
  const incomeDecimals = totalIncome % 1 === 0 ? 0 : 2
  const profitVal = Number(stats?.profit_loss ?? 0)
  const paymentsCount = stats?.payments_this_month ?? 0

  const visitsCount = analytics?.total_visits_this_month ?? 0
  const visitsGrowth = analytics?.attendance_growth_pct ?? 0
  const avgDwell = analytics?.average_dwell_minutes ?? 0

  const totalAssessed = churn?.total_members_assessed ?? 0
  const highRiskCount = churn?.high_risk_count ?? 0
  const retentionPct = churn?.overall_retention_rate_pct ?? activePct
  const riskScore =
    totalAssessed > 0
      ? Math.round(
          (highRiskCount * 100 +
            (churn?.medium_risk_count ?? 0) * 55 +
            (churn?.low_risk_count ?? 0) * 15) /
            totalAssessed,
        )
      : 0
  const riskMeta = resolveRiskMeta(riskScore)

  const cards: KpiSelectorCard[] = [
    ...(showFinancials
      ? [
          {
            mode: 'financial' as const,
            label: 'Financial',
            renderValue: () =>
              isInitialLoading ? (
                '...'
              ) : (
                <AnimatedCounter
                  value={totalIncome}
                  format={(n) => formatPhp(n, incomeDecimals)}
                />
              ),
            badgeText: `${paymentsCount} paid`,
            badgeClass: profitVal >= 0 ? 'text-emerald-400' : 'text-red-400',
            subtitleText: `Net ${profitVal >= 0 ? '+' : '-'}${formatPhp(Math.abs(profitVal), Math.abs(profitVal) % 1 === 0 ? 0 : 2)}`,
          },
        ]
      : []),
    {
      mode: 'members',
      label: 'Active Members',
      renderValue: () =>
        isInitialLoading ? '...' : <AnimatedCounter value={activeMembers} />,
      badgeText: `${activePct}% active`,
      badgeClass: 'text-emerald-400',
      subtitleText: `Of ${totalMembers} total • +${newMembers} joined`,
    },
    {
      mode: 'visits',
      label: 'Gym Visits',
      renderValue: () =>
        isInitialLoading ? '...' : <AnimatedCounter value={visitsCount} />,
      badgeText: `${visitsGrowth >= 0 ? '+' : ''}${visitsGrowth}%`,
      badgeClass: visitsGrowth >= 0 ? 'text-emerald-400' : 'text-red-400',
      subtitleText: `Avg ${avgDwell}m dwell • Peak ${analytics?.peak_hour ?? 'N/A'}`,
    },
    {
      mode: 'retention',
      label: 'Retention & Analytics',
      renderValue: () =>
        isInitialLoading ? (
          '...'
        ) : (
          <AnimatedCounter value={retentionPct} format={(n) => `${n.toFixed(1)}%`} />
        ),
      badgeText: riskMeta.text,
      badgeClass: riskMeta.toneClass,
      subtitleText: `${highRiskCount} high risk • Score ${riskScore}/100`,
    },
  ]

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label="Overview chart selector"
      className={
        showFinancials
          ? 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6'
          : 'grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6'
      }
    >
      {cards.map((card) => {
        const isActive = selectedMode === card.mode
        return (
          <button
            key={card.mode}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => onSelectMode(card.mode)}
            className="kpi-card group text-left w-full h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red cursor-pointer"
          >
            <Card
              transparent
              className={`rounded-2xl border p-5 h-full flex flex-col justify-between gap-3.5 min-w-0 transition-all ${
                isActive
                  ? 'border-red ring-1 ring-red/40 bg-red/[0.03] shadow-[0_0_24px_rgba(229,9,19,0.14)]'
                  : 'border-white/[0.08] bg-transparent hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-body text-xs font-semibold transition-colors ${
                    isActive ? 'text-white' : 'text-neutral-400 group-hover:text-neutral-200'
                  }`}
                >
                  {card.label}
                </span>
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    isActive
                      ? 'border-red bg-red/15'
                      : 'border-black/25 dark:border-white/25 group-hover:border-black/45 dark:group-hover:border-white/45'
                  }`}
                >
                  {isActive && <span className="w-2 h-2 rounded-full bg-red" />}
                </span>
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                  <span className="font-body text-2xl sm:text-[26px] font-bold tracking-tight text-white tabular-nums truncate">
                    {card.renderValue()}
                  </span>
                  <span className={`font-body text-xs font-semibold tabular-nums ${card.badgeClass}`}>
                    {card.badgeText}
                  </span>
                </div>
                <p className="font-body text-xs text-neutral-400 tabular-nums truncate">
                  {card.subtitleText}
                </p>
              </div>
            </Card>
          </button>
        )
      })}
    </div>
  )
}

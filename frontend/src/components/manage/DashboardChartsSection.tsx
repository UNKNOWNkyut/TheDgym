import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import {
  AllocationDonutCard,
  PerformanceAreaChart,
  type DonutSegment,
  type PerformancePoint,
  type TooltipSummaryRow,
} from '@/components/manage/DashboardPrimitives'
import type { OverviewChartMode } from '@/components/manage/OverviewKpiGrid'
import type {
  AnalyticsOverview,
  ChurnOverview,
  FinanceTrendPoint,
  MemberStats,
} from '@/types/auth'

interface DashboardChartsSectionProps {
  stats: MemberStats | null
  financeTrend: FinanceTrendPoint[]
  analytics: AnalyticsOverview | null
  churn: ChurnOverview | null
  loading: boolean
  showFinancials: boolean
  periodLabel: string
  selectedMode: OverviewChartMode
  selectedYear: number
}

function formatPhp(value: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0)
}

function formatCompactPhp(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `₱${(value / 1_000_000).toFixed(1)}M`
  if (Math.abs(value) >= 1_000) return `₱${(value / 1_000).toFixed(1)}k`
  return `₱${Math.round(value)}`
}

interface OverviewChartConfig {
  title: string
  subtitle: string
  badgeLabel: string
  badgeClass: string
  analysisTo: string
  points: PerformancePoint[]
  primaryLabel: string
  secondaryLabel?: string
  tertiaryLabel?: string
  primaryColor: string
  secondaryColor?: string
  tertiaryColor?: string
  secondaryDashed?: boolean
  formatValue: (n: number) => string
  formatCompact: (n: number) => string
  tooltipSummary?: (pt: PerformancePoint) => TooltipSummaryRow | null
  emptyMessage: string
}

function buildOverviewChartConfig(params: {
  mode: OverviewChartMode
  periodLabel: string
  selectedYear: number
  financeTrend: FinanceTrendPoint[]
  analytics: AnalyticsOverview | null
  churn: ChurnOverview | null
  stats: MemberStats | null
}): OverviewChartConfig {
  const { mode, periodLabel, selectedYear, financeTrend, analytics, churn, stats } = params

  switch (mode) {
    case 'financial': {
      const finPoints: PerformancePoint[] = financeTrend.map((pt) => ({
        label: pt.label,
        primary: Number(pt.revenue || 0),
        secondary: Number(pt.expenses || 0),
      }))
      const totalRev = finPoints.reduce((sum, p) => sum + p.primary, 0)
      const totalExp = finPoints.reduce((sum, p) => sum + (p.secondary ?? 0), 0)
      const net = totalRev - totalExp

      return {
        title: 'Financial Performance',
        subtitle: `${periodLabel} • Revenue vs. Expenses`,
        badgeLabel: `${net >= 0 ? 'Net +' : 'Net -'}${formatPhp(Math.abs(net))}`,
        badgeClass:
          net >= 0
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
            : 'bg-red/15 text-red-300 border-red/30',
        analysisTo: '/manage/finance',
        points: finPoints,
        primaryLabel: 'Revenue',
        secondaryLabel: 'Expenses',
        primaryColor: '#10B981',
        secondaryColor: '#E50913',
        secondaryDashed: false,
        formatValue: formatPhp,
        formatCompact: formatCompactPhp,
        tooltipSummary: (pt) => {
          const bucketNet = pt.primary - (pt.secondary ?? 0)
          return {
            label: 'Net',
            value: `${bucketNet >= 0 ? '+' : '-'}${formatPhp(Math.abs(bucketNet))}`,
            tone: bucketNet >= 0 ? 'emerald' : 'red',
          }
        },
        emptyMessage: `No recorded revenue or expenses for ${periodLabel}.`,
      }
    }

    case 'members': {
      const joinRows = analytics?.monthly_member_joins ?? []
      const joinPoints: PerformancePoint[] = joinRows.map((row) => ({
        label: row.label,
        primary: row.joined_count,
        secondary: row.active_count,
      }))
      const yearJoinedTotal = joinRows.reduce((sum, r) => sum + r.joined_count, 0)
      const activeTotal = stats?.active ?? analytics?.active_members_count ?? 0

      return {
        title: `Members Joined (${selectedYear})`,
        subtitle: `${selectedYear} Jan – Dec • Monthly Sign-ups & Active Growth`,
        badgeLabel: `${yearJoinedTotal} Joined • ${activeTotal} Active`,
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
        analysisTo: '/manage/members',
        points: joinPoints,
        primaryLabel: 'Members Joined',
        secondaryLabel: 'Cumulative Active',
        primaryColor: '#10B981',
        secondaryColor: '#94A3B8',
        secondaryDashed: true,
        formatValue: (n) => `${Math.round(n)} members`,
        formatCompact: (n) => `${Math.round(n)}`,
        emptyMessage: `No membership sign-ups recorded for ${selectedYear}.`,
      }
    }

    case 'visits': {
      const visitBuckets = analytics?.daily_visits ?? []
      const visitPoints: PerformancePoint[] = visitBuckets.map((b) => ({
        label: b.label,
        primary: b.count,
      }))
      const totalVisits = analytics?.total_visits_this_month ?? 0
      const visitsGrowth = analytics?.attendance_growth_pct ?? 0

      return {
        title: 'Gym Visit Frequency',
        subtitle: `${periodLabel} • Peak hour ${analytics?.peak_hour ?? 'N/A'}`,
        badgeLabel: `${totalVisits} Visits (${visitsGrowth >= 0 ? '+' : ''}${visitsGrowth}%)`,
        badgeClass: 'bg-white/[0.04] text-neutral-200 border-white/10',
        analysisTo: '/manage/visits',
        points: visitPoints,
        primaryLabel: 'Gym Visits',
        primaryColor: '#E50913',
        formatValue: (n) => `${Math.round(n)} visits`,
        formatCompact: (n) => `${Math.round(n)}`,
        emptyMessage: `No gym visits recorded in ${periodLabel}.`,
      }
    }

    case 'retention': {
      const riskRows = analytics?.risk_tier_trend ?? []
      const riskPoints: PerformancePoint[] = riskRows.map((row) => ({
        label: row.label,
        primary: row.low_risk,
        secondary: row.medium_risk,
        tertiary: row.high_risk,
      }))
      const retentionPct = churn?.overall_retention_rate_pct ?? 0

      return {
        title: 'Retention & Churn Risk Trend',
        subtitle: `${periodLabel} • Low, Medium & High Risk Members`,
        badgeLabel: `${retentionPct}% Retained`,
        badgeClass:
          retentionPct >= 75
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
            : retentionPct >= 50
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/25'
              : 'bg-red/15 text-red-300 border-red/30',
        analysisTo: '/manage/analytics',
        points: riskPoints,
        primaryLabel: 'Low Risk',
        secondaryLabel: 'Medium Risk',
        tertiaryLabel: 'High Risk',
        primaryColor: '#10B981',
        secondaryColor: '#F59E0B',
        tertiaryColor: '#E50913',
        secondaryDashed: false,
        formatValue: (n) => `${Math.round(n)} members`,
        formatCompact: (n) => `${Math.round(n)}`,
        tooltipSummary: (pt) => {
          const total = Math.round(pt.primary + (pt.secondary ?? 0) + (pt.tertiary ?? 0))
          return {
            label: 'Total Tracked',
            value: `${total} members`,
            tone: 'neutral',
          }
        },
        emptyMessage: `No member retention history available for ${periodLabel}.`,
      }
    }
  }
}

export function DashboardChartsSection({
  stats,
  financeTrend,
  analytics,
  churn,
  loading,
  showFinancials,
  periodLabel,
  selectedMode,
  selectedYear,
}: DashboardChartsSectionProps) {
  const [donutMode, setDonutMode] = useState<'retention' | 'revenue'>('retention')
  const activeDonutMode = showFinancials ? donutMode : 'retention'

  const effectiveMode: OverviewChartMode =
    !showFinancials && selectedMode === 'financial' ? 'members' : selectedMode

  const chartConfig = buildOverviewChartConfig({
    mode: effectiveMode,
    periodLabel,
    selectedYear,
    financeTrend,
    analytics,
    churn,
    stats,
  })

  // Donut 1: Retention & Churn Breakdown
  const totalAssessed = churn?.total_members_assessed ?? 0
  const lowCount = churn?.low_risk_count ?? 0
  const medCount = churn?.medium_risk_count ?? 0
  const highCount = churn?.high_risk_count ?? 0
  const retentionPct = churn?.overall_retention_rate_pct ?? 0

  const retentionSegments: DonutSegment[] = [
    {
      label: 'Low Risk',
      displayValue: `${lowCount}`,
      numericValue: lowCount,
      pct: totalAssessed > 0 ? Math.round((lowCount / totalAssessed) * 100) : 0,
      color: 'var(--portal-cohort-low)',
    },
    {
      label: 'Medium Risk',
      displayValue: `${medCount}`,
      numericValue: medCount,
      pct: totalAssessed > 0 ? Math.round((medCount / totalAssessed) * 100) : 0,
      color: 'var(--portal-cohort-med)',
    },
    {
      label: 'High Risk',
      displayValue: `${highCount}`,
      numericValue: highCount,
      pct: totalAssessed > 0 ? Math.round((highCount / totalAssessed) * 100) : 0,
      color: '#E50913',
    },
  ]

  const retentionBadge =
    retentionPct >= 75
      ? { label: 'Healthy', tone: 'emerald' as const }
      : retentionPct >= 50
        ? { label: 'Balanced', tone: 'amber' as const }
        : { label: 'At Risk', tone: 'red' as const }

  // Donut 2: Revenue & Expenses Breakdown (Admin only)
  const totalIncome = Number(stats?.monthly_income ?? 0)
  const ptRev = Number(stats?.pt_revenue ?? 0)
  const memRev = Math.max(0, totalIncome - ptRev)
  const totalExp = Number(stats?.monthly_expenses ?? 0)
  const grossFlow = memRev + ptRev + totalExp

  const revenueSegments: DonutSegment[] = [
    {
      label: 'Membership Plans',
      displayValue: formatPhp(memRev),
      numericValue: memRev,
      pct: grossFlow > 0 ? Math.round((memRev / grossFlow) * 100) : 0,
      color: '#E50913',
    },
    {
      label: 'Personal Training',
      displayValue: formatPhp(ptRev),
      numericValue: ptRev,
      pct: grossFlow > 0 ? Math.round((ptRev / grossFlow) * 100) : 0,
      color: '#10B981',
    },
    {
      label: 'Operating Expenses',
      displayValue: formatPhp(totalExp),
      numericValue: totalExp,
      pct: grossFlow > 0 ? Math.round((totalExp / grossFlow) * 100) : 0,
      color: '#F59E0B',
    },
  ]

  const revenueBadge =
    totalIncome - totalExp > 0
      ? { label: 'Profitable', tone: 'emerald' as const }
      : totalIncome - totalExp < 0
        ? { label: 'Deficit', tone: 'red' as const }
        : { label: 'Break-Even', tone: 'neutral' as const }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-6 items-stretch">
      {/* Left (~67% / 8 cols): Dynamic Overview Line Chart */}
      <Card transparent className="lg:col-span-8 p-5 flex flex-col justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
              {chartConfig.title}
            </h2>
            <p className="font-body text-xs text-neutral-400 truncate mt-0.5">
              {chartConfig.subtitle}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-nowrap">
            <span
              className={`px-2.5 py-1 rounded-lg border font-body text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${chartConfig.badgeClass}`}
            >
              {chartConfig.badgeLabel}
            </span>

            <Link
              to={chartConfig.analysisTo}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.08] bg-transparent hover:bg-white/[0.06] font-body text-xs font-medium text-neutral-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <span>Full Analysis</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <PerformanceAreaChart
          points={chartConfig.points}
          primaryLabel={chartConfig.primaryLabel}
          secondaryLabel={chartConfig.secondaryLabel}
          tertiaryLabel={chartConfig.tertiaryLabel}
          primaryColor={chartConfig.primaryColor}
          secondaryColor={chartConfig.secondaryColor}
          tertiaryColor={chartConfig.tertiaryColor}
          secondaryDashed={chartConfig.secondaryDashed}
          multiAreaFill
          formatValue={chartConfig.formatValue}
          formatCompact={chartConfig.formatCompact}
          tooltipSummary={chartConfig.tooltipSummary}
          animateKey={`${effectiveMode}-${periodLabel}-${selectedYear}`}
          emptyMessage={chartConfig.emptyMessage}
          loading={loading}
        />
      </Card>

      {/* Right (~33% / 4 cols): Interactive Retention / Revenue Allocation Donut */}
      <div className="lg:col-span-4">
        {activeDonutMode === 'revenue' && showFinancials ? (
          <AllocationDonutCard
            title="Revenue Breakdown"
            subtitle={periodLabel}
            statusBadge={revenueBadge}
            tabs={[
              { id: 'retention', label: 'Retention' },
              { id: 'revenue', label: 'Revenue' },
            ]}
            activeTab={activeDonutMode}
            onTabChange={(id) => setDonutMode(id as 'retention' | 'revenue')}
            centerValue={formatCompactPhp(totalIncome)}
            centerLabel="Total Rev"
            segments={revenueSegments}
            loading={loading}
            emptyMessage={`No financial activity in ${periodLabel}.`}
          />
        ) : (
          <AllocationDonutCard
            title="Retention Allocation"
            subtitle={`${totalAssessed} assessed members`}
            statusBadge={retentionBadge}
            tabs={
              showFinancials
                ? [
                    { id: 'retention', label: 'Retention' },
                    { id: 'revenue', label: 'Revenue' },
                  ]
                : undefined
            }
            activeTab={activeDonutMode}
            onTabChange={(id) => setDonutMode(id as 'retention' | 'revenue')}
            centerValue={`${retentionPct}%`}
            centerLabel="Retention"
            segments={retentionSegments}
            loading={loading}
            emptyMessage="No churn assessments available yet."
          />
        )}
      </div>
    </div>
  )
}

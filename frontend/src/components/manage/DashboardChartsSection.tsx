import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import {
  AllocationDonutCard,
  PerformanceAreaChart,
  type DonutSegment,
} from '@/components/manage/DashboardPrimitives'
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

export function DashboardChartsSection({
  stats,
  financeTrend,
  analytics,
  churn,
  loading,
  showFinancials,
  periodLabel,
}: DashboardChartsSectionProps) {
  const [perfMode, setPerfMode] = useState<'finance' | 'attendance'>(
    showFinancials ? 'finance' : 'attendance',
  )
  const [donutMode, setDonutMode] = useState<'retention' | 'revenue'>('retention')

  const activePerfMode = showFinancials ? perfMode : 'attendance'
  const activeDonutMode = showFinancials ? donutMode : 'retention'

  const finPoints = financeTrend.map((pt) => ({
    label: pt.label,
    primary: Number(pt.revenue || 0),
    secondary: Number(pt.expenses || 0),
  }))

  const totalTrendRevenue = finPoints.reduce((s, p) => s + p.primary, 0)
  const totalTrendExpenses = finPoints.reduce((s, p) => s + (p.secondary ?? 0), 0)
  const netTrend = totalTrendRevenue - totalTrendExpenses

  const visitBuckets = analytics?.daily_visits ?? []
  const visitPoints = visitBuckets.map((b) => ({
    label: b.label,
    primary: b.count,
  }))
  const totalVisits = analytics?.total_visits_this_month ?? 0
  const visitsGrowth = analytics?.attendance_growth_pct ?? 0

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
      color: '#10B981',
    },
    {
      label: 'Medium Risk',
      displayValue: `${medCount}`,
      numericValue: medCount,
      pct: totalAssessed > 0 ? Math.round((medCount / totalAssessed) * 100) : 0,
      color: '#F59E0B',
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
      {/* Left (~67% / 8 cols): Primary Smooth Area Performance Chart */}
      <Card transparent className="lg:col-span-8 p-5 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                {activePerfMode === 'finance'
                  ? 'Gym Financial Performance'
                  : 'Gym Attendance Performance'}
              </h2>
              <p className="font-body text-xs text-neutral-400 truncate mt-0.5">
                {periodLabel} • {activePerfMode === 'finance' ? 'Revenue & Expenses' : `Peak hour ${analytics?.peak_hour ?? 'N/A'}`}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-nowrap">
              {activePerfMode === 'finance' ? (
                <span
                  className={`px-2.5 py-1 rounded-lg border font-body text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                    netTrend >= 0
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                      : 'bg-red/15 text-red-300 border-red/30'
                  }`}
                >
                  {netTrend >= 0 ? 'Net +' : 'Net -'}
                  {formatPhp(Math.abs(netTrend))}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-lg border border-white/10 bg-white/[0.04] font-body text-xs font-semibold text-neutral-200 tabular-nums whitespace-nowrap shrink-0">
                  {totalVisits} Check-ins ({visitsGrowth >= 0 ? '+' : ''}
                  {visitsGrowth}%)
                </span>
              )}

              <Link
                to={activePerfMode === 'finance' ? '/manage/finance' : '/manage/analytics'}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.08] bg-transparent hover:bg-white/[0.06] font-body text-xs font-medium text-neutral-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>Full Analysis</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {showFinancials && (
            <div className="inline-flex items-center p-1 rounded-xl bg-transparent border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setPerfMode('finance')}
                className={`px-2.5 py-1 rounded-lg font-body text-[11px] font-semibold transition-colors cursor-pointer ${
                  activePerfMode === 'finance'
                    ? 'bg-white/12 text-white'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Financials
              </button>
              <button
                type="button"
                onClick={() => setPerfMode('attendance')}
                className={`px-2.5 py-1 rounded-lg font-body text-[11px] font-semibold transition-colors cursor-pointer ${
                  activePerfMode === 'attendance'
                    ? 'bg-white/12 text-white'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Attendance
              </button>
            </div>
          )}
        </div>

        {activePerfMode === 'finance' ? (
          <PerformanceAreaChart
            points={finPoints}
            primaryLabel="Revenue"
            secondaryLabel="Expenses"
            primaryColor="#10B981"
            secondaryColor="#E50913"
            formatValue={formatPhp}
            formatCompact={formatCompactPhp}
            emptyMessage={`No recorded revenue or expenses for ${periodLabel}.`}
            loading={loading}
          />
        ) : (
          <PerformanceAreaChart
            points={visitPoints}
            primaryLabel="Member Visits"
            primaryColor="#E50913"
            formatValue={(n) => `${Math.round(n)} check-ins`}
            formatCompact={(n) => `${Math.round(n)}`}
            emptyMessage={`No member check-ins recorded in ${periodLabel}.`}
            loading={loading}
          />
        )}
      </Card>

      {/* Right (~33% / 4 cols): Retention / Revenue Allocation Donut */}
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

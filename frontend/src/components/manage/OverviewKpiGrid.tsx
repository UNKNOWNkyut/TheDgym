import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ShieldAlert, UserPlus, Users, Wallet } from 'lucide-react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { Card } from '@/components/ui/Card'
import { MiniAreaSparkline } from '@/components/manage/DashboardPrimitives'
import type {
  AnalyticsOverview,
  ChurnOverview,
  FinanceTrendPoint,
  MemberStats,
} from '@/types/auth'

gsap.registerPlugin(ScrollTrigger)

interface OverviewKpiGridProps {
  stats: MemberStats | null
  analytics: AnalyticsOverview | null
  churn: ChurnOverview | null
  financeTrend: FinanceTrendPoint[]
  loading: boolean
  showFinancials: boolean
}

function formatPhp(value: string | number | null | undefined, decimals = 0): string {
  const numeric = Number(value ?? 0)
  const safeAmount = Number.isFinite(numeric) ? numeric : 0
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safeAmount)
}

function resolveRiskLabel(score: number): { text: string; toneClass: string } {
  if (score <= 35) return { text: 'Low risk, strong stability', toneClass: 'text-emerald-400' }
  if (score <= 65) return { text: 'Moderate, watch inactivity', toneClass: 'text-amber-300' }
  return { text: 'Elevated, retention action needed', toneClass: 'text-red-400' }
}

export function OverviewKpiGrid({
  stats,
  analytics,
  churn,
  financeTrend,
  loading,
  showFinancials,
}: OverviewKpiGridProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      if (loading || !containerRef.current) return
      if (
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        return
      }
      const cards = containerRef.current.querySelectorAll('.kpi-card')
      if (!cards.length) return
      gsap.fromTo(
        cards,
        { opacity: 0, y: 16 },
        {
          opacity: 1,
          y: 0,
          duration: 0.45,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        },
      )
    },
    { scope: containerRef, dependencies: [loading, showFinancials, stats?.period_label] },
  )

  const totalMembers = stats?.total ?? 0
  const activeMembers = stats?.active ?? 0
  const expiredMembers = stats?.expired ?? 0
  const newMembers = stats?.new_members_this_month ?? 0
  const renewalsCount = stats?.renewals_this_month ?? 0
  const expiringCount = stats?.upcoming_expirations_7d ?? 0
  const activePct = totalMembers > 0 ? Math.round((activeMembers / totalMembers) * 100) : 0

  const totalIncome = Number(stats?.monthly_income ?? 0)
  const ptRevenue = Number(stats?.pt_revenue ?? 0)
  const membershipRevenue = Math.max(0, totalIncome - ptRevenue)
  const profitVal = Number(stats?.profit_loss ?? 0)
  const paymentsCount = stats?.payments_this_month ?? 0

  const revSparkValues = financeTrend.map((p) => Number(p.revenue || 0))
  const revSparkLabels = financeTrend.map((p) => p.label)

  const visitSparkSource =
    analytics?.daily_visits && analytics.daily_visits.length > 0
      ? analytics.daily_visits.map((d) => ({ label: d.label, val: d.count }))
      : (analytics?.hourly_distribution ?? []).map((h) => ({ label: h.hour_label, val: h.count }))

  const visitValues = visitSparkSource.map((v) => v.val)
  const visitLabels = visitSparkSource.map((v) => v.label)

  const totalAssessed = churn?.total_members_assessed ?? 0
  const riskScore =
    totalAssessed > 0
      ? Math.round(
          ((churn?.high_risk_count ?? 0) * 100 +
            (churn?.medium_risk_count ?? 0) * 55 +
            (churn?.low_risk_count ?? 0) * 15) /
            totalAssessed,
        )
      : 0
  const riskMeta = resolveRiskLabel(riskScore)

  const retentionPct = churn?.overall_retention_rate_pct ?? activePct
  const memberBars = [
    { label: 'Act', count: activeMembers, active: true },
    { label: 'New', count: newMembers, active: false },
    { label: 'Ren', count: renewalsCount, active: false },
    { label: '7d', count: expiringCount, active: false },
    { label: 'Exp', count: expiredMembers, active: false },
  ]
  const maxBarCount = Math.max(1, ...memberBars.map((b) => b.count))

  const totalMixRev = Math.max(0, membershipRevenue + ptRevenue)
  const membershipSharePct =
    totalMixRev > 0 ? Math.round((membershipRevenue / totalMixRev) * 100) : 100

  const visitsCount = analytics?.total_visits_this_month ?? 0
  const visitsGrowth = analytics?.attendance_growth_pct ?? 0
  const avgDwell = analytics?.average_dwell_minutes ?? 0

  const cardShell =
    'kpi-card rounded-2xl border border-white/[0.08] bg-transparent hover:border-white/20 p-5 h-full flex flex-col justify-between min-w-0 transition-colors gap-4'

  return (
    <div
      ref={containerRef}
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6"
    >
      {/* Card 1: Total Revenue (Admin) or New Members (Staff) */}
      {showFinancials ? (
        <Link
          to="/manage/finance"
          className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
        >
          <Card transparent className={cardShell}>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-body text-xs font-medium text-neutral-400">Total Revenue</p>
                <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300 group-hover:text-white transition-colors">
                  <Wallet className="w-4 h-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <span className="font-body text-2xl font-bold tracking-tight text-white tabular-nums truncate">
                  {loading ? '...' : formatPhp(totalIncome, totalIncome % 1 === 0 ? 0 : 2)}
                </span>
                <span
                  className={`font-body text-xs font-medium tabular-nums ${
                    profitVal >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {paymentsCount} paid
                </span>
              </div>
            </div>

            <MiniAreaSparkline
              values={revSparkValues}
              labels={revSparkLabels}
              color="#10B981"
              ariaLabel="Revenue trend sparkline"
            />
          </Card>
        </Link>
      ) : (
        <Link
          to="/manage/members"
          className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
        >
          <Card transparent className={cardShell}>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-body text-xs font-medium text-neutral-400">New Signups</p>
                <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300 group-hover:text-white transition-colors">
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <span className="font-body text-2xl font-bold tracking-tight text-white tabular-nums">
                  {loading ? '...' : newMembers}
                </span>
                <span className="font-body text-xs font-medium text-emerald-400">
                  +{renewalsCount} renewals
                </span>
              </div>
            </div>

            <MiniAreaSparkline
              values={visitValues}
              labels={visitLabels}
              color="#10B981"
              ariaLabel="Gym signup and activity trend"
            />
          </Card>
        </Link>
      )}

      {/* Card 2: Active Members & Retention */}
      <Link
        to="/manage/members"
        className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
      >
        <Card transparent className={cardShell}>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-body text-xs font-medium text-neutral-400">Active Members</p>
              <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300 group-hover:text-white transition-colors">
                <Users className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-2 min-w-0">
              <span className="font-body text-2xl font-bold tracking-tight text-white tabular-nums">
                {loading ? '...' : activeMembers}
              </span>
              <span className="font-body text-xs font-medium text-neutral-400 tabular-nums">
                {activePct}% active • {retentionPct}% retained
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-red transition-all duration-300"
                  style={{ width: `${Math.max(4, activePct)}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-body text-[11px] text-neutral-400 mt-1.5 tabular-nums">
                <span className="text-neutral-200 font-medium">+{newMembers} joined</span>
                <span>Total {totalMembers}</span>
              </div>
            </div>

            <div className="grid grid-cols-5 items-end gap-1.5 h-8">
              {memberBars.map((bar) => {
                const heightPct =
                  bar.count > 0 ? Math.max(22, Math.round((bar.count / maxBarCount) * 100)) : 14
                return (
                  <div
                    key={bar.label}
                    className="h-full flex flex-col items-center justify-end gap-0.5"
                    title={`${bar.label}: ${bar.count}`}
                  >
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-xs ${
                        bar.active ? 'bg-red' : 'bg-white/12 group-hover:bg-white/20'
                      } transition-colors`}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        </Card>
      </Link>

      {/* Card 3: Attendance / Visits & Revenue Mix */}
      <Link
        to={showFinancials ? '/manage/finance' : '/manage/visits'}
        className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
      >
        <Card transparent className={cardShell}>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-body text-xs font-medium text-neutral-400">
                Attendance &amp; Mix
              </p>
              <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300 group-hover:text-white transition-colors">
                <Activity className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-2 min-w-0">
              <span className="font-body text-2xl font-bold tracking-tight text-white tabular-nums">
                {loading ? '...' : `${visitsCount} Visits`}
              </span>
              <span
                className={`font-body text-xs font-medium tabular-nums ${
                  visitsGrowth >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {visitsGrowth >= 0 ? '+' : ''}
                {visitsGrowth}%
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {/* Segmented two-tone bar */}
            <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden flex gap-0.5">
              <div
                className="h-full rounded-l-full bg-red transition-all duration-300"
                style={{ width: `${Math.max(8, showFinancials ? membershipSharePct : 65)}%` }}
              />
              <div className="h-full flex-1 rounded-r-full bg-emerald-400/90" />
            </div>

            {showFinancials ? (
              <div className="space-y-1 font-body text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-neutral-300 truncate">
                    <span className="w-2 h-2 rounded-xs bg-red shrink-0" aria-hidden="true" />
                    Membership Plans
                  </span>
                  <span className="font-semibold text-white shrink-0">
                    {formatPhp(membershipRevenue, membershipRevenue % 1 === 0 ? 0 : 2)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-neutral-300 truncate">
                    <span className="w-2 h-2 rounded-xs bg-emerald-400 shrink-0" aria-hidden="true" />
                    Personal Training
                  </span>
                  <span className="font-semibold text-white shrink-0">
                    {formatPhp(ptRevenue, ptRevenue % 1 === 0 ? 0 : 2)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-1 font-body text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-neutral-300 truncate">
                    <span className="w-2 h-2 rounded-xs bg-red shrink-0" aria-hidden="true" />
                    Avg Dwell Time
                  </span>
                  <span className="font-semibold text-white shrink-0">{avgDwell} min</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-neutral-300 truncate">
                    <span className="w-2 h-2 rounded-xs bg-emerald-400 shrink-0" aria-hidden="true" />
                    Renewals
                  </span>
                  <span className="font-semibold text-white shrink-0">{renewalsCount}</span>
                </div>
              </div>
            )}
          </div>
        </Card>
      </Link>

      {/* Card 4: Churn Risk Score */}
      <Link
        to="/manage/analytics"
        className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
      >
        <Card transparent className={cardShell}>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-body text-xs font-medium text-neutral-400">Churn Risk Score</p>
              <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300 group-hover:text-white transition-colors">
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
              <span className="font-body text-2xl font-bold tracking-tight text-white tabular-nums">
                {loading ? '...' : riskScore}
              </span>
              <span className="font-body text-xs text-neutral-400 tabular-nums">/ 100</span>
              <span className={`font-body text-[11px] font-medium truncate ${riskMeta.toneClass}`}>
                {riskMeta.text}
              </span>
            </div>
          </div>

          <MiniAreaSparkline
            values={visitValues}
            labels={visitLabels}
            color="#F59E0B"
            ariaLabel="Attendance activity trend for churn risk"
          />
        </Card>
      </Link>
    </div>
  )
}

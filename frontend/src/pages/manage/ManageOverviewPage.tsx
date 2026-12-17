import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import {
  AnimatedTableRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/animated-table-rows'
import { AnimatedCounter } from '@/components/ui/AnimatedCounter'
import { prefersReducedMotion } from '@/utils/motion'
import { useAuth } from '@/context/AuthContext'
import { SEO } from '@/components/ui/SEO'
import { OverviewKpiGrid, type OverviewChartMode } from '@/components/manage/OverviewKpiGrid'
import { DashboardPeriodToolbar } from '@/components/manage/DashboardPeriodToolbar'
import {
  getCurrentMonthFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import { DashboardChartsSection } from '@/components/manage/DashboardChartsSection'
import { api } from '@/services/api'
import type {
  AnalyticsOverview,
  ChurnOverview,
  FinanceTrendPoint,
  MembershipPlan,
  MemberStats,
} from '@/types/auth'

gsap.registerPlugin(ScrollTrigger)

function formatLastUpdated(date: Date): string {
  return date.toLocaleTimeString('en-PH', {
    hour: 'numeric',
    minute: '2-digit',
  })
}

function formatPhp(value: string | number | null | undefined): string {
  const num = Number(value ?? 0)
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(Number.isFinite(num) ? num : 0)
}

export function ManageOverviewPage() {
  const { user } = useAuth()
  const showFinancials = user?.role === 'admin'

  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getCurrentMonthFilter())
  const [defaultYear] = useState<number>(() => new Date().getFullYear())
  const [activeChartMode, setActiveChartMode] = useState<OverviewChartMode>(() =>
    showFinancials ? 'financial' : 'members',
  )
  const [stats, setStats] = useState<MemberStats | null>(null)
  const [plans, setPlans] = useState<MembershipPlan[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null)
  const [churn, setChurn] = useState<ChurnOverview | null>(null)
  const [financeTrend, setFinanceTrend] = useState<FinanceTrendPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>(() =>
    formatLastUpdated(new Date()),
  )

  const pageRef = useRef<HTMLDivElement>(null)
  const initialFilterRef = useRef(dateFilter)
  const reqIdRef = useRef(0)

  useGSAP(
    () => {
      if (!pageRef.current || prefersReducedMotion()) return
      const sections = pageRef.current.querySelectorAll('.overview-section-reveal')
      if (!sections.length) return
      gsap.fromTo(
        sections,
        { opacity: 0, y: 16 },
        {
          opacity: 1,
          y: 0,
          duration: 0.48,
          stagger: 0.05,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        },
      )
    },
    { scope: pageRef },
  )

  useEffect(() => {
    let cancelled = false
    const initFilter = initialFilterRef.current
    const dateParams = {
      ...toDateQueryParams(initFilter),
      all_time: initFilter.mode === 'all',
    }

    const load = async () => {
      try {
        const [statsRes, plansRes, analyticsRes, churnRes, trendRes] = await Promise.all([
          api.getMemberStats(dateParams),
          api.getPlans(),
          api.getAnalyticsOverview(dateParams).catch(() => null),
          api.getChurnOverview().catch(() => null),
          showFinancials ? api.getFinanceTrend(dateParams).catch(() => []) : Promise.resolve([]),
        ])
        if (cancelled) return
        setStats(statsRes)
        setPlans(plansRes)
        setAnalytics(analyticsRes)
        setChurn(churnRes)
        setFinanceTrend(trendRes)
        setLastUpdatedLabel(formatLastUpdated(new Date()))
      } catch {
        // Non-fatal — empty fallbacks render gracefully
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [showFinancials])

  const handleDateFilterChange = async (next: DateFilterValue) => {
    setDateFilter(next)
    if (
      next.mode === 'custom' &&
      (!next.startDate || !next.endDate || next.startDate > next.endDate)
    ) {
      return
    }
    const reqId = ++reqIdRef.current
    setLoading(true)
    const dateParams = {
      ...toDateQueryParams(next),
      all_time: next.mode === 'all',
    }
    try {
      const [statsRes, analyticsRes, trendRes] = await Promise.all([
        api.getMemberStats(dateParams),
        api.getAnalyticsOverview(dateParams).catch(() => null),
        showFinancials ? api.getFinanceTrend(dateParams).catch(() => []) : Promise.resolve([]),
      ])
      if (reqId !== reqIdRef.current) return
      setStats(statsRes)
      setAnalytics(analyticsRes)
      setFinanceTrend(trendRes)
      setLastUpdatedLabel(formatLastUpdated(new Date()))
    } catch {
      // Preserve last valid snapshot on transient error
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false)
      }
    }
  }

  const periodLabel = stats?.period_label || dateFilter.label
  const selectedYear = stats?.period_year ?? dateFilter.year ?? defaultYear
  const effectiveChartMode: OverviewChartMode =
    !showFinancials && activeChartMode === 'financial' ? 'members' : activeChartMode
  const isInitialLoading = loading && stats === null

  const profitNum = Number(stats?.profit_loss ?? 0)
  const expensesNum = Number(stats?.monthly_expenses ?? 0)
  const secondarySummary = showFinancials
    ? [
        {
          label: 'Net Profit / Loss',
          value: profitNum,
          format: (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${formatPhp(Math.abs(n))}`,
          tone: profitNum >= 0 ? 'text-emerald-300' : 'text-red-300',
        },
        {
          label: 'Operating Expenses',
          value: expensesNum,
          format: (n: number) => formatPhp(n),
          tone: 'text-red-300',
        },
        {
          label: 'Renewals',
          value: stats?.renewals_this_month ?? 0,
          format: (n: number) => `${Math.round(n)}`,
          tone: 'text-white',
        },
        {
          label: 'Expiring (7d)',
          value: stats?.upcoming_expirations_7d ?? 0,
          format: (n: number) => `${Math.round(n)}`,
          tone: (stats?.upcoming_expirations_7d ?? 0) > 0 ? 'text-amber-300' : 'text-white',
        },
        {
          label: 'Expired Members',
          value: stats?.expired ?? 0,
          format: (n: number) => `${Math.round(n)}`,
          tone: 'text-neutral-200',
        },
      ]
    : [
        {
          label: 'Renewals',
          value: stats?.renewals_this_month ?? 0,
          format: (n: number) => `${Math.round(n)}`,
          tone: 'text-white',
        },
        {
          label: 'Expiring (7d)',
          value: stats?.upcoming_expirations_7d ?? 0,
          format: (n: number) => `${Math.round(n)}`,
          tone: (stats?.upcoming_expirations_7d ?? 0) > 0 ? 'text-amber-300' : 'text-white',
        },
        {
          label: 'Expired Members',
          value: stats?.expired ?? 0,
          format: (n: number) => `${Math.round(n)}`,
          tone: 'text-neutral-200',
        },
        {
          label: 'Inactive / Suspended',
          value: (stats?.inactive ?? 0) + (stats?.suspended ?? 0),
          format: (n: number) => `${Math.round(n)}`,
          tone: 'text-neutral-200',
        },
        {
          label: 'Active Members',
          value: stats?.active ?? 0,
          format: (n: number) => `${Math.round(n)}`,
          tone: 'text-emerald-300',
        },
      ]

  return (
    <>
      <SEO title="Management Overview" description="The DGym admin overview panel." />

      <div ref={pageRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6 font-body space-y-6">
        {/* Top Action Header (Capitalio Hierarchy) */}
        <div className="overview-section-reveal flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Overview
            </h1>
            <p className="text-xs text-neutral-400 mt-1">
              Last updated <span className="text-neutral-200 font-medium">Today, {lastUpdatedLabel}</span>
              {' • '}All values in <span className="text-neutral-200 font-medium">PHP</span>
              {' • '}Scope: <span className="text-neutral-200 font-medium">{periodLabel}</span>
            </p>
          </div>

          <DashboardPeriodToolbar
            value={dateFilter}
            onChange={(next) => void handleDateFilterChange(next)}
            allowAll
            exportReportType={showFinancials ? 'overview' : undefined}
          />
        </div>

        {/* 1. Selectable 4 KPI Selector Cards */}
        <OverviewKpiGrid
          stats={stats}
          analytics={analytics}
          churn={churn}
          loading={loading}
          showFinancials={showFinancials}
          selectedMode={effectiveChartMode}
          onSelectMode={setActiveChartMode}
        />

        {/* 2. Primary 2-Column Analytics Section */}
        <div className="overview-section-reveal">
          <DashboardChartsSection
            stats={stats}
            financeTrend={financeTrend}
            analytics={analytics}
            churn={churn}
            loading={loading}
            showFinancials={showFinancials}
            periodLabel={periodLabel}
            selectedMode={effectiveChartMode}
            selectedYear={selectedYear}
          />
        </div>

        {/* 3. Compact Secondary Operations Strip */}
        <div className="overview-section-reveal grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {secondarySummary.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-white/[0.08] bg-transparent px-4 py-3 flex flex-col justify-between min-w-0"
            >
              <span className="text-[11px] uppercase tracking-wider text-neutral-400 truncate">
                {item.label}
              </span>
              <span className={`font-body text-base sm:text-lg font-bold tabular-nums mt-1 truncate ${item.tone}`}>
                {isInitialLoading ? '...' : <AnimatedCounter value={item.value} format={item.format} />}
              </span>
            </div>
          ))}
        </div>

        {/* 4. Quick Links */}
        <div className="overview-section-reveal grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link
            to="/manage/members"
            className="group p-5 rounded-2xl border border-white/[0.08] bg-transparent hover:border-red/40 hover:bg-white/[0.03] transition-all"
          >
            <div className="flex items-start justify-between mb-3">
              <div className="p-2 rounded-lg bg-red/15 border border-red/30 text-primary-400">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                  />
                </svg>
              </div>
              <svg className="w-4 h-4 text-neutral-400 group-hover:text-white transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </div>
            <h3 className="font-body text-base font-semibold text-white">Member Registry</h3>
          </Link>

          <Link
            to="/manage/plans"
            className="group p-5 rounded-2xl border border-white/[0.08] bg-transparent hover:border-red/40 hover:bg-white/[0.03] transition-all"
          >
            <div className="flex items-start justify-between mb-3">
              <div className="p-2 rounded-lg bg-red/15 border border-red/30 text-primary-400">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                  />
                </svg>
              </div>
              <svg className="w-4 h-4 text-neutral-400 group-hover:text-white transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </div>
            <h3 className="font-body text-base font-semibold text-white">Membership Plans</h3>
          </Link>

          <Link
            to="/manage/analytics"
            className="group p-5 rounded-2xl border border-white/[0.08] bg-transparent hover:border-red/40 hover:bg-white/[0.03] transition-all"
          >
            <div className="flex items-start justify-between mb-3">
              <div className="p-2 rounded-lg bg-red/15 border border-red/30 text-primary-400">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                  />
                </svg>
              </div>
              <svg className="w-4 h-4 text-neutral-400 group-hover:text-white transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </div>
            <h3 className="font-body text-base font-semibold text-white">Retention &amp; Analytics</h3>
          </Link>

          <Link
            to="/manage/visits"
            className="group p-5 rounded-2xl border border-white/[0.08] bg-transparent hover:border-red/40 hover:bg-white/[0.03] transition-all"
          >
            <div className="flex items-start justify-between mb-3">
              <div className="p-2 rounded-lg bg-red/15 border border-red/30 text-primary-400">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <svg className="w-4 h-4 text-neutral-400 group-hover:text-white transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </div>
            <h3 className="font-body text-base font-semibold text-white">Check-In Visits</h3>
          </Link>
        </div>

        {/* 5. Active Plans Preview */}
        <div className="overview-section-reveal">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl font-bold text-white">Active Plans</h2>
            <Link
              to="/manage/plans"
              className="text-xs font-medium text-primary-400 hover:text-red-300 hover:underline"
            >
              Manage all →
            </Link>
          </div>
          <div className="bg-transparent border-0 rounded-none">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Plan</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead className="text-right">Price (PHP)</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={4} className="py-8 text-center text-neutral-400 text-sm">
                      Loading plans...
                    </TableCell>
                  </TableRow>
                ) : plans.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={4} className="py-8 text-center text-neutral-400 text-sm">
                      No plans found.
                    </TableCell>
                  </TableRow>
                ) : (
                  <AnimatePresence initial={false}>
                    {plans.map((plan, idx) => (
                      <AnimatedTableRow key={plan.id} index={idx}>
                        <TableCell>
                          <p className="font-semibold text-white">{plan.name}</p>
                          <p className="text-xs text-neutral-400">{plan.description}</p>
                        </TableCell>
                        <TableCell className="text-neutral-300 whitespace-nowrap">
                          {plan.duration_days} day{plan.duration_days !== 1 ? 's' : ''}
                        </TableCell>
                        <TableCell className="text-right">
                          <span className="font-semibold text-white whitespace-nowrap tabular-nums">
                            ₱{parseFloat(plan.price_php).toLocaleString()}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          {plan.is_active ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium bg-transparent border-0 text-emerald-300">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-300" />
                              Active
                            </span>
                          ) : (
                            <span className="text-xs text-neutral-400">Inactive</span>
                          )}
                        </TableCell>
                      </AnimatedTableRow>
                    ))}
                  </AnimatePresence>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </>
  )
}

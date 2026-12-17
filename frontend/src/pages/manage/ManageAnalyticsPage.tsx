import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { ArrowRight, Pause, Play, RefreshCw } from 'lucide-react'
import { api } from '@/services/api'
import { AnimatedCounter } from '@/components/ui/AnimatedCounter'
import { CollapsibleTablePreview } from '@/components/ui/CollapsibleTablePreview'
import {
  AnimatedTableRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/animated-table-rows'
import { SEO } from '@/components/ui/SEO'
import { AnalyticsHourlyMiniChart } from '@/components/manage/AnalyticsHourlyMiniChart'
import { AnalyticsMemberModal } from '@/components/manage/AnalyticsMemberModal'
import {
  AllocationDonutCard,
  PerformanceAreaChart,
  type DonutSegment,
  type PerformancePoint,
} from '@/components/manage/DashboardPrimitives'
import { MemberBehaviorModal } from '@/components/manage/MemberBehaviorModal'
import { DateRangeFilterBar } from '@/components/manage/DateRangeFilterBar'
import {
  getCurrentMonthFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import { useAnalyticsLiveSync } from '@/hooks/useAnalyticsLiveSync'
import { prefersReducedMotion } from '@/utils/motion'
import type {
  AnalyticsOverview,
  ChurnOverview,
  AtRiskMemberItem,
  MemberChurnDetail,
  RetentionStrategy,
} from '@/types/auth'

gsap.registerPlugin(ScrollTrigger)

interface RetentionStatusMeta {
  label: string
  textClass: string
  dotClass: string
  tone: 'emerald' | 'amber' | 'red'
  pulse: boolean
}

function getRetentionStatusMeta(pct: number): RetentionStatusMeta {
  if (pct >= 75) {
    return {
      label: 'Healthy',
      textClass: 'text-emerald-400',
      dotClass: 'bg-emerald-400',
      tone: 'emerald',
      pulse: false,
    }
  }
  if (pct >= 50) {
    return {
      label: 'Moderate',
      textClass: 'text-amber-400',
      dotClass: 'bg-amber-400',
      tone: 'amber',
      pulse: true,
    }
  }
  return {
    label: 'Attention Needed',
    textClass: 'text-red-400',
    dotClass: 'bg-red-400',
    tone: 'red',
    pulse: true,
  }
}

export function ManageAnalyticsPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const rosterRef = useRef<HTMLDivElement>(null)
  const requestSeqRef = useRef(0)
  const markSyncedRef = useRef<() => void>(() => {})

  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getCurrentMonthFilter())
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null)
  const [churn, setChurn] = useState<ChurnOverview | null>(null)
  const [members, setMembers] = useState<AtRiskMemberItem[]>([])
  const [selectedMember, setSelectedMember] = useState<MemberChurnDetail | null>(null)
  const [behaviorMember, setBehaviorMember] = useState<AtRiskMemberItem | null>(null)

  // AI Retention Strategy State (Phase 7)
  const [strategy, setStrategy] = useState<RetentionStrategy | null>(null)
  const [isGeneratingStrategy, setIsGeneratingStrategy] = useState(false)
  const [isDispatchingOffer, setIsDispatchingOffer] = useState(false)
  const [activeModalTab, setActiveModalTab] = useState<'DIAGNOSIS' | 'RETENTION'>('DIAGNOSIS')
  const [strategyError, setStrategyError] = useState<string | null>(null)
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null)

  const [riskFilter, setRiskFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const loadData = useCallback(
    async (silent = false, filterOverride?: DateFilterValue) => {
      const activeFilter = filterOverride ?? dateFilter
      if (
        activeFilter.mode === 'custom' &&
        (!activeFilter.startDate ||
          !activeFilter.endDate ||
          activeFilter.startDate > activeFilter.endDate)
      ) {
        return
      }

      const seq = ++requestSeqRef.current
      if (!silent) setIsLoading(true)
      else setIsRefreshing(true)

      try {
        const [analyticsData, churnData, membersData] = await Promise.all([
          api.getAnalyticsOverview(toDateQueryParams(activeFilter)),
          api.getChurnOverview(),
          api.getChurnMembers(),
        ])
        if (seq !== requestSeqRef.current) return
        setAnalytics(analyticsData)
        setChurn(churnData)
        setMembers(membersData)
        markSyncedRef.current()
      } catch (err) {
        console.error('Failed to load analytics data:', err)
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false)
          setIsRefreshing(false)
        }
      }
    },
    [dateFilter],
  )

  const handleDateFilterChange = useCallback((next: DateFilterValue) => {
    setDateFilter(next)
    if (
      next.mode !== 'custom' ||
      (Boolean(next.startDate) && Boolean(next.endDate) && next.startDate <= next.endDate)
    ) {
      setIsLoading(true)
    }
  }, [])

  const {
    connectionState,
    lastSyncedAt,
    isLiveEnabled,
    setIsLiveEnabled,
    markSynced,
  } = useAnalyticsLiveSync({
    onSync: () => loadData(true),
    enabled: true,
  })

  useEffect(() => {
    markSyncedRef.current = markSynced
  }, [markSynced])

  useEffect(() => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }

    let cancelled = false
    const seq = ++requestSeqRef.current

    Promise.all([
      api.getAnalyticsOverview(toDateQueryParams(dateFilter)),
      api.getChurnOverview(),
      api.getChurnMembers(),
    ])
      .then(([analyticsData, churnData, membersData]) => {
        if (cancelled || seq !== requestSeqRef.current) return
        setAnalytics(analyticsData)
        setChurn(churnData)
        setMembers(membersData)
        markSyncedRef.current()
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to load analytics data:', err)
        }
      })
      .finally(() => {
        if (!cancelled && seq === requestSeqRef.current) {
          setIsLoading(false)
          setIsRefreshing(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [dateFilter])

  // Open deep dive diagnosis modal with selected tab
  const handleOpenDiagnosis = async (
    memberId: number,
    initialTab: 'DIAGNOSIS' | 'RETENTION' = 'DIAGNOSIS',
  ) => {
    setActiveModalTab(initialTab)
    setStrategy(null)
    setStrategyError(null)
    setDispatchSuccess(null)
    try {
      const [detail, existingStrat] = await Promise.all([
        api.getMemberChurnDetail(memberId),
        api.getMemberRetentionStrategy(memberId).catch(() => null),
      ])
      setSelectedMember(detail)
      setStrategy(existingStrat)
    } catch (err) {
      console.error('Failed to load member diagnosis:', err)
    }
  }

  // Generate AI retention strategy
  const handleGenerateStrategy = async () => {
    if (!selectedMember) return
    setIsGeneratingStrategy(true)
    setStrategyError(null)
    setDispatchSuccess(null)
    try {
      const result = await api.generateRetentionStrategy(selectedMember.member_id)
      setStrategy(result)
      setActiveModalTab('RETENTION')
    } catch (err: unknown) {
      setStrategyError(
        err instanceof Error ? err.message : 'Failed to generate AI strategy. Please try again.',
      )
    } finally {
      setIsGeneratingStrategy(false)
    }
  }

  // Dispatch offer directly to member
  const handleDispatchOffer = async () => {
    if (!selectedMember || !strategy) return
    setIsDispatchingOffer(true)
    setDispatchSuccess(null)
    setStrategyError(null)
    try {
      const res = await api.dispatchRetentionOffer({
        strategy_id: strategy.id,
        member_id: selectedMember.member_id,
        title: strategy.offer_title,
        message: strategy.offer_message,
        action_text: strategy.offer_action_text,
        action_url: strategy.offer_action_url,
      })
      setDispatchSuccess(res.message)
      setStrategy((prev) =>
        prev ? { ...prev, status: 'dispatched', dispatched_at: new Date().toISOString() } : null,
      )
    } catch (err: unknown) {
      setStrategyError(
        err instanceof Error ? err.message : 'Failed to dispatch offer. Please check connection.',
      )
    } finally {
      setIsDispatchingOffer(false)
    }
  }

  // GSAP Entrance Animations (respecting prefers-reduced-motion)
  useGSAP(
    () => {
      if (isLoading || prefersReducedMotion()) return
      gsap.fromTo(
        '.analytics-card',
        { opacity: 0, y: 15 },
        {
          opacity: 1,
          y: 0,
          duration: 0.45,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'opacity,transform',
        },
      )
    },
    { dependencies: [isLoading], scope: containerRef },
  )

  // Filtered roster
  const filteredMembers = members.filter((m) => {
    const matchesFilter = riskFilter === 'ALL' || m.risk_tier === riskFilter
    const q = searchQuery.toLowerCase()
    const matchesSearch =
      !q ||
      m.full_name.toLowerCase().includes(q) ||
      m.member_code.toLowerCase().includes(q) ||
      (m.email && m.email.toLowerCase().includes(q))
    return matchesFilter && matchesSearch
  })

  const totalAssessed = churn?.total_members_assessed ?? 0
  const lowCount = churn?.low_risk_count ?? 0
  const medCount = churn?.medium_risk_count ?? 0
  const highCount = churn?.high_risk_count ?? 0
  const lowSharePct = totalAssessed > 0 ? Math.round((lowCount / totalAssessed) * 100) : 0
  const medSharePct = totalAssessed > 0 ? Math.round((medCount / totalAssessed) * 100) : 0
  const highSharePct = totalAssessed > 0 ? Math.round((highCount / totalAssessed) * 100) : 0

  const retentionPct = churn?.overall_retention_rate_pct ?? 0
  const retentionStatus = getRetentionStatusMeta(retentionPct)
  const periodLabel = analytics?.period_label ?? dateFilter.label
  const attendanceGrowthPct = analytics?.attendance_growth_pct ?? 0
  const growthPrefix = attendanceGrowthPct > 0 ? '+' : ''

  const riskTrendPoints: PerformancePoint[] = (analytics?.risk_tier_trend ?? []).map((pt) => ({
    label: pt.label,
    primary: pt.low_risk,
    secondary: pt.medium_risk,
    tertiary: pt.high_risk,
  }))

  const riskSegments: DonutSegment[] = [
    {
      label: 'Low Risk',
      displayValue: `${lowCount}`,
      numericValue: lowCount,
      pct: lowSharePct,
      color: '#10B981',
    },
    {
      label: 'Medium Risk',
      displayValue: `${medCount}`,
      numericValue: medCount,
      pct: medSharePct,
      color: '#F59E0B',
    },
    {
      label: 'High Risk',
      displayValue: `${highCount}`,
      numericValue: highCount,
      pct: highSharePct,
      color: '#E50913',
    },
  ]

  const handleInspectHighRiskQueue = () => {
    setRiskFilter('HIGH')
    rosterRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    })
  }

  const liveBadge =
    connectionState === 'live'
      ? {
          dotClass: 'bg-emerald-400 animate-pulse',
          pillClass: 'text-emerald-300',
          label: 'Live',
        }
      : connectionState === 'paused'
        ? {
            dotClass: 'bg-neutral-500',
            pillClass: 'text-neutral-300',
            label: 'Paused',
          }
        : {
            dotClass: 'bg-amber-400 animate-pulse',
            pillClass: 'text-amber-300',
            label: connectionState === 'reconnecting' ? 'Reconnecting' : 'Auto-Refresh',
          }

  const lastSyncedLabel = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString('en-PH', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Syncing...'

  return (
    <div ref={containerRef} className="space-y-6 p-6 md:p-8 max-w-7xl mx-auto font-body">
      <SEO
        title="Analytics & Churn"
        description="The DGym operational analytics and churn insights."
        noIndex
      />

      {/* Header & Live Sync Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold uppercase tracking-tight text-white">
            Analytics &amp; Churn
          </h1>
          <p className="text-sm text-neutral-300 max-w-2xl mt-1">
            Facility attendance telemetry and predictive XGBoost member retention intelligence.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
          {/* Live Status Indicator */}
          <div
            className={`inline-flex items-center gap-2 py-2 text-xs font-medium bg-transparent border-0 ${liveBadge.pillClass}`}
            title="WebSocket + visibility-aware live synchronization status"
          >
            <span className={`w-2 h-2 rounded-full ${liveBadge.dotClass}`} />
            <span className="font-semibold">{liveBadge.label}</span>
            <span className="text-white/50">&bull;</span>
            <span className="tabular-nums text-white/80">Updated {lastSyncedLabel}</span>
          </div>

          {/* Pause / Resume Live Sync */}
          <button
            type="button"
            onClick={() => setIsLiveEnabled((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/[0.08] bg-transparent hover:bg-white/[0.05] text-xs font-semibold text-neutral-200 hover:text-white transition-colors cursor-pointer"
            title={isLiveEnabled ? 'Pause automatic live updates' : 'Resume automatic live updates'}
          >
            {isLiveEnabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isLiveEnabled ? 'Pause' : 'Resume'}</span>
          </button>

          {/* Manual Refresh */}
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={isLoading || isRefreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/[0.08] bg-transparent hover:bg-white/[0.05] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
            title="Update real-time dwell, peak density, and churn metrics now"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-emerald-400' : 'text-neutral-300'}`}
            />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh Now'}</span>
          </button>
        </div>
      </div>

      {/* Synchronized Period Filter Bar */}
      <DateRangeFilterBar value={dateFilter} onChange={handleDateFilterChange} />

      {/* Row 1: Asymmetric 3-Module Swiss Bento */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Module 1: Retention Index & Proportional Cohort Bar */}
        <div className="analytics-card lg:col-span-5 p-5 sm:p-6 rounded-xl border border-white/[0.08] bg-transparent hover:border-white/20 transition-colors flex flex-col justify-between gap-5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold">
                Retention Index
              </span>
              <span className={`text-xs font-semibold inline-flex items-center gap-1.5 ${retentionStatus.textClass}`}>
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full ${retentionStatus.dotClass} ${retentionStatus.pulse ? 'animate-pulse' : ''}`}
                />
                {retentionStatus.label}
              </span>
            </div>

            <div className="flex items-baseline gap-3">
              {isLoading && !churn ? (
                <span className="font-display text-4xl font-bold text-white tabular-nums">--%</span>
              ) : (
                <AnimatedCounter
                  value={retentionPct}
                  format={(n) => `${n.toFixed(1)}%`}
                  className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight"
                />
              )}
            </div>

            <p className="text-xs text-neutral-400">
              Based on <span className="text-neutral-200 font-medium tabular-nums">{totalAssessed}</span> active &amp; historical profiles
            </p>
          </div>

          <div className="space-y-2 pt-1">
            <div
              className="h-2 w-full rounded-full bg-white/10 overflow-hidden flex gap-0.5"
              role="img"
              aria-label={`Risk cohort proportions: Low ${lowSharePct}%, Medium ${medSharePct}%, High ${highSharePct}%`}
            >
              {lowCount > 0 && (
                <div
                  style={{ width: `${(lowCount / Math.max(totalAssessed, 1)) * 100}%` }}
                  className="h-full bg-emerald-500 transition-all duration-500"
                />
              )}
              {medCount > 0 && (
                <div
                  style={{ width: `${(medCount / Math.max(totalAssessed, 1)) * 100}%` }}
                  className="h-full bg-amber-500 transition-all duration-500"
                />
              )}
              {highCount > 0 && (
                <div
                  style={{ width: `${(highCount / Math.max(totalAssessed, 1)) * 100}%` }}
                  className="h-full bg-red transition-all duration-500"
                />
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-medium tabular-nums text-neutral-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>Low</span>
                <strong className="text-white">{lowCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                <span>Med</span>
                <strong className="text-white">{medCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-red" />
                <span>High</span>
                <strong className="text-white">{highCount}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Module 2: High-Risk Anomaly Callout (Crimson Reserved) */}
        <div className="analytics-card lg:col-span-3 p-5 sm:p-6 rounded-xl border border-red/30 bg-red/[0.03] hover:border-red/50 transition-colors flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-red animate-pulse" />
              <span className="text-[11px] uppercase tracking-widest text-red-400 font-semibold">
                High-Risk Queue
              </span>
            </div>

            <div className="flex items-baseline gap-2">
              {isLoading && !churn ? (
                <span className="font-display text-4xl font-bold text-red tabular-nums">--</span>
              ) : (
                <AnimatedCounter
                  value={highCount}
                  className="font-display text-4xl sm:text-5xl font-bold text-red tracking-tight"
                />
              )}
              <span className="text-xs font-medium text-red-400">athletes</span>
            </div>

            <p className="text-xs text-neutral-400 tabular-nums">
              &gt; 70% probability &middot; {highSharePct}% of roster
            </p>
          </div>

          <button
            type="button"
            onClick={handleInspectHighRiskQueue}
            className="inline-flex items-center justify-between gap-2 w-full px-3 py-2 rounded-lg border border-red/30 bg-red/10 hover:bg-red/20 hover:border-red/50 text-xs font-semibold text-red-300 transition-colors cursor-pointer"
          >
            <span>Inspect Queue</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Module 3: Facility Telemetry + Compact Monochrome Hourly Histogram */}
        <div className="analytics-card lg:col-span-4 p-5 sm:p-6 rounded-xl border border-white/[0.08] bg-transparent hover:border-white/20 transition-colors flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-4 pb-3 border-b border-white/[0.08]">
            <div>
              <span className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold block">
                Avg Dwell
              </span>
              <div className="mt-1">
                {isLoading && !analytics ? (
                  <span className="font-display text-2xl font-bold text-white tabular-nums">--</span>
                ) : (
                  <AnimatedCounter
                    value={analytics?.average_dwell_minutes ?? 0}
                    format={(n) => `${Math.round(n)}m`}
                    className="font-display text-2xl font-bold text-white"
                  />
                )}
              </div>
              <span className="text-[11px] text-neutral-400 tabular-nums block mt-0.5">
                {analytics?.total_visits_this_month ?? 0} visits &middot; {periodLabel}
              </span>
            </div>

            <div>
              <span className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold block">
                Peak Hour
              </span>
              <div className="mt-1">
                <span className="font-display text-2xl font-bold text-white tabular-nums">
                  {analytics?.peak_hour ?? 'N/A'}
                </span>
              </div>
              <span className="text-[11px] text-neutral-400 tabular-nums block mt-0.5">
                {growthPrefix}
                {attendanceGrowthPct}% vs prior period
              </span>
            </div>
          </div>

          <AnalyticsHourlyMiniChart
            distribution={analytics?.hourly_distribution ?? []}
            loading={isLoading}
            periodLabel={periodLabel}
          />
        </div>
      </div>

      {/* Row 2: Asymmetric Data Band — 3-Color Risk Trend (67%) & Interactive Risk Donut (33%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="analytics-card lg:col-span-8 p-5 sm:p-6 rounded-xl border border-white/[0.08] bg-transparent flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                Retention &amp; Churn Risk Trend
              </h2>
              <p className="text-xs text-neutral-400 truncate mt-0.5">
                {periodLabel} &middot; Low, Medium &amp; High risk cohort progression
              </p>
            </div>

            <div className="flex items-center flex-wrap gap-3.5 shrink-0 font-body text-xs text-neutral-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                <span>Low Risk</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
                <span>Medium Risk</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-red" />
                <span>High Risk</span>
              </span>
            </div>
          </div>

          <PerformanceAreaChart
            points={riskTrendPoints}
            primaryLabel="Low Risk"
            secondaryLabel="Medium Risk"
            tertiaryLabel="High Risk"
            primaryColor="#10B981"
            secondaryColor="#F59E0B"
            tertiaryColor="#E50913"
            secondaryDashed={false}
            multiAreaFill
            hideLegend
            formatValue={(n) => `${Math.round(n)} members`}
            formatCompact={(n) => `${Math.round(n)}`}
            tooltipSummary={(pt) => ({
              label: 'Total Tracked',
              value: `${Math.round(pt.primary + (pt.secondary ?? 0) + (pt.tertiary ?? 0))} members`,
              tone: 'neutral',
            })}
            animateKey={`analytics-risk-trend-${dateFilter.mode}-${periodLabel}`}
            emptyMessage={`No retention risk trend data recorded in ${periodLabel}.`}
            loading={isLoading}
          />
        </div>

        <div className="analytics-card lg:col-span-4">
          <AllocationDonutCard
            title="XGBoost Risk Allocation"
            subtitle={`${totalAssessed} assessed profiles`}
            statusBadge={{
              label: retentionStatus.label,
              tone: retentionStatus.tone,
            }}
            centerValue={`${retentionPct.toFixed(1)}%`}
            centerLabel="Retention"
            segments={riskSegments}
            loading={isLoading}
            emptyMessage="No churn classifications available."
            bottomFooter={
              <div className="pt-3 border-t border-white/[0.08] text-[11px] text-neutral-400 flex items-center justify-between gap-2 tabular-nums">
                <span>
                  Model: <strong className="text-neutral-200">XGBoost v1.0</strong>
                </span>
                <span>
                  Eval: <strong className="text-neutral-200">LogLoss</strong>
                </span>
              </div>
            }
          />
        </div>
      </div>

      {/* At-Risk Member Roster Section */}
      <div ref={rosterRef} className="analytics-card space-y-4 scroll-mt-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold uppercase tracking-tight text-white">
              Member Churn Risk Roster
            </h2>
          </div>

          {/* Filters & Search */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Risk Tier Tabs */}
            <div className="flex rounded-xl border border-white/[0.08] bg-transparent p-1 text-xs font-semibold">
              {(['ALL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setRiskFilter(tier)}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    riskFilter === tier
                      ? 'bg-red text-white shadow-sm'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative">
              <input
                type="text"
                placeholder="Search athlete or code..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-56 px-3 py-2 pl-8 rounded-lg border border-white/12 bg-transparent text-white placeholder-neutral-500 text-xs focus:outline-none focus:border-red"
              />
              <svg
                className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-2.5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Table Container */}
        <div className="bg-transparent border-0 rounded-none">
          <CollapsibleTablePreview
            rowCount={isLoading ? 0 : filteredMembers.length}
            itemLabel="athletes"
            collapsedMaxHeight={360}
          >
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="!pl-4 !pr-2">Athlete</TableHead>
                  <TableHead className="!px-2">Plan</TableHead>
                  <TableHead className="!px-2">Recency</TableHead>
                  <TableHead className="!px-2">Velocity</TableHead>
                  <TableHead className="!px-2">Risk Prob.</TableHead>
                  <TableHead className="!px-2">Risk Tier</TableHead>
                  <TableHead className="!px-2">Key Signals</TableHead>
                  <TableHead className="!pl-2 !pr-4 text-right">Diagnosis</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="py-12 text-center text-neutral-400">
                      Evaluating XGBoost inference vectors...
                    </TableCell>
                  </TableRow>
                ) : filteredMembers.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="py-12 text-center text-neutral-400">
                      No members matched current filter criteria.
                    </TableCell>
                  </TableRow>
                ) : (
                  <AnimatePresence initial={false}>
                    {filteredMembers.map((m, idx) => {
                      const pct = Math.round(m.churn_probability * 100)
                      return (
                        <AnimatedTableRow
                          key={m.member_id}
                          index={idx}
                          onClick={() => setBehaviorMember(m)}
                          className="group cursor-pointer"
                        >
                          {/* Athlete */}
                          <TableCell className="!py-3.5 !pl-4 !pr-2 font-medium text-white">
                            <div className="flex flex-col items-start">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setBehaviorMember(m)
                                }}
                                className="text-left font-semibold text-white group-hover:text-red hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red rounded-xs transition-colors cursor-pointer"
                              >
                                {m.full_name}
                              </button>
                              <span className="text-[11px] text-neutral-400 tabular-nums">
                                {m.member_code}
                              </span>
                            </div>
                          </TableCell>

                          {/* Plan */}
                          <TableCell className="!py-3.5 !px-2 text-neutral-200 whitespace-nowrap">
                            {m.active_plan_name ? (
                              <span className="px-2 py-0.5 rounded bg-background border border-white/10 text-[11px] text-neutral-200">
                                {m.active_plan_name}
                              </span>
                            ) : (
                              <span className="text-neutral-500 text-xs">No Active Plan</span>
                            )}
                          </TableCell>

                          {/* Recency */}
                          <TableCell className="!py-3.5 !px-2 text-neutral-200 tabular-nums whitespace-nowrap">
                            {m.days_since_last_checkin === 0 ? (
                              <span className="text-emerald-400 font-medium">Today</span>
                            ) : (
                              <span>{m.days_since_last_checkin}d ago</span>
                            )}
                          </TableCell>

                          {/* Weekly Frequency */}
                          <TableCell className="!py-3.5 !px-2 text-neutral-200 tabular-nums whitespace-nowrap">
                            {m.visit_frequency_weekly}x/wk
                          </TableCell>

                          {/* Probability Bar */}
                          <TableCell className="!py-3.5 !px-2 tabular-nums">
                            <div className="w-20 space-y-1">
                              <div className="flex justify-between text-[11px]">
                                <span
                                  className={
                                    pct >= 70
                                      ? 'text-red-400 font-bold'
                                      : pct >= 40
                                        ? 'text-amber-400 font-bold'
                                        : 'text-emerald-400 font-semibold'
                                  }
                                >
                                  {pct}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
                                <div
                                  style={{ width: `${pct}%` }}
                                  className={`h-full rounded-full ${
                                    pct >= 70
                                      ? 'bg-red'
                                      : pct >= 40
                                        ? 'bg-amber-400'
                                        : 'bg-emerald-500'
                                  }`}
                                />
                              </div>
                            </div>
                          </TableCell>

                          {/* Tier Badge */}
                          <TableCell className="!py-3.5 !px-2 whitespace-nowrap">
                            <span
                              className={`text-[11px] font-bold uppercase tracking-wider bg-transparent border-0 ${
                                m.risk_tier === 'HIGH'
                                  ? 'text-red-300'
                                  : m.risk_tier === 'MEDIUM'
                                    ? 'text-amber-300'
                                    : 'text-emerald-300'
                              }`}
                            >
                              {m.risk_tier}
                            </span>
                          </TableCell>

                          {/* Risk Factors */}
                          <TableCell className="!py-3.5 !px-2 max-w-[200px]">
                            <div className="flex flex-col gap-1">
                              {m.top_risk_factors.slice(0, 2).map((factor, fIdx) => (
                                <div
                                  key={fIdx}
                                  className="inline-flex items-center gap-1.5 text-xs text-neutral-300"
                                  title={factor}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      m.risk_tier === 'HIGH'
                                        ? 'bg-red-400'
                                        : m.risk_tier === 'MEDIUM'
                                          ? 'bg-amber-400'
                                          : 'bg-emerald-400'
                                    }`}
                                  />
                                  <span className="truncate max-w-[180px]">{factor}</span>
                                </div>
                              ))}
                            </div>
                          </TableCell>

                          {/* Action */}
                          <TableCell className="!py-3.5 !pl-2 !pr-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleOpenDiagnosis(m.member_id, 'RETENTION')
                                }}
                                className="px-2 py-1 rounded-lg border border-red/35 bg-red/15 hover:bg-red hover:border-red text-white text-[11px] transition-all font-semibold flex items-center gap-1 cursor-pointer"
                                title="Open AI Retention Playbook & Offers"
                              >
                                <span>AI Strategy</span>
                                <span>&rarr;</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleOpenDiagnosis(m.member_id, 'DIAGNOSIS')
                                }}
                                className="px-2 py-1 rounded-lg border border-white/15 bg-background hover:bg-white/10 text-neutral-200 hover:text-white text-[11px] font-semibold transition-all cursor-pointer"
                                title="View ML risk signals and feature vector"
                              >
                                Signals
                              </button>
                            </div>
                          </TableCell>
                        </AnimatedTableRow>
                      )
                    })}
                  </AnimatePresence>
                )}
              </TableBody>
            </Table>
          </CollapsibleTablePreview>
        </div>
      </div>

      {/* Member Behavior Calendar & Churn Diagnostics Modal */}
      {behaviorMember && (
        <MemberBehaviorModal
          member={behaviorMember}
          onClose={() => setBehaviorMember(null)}
          onOpenAiStrategy={(memberId) => {
            setBehaviorMember(null)
            void handleOpenDiagnosis(memberId, 'RETENTION')
          }}
        />
      )}

      {/* Member Diagnosis & AI Retention Modal */}
      {selectedMember && (
        <AnalyticsMemberModal
          selectedMember={selectedMember}
          strategy={strategy}
          isGeneratingStrategy={isGeneratingStrategy}
          isDispatchingOffer={isDispatchingOffer}
          activeModalTab={activeModalTab}
          strategyError={strategyError}
          dispatchSuccess={dispatchSuccess}
          onClose={() => setSelectedMember(null)}
          onChangeTab={setActiveModalTab}
          onGenerateStrategy={() => void handleGenerateStrategy()}
          onDispatchOffer={() => void handleDispatchOffer()}
        />
      )}
    </div>
  )
}

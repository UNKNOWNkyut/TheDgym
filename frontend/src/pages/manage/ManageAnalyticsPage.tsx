import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { ArrowRight, ChevronDown, ChevronUp, Pause, Play, RefreshCw } from 'lucide-react'
import { api } from '@/services/api'
import { AnimatedCounter } from '@/components/ui/AnimatedCounter'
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
import { DashboardPeriodToolbar } from '@/components/manage/DashboardPeriodToolbar'
import {
  AllocationDonutCard,
  PerformanceAreaChart,
  type DonutSegment,
  type PerformancePoint,
} from '@/components/manage/DashboardPrimitives'
import { MemberBehaviorModal } from '@/components/manage/MemberBehaviorModal'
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
  const [showAllRoster, setShowAllRoster] = useState(false)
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
  const visibleMembers = showAllRoster ? filteredMembers : filteredMembers.slice(0, 5)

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
      color: 'var(--portal-cohort-low)',
    },
    {
      label: 'Medium Risk',
      displayValue: `${medCount}`,
      numericValue: medCount,
      pct: medSharePct,
      color: 'var(--portal-cohort-med)',
    },
    {
      label: 'High Risk',
      displayValue: `${highCount}`,
      numericValue: highCount,
      pct: highSharePct,
      color: '#E50913',
    },
  ]

  const getRiskStatusDisplay = (tier: AtRiskMemberItem['risk_tier']) => {
    if (tier === 'HIGH') return { label: 'HIGH RISK', className: 'text-red-400 font-semibold' }
    if (tier === 'MEDIUM') return { label: 'MEDIUM RISK', className: 'text-neutral-300 font-medium' }
    return { label: 'LOW RISK', className: 'text-neutral-200 font-medium' }
  }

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
    <div ref={containerRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6 space-y-4 font-body">
      <SEO
        title="Analytics & Churn"
        description="The DGym operational analytics and churn insights."
        noIndex
      />

      {/* Header & Inline Period / Live Telemetry Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase tracking-tight text-white">
            Analytics &amp; Churn
          </h1>
          <p className="text-[11px] uppercase tracking-widest text-neutral-400 mt-1">
            Overview &nbsp;/&nbsp; Risk Matrix
          </p>
        </div>

        <DashboardPeriodToolbar
          value={dateFilter}
          onChange={handleDateFilterChange}
          allowAll
          extraActions={
            <div className="flex flex-wrap items-center gap-2">
              <div
                className={`inline-flex items-center gap-2 px-1 py-1.5 text-xs font-medium bg-transparent ${liveBadge.pillClass}`}
                title="WebSocket + visibility-aware live synchronization status"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${liveBadge.dotClass}`} />
                <span className="font-semibold">{liveBadge.label}</span>
                <span className="text-neutral-500">&bull;</span>
                <span className="tabular-nums text-neutral-300">Updated {lastSyncedLabel}</span>
              </div>

              <button
                type="button"
                onClick={() => setIsLiveEnabled((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/[0.08] bg-transparent hover:bg-white/[0.05] text-xs font-semibold text-neutral-200 hover:text-white transition-colors cursor-pointer"
                title={isLiveEnabled ? 'Pause automatic live updates' : 'Resume automatic live updates'}
              >
                {isLiveEnabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isLiveEnabled ? 'Pause' : 'Resume'}</span>
              </button>

              <button
                type="button"
                onClick={() => void loadData(true)}
                disabled={isLoading || isRefreshing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/[0.08] bg-transparent hover:bg-white/[0.05] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                title="Update real-time dwell, peak density, and churn metrics now"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-emerald-400' : 'text-neutral-300'}`}
                />
                <span>{isRefreshing ? 'Refreshing...' : 'Refresh Now'}</span>
              </button>
            </div>
          }
        />
      </div>

      {/* Unified Pixel-Aligned Option C Swiss Bento Grid (Row 1 + Row 2) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)_minmax(0,1fr)] gap-4 items-stretch">
        {/* Card 1: Overall Retention Rate & Proportional Cohort Bar */}
        <div className="analytics-card p-5 rounded-xl border border-white/[0.08] bg-transparent hover:border-white/20 transition-colors flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <span className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold block">
              Overall Retention Rate &middot; {totalAssessed} Assessed Profiles &middot;{' '}
              <span className={retentionStatus.textClass}>{retentionStatus.label}</span>
            </span>

            {isLoading && !churn ? (
              <span className="font-display text-3xl xl:text-4xl font-bold text-white tabular-nums block">
                --%
              </span>
            ) : (
              <AnimatedCounter
                value={retentionPct}
                format={(n) => `${n.toFixed(1)}%`}
                className="font-display text-3xl xl:text-4xl font-bold text-white tracking-tight block"
              />
            )}
          </div>

          <div className="space-y-2">
            <div
              className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden flex gap-0.5"
              role="img"
              aria-label={`Risk cohort proportions: Low ${lowSharePct}%, Medium ${medSharePct}%, High ${highSharePct}%`}
            >
              {lowCount > 0 && (
                <div
                  style={{
                    width: `${(lowCount / Math.max(totalAssessed, 1)) * 100}%`,
                    backgroundColor: 'var(--portal-cohort-low)',
                  }}
                  className="h-full transition-all duration-500"
                />
              )}
              {medCount > 0 && (
                <div
                  style={{
                    width: `${(medCount / Math.max(totalAssessed, 1)) * 100}%`,
                    backgroundColor: 'var(--portal-cohort-med)',
                  }}
                  className="h-full transition-all duration-500"
                />
              )}
              {highCount > 0 && (
                <div
                  style={{ width: `${(highCount / Math.max(totalAssessed, 1)) * 100}%` }}
                  className="h-full bg-red transition-all duration-500"
                />
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs font-medium tabular-nums text-neutral-300">
              <span>{lowCount} Low</span>
              <span>{medCount} Med</span>
              <span>{highCount} High</span>
            </div>
          </div>
        </div>

        {/* Card 2: High Churn Risk Anomaly */}
        <div className="analytics-card p-5 rounded-xl border border-red/35 bg-red/[0.02] hover:border-red/55 transition-colors flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <span className="text-[11px] uppercase tracking-widest text-red-400 font-semibold block">
              High Churn Risk &middot; &gt;70% Probability &middot; {highSharePct}% of Roster
            </span>

            {isLoading && !churn ? (
              <span className="font-display text-3xl xl:text-4xl font-bold text-red tabular-nums block">
                --
              </span>
            ) : (
              <AnimatedCounter
                value={highCount}
                className="font-display text-3xl xl:text-4xl font-bold text-red tracking-tight block"
              />
            )}
          </div>

          <button
            type="button"
            onClick={handleInspectHighRiskQueue}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-white transition-colors cursor-pointer self-start"
          >
            <span>Inspect Queue</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Card 3: Avg Dwell & Peak Hour + Monochrome Hourly Histogram */}
        <div className="analytics-card p-5 rounded-xl border border-white/[0.08] bg-transparent hover:border-white/20 transition-colors flex flex-col justify-between gap-3">
          <div className="flex items-start gap-7">
            <div>
              {isLoading && !analytics ? (
                <span className="font-display text-xl xl:text-2xl font-bold text-white tabular-nums block">
                  -- min
                </span>
              ) : (
                <AnimatedCounter
                  value={analytics?.average_dwell_minutes ?? 0}
                  format={(n) => `${Math.round(n)} min`}
                  className="font-display text-xl xl:text-2xl font-bold text-white block"
                />
              )}
              <span className="text-[11px] text-neutral-400 block mt-0.5">Avg Dwell</span>
            </div>

            <div>
              <span className="font-display text-xl xl:text-2xl font-bold text-white tabular-nums block">
                {analytics?.peak_hour ?? 'N/A'}
              </span>
              <span className="text-[11px] text-neutral-400 block mt-0.5">Peak Hour</span>
            </div>
          </div>

          <AnalyticsHourlyMiniChart
            distribution={analytics?.hourly_distribution ?? []}
            peakHourLabel={analytics?.peak_hour}
            loading={isLoading}
            periodLabel={periodLabel}
          />
        </div>

        {/* Card 4 (Col Span 2 — flush with Card 2 right edge): Option A 3-Color Smooth Area Chart */}
        <div className="analytics-card lg:col-span-2 p-5 sm:p-6 rounded-xl border border-white/[0.08] bg-transparent flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                Retention &amp; Churn Risk Trend
              </h2>
              <p className="text-[11px] uppercase tracking-widest text-neutral-400 truncate mt-1">
                {periodLabel} &middot; Daily Cohort Index
              </p>
            </div>

            <div className="flex items-center flex-wrap gap-4 shrink-0 font-body text-xs text-neutral-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Low Risk</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <span>Medium Risk</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red" />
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

        {/* Card 5 (Col Span 1 — aligned with Card 3): Option C XGBoost Risk Allocation Donut */}
        <div className="analytics-card lg:col-span-1">
          <AllocationDonutCard
            title="XGBoost Risk Allocation"
            centerValue={`${retentionPct.toFixed(1)}%`}
            centerLabel="RETENTION"
            segments={riskSegments}
            loading={isLoading}
            emptyMessage="No churn classifications available."
            bottomFooter={
              <div className="pt-3 border-t border-white/[0.08] text-[11px] text-neutral-400 tabular-nums">
                XGBoost v1.0 &middot; LogLoss &middot; {totalAssessed} assessed
              </div>
            }
          />
        </div>
      </div>

      {/* Row 3: Full-Span Hairline Option C Roster Card */}
      <div
        ref={rosterRef}
        className="analytics-card rounded-xl border border-white/[0.08] bg-transparent overflow-hidden scroll-mt-6"
      >
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-body text-xs font-semibold uppercase tracking-widest text-white">
            Member Churn Risk Roster
          </h2>

          {/* Filters & Search */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Risk Tier Tabs */}
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-transparent p-0.5 text-[11px] font-semibold">
              {(['ALL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => {
                    setRiskFilter(tier)
                    setShowAllRoster(false)
                  }}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    riskFilter === tier
                      ? 'bg-red text-white'
                      : 'text-neutral-400 hover:text-white'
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
                placeholder="Search roster..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value)
                  setShowAllRoster(false)
                }}
                className="w-48 sm:w-56 px-3 py-1.5 pl-8 rounded-lg border border-white/[0.08] bg-transparent text-white placeholder-neutral-500 text-xs focus:outline-none focus:border-red"
              />
              <svg
                className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-2"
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

        {/* Table Body */}
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="!pl-5 !pr-2 text-[10px] uppercase tracking-wider text-neutral-400">
                Member Name
              </TableHead>
              <TableHead className="!px-2 text-[10px] uppercase tracking-wider text-neutral-400">
                ID
              </TableHead>
              <TableHead className="!px-2 text-[10px] uppercase tracking-wider text-neutral-400">
                Plan
              </TableHead>
              <TableHead className="!px-2 text-[10px] uppercase tracking-wider text-neutral-400">
                Last Visit
              </TableHead>
              <TableHead className="!px-2 text-[10px] uppercase tracking-wider text-neutral-400">
                Freq
              </TableHead>
              <TableHead className="!px-2 text-[10px] uppercase tracking-wider text-neutral-400">
                Churn Prob
              </TableHead>
              <TableHead className="!px-2 text-[10px] uppercase tracking-wider text-neutral-400">
                Risk Status
              </TableHead>
              <TableHead className="!pl-2 !pr-5 text-right text-[10px] uppercase tracking-wider text-neutral-400">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-12 text-center text-neutral-400">
                  Evaluating XGBoost inference vectors...
                </TableCell>
              </TableRow>
            ) : visibleMembers.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-12 text-center text-neutral-400">
                  No members matched current filter criteria.
                </TableCell>
              </TableRow>
            ) : (
              <AnimatePresence initial={false}>
                {visibleMembers.map((m, idx) => {
                  const pct = Math.round(m.churn_probability * 100)
                  const riskDisplay = getRiskStatusDisplay(m.risk_tier)
                  return (
                    <AnimatedTableRow
                      key={m.member_id}
                      index={idx}
                      onClick={() => setBehaviorMember(m)}
                      className="group cursor-pointer"
                    >
                      {/* Member Name */}
                      <TableCell className="!py-3.5 !pl-5 !pr-2 font-medium text-white whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setBehaviorMember(m)
                          }}
                          className="text-left font-medium text-white group-hover:text-red transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red rounded-xs"
                        >
                          {m.full_name}
                        </button>
                      </TableCell>

                      {/* ID */}
                      <TableCell className="!py-3.5 !px-2 text-neutral-300 tabular-nums whitespace-nowrap">
                        {m.member_code}
                      </TableCell>

                      {/* Plan */}
                      <TableCell className="!py-3.5 !px-2 text-neutral-300 whitespace-nowrap">
                        {m.active_plan_name ?? (
                          <span className="text-neutral-500">No Active Plan</span>
                        )}
                      </TableCell>

                      {/* Last Visit */}
                      <TableCell className="!py-3.5 !px-2 text-neutral-300 tabular-nums whitespace-nowrap">
                        {m.days_since_last_checkin === 0 ? 'Today' : `${m.days_since_last_checkin}d ago`}
                      </TableCell>

                      {/* Freq */}
                      <TableCell className="!py-3.5 !px-2 text-neutral-300 tabular-nums whitespace-nowrap">
                        {m.visit_frequency_weekly}x/wk
                      </TableCell>

                      {/* Churn Prob */}
                      <TableCell className="!py-3.5 !px-2 text-white font-semibold tabular-nums whitespace-nowrap">
                        {pct}%
                      </TableCell>

                      {/* Risk Status */}
                      <TableCell className="!py-3.5 !px-2 whitespace-nowrap">
                        <span className={`text-[11px] uppercase tracking-wider ${riskDisplay.className}`}>
                          {riskDisplay.label}
                        </span>
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="!py-3.5 !pl-2 !pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-3.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleOpenDiagnosis(m.member_id, 'DIAGNOSIS')
                            }}
                            className="text-xs font-medium text-neutral-300 hover:text-white transition-colors cursor-pointer"
                            title="View ML risk signals and feature vector"
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleOpenDiagnosis(m.member_id, 'RETENTION')
                            }}
                            className="text-xs font-semibold text-red-400 hover:text-red-300 transition-colors cursor-pointer"
                            title="Open AI Retention Playbook & SMS"
                          >
                            SMS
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

        {/* Centered Footer: Record Count + Show More Toggle */}
        {!isLoading && filteredMembers.length > 0 && (
          <div className="px-5 py-3 border-t border-white/[0.08] flex items-center justify-center gap-3 text-xs text-neutral-400 tabular-nums">
            <span>
              Showing {visibleMembers.length} of {filteredMembers.length} records
            </span>
            {filteredMembers.length > 5 && (
              <>
                <span aria-hidden="true">&middot;</span>
                <button
                  type="button"
                  onClick={() => setShowAllRoster((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-medium text-neutral-200 hover:text-white transition-colors cursor-pointer"
                >
                  <span>{showAllRoster ? 'Show Less' : 'Show More'}</span>
                  {showAllRoster ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </>
            )}
          </div>
        )}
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

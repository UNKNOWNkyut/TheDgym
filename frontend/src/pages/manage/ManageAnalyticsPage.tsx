import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { Pause, Play, RefreshCw } from 'lucide-react'
import { api } from '@/services/api'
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
import { AnalyticsMemberModal } from '@/components/manage/AnalyticsMemberModal'
import { MemberBehaviorModal } from '@/components/manage/MemberBehaviorModal'
import { DateRangeFilterBar } from '@/components/manage/DateRangeFilterBar'
import {
  getCurrentMonthFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import { useAnalyticsLiveSync } from '@/hooks/useAnalyticsLiveSync'
import { prefersReducedMotion } from '@/utils/motion'

gsap.registerPlugin(ScrollTrigger)
import type {
  AnalyticsOverview,
  ChurnOverview,
  AtRiskMemberItem,
  MemberChurnDetail,
  RetentionStrategy,
} from '@/types/auth'

export function ManageAnalyticsPage() {
  const containerRef = useRef<HTMLDivElement>(null)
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

  // Max count for hourly chart scaling
  const maxHourlyCount = Math.max(
    ...(analytics?.hourly_distribution.map((h) => h.count) || [1]),
    1,
  )

  const retentionPct = churn?.overall_retention_rate_pct ?? 0
  const isHealthy = retentionPct >= 75
  const isWarning = retentionPct >= 50 && retentionPct < 75
  const retentionStatusLabel = isHealthy
    ? 'Healthy'
    : isWarning
      ? 'Moderate'
      : 'Attention Needed'
  const retentionStatusColor = isHealthy
    ? 'text-emerald-400'
    : isWarning
      ? 'text-amber-400'
      : 'text-red-400'
  const retentionDotColor = isHealthy
    ? 'bg-emerald-400'
    : isWarning
      ? 'bg-amber-400'
      : 'bg-red-400'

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
            Retention &amp; Analytics
          </h1>
          <p className="text-sm text-neutral-300 max-w-2xl mt-1">
            Real-time facility attendance velocity, peak dwell monitoring, and predictive XGBoost member churn classification.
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

      {/* Top Executive KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Retention Health Rate */}
        <div className="analytics-card p-5 rounded-xl border border-white/[0.08] bg-transparent hover:border-white/20 transition-all">
          <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">
            Overall Retention Rate
          </span>
          <div className="flex items-baseline gap-2.5 mt-2">
            <span className="font-display text-3xl font-bold text-white tabular-nums">
              {churn?.overall_retention_rate_pct ?? '--'}%
            </span>
            <span className={`text-xs font-semibold flex items-center gap-1.5 ${retentionStatusColor}`}>
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${retentionDotColor} ${!isHealthy ? 'animate-pulse' : ''}`}
              />
              {retentionStatusLabel}
            </span>
          </div>
          <span className="text-xs text-neutral-400 block mt-2">
            Based on {churn?.total_members_assessed ?? 0} active &amp; historical profiles
          </span>
        </div>

        {/* KPI 2: At-Risk Attention Alert */}
        <div className="analytics-card p-5 rounded-xl border border-red/25 bg-transparent hover:border-red/45 transition-all">
          <span className="text-xs uppercase tracking-wider text-red-400 font-semibold">
            High Churn Risk
          </span>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="font-display text-3xl font-bold text-red-400 tabular-nums">
              {churn?.high_risk_count ?? '--'}
            </span>
            <span className="text-xs font-medium text-red-300">Athletes</span>
          </div>
          <span className="text-xs text-neutral-400 block mt-2">
            Predicted probability &gt; 70% of dropping out
          </span>
        </div>

        {/* KPI 3: Average Dwell Duration */}
        <div className="analytics-card p-5 rounded-xl border border-white/[0.08] bg-transparent hover:border-white/20 transition-all">
          <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">
            Avg Session Dwell Time
          </span>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="font-display text-3xl font-bold text-white tabular-nums">
              {analytics?.average_dwell_minutes ?? '--'}
            </span>
            <span className="text-xs font-medium text-neutral-300">Minutes</span>
          </div>
          <span className="text-xs text-neutral-400 block mt-2">
            {analytics?.period_label ?? dateFilter.label} physical check-in to checkout
          </span>
        </div>

        {/* KPI 4: Peak Hours */}
        <div className="analytics-card p-5 rounded-xl border border-white/[0.08] bg-transparent hover:border-white/20 transition-all">
          <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">
            Peak Facility Density
          </span>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="font-display text-2xl font-bold text-amber-400 tabular-nums">
              {analytics?.peak_hour ?? 'N/A'}
            </span>
          </div>
          <span className="text-xs text-neutral-400 block mt-2 tabular-nums">
            Period visits: {analytics?.total_visits_this_month ?? 0} (
            {analytics?.attendance_growth_pct ?? 0}% vs prior)
          </span>
        </div>
      </div>

      {/* Visual Graphs: Peak Density & Risk Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Hourly Check-In Density Bar Chart */}
        <div className="analytics-card lg:col-span-2 p-6 rounded-xl border border-white/[0.08] bg-transparent flex flex-col justify-between">
          <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
            <div>
              <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">
                Facility Traffic Pattern ({analytics?.period_label ?? dateFilter.label})
              </span>
              <h3 className="text-base font-bold text-white mt-0.5">
                Hourly Check-in Distribution (6 AM – 9 PM)
              </h3>
            </div>
            <span className="text-xs text-neutral-400">
              Peak: <strong className="text-white">{analytics?.peak_hour ?? 'N/A'}</strong>
            </span>
          </div>

          {/* Bar Chart Container */}
          <div className="h-48 w-full pt-4 flex flex-col justify-end">
            <div className="h-36 w-full flex items-end gap-1.5 sm:gap-2">
              {analytics?.hourly_distribution.map((item) => {
                const heightPct =
                  item.count > 0 ? Math.max(12, Math.round((item.count / maxHourlyCount) * 100)) : 4
                const isPeak = item.count === maxHourlyCount && item.count > 0
                return (
                  <div
                    key={item.hour}
                    className="flex-1 h-full flex flex-col justify-end items-center group relative cursor-pointer"
                  >
                    {/* Tooltip */}
                    <div className="opacity-0 group-hover:opacity-100 transition-all duration-150 absolute -top-8 bg-background border border-white/20 text-white text-xs px-2 py-0.5 rounded shadow-lg pointer-events-none z-20 whitespace-nowrap">
                      <span className="text-neutral-300">{item.hour_label}:</span>{' '}
                      <strong className="text-red-400 tabular-nums">{item.count}</strong>{' '}
                      check-in{item.count !== 1 ? 's' : ''}
                    </div>

                    {/* Bar */}
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t transition-all duration-300 ${
                        isPeak
                          ? 'bg-red shadow-[0_0_14px_rgba(229,9,19,0.65)]'
                          : item.count > 0
                            ? 'bg-white/30 group-hover:bg-red/80'
                            : 'bg-white/10 group-hover:bg-white/20'
                      }`}
                    />
                  </div>
                )
              })}
            </div>

            {/* X-Axis Labels */}
            <div className="w-full flex items-center gap-1.5 sm:gap-2 mt-2 pt-2 border-t border-white/10">
              {analytics?.hourly_distribution.map((item) => (
                <div key={item.hour} className="flex-1 text-center">
                  <span className="text-[11px] text-neutral-400 block truncate">
                    {item.hour % 2 === 0 ? item.hour_label.replace(' ', '') : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Churn Risk Ratio Breakdown Card */}
        <div className="analytics-card p-6 rounded-xl border border-white/[0.08] bg-transparent flex flex-col justify-between">
          <div>
            <span className="text-xs uppercase tracking-wider text-neutral-400 font-semibold">
              XGBoost Classification
            </span>
            <h3 className="text-base font-bold text-white mt-0.5">
              Member Risk Distribution
            </h3>
            <p className="text-xs text-neutral-400 mt-1">
              Active members segmented by churn vulnerability index.
            </p>
          </div>

          <div className="space-y-4 my-6">
            {/* Low Risk */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-emerald-400 font-semibold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  Low Risk (&le; 40%)
                </span>
                <span className="text-white font-bold tabular-nums">
                  {churn?.low_risk_count ?? 0}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{
                    width: `${
                      churn?.total_members_assessed
                        ? (churn.low_risk_count / churn.total_members_assessed) * 100
                        : 0
                    }%`,
                  }}
                  className="h-full bg-emerald-500 rounded-full"
                />
              </div>
            </div>

            {/* Medium Risk */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-amber-400 font-semibold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  Medium Risk (40%–70%)
                </span>
                <span className="text-white font-bold tabular-nums">
                  {churn?.medium_risk_count ?? 0}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{
                    width: `${
                      churn?.total_members_assessed
                        ? (churn.medium_risk_count / churn.total_members_assessed) * 100
                        : 0
                    }%`,
                  }}
                  className="h-full bg-amber-500 rounded-full"
                />
              </div>
            </div>

            {/* High Risk */}
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-red-400 font-semibold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-red-400" />
                  High Risk (&gt; 70%)
                </span>
                <span className="text-white font-bold tabular-nums">
                  {churn?.high_risk_count ?? 0}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{
                    width: `${
                      churn?.total_members_assessed
                        ? (churn.high_risk_count / churn.total_members_assessed) * 100
                        : 0
                    }%`,
                  }}
                  className="h-full bg-red rounded-full"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-white/10 text-xs text-neutral-400 flex justify-between">
            <span>
              Model: <strong className="text-neutral-200">XGBoost v1.0</strong>
            </span>
            <span>
              Eval: <strong className="text-neutral-200">LogLoss</strong>
            </span>
          </div>
        </div>
      </div>

      {/* At-Risk Member Roster Section */}
      <div className="analytics-card space-y-4">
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
                className="w-56 px-3 py-2 pl-8 rounded-lg border border-white/14 bg-surface text-white placeholder-neutral-500 text-xs focus:outline-none focus:border-red"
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

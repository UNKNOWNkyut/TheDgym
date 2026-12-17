import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import {
  ArrowUpRight,
  Calendar,
  Check,
  Clock,
  Dumbbell,
  Flame,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { ClientProgressModal } from '@/components/dashboard/ClientProgressModal';
import { TrainerInsightsColumn } from '@/components/dashboard/TrainerInsightsColumn';
import { TrainerSessionNoteModal } from '@/components/dashboard/TrainerSessionNoteModal';
import { DashboardPeriodToolbar } from '@/components/manage/DashboardPeriodToolbar';
import {
  AllocationDonutCard,
  MiniAreaSparkline,
  PerformanceAreaChart,
  type DonutSegment,
} from '@/components/manage/DashboardPrimitives';
import {
  getCurrentMonthFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils';
import { AnimatedCounter } from '@/components/ui/AnimatedCounter';
import { prefersReducedMotion } from '@/utils/motion';
import { useAuth } from '@/context/AuthContext';
import { CLASS_TYPE_LABELS } from '@/constants/coaches';
import { api } from '@/services/api';
import { extractErrorMessage, formatScheduleDateTime as formatDateTimeLabel } from '@/utils/formatters';
import type {
  AtRiskMemberItem,
  ClassSession,
  MemberStats,
  PTPaymentStatus,
  PTSession,
  PTSessionStatus,
  TrainerIncomeSummary,
} from '@/types/auth';

gsap.registerPlugin(ScrollTrigger);

const ACTIVE_PT_STATUSES = new Set<PTSessionStatus>(['confirmed', 'scheduled']);

const PT_STATUS_STYLE: Record<PTSessionStatus, { label: string; className: string }> = {
  pending: {
    label: 'Pending',
    className: 'text-amber-300',
  },
  confirmed: {
    label: 'Confirmed',
    className: 'text-emerald-300',
  },
  scheduled: {
    label: 'Scheduled',
    className: 'text-emerald-300',
  },
  completed: {
    label: 'Completed',
    className: 'text-emerald-300',
  },
  no_show: {
    label: 'No-Show',
    className: 'text-red-300',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'text-neutral-400',
  },
  rejected: {
    label: 'Declined',
    className: 'text-red-300',
  },
};

const PT_PAYMENT_STYLE: Record<PTPaymentStatus, { label: string; className: string }> = {
  paid: {
    label: 'Paid',
    className: 'text-emerald-300',
  },
  pending: {
    label: 'Payment Pending',
    className: 'text-sky-300',
  },
  failed: {
    label: 'Payment Failed',
    className: 'text-red-300',
  },
  unpaid: {
    label: 'Unpaid',
    className: 'text-amber-300',
  },
};

function formatPhpCurrency(amount: string | number | null | undefined): string {
  const numeric = Number(amount ?? 0);
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(numeric) ? numeric : 0);
}

function formatCompactPhp(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) return `₱${(amount / 1_000_000).toFixed(1)}M`;
  if (Math.abs(amount) >= 1_000) return `₱${(amount / 1_000).toFixed(1)}k`;
  return `₱${Math.round(amount)}`;
}

const PACKAGE_DONUT_COLORS = ['#E50913', '#10B981', '#F59E0B', '#60A5FA'] as const;

function sortTrainerAgendaSessions(sessions: PTSession[]): PTSession[] {
  return sessions
    .filter((s) => s.status !== 'pending' && s.status !== 'rejected' && s.status !== 'cancelled')
    .sort((a, b) => {
      const aActive = ACTIVE_PT_STATUSES.has(a.status);
      const bActive = ACTIVE_PT_STATUSES.has(b.status);
      if (aActive !== bActive) return aActive ? -1 : 1;

      const tA = Date.parse(a.scheduled_at);
      const tB = Date.parse(b.scheduled_at);
      if (!Number.isFinite(tA) || !Number.isFinite(tB)) return 0;
      return aActive ? tA - tB : tB - tA;
    });
}

function sortPendingRequests(sessions: PTSession[]): PTSession[] {
  return sessions
    .filter((s) => s.status === 'pending')
    .sort((a, b) => {
      const tA = Date.parse(a.scheduled_at);
      const tB = Date.parse(b.scheduled_at);
      if (!Number.isFinite(tA) || !Number.isFinite(tB)) return 0;
      return tA - tB;
    });
}

function sortCoachClasses(classes: ClassSession[], trainerId?: number): ClassSession[] {
  return classes
    .filter(
      (c) =>
        (trainerId === undefined || c.coach_id === trainerId) &&
        (c.status === 'scheduled' || c.status === 'ongoing'),
    )
    .sort((a, b) => {
      const tA = Date.parse(a.scheduled_at);
      const tB = Date.parse(b.scheduled_at);
      if (!Number.isFinite(tA) || !Number.isFinite(tB)) return 0;
      return tA - tB;
    });
}

function formatCompletedPtHours(sessions: PTSession[]): string {
  const completedMinutes = sessions
    .filter((s) => s.status === 'completed')
    .reduce((sum, s) => sum + Math.max(0, s.duration_minutes || 0), 0);
  const hours = completedMinutes / 60;
  if (Number.isInteger(hours)) return `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
  return `${hours.toFixed(1)} hrs`;
}

const NEUTRAL_ACTION_BTN =
  'px-2.5 py-1.5 rounded-lg text-xs border bg-zinc-900 border-zinc-800 text-zinc-300 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export function TrainerDashboard() {
  const { user } = useAuth();

  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getCurrentMonthFilter());
  const [scheduleTab, setScheduleTab] = useState<'agenda' | 'requests'>('agenda');
  const [insightsTab, setInsightsTab] = useState<'flags' | 'history'>('flags');
  const [ptDonutTab, setPtDonutTab] = useState<'packages' | 'recent'>('packages');
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>(() =>
    new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }),
  );

  const [ptSessions, setPtSessions] = useState<PTSession[]>([]);
  const [classes, setClasses] = useState<ClassSession[]>([]);
  const [atRiskMembers, setAtRiskMembers] = useState<AtRiskMemberItem[]>([]);
  const [memberStats, setMemberStats] = useState<MemberStats | null>(null);
  const [trainerIncome, setTrainerIncome] = useState<TrainerIncomeSummary | null>(null);

  const [hasLoaded, setHasLoaded] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [incomeLoading, setIncomeLoading] = useState(false);
  const [ptError, setPtError] = useState<string | null>(null);
  const [classesError, setClassesError] = useState<string | null>(null);
  const [churnError, setChurnError] = useState<string | null>(null);
  const [incomeError, setIncomeError] = useState<string | null>(null);
  const incomeReqIdRef = useRef(0);
  const initialDateFilterRef = useRef(dateFilter);

  const [updatingSessionId, setUpdatingSessionId] = useState<number | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Coach Session Note Logger Modal state (persists to PTSession.coach_notes via PATCH)
  const [loggerTargetSessionId, setLoggerTargetSessionId] = useState<string | null>(null);
  const [progressModalTarget, setProgressModalTarget] = useState<{
    memberId: number;
    memberName?: string;
  } | null>(null);

  const fetchDashboardFeeds = useCallback(
    async (activeFilter: DateFilterValue) => {
      if (!user) return;
      const incomeParams = {
        ...toDateQueryParams(activeFilter),
        all_time: activeFilter.mode === 'all',
      };
      const [ptRes, classesRes, churnRes, statsRes, incomeRes] = await Promise.allSettled([
        api.getPTSessions({ trainer_id: user.id, limit: 100 }),
        api.getClassSessions({ limit: 50 }),
        api.getChurnMembers({ limit: 30 }),
        api.getMemberStats(),
        api.getTrainerIncome(incomeParams),
      ]);

      if (ptRes.status === 'fulfilled') {
        setPtSessions(ptRes.value);
        setPtError(null);
      } else {
        setPtError(extractErrorMessage(ptRes.reason, 'Unable to load PT sessions.'));
      }

      if (classesRes.status === 'fulfilled') {
        setClasses(sortCoachClasses(classesRes.value, user.id));
        setClassesError(null);
      } else {
        setClassesError(extractErrorMessage(classesRes.reason, 'Unable to load scheduled classes.'));
      }

      if (churnRes.status === 'fulfilled') {
        setAtRiskMembers(
          churnRes.value.filter((item) => item.risk_tier === 'HIGH' || item.risk_tier === 'MEDIUM'),
        );
        setChurnError(null);
      } else {
        setChurnError(extractErrorMessage(churnRes.reason, 'Retention alerts unavailable.'));
      }

      if (statsRes.status === 'fulfilled') {
        setMemberStats(statsRes.value);
      }

      if (incomeRes.status === 'fulfilled') {
        setTrainerIncome(incomeRes.value);
        setIncomeError(null);
      } else {
        setIncomeError(extractErrorMessage(incomeRes.reason, 'Unable to load PT earnings.'));
      }

      setLastUpdatedLabel(
        new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }),
      );
      setHasLoaded(true);
    },
    [user],
  );

  useEffect(() => {
    let active = true;

    async function init() {
      if (!user) return;
      const baseFilter = initialDateFilterRef.current;
      const incomeParams = {
        ...toDateQueryParams(baseFilter),
        all_time: baseFilter.mode === 'all',
      };
      const [ptRes, classesRes, churnRes, statsRes, incomeRes] = await Promise.allSettled([
        api.getPTSessions({ trainer_id: user.id, limit: 100 }),
        api.getClassSessions({ limit: 50 }),
        api.getChurnMembers({ limit: 30 }),
        api.getMemberStats(),
        api.getTrainerIncome(incomeParams),
      ]);

      if (!active) return;

      if (ptRes.status === 'fulfilled') {
        setPtSessions(ptRes.value);
        setPtError(null);
      } else {
        setPtError(extractErrorMessage(ptRes.reason, 'Unable to load PT sessions.'));
      }

      if (classesRes.status === 'fulfilled') {
        setClasses(sortCoachClasses(classesRes.value, user.id));
        setClassesError(null);
      } else {
        setClassesError(
          extractErrorMessage(classesRes.reason, 'Unable to load scheduled classes.'),
        );
      }

      if (churnRes.status === 'fulfilled') {
        setAtRiskMembers(
          churnRes.value.filter(
            (item) => item.risk_tier === 'HIGH' || item.risk_tier === 'MEDIUM',
          ),
        );
        setChurnError(null);
      } else {
        setChurnError(extractErrorMessage(churnRes.reason, 'Retention alerts unavailable.'));
      }

      if (statsRes.status === 'fulfilled') {
        setMemberStats(statsRes.value);
      }

      if (incomeRes.status === 'fulfilled') {
        setTrainerIncome(incomeRes.value);
        setIncomeError(null);
      } else {
        setIncomeError(extractErrorMessage(incomeRes.reason, 'Unable to load PT earnings.'));
      }

      setLastUpdatedLabel(
        new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }),
      );
      setHasLoaded(true);
    }

    void init();

    return () => {
      active = false;
    };
  }, [user]);

  const handleDateFilterChange = async (next: DateFilterValue) => {
    setDateFilter(next);
    if (
      next.mode === 'custom' &&
      (!next.startDate || !next.endDate || next.startDate > next.endDate)
    ) {
      return;
    }
    if (!user) return;
    const reqId = ++incomeReqIdRef.current;
    setIncomeLoading(true);
    try {
      const res = await api.getTrainerIncome({
        ...toDateQueryParams(next),
        all_time: next.mode === 'all',
      });
      if (reqId !== incomeReqIdRef.current) return;
      setTrainerIncome(res);
      setIncomeError(null);
      setLastUpdatedLabel(
        new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }),
      );
    } catch (err) {
      if (reqId !== incomeReqIdRef.current) return;
      setIncomeError(extractErrorMessage(err, 'Unable to load PT earnings.'));
    } finally {
      if (reqId === incomeReqIdRef.current) {
        setIncomeLoading(false);
      }
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setActionFeedback(null);
    await fetchDashboardFeeds(dateFilter);
    setIsRefreshing(false);
  };

  const agendaSessions = useMemo(() => sortTrainerAgendaSessions(ptSessions), [ptSessions]);
  const pendingRequests = useMemo(() => sortPendingRequests(ptSessions), [ptSessions]);
  const loggableSessions = useMemo(
    () => ptSessions.filter((s) => s.status !== 'rejected' && s.status !== 'cancelled'),
    [ptSessions],
  );
  const completedSessions = useMemo(
    () =>
      ptSessions
        .filter((s) => s.status === 'completed')
        .sort((a, b) => Date.parse(b.scheduled_at) - Date.parse(a.scheduled_at)),
    [ptSessions],
  );

  const upNextSession = useMemo(
    () => agendaSessions.find((s) => ACTIVE_PT_STATUSES.has(s.status)) ?? null,
    [agendaSessions],
  );

  const openLoggerForSession = (session?: PTSession | null) => {
    const fallbackTarget = session ?? upNextSession ?? loggableSessions[0] ?? null;
    setLoggerTargetSessionId(fallbackTarget ? String(fallbackTarget.id) : '');
  };

  const handleSavedSessionNotes = (updated: PTSession) => {
    setPtSessions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setActionFeedback({
      type: 'success',
      message: `Saved session notes for ${updated.member_name || 'athlete'}.`,
    });
    setLoggerTargetSessionId(null);
  };

  const updateSessionStatus = async (session: PTSession, newStatus: 'completed' | 'no_show') => {
    setUpdatingSessionId(session.id);
    setActionFeedback(null);
    try {
      const updated = await api.updatePTSession(session.id, { status: newStatus });
      setPtSessions((prev) => prev.map((item) => (item.id === session.id ? updated : item)));
      setActionFeedback({
        type: 'success',
        message: `Updated ${session.member_name || 'athlete'} session to ${PT_STATUS_STYLE[newStatus].label}.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to update PT session status.'),
      });
    } finally {
      setUpdatingSessionId(null);
    }
  };

  const handleRequestAction = async (
    request: PTSession,
    decision: 'approve' | 'reject',
  ) => {
    setUpdatingSessionId(request.id);
    setActionFeedback(null);
    try {
      const updated =
        decision === 'approve'
          ? await api.approvePTSession(request.id)
          : await api.rejectPTSession(request.id, 'Trainer unavailable at requested time.');
      setPtSessions((prev) => prev.map((item) => (item.id === request.id ? updated : item)));
      setActionFeedback({
        type: 'success',
        message:
          decision === 'approve'
            ? `Confirmed coaching request from ${request.member_name || 'athlete'}.`
            : `Declined coaching request from ${request.member_name || 'athlete'}.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to process booking request.'),
      });
    } finally {
      setUpdatingSessionId(null);
    }
  };

  const activePtCount = agendaSessions.filter((s) => ACTIVE_PT_STATUSES.has(s.status)).length;
  const completedHoursLabel = formatCompletedPtHours(ptSessions);
  const totalClassAthletes = classes.reduce((sum, c) => sum + c.enrolled_count, 0);
  const highRiskCount = atRiskMembers.filter((m) => m.risk_tier === 'HIGH').length;
  const isLoading = !hasLoaded || isRefreshing;

  const periodIncomeNum = Number(trainerIncome?.total_income ?? 0);
  const allTimeIncomeNum = Number(trainerIncome?.all_time_income ?? 0);
  const paidBookingsCount = trainerIncome?.paid_bookings_count ?? 0;
  const pendingUnpaidCount = trainerIncome?.pending_unpaid_count ?? 0;
  const periodLabel = trainerIncome?.period_label || dateFilter.label;

  const incomeSparkValues = useMemo(
    () => (trainerIncome?.trend ?? []).map((p) => Number(p.income || 0)),
    [trainerIncome],
  );
  const incomeSparkLabels = useMemo(
    () => (trainerIncome?.trend ?? []).map((p) => p.label),
    [trainerIncome],
  );
  const incomePerformancePoints = useMemo(
    () =>
      (trainerIncome?.trend ?? []).map((p) => ({
        label: p.label,
        primary: Number(p.income || 0),
      })),
    [trainerIncome],
  );

  const packageDonutSegments: DonutSegment[] = useMemo(() => {
    const items = trainerIncome?.package_breakdown ?? [];
    const total = items.reduce((s, item) => s + Number(item.revenue || 0), 0);
    return items.map((pkg, idx) => {
      const rev = Number(pkg.revenue || 0);
      return {
        label: pkg.package_name.replace(/^12 Sessions\s*—\s*/i, ''),
        displayValue: formatPhpCurrency(rev),
        numericValue: rev,
        pct: total > 0 ? Math.round((rev / total) * 100) : 0,
        color: PACKAGE_DONUT_COLORS[idx % PACKAGE_DONUT_COLORS.length],
      };
    });
  }, [trainerIncome]);

  const pipelineBars = [
    { label: 'Act', count: activePtCount, active: true },
    { label: 'Req', count: pendingRequests.length, active: false },
    { label: 'Unp', count: pendingUnpaidCount, active: false },
    { label: 'Done', count: completedSessions.length, active: false },
  ];
  const maxPipelineBar = Math.max(1, ...pipelineBars.map((b) => b.count));
  const pipelineRatioPct =
    agendaSessions.length > 0
      ? Math.round((activePtCount / agendaSessions.length) * 100)
      : 0;

  const totalSessionsMix = completedSessions.length + Math.max(1, classes.length);
  const ptVolumeSharePct = Math.round((completedSessions.length / totalSessionsMix) * 100);

  const riskSparkValues = atRiskMembers
    .slice(0, 12)
    .map((m) => Math.round(m.churn_probability * 100));

  const coachDisplayName = user?.full_name || 'Coach';
  const containerRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!hasLoaded || !containerRef.current || prefersReducedMotion()) return;
      const blocks = containerRef.current.querySelectorAll('.trainer-reveal');
      if (blocks.length) {
        gsap.fromTo(
          blocks,
          { opacity: 0, y: 16 },
          {
            opacity: 1,
            y: 0,
            duration: 0.48,
            stagger: 0.045,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          },
        );
      }
      const bars = containerRef.current.querySelectorAll('.trainer-pipeline-bar');
      if (bars.length) {
        gsap.fromTo(
          bars,
          { scaleY: 0, transformOrigin: '50% 100%' },
          {
            scaleY: 1,
            duration: 0.46,
            stagger: 0.034,
            ease: 'power3.out',
            clearProps: 'transform',
          },
        );
      }
    },
    { scope: containerRef, dependencies: [hasLoaded] },
  );

  return (
    <div ref={containerRef} className="min-h-screen bg-background text-white px-4 sm:px-6 lg:px-7 py-5 md:py-6 font-body">
      <div className="w-full max-w-[1680px] mx-auto space-y-6">
        {/* Top Action Header (Capitalio Hierarchy) */}
        <div className="trainer-reveal flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Trainer Overview
            </h1>
            <p className="text-xs text-neutral-400 mt-1">
              <span className="text-neutral-200 font-medium">{coachDisplayName}</span>
              {' • '}Last updated{' '}
              <span className="text-neutral-200 font-medium">Today, {lastUpdatedLabel}</span>
              {' • '}All values in <span className="text-neutral-200 font-medium">PHP</span>
              {' • '}Scope: <span className="text-neutral-200 font-medium">{periodLabel}</span>
            </p>
          </div>

          <DashboardPeriodToolbar
            value={dateFilter}
            onChange={(next) => void handleDateFilterChange(next)}
            allowAll
            extraActions={
              <>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={handleRefresh}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/[0.08] bg-transparent hover:bg-white/[0.06] text-neutral-300 hover:text-white text-xs transition-colors cursor-pointer disabled:opacity-50"
                  title="Refresh Coaching Feeds"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLoggerForSession(upNextSession)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red hover:bg-red-hover text-white text-xs font-semibold transition-all shadow-[0_0_20px_rgba(229,9,19,0.22)] cursor-pointer"
                >
                  <Dumbbell className="w-3.5 h-3.5" />
                  <span>Session Notes Logger</span>
                </button>
              </>
            }
          />
        </div>

        {/* Action Feedback Banner */}
        {actionFeedback && (
          <div
            role={actionFeedback.type === 'error' ? 'alert' : 'status'}
            className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              actionFeedback.type === 'error'
                ? 'border-red/30 bg-red/10 text-red-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            <span>{actionFeedback.message}</span>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="text-current/70 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. TOP 4 CAPITALIO-STYLE KPI CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Card 1: PT Income / Earnings */}
          <div className="trainer-reveal rounded-2xl border border-white/[0.08] bg-transparent hover:border-white/20 p-5 flex flex-col justify-between min-w-0 gap-4 transition-colors">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-xs font-medium text-neutral-400">
                  PT Income / Earnings
                </span>
                <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300">
                  <Wallet className="w-4 h-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <p className="font-body text-2xl font-bold tracking-tight text-white tabular-nums truncate">
                  {incomeError && !trainerIncome ? (
                    'Unavailable'
                  ) : (isLoading || incomeLoading) && !trainerIncome ? (
                    '...'
                  ) : (
                    <AnimatedCounter
                      value={periodIncomeNum}
                      format={(n) => formatPhpCurrency(n)}
                    />
                  )}
                </p>
                <span className="font-body text-xs font-medium text-emerald-400 tabular-nums">
                  {paidBookingsCount} paid
                </span>
              </div>
              <p className="text-[11px] text-neutral-400 tabular-nums truncate">
                All-time {formatPhpCurrency(allTimeIncomeNum)}
              </p>
            </div>
            <MiniAreaSparkline
              values={incomeSparkValues}
              labels={incomeSparkLabels}
              color="#10B981"
              ariaLabel="PT income trend sparkline"
            />
          </div>

          {/* Card 2: Active PT Pipeline */}
          <div className="trainer-reveal rounded-2xl border border-white/[0.08] bg-transparent hover:border-white/20 p-5 flex flex-col justify-between min-w-0 gap-4 transition-colors">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-xs font-medium text-neutral-400">
                  Active PT Pipeline
                </span>
                <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300">
                  <Calendar className="w-4 h-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <p className="font-body text-2xl font-bold tracking-tight text-white tabular-nums">
                  {!hasLoaded ? (
                    '...'
                  ) : (
                    <>
                      <AnimatedCounter value={activePtCount} /> Active
                    </>
                  )}
                </p>
                <span className="font-body text-xs font-medium text-amber-300 tabular-nums">
                  {pendingRequests.length} pending
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-red transition-all duration-300"
                    style={{ width: `${Math.max(4, pipelineRatioPct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-neutral-400 mt-1.5 tabular-nums">
                  <span>{pendingUnpaidCount} unpaid bookings</span>
                  <span>{agendaSessions.length} total</span>
                </div>
              </div>
              <div className="grid grid-cols-4 items-end gap-1.5 h-8">
                {pipelineBars.map((bar) => {
                  const pct =
                    bar.count > 0 ? Math.max(22, Math.round((bar.count / maxPipelineBar) * 100)) : 14;
                  return (
                    <div
                      key={bar.label}
                      className="h-full flex items-end"
                      title={`${bar.label}: ${bar.count}`}
                    >
                      <div
                        style={{ height: `${pct}%` }}
                        className={`trainer-pipeline-bar w-full rounded-xs ${bar.active ? 'bg-red' : 'bg-white/12'}`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Card 3: Completed PT Volume */}
          <div className="trainer-reveal rounded-2xl border border-white/[0.08] bg-transparent hover:border-white/20 p-5 flex flex-col justify-between min-w-0 gap-4 transition-colors">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-xs font-medium text-neutral-400">
                  Completed PT Volume
                </span>
                <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <p className="font-body text-2xl font-bold tracking-tight text-white tabular-nums">
                  {!hasLoaded ? (
                    '...'
                  ) : (
                    <>
                      <AnimatedCounter value={completedSessions.length} /> Completed
                    </>
                  )}
                </p>
                <span className="font-body text-xs text-neutral-400 tabular-nums">
                  {completedHoursLabel}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden flex gap-0.5">
                <div
                  className="h-full rounded-l-full bg-red transition-all duration-300"
                  style={{ width: `${Math.max(10, ptVolumeSharePct)}%` }}
                />
                <div className="h-full flex-1 rounded-r-full bg-emerald-400/90" />
              </div>
              <div className="space-y-1 font-body text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-neutral-300 truncate">
                    <span className="w-2 h-2 rounded-xs bg-red shrink-0" aria-hidden="true" />
                    PT Sessions
                  </span>
                  <span className="font-semibold text-white shrink-0">
                    {completedSessions.length} done
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-neutral-300 truncate">
                    <span className="w-2 h-2 rounded-xs bg-emerald-400 shrink-0" aria-hidden="true" />
                    Group Classes
                  </span>
                  <span className="font-semibold text-white shrink-0">
                    {classes.length} • {totalClassAthletes} enrolled
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 4: Retention Flags */}
          <div className="trainer-reveal rounded-2xl border border-white/[0.08] bg-transparent hover:border-white/20 p-5 flex flex-col justify-between min-w-0 gap-4 transition-colors">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-xs font-medium text-neutral-400">
                  Retention Flags
                </span>
                <span className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300">
                  <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <p className="font-body text-2xl font-bold tracking-tight text-white tabular-nums">
                  {churnError ? (
                    'Unavailable'
                  ) : !hasLoaded ? (
                    '...'
                  ) : (
                    <>
                      <AnimatedCounter value={atRiskMembers.length} /> Flagged
                    </>
                  )}
                </p>
                <span className="font-body text-xs font-medium text-amber-300 tabular-nums">
                  {highRiskCount} high risk
                </span>
              </div>
              <p className="text-[11px] text-neutral-400 tabular-nums truncate">
                {memberStats?.active ?? '—'} active gym members
              </p>
            </div>
            <MiniAreaSparkline
              values={riskSparkValues}
              color="#F59E0B"
              ariaLabel="Member churn risk distribution"
            />
          </div>
        </div>

        {/* 2. PRIMARY 2-COLUMN CAPITALIO ANALYTICS ROW */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left (~67% / 8 cols): PT Earnings Performance Area Chart */}
          <div className="trainer-reveal lg:col-span-8 rounded-2xl border border-white/[0.08] bg-transparent p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-white">
                  PT Earnings Performance
                </h2>
                <p className="font-body text-xs text-neutral-400">
                  {periodLabel} • Confirmed via Online Checkout
                </p>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="bg-transparent border-0 font-body text-xs font-semibold text-emerald-300 tabular-nums">
                  {paidBookingsCount} Paid • {formatPhpCurrency(periodIncomeNum)}
                </span>
                <Link
                  to="/manage/pt-sessions"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.08] bg-transparent hover:bg-white/[0.06] font-body text-xs font-medium text-neutral-200 hover:text-white transition-colors"
                >
                  <span>PT Schedule</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {incomeError ? (
              <div className="h-64 rounded-xl border border-red/25 bg-red/10 flex items-center justify-center px-4 text-xs text-red-200">
                {incomeError}
              </div>
            ) : (
              <PerformanceAreaChart
                points={incomePerformancePoints}
                primaryLabel="PT Earnings"
                primaryColor="#10B981"
                formatValue={(n) => formatPhpCurrency(n)}
                formatCompact={formatCompactPhp}
                animateKey={periodLabel}
                emptyMessage={`No paid PT package transactions recorded in ${periodLabel}.`}
                loading={isLoading || incomeLoading}
              />
            )}
          </div>

          {/* Right (~33% / 4 cols): PT Package Breakdown / Recent Paid Donut */}
          <div className="trainer-reveal lg:col-span-4">
            <AllocationDonutCard
              title="PT Package Breakdown"
              subtitle={periodLabel}
              statusBadge={
                paidBookingsCount > 0
                  ? { label: `${paidBookingsCount} Paid`, tone: 'emerald' }
                  : { label: 'No Paid', tone: 'neutral' }
              }
              tabs={[
                { id: 'packages', label: 'Packages' },
                { id: 'recent', label: 'Recent Paid' },
              ]}
              activeTab={ptDonutTab}
              onTabChange={(id) => setPtDonutTab(id as 'packages' | 'recent')}
              centerValue={formatCompactPhp(periodIncomeNum)}
              centerLabel="PT Revenue"
              segments={packageDonutSegments}
              loading={isLoading || incomeLoading}
              emptyMessage={`No paid PT packages in ${periodLabel}.`}
              footerContent={
                ptDonutTab === 'recent' ? (
                  <div className="space-y-2.5">
                    {!trainerIncome || trainerIncome.recent_payments.length === 0 ? (
                      <p className="text-xs text-neutral-400 py-8 text-center">
                        No recent paid PT transactions in {periodLabel}.
                      </p>
                    ) : (
                      trainerIncome.recent_payments.slice(0, 5).map((pay) => (
                        <div
                          key={pay.id}
                          className="p-3 rounded-xl border border-white/8 bg-background flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="text-white font-semibold truncate">{pay.member_name}</p>
                            <p className="text-[11px] text-neutral-400 truncate">
                              {pay.package_name}
                            </p>
                          </div>
                          <span className="font-semibold text-emerald-300 shrink-0 tabular-nums">
                            {formatPhpCurrency(pay.paid_amount)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                ) : undefined
              }
            />
          </div>
        </div>

        {/* 3. OPERATIONAL SCHEDULE & COACHING BENTO GRID */}
        <div className="trainer-reveal grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN (7 cols) — UNIFIED SCHEDULE HUB & GROUP CLASSES */}
          <div className="lg:col-span-7 space-y-6">
            <div className="rounded-2xl border border-white/[0.08] bg-transparent p-5 space-y-4">
              {/* Hub Header & Tab Switcher */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
                <div className="inline-flex items-center p-1 rounded-xl bg-transparent border border-white/[0.08] w-fit">
                  <button
                    type="button"
                    onClick={() => setScheduleTab('agenda')}
                    className={`px-3 py-1.5 rounded-lg text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-2 ${
                      scheduleTab === 'agenda'
                        ? 'bg-zinc-800 text-white font-semibold'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>PT Agenda ({agendaSessions.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleTab('requests')}
                    className={`px-3 py-1.5 rounded-lg text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-2 ${
                      scheduleTab === 'requests'
                        ? 'bg-zinc-800 text-white font-semibold'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span>Pending Requests ({pendingRequests.length})</span>
                    {pendingRequests.length > 0 && (
                      <span className="w-1.5 h-1.5 rounded-full bg-red" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <Link
                  to="/manage/pt-sessions"
                  className="text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  Open Full Roster →
                </Link>
              </div>

              {ptError ? (
                <div className="p-4 rounded-xl border border-red/25 bg-red/10 flex items-center justify-between gap-3">
                  <p className="text-xs text-red-200">{ptError}</p>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : isLoading ? (
                <div className="space-y-3">
                  {[1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="h-24 rounded-xl border border-zinc-800/80 bg-zinc-900/40 animate-pulse"
                    />
                  ))}
                </div>
              ) : scheduleTab === 'agenda' ? (
                agendaSessions.length === 0 ? (
                  <p className="text-xs text-zinc-400 py-6 text-center">
                    No active or completed 1-on-1 PT sessions assigned to you yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {agendaSessions.map((sess) => {
                      const statusMeta = PT_STATUS_STYLE[sess.status];
                      const paymentMeta =
                        PT_PAYMENT_STYLE[sess.payment_status || 'unpaid'] ?? PT_PAYMENT_STYLE.unpaid;
                      const isActive = ACTIVE_PT_STATUSES.has(sess.status);
                      const isBusy = updatingSessionId === sess.id;

                      return (
                        <div
                          key={sess.id}
                          className={`p-4 rounded-xl border border-white/[0.08] bg-transparent transition-colors hover:border-white/20 ${
                            !isActive ? 'opacity-80' : ''
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <Link
                                  to={`/manage/members/${sess.member_id}`}
                                  className="font-semibold text-sm text-white hover:text-red transition-colors"
                                >
                                  {sess.member_name || sess.member_code || `Member #${sess.member_id}`}
                                </Link>
                                <span
                                  className={`text-[10px] font-semibold uppercase tracking-wider bg-transparent border-0 ${statusMeta.className}`}
                                >
                                  {statusMeta.label}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold uppercase tracking-wider bg-transparent border-0 ${paymentMeta.className}`}
                                >
                                  {sess.payment_status === 'paid' && sess.price_php
                                    ? `Paid • ${formatPhpCurrency(sess.price_php)}`
                                    : paymentMeta.label}
                                </span>
                                <span className="text-[11px] text-zinc-400">
                                  {formatDateTimeLabel(sess.scheduled_at)} • {sess.duration_minutes}m
                                </span>
                              </div>

                              {sess.notes && (
                                <p className="text-xs text-zinc-400 leading-relaxed">
                                  Client Goal: {sess.notes}
                                </p>
                              )}
                              {sess.coach_notes && (
                                <p className="text-xs text-zinc-300 bg-transparent border border-white/[0.08] rounded-lg px-2.5 py-1.5 mt-1">
                                  Coach Notes: {sess.coach_notes}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              {isActive && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => updateSessionStatus(sess, 'completed')}
                                    className={`${NEUTRAL_ACTION_BTN} flex items-center gap-1 hover:border-emerald-500/40 hover:text-emerald-400 hover:bg-emerald-500/10`}
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Complete</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => updateSessionStatus(sess, 'no_show')}
                                    className={`${NEUTRAL_ACTION_BTN} flex items-center gap-1 hover:border-red/40 hover:text-red hover:bg-red/10`}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    <span>No-Show</span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  setProgressModalTarget({
                                    memberId: sess.member_id,
                                    memberName: sess.member_name || sess.member_code || undefined,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-red/30 bg-red/10 text-red hover:bg-red hover:text-white transition-colors cursor-pointer"
                              >
                                <TrendingUp className="w-3.5 h-3.5" />
                                <span>View Progress</span>
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openLoggerForSession(sess)}
                                className={`${NEUTRAL_ACTION_BTN} hover:text-white hover:border-zinc-700`}
                              >
                                Log Notes
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : pendingRequests.length === 0 ? (
                <p className="text-xs text-zinc-400 py-6 text-center">
                  No pending 1-on-1 coaching requests awaiting approval.
                </p>
              ) : (
                <div className="space-y-3">
                  {pendingRequests.map((req) => {
                    const isBusy = updatingSessionId === req.id;
                    const reqPaymentMeta =
                      PT_PAYMENT_STYLE[req.payment_status || 'unpaid'] ?? PT_PAYMENT_STYLE.unpaid;
                    return (
                      <div
                        key={req.id}
                        className="p-4 rounded-xl border border-white/[0.08] bg-transparent flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Link
                              to={`/manage/members/${req.member_id}`}
                              className="font-semibold text-sm text-white hover:text-red transition-colors"
                            >
                              {req.member_name || req.member_code || `Member #${req.member_id}`}
                            </Link>
                            <span className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider bg-transparent border-0">
                              Pending
                            </span>
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-wider bg-transparent border-0 ${reqPaymentMeta.className}`}
                            >
                              {req.payment_status === 'paid' && req.price_php
                                ? `Paid • ${formatPhpCurrency(req.price_php)}`
                                : reqPaymentMeta.label}
                            </span>
                          </div>
                          <p className="text-zinc-400 text-xs">
                            {formatDateTimeLabel(req.scheduled_at)} • {req.duration_minutes} mins
                          </p>
                          {req.notes && (
                            <p className="text-xs text-zinc-300">{req.notes}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setProgressModalTarget({
                                memberId: req.member_id,
                                memberName: req.member_name || req.member_code || undefined,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-red/30 bg-red/10 text-red hover:bg-red hover:text-white transition-colors cursor-pointer"
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span>View Progress</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRequestAction(req, 'approve')}
                            className={`${NEUTRAL_ACTION_BTN} hover:border-emerald-500/40 hover:text-emerald-400 hover:bg-emerald-500/10`}
                          >
                            {isBusy ? 'Saving...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRequestAction(req, 'reject')}
                            className={`${NEUTRAL_ACTION_BTN} hover:border-red/40 hover:text-red hover:bg-red/10`}
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Assigned Group Classes Card */}
            <div className="rounded-2xl border border-white/[0.08] bg-transparent p-5 space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                <div className="flex items-center gap-2">
                  <Flame className="w-4 h-4 text-orange-400" />
                  <h2 className="text-xs uppercase tracking-widest text-zinc-300 font-semibold">
                    Your Upcoming Group Classes ({classes.length} • {totalClassAthletes} Enrolled)
                  </h2>
                </div>
                <Link
                  to="/manage/classes"
                  className="text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  Manage Classes →
                </Link>
              </div>

              {classesError ? (
                <p className="text-xs text-red-200">{classesError}</p>
              ) : classes.length === 0 ? (
                <p className="text-xs text-zinc-400 py-3">
                  No upcoming group classes currently assigned to {coachDisplayName}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {classes.map((cls) => (
                    <div
                      key={cls.id}
                      className="p-3.5 rounded-xl border border-white/[0.08] bg-transparent flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-white">{cls.name}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 uppercase">
                            {CLASS_TYPE_LABELS[cls.class_type] || cls.class_type}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          {formatDateTimeLabel(cls.scheduled_at)} • {cls.duration_minutes} mins
                          {cls.location ? ` • ${cls.location}` : ''}
                        </p>
                      </div>
                      <span className="text-xs text-emerald-400 shrink-0">
                        {cls.enrolled_count} / {cls.max_capacity} Enrolled
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <TrainerInsightsColumn
            upNextSession={upNextSession}
            getStatusLabel={(status) => PT_STATUS_STYLE[status].label}
            onOpenLogger={openLoggerForSession}
            insightsTab={insightsTab}
            onTabChange={setInsightsTab}
            atRiskMembers={atRiskMembers}
            churnError={churnError}
            completedSessions={completedSessions}
            onViewProgress={setProgressModalTarget}
          />
        </div>

        {loggerTargetSessionId !== null && (
          <TrainerSessionNoteModal
            initialSessionId={loggerTargetSessionId}
            loggableSessions={loggableSessions}
            getStatusLabel={(status) => PT_STATUS_STYLE[status].label}
            onClose={() => setLoggerTargetSessionId(null)}
            onSaved={handleSavedSessionNotes}
          />
        )}

        <ClientProgressModal
          memberId={progressModalTarget?.memberId ?? null}
          fallbackName={progressModalTarget?.memberName}
          onClose={() => setProgressModalTarget(null)}
        />
      </div>
    </div>
  );
}

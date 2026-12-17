import { useState, useEffect, useRef } from 'react'
import { AnimatePresence } from 'framer-motion'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { CreditCard, RefreshCw } from 'lucide-react'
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
import { formatPhTime, isTodayPh, parseUtcDate } from '@/utils/dateTime'
import { prefersReducedMotion } from '@/utils/motion'
import { SearchableSelect, type SelectOption } from '@/components/ui/SearchableSelect'
import { PaginationControls } from '@/components/ui/PaginationControls'
import { LiveKeycardMonitor } from '@/components/manage/LiveKeycardMonitor'
import { DateRangeFilterBar } from '@/components/manage/DateRangeFilterBar'
import { ReportExportButton } from '@/components/manage/ReportExportButton'
import { VisitsSkyline } from '@/components/visits/VisitsSkyline'
import {
  getAllTimeFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import type { Visit, VisitDailySummary, VisitType, Member, KeycardTapLog } from '@/types/auth'

gsap.registerPlugin(ScrollTrigger)

// Types

const VISIT_TYPE_LABELS: Record<string, string> = {
  walk_in: 'Walk-In',
  class: 'Class',
  pt_session: 'PT Session',
  open_gym: 'Open Gym',
}

const VISIT_TYPE_COLORS: Record<string, string> = {
  walk_in: 'text-blue-300',
  class: 'text-purple-300',
  pt_session: 'text-amber-300',
  open_gym: 'text-emerald-300',
}

function getDecisionTextClass(log: Pick<KeycardTapLog, 'decision' | 'granted'>): string {
  if (log.decision === 'paired_card') return 'text-amber-300'
  if (log.decision === 'already_checked_in' || log.decision === 'already_checked_out') {
    return 'text-sky-300'
  }
  if (log.decision === 'granted_check_out') return 'text-blue-300'
  return log.granted ? 'text-emerald-300' : 'text-red-300'
}

// Sub-components

function CheckInPanel({
  memberOptions,
  onCheckedIn,
}: {
  memberOptions: SelectOption[]
  onCheckedIn: () => void
}) {
  const [memberId, setMemberId] = useState('')
  const [visitType, setVisitType] = useState<VisitType>('walk_in')
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const id = parseInt(memberId)
    if (!id) {
      setError('Please select a member to check in.')
      return
    }
    setLoading(true)
    try {
      await api.checkInMember({ member_id: id, visit_type: visitType, notes: notes || undefined })
      window.dispatchEvent(new CustomEvent('dgym:refresh-notifications'))
      setSuccess(true)
      setMemberId('')
      setNotes('')
      setTimeout(() => {
        setSuccess(false)
        onCheckedIn()
      }, 1500)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Check-in failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="bg-transparent border border-white/[0.08] rounded-2xl p-6 space-y-4">
      <h3 className="text-base font-semibold text-white">Quick Check-In</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Searchable Member Dropdown with columns ID, Names */}
        <div>
          <SearchableSelect
            label="Select Member"
            required
            placeholder="Search & choose member…"
            value={memberId ? parseInt(memberId) : ''}
            onChange={(id) => setMemberId(id.toString())}
            options={memberOptions}
            idColLabel="MEMBER CODE"
            nameColLabel="MEMBER NAME"
          />
        </div>
        <div>
          <label className="text-xs font-semibold tracking-wide text-neutral-300 block mb-1.5">
            Visit Type
          </label>
          <select
            value={visitType}
            onChange={(e) => setVisitType(e.target.value as VisitType)}
            className="w-full bg-background border border-white/14 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-red transition-colors"
          >
            {Object.entries(VISIT_TYPE_LABELS).map(([val, label]) => (
              <option key={val} value={val} className="bg-surface">
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="text-xs font-semibold tracking-wide text-neutral-300 block mb-1.5">
          Notes (optional)
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Any remarks..."
          className="w-full bg-background border border-white/14 rounded-lg px-3 py-2.5 text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-red transition-colors"
        />
      </div>
      {error && <p className="text-xs text-red-300">{error}</p>}
      {success && <p className="text-xs text-emerald-300 font-semibold">Check-in recorded successfully!</p>}
      <button
        type="submit"
        disabled={loading || !memberId}
        className="bg-red hover:bg-red-hover text-white text-sm font-semibold px-5 py-2.5 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        {loading ? 'Recording…' : 'Record Check-In'}
      </button>
    </form>
  )
}

function VisitRow({
  visit,
  index,
  onCheckOut,
}: {
  visit: Visit
  index: number
  onCheckOut: (id: number) => void
}) {
  const [checkingOut, setCheckingOut] = useState(false)

  const handleCheckOut = async () => {
    setCheckingOut(true)
    await onCheckOut(visit.id)
    setCheckingOut(false)
  }

  const durationStr = visit.checked_out_at
    ? `${Math.max(
        0,
        Math.round(
          (parseUtcDate(visit.checked_out_at).getTime() -
            parseUtcDate(visit.checked_in_at).getTime()) /
            60000,
        ),
      )} mins`
    : 'Active'

  const typeColor = VISIT_TYPE_COLORS[visit.visit_type] ?? 'text-neutral-300 bg-surface-2 border-white/12'

  return (
    <AnimatedTableRow index={index}>
      <TableCell className="px-4">
        <p className="text-sm font-medium text-white">{visit.member_name ?? '—'}</p>
        <p className="text-xs text-neutral-400 font-mono">{visit.member_code ?? ''}</p>
      </TableCell>
      <TableCell className="px-4">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xs font-medium bg-transparent border-0 ${typeColor}`}>
            {VISIT_TYPE_LABELS[visit.visit_type] ?? visit.visit_type}
          </span>
          {visit.entry_method === 'rfid_tap' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium bg-transparent border-0 text-emerald-300">
              <CreditCard className="w-3 h-3" />
              RFID Tap
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className="px-4 text-sm text-neutral-200 tabular-nums">
        {formatPhTime(visit.checked_in_at)}
      </TableCell>
      <TableCell className="px-4 text-sm text-neutral-300 tabular-nums">
        {visit.checked_out_at ? formatPhTime(visit.checked_out_at) : '—'}
      </TableCell>
      <TableCell className="px-4 text-sm text-neutral-300 tabular-nums">{durationStr}</TableCell>
      <TableCell className="px-4 text-sm text-neutral-400 truncate max-w-xs">{visit.notes ?? '—'}</TableCell>
      <TableCell className="px-4">
        {!visit.checked_out_at ? (
          <button
            disabled={checkingOut}
            onClick={handleCheckOut}
            className="text-xs border border-white/14 hover:border-red text-neutral-200 hover:text-red-300 px-2.5 py-1 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            {checkingOut ? '…' : 'Check Out'}
          </button>
        ) : (
          <span className="text-xs text-neutral-400">Closed</span>
        )}
      </TableCell>
    </AnimatedTableRow>
  )
}

// Main Page

const LOGS_PAGE_SIZE = 25

export function ManageVisitsPage() {
  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getAllTimeFilter())
  const [visits, setVisits] = useState<Visit[]>([])
  const [visitsSkip, setVisitsSkip] = useState(0)
  const [visitsHasNext, setVisitsHasNext] = useState(false)
  const [tapLogs, setTapLogs] = useState<KeycardTapLog[]>([])
  const [tapSkip, setTapSkip] = useState(0)
  const [tapHasNext, setTapHasNext] = useState(false)
  const [activeLogTab, setActiveLogTab] = useState<'visits' | 'tap_audit'>('visits')
  const [members, setMembers] = useState<Member[]>([])
  const [dailySummary, setDailySummary] = useState<VisitDailySummary | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(true)
  const [initialLoading, setInitialLoading] = useState(true)
  const [isFetchingVisits, setIsFetchingVisits] = useState(false)
  const [isFetchingTaps, setIsFetchingTaps] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const visitsReqSeqRef = useRef(0)
  const tapsReqSeqRef = useRef(0)

  const refreshData = async (silent = false) => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }
    const visitsSeq = ++visitsReqSeqRef.current
    const tapsSeq = ++tapsReqSeqRef.current
    if (!silent) {
      setIsFetchingVisits(true)
      setIsFetchingTaps(true)
    }
    try {
      const { start_date, end_date } = toDateQueryParams(dateFilter)
      const [visitsPage, tapLogsPage, dailyRes] = await Promise.all([
        api.getVisitsPage({ start_date, end_date, skip: visitsSkip, limit: LOGS_PAGE_SIZE }),
        api.getKeycardTapLogsPage({ skip: tapSkip, limit: LOGS_PAGE_SIZE }),
        api.getVisitsDailySummary({ days: 365 }).catch(() => null),
      ])
      if (visitsSeq === visitsReqSeqRef.current) {
        setVisits(visitsPage.items)
        setVisitsHasNext(visitsPage.has_next)
      }
      if (tapsSeq === tapsReqSeqRef.current) {
        setTapLogs(tapLogsPage.items)
        setTapHasNext(tapLogsPage.has_next)
      }
      if (dailyRes) {
        setDailySummary(dailyRes)
        setSummaryLoading(false)
      }
    } catch {
      /* silent */
    } finally {
      if (visitsSeq === visitsReqSeqRef.current) {
        setIsFetchingVisits(false)
        setInitialLoading(false)
      }
      if (tapsSeq === tapsReqSeqRef.current) {
        setIsFetchingTaps(false)
      }
    }
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.getMembers({ limit: 200 }).catch(() => null),
      api.getVisitsDailySummary({ days: 365 }).catch(() => null),
    ]).then(([membersData, dailyRes]) => {
      if (cancelled) return
      if (membersData) setMembers(membersData)
      if (dailyRes) setDailySummary(dailyRes)
      setSummaryLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }
    let cancelled = false
    const seq = ++visitsReqSeqRef.current
    const { start_date, end_date } = toDateQueryParams(dateFilter)

    const loadVisits = async () => {
      setIsFetchingVisits(true)
      try {
        const visitsPage = await api.getVisitsPage({
          start_date,
          end_date,
          skip: visitsSkip,
          limit: LOGS_PAGE_SIZE,
        })
        if (cancelled || seq !== visitsReqSeqRef.current) return
        setVisits(visitsPage.items)
        setVisitsHasNext(visitsPage.has_next)
      } catch {
        /* silent */
      } finally {
        if (!cancelled && seq === visitsReqSeqRef.current) {
          setIsFetchingVisits(false)
          setInitialLoading(false)
        }
      }
    }

    void loadVisits()
    return () => {
      cancelled = true
    }
  }, [dateFilter, visitsSkip])

  useEffect(() => {
    let cancelled = false
    const seq = ++tapsReqSeqRef.current

    const loadTapLogs = async () => {
      setIsFetchingTaps(true)
      try {
        const tapLogsPage = await api.getKeycardTapLogsPage({ skip: tapSkip, limit: LOGS_PAGE_SIZE })
        if (cancelled || seq !== tapsReqSeqRef.current) return
        setTapLogs(tapLogsPage.items)
        setTapHasNext(tapLogsPage.has_next)
      } catch {
        /* silent */
      } finally {
        if (!cancelled && seq === tapsReqSeqRef.current) {
          setIsFetchingTaps(false)
        }
      }
    }

    void loadTapLogs()
    return () => {
      cancelled = true
    }
  }, [tapSkip])

  useGSAP(
    () => {
      if (!containerRef.current || prefersReducedMotion()) return
      gsap.from(containerRef.current, {
        opacity: 0,
        y: 20,
        duration: 0.45,
        ease: 'power2.out',
        clearProps: 'opacity,transform',
      })
    },
    { scope: containerRef },
  )

  const memberOptions: SelectOption[] = members.map((m) => ({
    id: m.id,
    codeOrId: m.member_code,
    name: m.full_name,
    subtitle: m.phone || m.email || undefined,
  }))

  const handleCheckOut = async (visitId: number) => {
    try {
      await api.checkOutVisit(visitId)
      const { start_date, end_date } = toDateQueryParams(dateFilter)
      const page = await api.getVisitsPage({
        start_date,
        end_date,
        skip: visitsSkip,
        limit: LOGS_PAGE_SIZE,
      })
      setVisits(page.items)
      setVisitsHasNext(page.has_next)
    } catch {
      /* silent */
    }
  }

  // Today's stats (Philippine Standard Time)
  const todayVisits = visits.filter((v) => isTodayPh(v.checked_in_at))
  const activeNow = visits.filter((v) => !v.checked_out_at).length

  return (
    <div ref={containerRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6 space-y-6 font-body">
      <SEO title="Visits & Keycards" description="Manage gym check-ins and NFC keycard access." noIndex />
      {/* Header */}
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-white">Gym Visits</h1>
        <p className="text-sm text-neutral-300 mt-1">Track member check-ins and check-outs across custom dates in real time.</p>
      </div>

      {/* Live Smart Keycard Tap Monitor & Simulator */}
      <LiveKeycardMonitor onTapProcessed={() => void refreshData(true)} />

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Today's Visits", value: todayVisits.length, color: 'text-white' },
          { label: 'Currently Inside', value: activeNow, color: 'text-emerald-300' },
          {
            label: 'RFID Taps Today',
            value: todayVisits.filter((v) => v.entry_method === 'rfid_tap').length,
            color: 'text-emerald-300',
          },
          {
            label: 'Denied Taps Logged',
            value: tapLogs.filter((t) => !t.granted).length,
            color: 'text-red-300',
          },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-transparent border border-white/[0.08] rounded-2xl p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1">{label}</p>
            <p className={`font-display text-3xl font-bold tabular-nums ${color}`}>
              <AnimatedCounter value={value} />
            </p>
          </div>
        ))}
      </div>

      {/* 2D / 3D Annual Attendance Skyline */}
      <VisitsSkyline
        data={dailySummary?.days ?? []}
        endDate={dailySummary?.end_date}
        loading={summaryLoading}
      />

      {/* Check-In Panel */}
      <CheckInPanel memberOptions={memberOptions} onCheckedIn={() => void refreshData(true)} />

      {/* Date Filter Bar for Visits */}
      <DateRangeFilterBar
        allowAll
        value={dateFilter}
        onChange={(next) => {
          setDateFilter(next)
          setVisitsSkip(0)
        }}
        rightSlot={<ReportExportButton reportType="visits" dateFilter={dateFilter} />}
      />

      {/* Visits & Keycard Tap Audit Table */}
      <div className="bg-transparent border-0 rounded-none">
        <div className="py-3 px-0 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveLogTab('visits')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeLogTab === 'visits'
                  ? 'bg-red text-white'
                  : 'bg-transparent border border-white/[0.08] text-neutral-300 hover:text-white'
              }`}
            >
              Visits ({visits.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveLogTab('tap_audit')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeLogTab === 'tap_audit'
                  ? 'bg-red text-white'
                  : 'bg-transparent border border-white/[0.08] text-neutral-300 hover:text-white'
              }`}
            >
              Keycard Tap Audit ({tapLogs.length})
            </button>
          </div>
          <div className="flex items-center gap-2 text-xs text-neutral-400">
            {((activeLogTab === 'visits' && isFetchingVisits) ||
              (activeLogTab === 'tap_audit' && isFetchingTaps)) &&
              !initialLoading && (
                <span className="inline-flex items-center gap-1.5 text-neutral-300">
                  <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />
                  <span>Updating…</span>
                </span>
              )}
            <span>
              {activeLogTab === 'visits'
                ? `${dateFilter.label} • ${visits.length} shown`
                : `${tapLogs.length} tap events`}
            </span>
          </div>
        </div>

        {activeLogTab === 'visits' ? (
          initialLoading && visits.length === 0 ? (
            <div className="p-8 text-center text-neutral-400 text-sm">Loading attendance records…</div>
          ) : visits.length === 0 ? (
            <div className="p-8 text-center text-neutral-400 text-sm">No visits recorded in this date range.</div>
          ) : (
            <div className={isFetchingVisits ? 'opacity-60 transition-opacity duration-150' : 'transition-opacity duration-150'}>
              <CollapsibleTablePreview
                key="visits-preview"
                rowCount={visits.length}
                itemLabel="visits"
                collapsedMaxHeight={340}
              >
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      {['Member', 'Type', 'Check-In', 'Check-Out', 'Duration', 'Notes', 'Action'].map(
                        (h) => (
                          <TableHead key={h}>
                            {h}
                          </TableHead>
                        ),
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <AnimatePresence initial={false}>
                      {visits.map((v, idx) => (
                        <VisitRow key={v.id} visit={v} index={idx} onCheckOut={handleCheckOut} />
                      ))}
                    </AnimatePresence>
                  </TableBody>
                </Table>
              </CollapsibleTablePreview>
            </div>
          )
        ) : initialLoading && tapLogs.length === 0 ? (
          <div className="p-8 text-center text-neutral-400 text-sm">Loading tap logs…</div>
        ) : tapLogs.length === 0 ? (
          <div className="p-8 text-center text-neutral-400 text-sm">
            No smart keycard taps recorded yet. Tap a card or use the Tap Simulator above.
          </div>
        ) : (
          <div className={isFetchingTaps ? 'opacity-60 transition-opacity duration-150' : 'transition-opacity duration-150'}>
            <CollapsibleTablePreview
              key="tap-audit-preview"
              rowCount={tapLogs.length}
              itemLabel="tap logs"
              collapsedMaxHeight={340}
            >
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    {['Time', 'Card UID', 'Member', 'Decision', 'Plan / Reason', 'Latency'].map((h) => (
                      <TableHead key={h}>
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <AnimatePresence initial={false}>
                    {tapLogs.map((log, idx) => (
                      <AnimatedTableRow key={log.id} index={idx}>
                        <TableCell className="text-xs text-neutral-300 tabular-nums whitespace-nowrap">
                          {formatPhTime(log.tapped_at, true)}
                        </TableCell>
                        <TableCell className="text-xs font-mono text-neutral-200">{log.card_uid_masked}</TableCell>
                        <TableCell>
                          <p className="text-sm font-medium text-white">{log.member_name ?? 'Unassigned'}</p>
                          <p className="text-xs font-mono text-neutral-400">{log.member_code ?? '—'}</p>
                        </TableCell>
                        <TableCell>
                          <span
                            className={`text-xs font-medium bg-transparent border-0 ${getDecisionTextClass(log)}`}
                          >
                            {log.decision.replace(/_/g, ' ')}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-neutral-300 max-w-md">{log.reason_message}</TableCell>
                        <TableCell className="text-xs text-neutral-400 tabular-nums whitespace-nowrap">
                          {log.latency_ms}ms
                        </TableCell>
                      </AnimatedTableRow>
                    ))}
                  </AnimatePresence>
                </TableBody>
              </Table>
            </CollapsibleTablePreview>
          </div>
        )}
        {!initialLoading && activeLogTab === 'visits' && (
          <div className="px-4 py-3 border-t border-white/[0.08]">
            <PaginationControls
              skip={visitsSkip}
              limit={LOGS_PAGE_SIZE}
              itemCount={visits.length}
              hasNext={visitsHasNext}
              loading={isFetchingVisits}
              onPrev={() => setVisitsSkip((prev) => Math.max(0, prev - LOGS_PAGE_SIZE))}
              onNext={() => setVisitsSkip((prev) => prev + LOGS_PAGE_SIZE)}
              itemLabel="visits"
            />
          </div>
        )}
        {!initialLoading && activeLogTab === 'tap_audit' && (
          <div className="px-4 py-3 border-t border-white/[0.08]">
            <PaginationControls
              skip={tapSkip}
              limit={LOGS_PAGE_SIZE}
              itemCount={tapLogs.length}
              hasNext={tapHasNext}
              loading={isFetchingTaps}
              onPrev={() => setTapSkip((prev) => Math.max(0, prev - LOGS_PAGE_SIZE))}
              onNext={() => setTapSkip((prev) => prev + LOGS_PAGE_SIZE)}
              itemLabel="tap logs"
            />
          </div>
        )}
      </div>
    </div>
  )
}

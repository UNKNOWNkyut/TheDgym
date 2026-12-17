import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { SEO } from '@/components/ui/SEO'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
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
import { PaginationControls } from '@/components/ui/PaginationControls'
import { DateRangeFilterBar } from '@/components/manage/DateRangeFilterBar'
import { ReportExportButton } from '@/components/manage/ReportExportButton'
import {
  getAllTimeFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import { useAuth } from '@/context/AuthContext'
import { api } from '@/services/api'
import type { Member, MemberStatus } from '@/types/auth'
import { isNewMemberBadgeVisible, loadSeenMemberIds, markMemberSeenLocally } from '@/utils/memberSeen'
import { AlertCircle, X, Trash2, UserX, UserCheck } from 'lucide-react'
import { QuarterRing } from '@/components/ui/quarter-ring'

gsap.registerPlugin()

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All Statuses' },
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'suspended', label: 'Suspended' },
]

function getStatusBadgeVariant(status: MemberStatus) {
  switch (status) {
    case 'active': return 'success' as const
    case 'expired': return 'warning' as const
    case 'suspended': return 'danger' as const
    default: return 'default' as const
  }
}

export function ManageMembersPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'

  const [members, setMembers] = useState<Member[]>([])
  const [seenMemberIds, setSeenMemberIds] = useState<Set<number>>(() => loadSeenMemberIds(user?.id))
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getAllTimeFilter())
  const [skip, setSkip] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const MEMBERS_PAGE_SIZE = 25
  
  // Modal states for Deactivate, Reactivate & Delete
  const [deactivateTarget, setDeactivateTarget] = useState<Member | null>(null)
  const [reactivateTarget, setReactivateTarget] = useState<Member | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Member | null>(null)
  const [isActionLoading, setIsActionLoading] = useState(false)
  const [actionLoadingText, setActionLoadingText] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // GSAP entrance animation
  useGSAP(() => {
    gsap.from(containerRef.current, { opacity: 0, y: 16, duration: 0.4, ease: 'power2.out' })
  }, { scope: containerRef })

  const fetchMembers = useCallback(async () => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }
    setLoading(true)
    setError(null)
    try {
      const { start_date, end_date } = toDateQueryParams(dateFilter)
      const page = await api.getMembersPage({
        search: search || undefined,
        status: statusFilter || undefined,
        start_date,
        end_date,
        skip,
        limit: MEMBERS_PAGE_SIZE,
      })
      setMembers(page.items)
      setHasNext(page.has_next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members.')
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter, dateFilter, skip])

  // Debounced fetch on search/filter change
  useEffect(() => {
    const timer = setTimeout(fetchMembers, 350)
    return () => clearTimeout(timer)
  }, [fetchMembers])

  // Refresh 24-hour "new" badge expiration check every minute
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const handleOpenMemberProfile = (memberId: number) => {
    if (isAdmin) {
      setSeenMemberIds(markMemberSeenLocally(user?.id, memberId))
    }
    navigate(`/manage/members/${memberId}`)
  }

  const confirmDeactivate = async () => {
    if (!deactivateTarget) return
    setIsActionLoading(true)
    setActionError(null)
    setActionLoadingText(`Deactivating ${deactivateTarget.full_name}...`)
    try {
      await Promise.all([
        new Promise((resolve) => setTimeout(resolve, 800)),
        api.deactivateMember(deactivateTarget.id),
      ])
      setMembers((prev) =>
        prev.map((m) =>
          m.id === deactivateTarget.id
            ? { ...m, status: 'inactive' as MemberStatus, is_active: false }
            : m
        )
      )
      setDeactivateTarget(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to deactivate member.')
    } finally {
      setIsActionLoading(false)
      setActionLoadingText(null)
    }
  }

  const confirmReactivate = async () => {
    if (!reactivateTarget) return
    setIsActionLoading(true)
    setActionError(null)
    setActionLoadingText(`Reactivating ${reactivateTarget.full_name}...`)
    try {
      await Promise.all([
        new Promise((resolve) => setTimeout(resolve, 800)),
        api.reactivateMember(reactivateTarget.id),
      ])
      setMembers((prev) =>
        prev.map((m) =>
          m.id === reactivateTarget.id
            ? { ...m, status: 'active' as MemberStatus, is_active: true }
            : m
        )
      )
      setReactivateTarget(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reactivate member.')
    } finally {
      setIsActionLoading(false)
      setActionLoadingText(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setIsActionLoading(true)
    setActionError(null)
    setActionLoadingText(`Deleting ${deleteTarget.full_name} permanently...`)
    try {
      await Promise.all([
        new Promise((resolve) => setTimeout(resolve, 800)),
        api.deleteMember(deleteTarget.id),
      ])
      setMembers((prev) => prev.filter((m) => m.id !== deleteTarget.id))
      setDeleteTarget(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete member.')
    } finally {
      setIsActionLoading(false)
      setActionLoadingText(null)
    }
  }

  // Get the active membership (most recent active one)
  const getActiveMembership = (member: Member) => {
    return member.memberships.find((ms) => ms.status === 'active') ?? null
  }

  return (
    <>
      <SEO title="Members" description="Manage gym members at The DGym." />

      <div ref={containerRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-black uppercase tracking-tight text-white">
              Members
            </h1>
            <p className="text-sm text-white/50 mt-1">
              {loading ? 'Loading...' : `${members.length} members found`}
            </p>
          </div>
          {isAdmin && (
            <Link to="/manage/members/new">
              <Button variant="primary" size="md">
                + Register Member
              </Button>
            </Link>
          )}
        </div>
        {/* Date Filter + Search + Status Filter */}
        <DateRangeFilterBar
          allowAll
          value={dateFilter}
          onChange={(next) => {
            setDateFilter(next)
            setSkip(0)
          }}
          rightSlot={
            isAdmin ? (
              <ReportExportButton reportType="members" dateFilter={dateFilter} />
            ) : undefined
          }
          className="mb-4"
        />

        {/* Search + Filter */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Search by name, email, phone, or member code..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setSkip(0)
              }}
              className="w-full pl-10 pr-4 py-2.5 bg-surface border border-white/10 rounded-lg text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-red/40 transition-colors"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setSkip(0)
            }}
            className="px-4 py-2.5 bg-surface border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-red/40 transition-colors"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-surface-2">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Error */}
        {(error || actionError) && (
          <div className="mb-6 p-4 rounded-xl border border-red/30 bg-red/10 text-red text-sm flex items-center justify-between gap-2">
            <span>{error || actionError}</span>
            {actionError && (
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="text-red/70 hover:text-red cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Table */}
        <div className="bg-transparent border-0 rounded-none">
          <CollapsibleTablePreview
            rowCount={loading ? 0 : members.length}
            itemLabel="members"
            collapsedMaxHeight={340}
          >
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="!pl-4 !pr-2">Member</TableHead>
                  <TableHead className="!px-2 whitespace-nowrap">Code</TableHead>
                  <TableHead className="!px-2 whitespace-nowrap">Contact</TableHead>
                  <TableHead className="!px-2">Plan</TableHead>
                  <TableHead className="!px-2 whitespace-nowrap">Status</TableHead>
                  <TableHead className="!px-2 whitespace-nowrap">Joined</TableHead>
                  <TableHead className="!pl-2 !pr-4 text-right whitespace-nowrap">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i} className="animate-pulse hover:bg-transparent">
                      <TableCell className="!py-3.5 !pl-4 !pr-2"><div className="h-4 bg-white/5 rounded w-32" /></TableCell>
                      <TableCell className="!py-3.5 !px-2"><div className="h-4 bg-white/5 rounded w-20" /></TableCell>
                      <TableCell className="!py-3.5 !px-2"><div className="h-4 bg-white/5 rounded w-24" /></TableCell>
                      <TableCell className="!py-3.5 !px-2"><div className="h-4 bg-white/5 rounded w-16" /></TableCell>
                      <TableCell className="!py-3.5 !px-2"><div className="h-4 bg-white/5 rounded w-16" /></TableCell>
                      <TableCell className="!py-3.5 !px-2"><div className="h-4 bg-white/5 rounded w-20" /></TableCell>
                      <TableCell className="!py-3.5 !pl-2 !pr-4" />
                    </TableRow>
                  ))
                ) : members.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={7} className="py-12 text-center text-neutral-400 text-sm">
                      No members found. {search ? 'Try a different search.' : ''}
                    </TableCell>
                  </TableRow>
                ) : (
                  <AnimatePresence initial={false}>
                    {members.map((member, idx) => {
                      const activePlan = getActiveMembership(member)
                      const showNewBadge = isNewMemberBadgeVisible(member, seenMemberIds, nowMs)
                      return (
                        <AnimatedTableRow
                          key={member.id}
                          index={idx}
                          onClick={() => handleOpenMemberProfile(member.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              handleOpenMemberProfile(member.id)
                            }
                          }}
                          tabIndex={0}
                          role="link"
                          aria-label={`Open profile for ${member.full_name}`}
                          className="group cursor-pointer focus:bg-white/[0.04] focus:outline-none"
                        >
                          <TableCell className="!py-3.5 !pl-4 !pr-2 min-w-0 max-w-[195px]">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-white group-hover:text-red transition-colors">
                                {member.full_name}
                              </span>
                              {showNewBadge && (
                                <span className="text-[10px] font-bold uppercase tracking-widest text-red bg-transparent border-0 leading-none">
                                  new
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-neutral-400 truncate">{member.email || 'No email'}</p>
                          </TableCell>
                          <TableCell className="!py-3.5 !px-2 whitespace-nowrap">
                            <span className="font-mono text-xs text-red">{member.member_code}</span>
                          </TableCell>
                          <TableCell className="!py-3.5 !px-2 text-white/60 text-xs whitespace-nowrap">
                            {member.phone || '—'}
                          </TableCell>
                          <TableCell className="!py-3.5 !px-2 whitespace-nowrap">
                            {activePlan ? (
                              <span className="text-xs text-white/80">{activePlan.plan_name}</span>
                            ) : (
                              <span className="text-xs text-neutral-400">No plan</span>
                            )}
                          </TableCell>
                          <TableCell className="!py-3.5 !px-2 whitespace-nowrap">
                            <Badge variant={getStatusBadgeVariant(member.status)}>
                              {member.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="!py-3.5 !px-2 text-neutral-400 text-xs whitespace-nowrap">
                            {new Date(member.joined_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell className="!py-3.5 !pl-2 !pr-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenMemberProfile(member.id)}
                                className="px-2 py-1 text-xs text-white/60 hover:text-white border border-white/10 hover:border-white/30 rounded-lg transition-colors cursor-pointer"
                              >
                                View
                              </button>

                              {isAdmin && (
                                <>
                                  {member.is_active ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionError(null)
                                        setDeactivateTarget(member)
                                      }}
                                      className="px-2 py-1 text-xs text-amber-400/80 hover:text-amber-300 border border-amber-500/20 hover:border-amber-500/40 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                                      title="Deactivate Member"
                                    >
                                      <UserX className="w-3.5 h-3.5" />
                                      <span>Deactivate</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionError(null)
                                        setReactivateTarget(member)
                                      }}
                                      className="px-2 py-1 text-xs text-emerald-400 hover:text-emerald-300 border border-emerald-500/20 hover:border-emerald-500/40 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                                      title="Reactivate Member"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" />
                                      <span>Reactivate</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionError(null)
                                      setDeleteTarget(member)
                                    }}
                                    className="p-1.5 text-red/60 hover:text-red border border-red/10 hover:border-red/30 rounded-lg transition-colors cursor-pointer"
                                    title="Delete Member"
                                    aria-label="Delete member"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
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
          <div className="px-4 py-3 border-t border-white/[0.08]">
            <PaginationControls
              skip={skip}
              limit={MEMBERS_PAGE_SIZE}
              itemCount={members.length}
              hasNext={hasNext}
              loading={loading}
              onPrev={() => setSkip((prev) => Math.max(0, prev - MEMBERS_PAGE_SIZE))}
              onNext={() => setSkip((prev) => prev + MEMBERS_PAGE_SIZE)}
              itemLabel="members"
            />
          </div>
        </div>

        {/* DEACTIVATE CONFIRMATION MODAL (Rendered to document.body via Portal) */}
        {deactivateTarget &&
          createPortal(
            <div
              className="fixed inset-0 z-[99999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
              onClick={() => !isActionLoading && setDeactivateTarget(null)}
              role="dialog"
              aria-modal="true"
            >
              <div
                className="portal-overlay relative w-full max-w-md rounded-2xl border border-amber-500/30 bg-surface p-6 shadow-2xl space-y-5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                      <UserX className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white uppercase tracking-tight">
                        Deactivate Member
                      </h3>
                      <p className="text-xs text-neutral-400">
                        CODE: {deactivateTarget.member_code}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeactivateTarget(null)}
                    disabled={isActionLoading}
                    className="text-neutral-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {actionError && (
                  <div className="p-3 rounded-xl border border-red/30 bg-red/10 text-red text-xs">
                    {actionError}
                  </div>
                )}

                <div className="space-y-2 text-sm text-white/70">
                  <p className="text-white font-medium">
                    Are you sure you want to deactivate{' '}
                    <span className="text-amber-400 font-semibold">{deactivateTarget.full_name}</span>?
                  </p>
                  <p className="text-xs text-white/50 leading-relaxed">
                    Their membership pass will be paused, turnstile gate access will be set to inactive, 
                    and they will no longer be marked as an active facility lifter.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeactivateTarget(null)}
                    disabled={isActionLoading}
                    className="px-4 py-2 rounded-xl border border-white/10 hover:border-white/20 text-xs text-white/70 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmDeactivate}
                    disabled={isActionLoading}
                    className="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer disabled:opacity-40"
                  >
                    {isActionLoading ? 'Deactivating...' : 'Yes, Deactivate'}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* REACTIVATE CONFIRMATION MODAL (Rendered to document.body via Portal) */}
        {reactivateTarget &&
          createPortal(
            <div
              className="fixed inset-0 z-[99999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
              onClick={() => !isActionLoading && setReactivateTarget(null)}
              role="dialog"
              aria-modal="true"
            >
              <div
                className="portal-overlay relative w-full max-w-md rounded-2xl border border-emerald-500/30 bg-surface p-6 shadow-2xl space-y-5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white uppercase tracking-tight">
                        Reactivate Member
                      </h3>
                      <p className="text-xs text-neutral-400">
                        CODE: {reactivateTarget.member_code}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReactivateTarget(null)}
                    disabled={isActionLoading}
                    className="text-neutral-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {actionError && (
                  <div className="p-3 rounded-xl border border-red/30 bg-red/10 text-red text-xs">
                    {actionError}
                  </div>
                )}

                <div className="space-y-2 text-sm text-white/70">
                  <p className="text-white font-medium">
                    Are you sure you want to reactivate{' '}
                    <span className="text-emerald-400 font-semibold">{reactivateTarget.full_name}</span>?
                  </p>
                  <p className="text-xs text-white/50 leading-relaxed">
                    Their membership profile will be restored to active status, allowing them to enter the facility, 
                    enroll in classes, and be assigned membership plans.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setReactivateTarget(null)}
                    disabled={isActionLoading}
                    className="px-4 py-2 rounded-xl border border-white/10 hover:border-white/20 text-xs text-white/70 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmReactivate}
                    disabled={isActionLoading}
                    className="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer disabled:opacity-40"
                  >
                    {isActionLoading ? 'Reactivating...' : 'Yes, Reactivate'}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* DELETE MEMBER CONFIRMATION MODAL (Rendered to document.body via Portal) */}
        {deleteTarget &&
          createPortal(
            <div
              className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
              onClick={() => !isActionLoading && setDeleteTarget(null)}
              role="dialog"
              aria-modal="true"
            >
              <div
                className="portal-overlay relative w-full max-w-md rounded-2xl border border-red/40 bg-surface p-6 shadow-2xl space-y-5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-red/10 border border-red/30 flex items-center justify-center text-red shrink-0">
                      <AlertCircle className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white uppercase tracking-tight">
                        Delete Member
                      </h3>
                      <p className="text-xs text-neutral-400">
                        CODE: {deleteTarget.member_code}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    disabled={isActionLoading}
                    className="text-neutral-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {actionError && (
                  <div className="p-3 rounded-xl border border-red/30 bg-red/10 text-red text-xs">
                    {actionError}
                  </div>
                )}

                <div className="space-y-2 text-sm text-white/70">
                  <p className="text-white font-medium">
                    Are you sure you want to delete{' '}
                    <span className="text-red font-semibold">{deleteTarget.full_name}</span>?
                  </p>
                  <p className="text-xs text-white/50 leading-relaxed">
                    This action is <strong className="text-red">permanent and irreversible</strong>. 
                    All associated check-ins, package records, and athlete details will be completely removed.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    disabled={isActionLoading}
                    className="px-4 py-2 rounded-xl border border-white/10 hover:border-white/20 text-xs text-white/70 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmDelete}
                    disabled={isActionLoading}
                    className="px-4 py-2 rounded-xl bg-red hover:bg-red-hover text-white text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_15px_rgba(229,32,26,0.3)] disabled:opacity-40"
                  >
                    {isActionLoading ? 'Deleting...' : 'Yes, Delete Permanently'}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Action Loading Full-Screen Overlay */}
        {actionLoadingText &&
          createPortal(
            <div
              className="fixed inset-0 z-[100000] flex flex-col items-center justify-center bg-black/90 backdrop-blur-md animate-fade-in"
              role="status"
              aria-live="polite"
            >
              <img
                src="/assets/logos/thedgym.png"
                alt="The DGym"
                className="mb-8 h-12 w-auto object-contain"
              />
              <QuarterRing className="h-14 w-14 text-red" />
              <p className="mt-6 text-sm uppercase tracking-[0.25em] text-white/80 font-bold">
                {actionLoadingText}
              </p>
              <p className="mt-2 text-xs text-neutral-400">
                Updating member records in database...
              </p>
            </div>,
            document.body,
          )}
      </div>
    </>
  )
}

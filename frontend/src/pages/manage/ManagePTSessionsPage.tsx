import { useState, useEffect, useRef } from 'react'
import { AnimatePresence } from 'framer-motion'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { useAuth } from '@/context/AuthContext'
import { api } from '@/services/api'
import {
  AnimatedTableRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/animated-table-rows'
import { CollapsibleTablePreview } from '@/components/ui/CollapsibleTablePreview'
import { SEO } from '@/components/ui/SEO'
import { SearchableSelect, type SelectOption } from '@/components/ui/SearchableSelect'
import type { PTSession, Member, TrainerProfile } from '@/types/auth'

// Helpers

const STATUS_COLORS: Record<string, string> = {
  pending: 'text-amber-400',
  confirmed: 'text-emerald-400',
  scheduled: 'text-blue-400',
  rejected: 'text-red-400',
  completed: 'text-emerald-400',
  cancelled: 'text-neutral-400',
  no_show: 'text-orange-400',
}

const PAYMENT_COLORS: Record<string, { label: string; style: string }> = {
  paid: {
    label: 'PAID',
    style: 'text-emerald-400',
  },
  pending: {
    label: 'PENDING',
    style: 'text-sky-400',
  },
  failed: {
    label: 'FAILED',
    style: 'text-red-400',
  },
  unpaid: {
    label: 'UNPAID',
    style: 'text-amber-300',
  },
}

// PT Session Row

function PTRow({
  session,
  index,
  onUpdate,
}: {
  session: PTSession
  index: number
  onUpdate: () => void
}) {
  const [updating, setUpdating] = useState(false)

  const handleApprove = async () => {
    setUpdating(true)
    try {
      await api.approvePTSession(session.id)
      onUpdate()
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to approve booking.')
    } finally {
      setUpdating(false)
    }
  }

  const handleReject = async () => {
    const reason = prompt(
      'Reason for declining this booking request (optional):',
      'Coach is unavailable at this time slot.'
    )
    if (reason === null) return // cancelled prompt
    setUpdating(true)
    try {
      await api.rejectPTSession(session.id, reason)
      onUpdate()
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to decline booking.')
    } finally {
      setUpdating(false)
    }
  }

  const handleStatus = async (newStatus: string) => {
    setUpdating(true)
    try {
      await api.updatePTSession(session.id, { status: newStatus })
      onUpdate()
    } catch {
      /* silent */
    } finally {
      setUpdating(false)
    }
  }

  const statusClass = STATUS_COLORS[session.status] ?? 'text-neutral-400'
  const payKey = session.payment_status || 'unpaid'
  const payMeta = PAYMENT_COLORS[payKey] ?? PAYMENT_COLORS.unpaid
  const priceNum = Number(session.price_php || 0)

  return (
    <AnimatedTableRow index={index}>
      <TableCell className="max-w-[210px]">
        <p className="text-sm font-medium text-white truncate">
          {session.member_name ?? '—'}
        </p>
        <p className="text-xs text-neutral-400 font-mono truncate">{session.member_code ?? ''}</p>
        {session.package_name && (
          <p className="text-[11px] text-white/65 mt-0.5 truncate">
            {session.package_name}
          </p>
        )}
        {session.notes && (
          <p className="text-[11px] text-white/50 italic mt-0.5 truncate">
            "{session.notes}"
          </p>
        )}
      </TableCell>
      <TableCell className="text-sm text-white/70 whitespace-nowrap">
        {session.trainer_name ?? '—'}
      </TableCell>
      <TableCell className="text-sm text-white/70 whitespace-nowrap tabular-nums">
        <p>
          {new Date(session.scheduled_at).toLocaleString('en-PH', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </p>
        <p className="text-xs text-white/45">{session.duration_minutes} mins</p>
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <div className="flex flex-col items-start gap-1">
          <span className={`text-[11px] font-semibold bg-transparent border-0 ${statusClass}`}>
            {session.status.replace('_', ' ').toUpperCase()}
          </span>
          <span className={`text-[10px] font-semibold bg-transparent border-0 ${payMeta.style}`}>
            {payKey === 'paid' && priceNum > 0
              ? `PAID • ₱${priceNum.toLocaleString('en-PH')}`
              : payMeta.label}
          </span>
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap text-right">
        {session.status === 'pending' ? (
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              disabled={updating}
              onClick={handleApprove}
              className="text-xs bg-green-500/20 border border-green-500/40 text-green-300 hover:bg-green-500/30 font-semibold px-2.5 py-1 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              Approve
            </button>
            <button
              type="button"
              disabled={updating}
              onClick={handleReject}
              className="text-xs border border-red-400/30 text-red-400 hover:bg-red-400/10 px-2.5 py-1 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              Decline
            </button>
          </div>
        ) : session.status === 'scheduled' || session.status === 'confirmed' ? (
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              disabled={updating}
              onClick={() => handleStatus('completed')}
              className="text-xs border border-green-400/30 text-green-400 hover:bg-green-400/10 px-2 py-1 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              Done
            </button>
            <button
              type="button"
              disabled={updating}
              onClick={() => handleStatus('cancelled')}
              className="text-xs border border-red-400/30 text-red-400 hover:bg-red-400/10 px-2 py-1 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={updating}
              onClick={() => handleStatus('no_show')}
              className="text-xs border border-orange-400/30 text-orange-400 hover:bg-orange-400/10 px-2 py-1 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              No-Show
            </button>
          </div>
        ) : (
          <span className="text-xs text-neutral-400">—</span>
        )}
      </TableCell>
    </AnimatedTableRow>
  )
}

// Create PT Session Modal (Direct Staff Schedule)

function CreatePTModal({
  memberOptions,
  trainerOptions,
  onClose,
  onCreated,
}: {
  memberOptions: SelectOption[]
  trainerOptions: SelectOption[]
  onClose: () => void
  onCreated: () => void
}) {
  const { user } = useAuth()
  const [form, setForm] = useState({
    member_id: '',
    trainer_id: user?.id?.toString() ?? '',
    scheduled_at: '',
    duration_minutes: 60,
    notes: '',
    coach_notes: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const memberId = parseInt(form.member_id)
    if (!memberId) {
      setError('Please select a member.')
      return
    }
    if (!form.scheduled_at) {
      setError('Please select a date and time.')
      return
    }
    setLoading(true)
    try {
      await api.createPTSession({
        member_id: memberId,
        trainer_id: form.trainer_id ? parseInt(form.trainer_id) : undefined,
        scheduled_at: new Date(form.scheduled_at).toISOString(),
        duration_minutes: form.duration_minutes,
        notes: form.notes || undefined,
        coach_notes: form.coach_notes || undefined,
      })
      onCreated()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to schedule PT session.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center">
          <h2 className="text-base font-semibold text-white">Direct Schedule PT Session</h2>
          <button onClick={onClose} className="text-neutral-400 hover:text-white transition-colors">
            ✕
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {/* Member Searchable Dropdown */}
          <SearchableSelect
            label="Select Member"
            required
            placeholder="Search & choose member…"
            value={form.member_id ? parseInt(form.member_id) : ''}
            onChange={(id) => setForm((f) => ({ ...f, member_id: id.toString() }))}
            options={memberOptions}
            idColLabel="MEMBER CODE"
            nameColLabel="MEMBER NAME"
          />

          {/* Trainer Searchable Dropdown */}
          <SearchableSelect
            label="Assigned Instructor"
            placeholder="Search & choose coach…"
            value={form.trainer_id ? parseInt(form.trainer_id) : ''}
            onChange={(id) => setForm((f) => ({ ...f, trainer_id: id.toString() }))}
            options={trainerOptions}
            idColLabel="COACH ID"
            nameColLabel="COACH NAME"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="text-xs uppercase tracking-widest text-neutral-400 block mb-1">
                Date & Time *
              </label>
              <input
                required
                type="datetime-local"
                value={form.scheduled_at}
                onChange={(e) => setForm((f) => ({ ...f, scheduled_at: e.target.value }))}
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-red/50 transition-colors"
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-widest text-neutral-400 block mb-1">
                Duration (minutes)
              </label>
              <input
                type="number"
                min={15}
                max={240}
                value={form.duration_minutes}
                onChange={(e) => setForm((f) => ({ ...f, duration_minutes: parseInt(e.target.value) }))}
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-red/50 transition-colors"
              />
            </div>
          </div>

          <div>
            <label className="text-xs uppercase tracking-widest text-neutral-400 block mb-1">
              Session Notes
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-red/50 transition-colors resize-none"
              placeholder="Notes for the member…"
            />
          </div>
          <div>
            <label className="text-xs uppercase tracking-widest text-neutral-400 block mb-1">
              Coach Notes (private)
            </label>
            <textarea
              rows={2}
              value={form.coach_notes}
              onChange={(e) => setForm((f) => ({ ...f, coach_notes: e.target.value }))}
              className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-red/50 transition-colors resize-none"
              placeholder="Internal coach notes…"
            />
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-white/10 text-white/60 hover:text-white text-sm py-2.5 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 bg-red text-white font-semibold text-sm py-2.5 rounded-lg hover:bg-red/80 transition-colors disabled:opacity-50"
            >
              {loading ? 'Scheduling…' : 'Schedule Session'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// Main Page

export function ManagePTSessionsPage() {
  const { user } = useAuth()
  const [sessions, setSessions] = useState<PTSession[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [trainers, setTrainers] = useState<TrainerProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const containerRef = useRef<HTMLDivElement>(null)

  const loadData = async () => {
    setLoading(true)
    try {
      const params = user?.role === 'trainer' ? { trainer_id: user.id, limit: 100 } : { limit: 100 }
      const [sessionsData, membersData, trainersData] = await Promise.all([
        api.getPTSessions(params),
        api.getMembers({ limit: 200 }),
        api.getAvailableTrainers(),
      ])
      setSessions(sessionsData)
      setMembers(membersData)
      setTrainers(trainersData)
    } catch {
      /* silent */
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  useGSAP(() => {
    if (!loading) {
      gsap.from(containerRef.current, {
        opacity: 0,
        y: 20,
        duration: 0.5,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      })
    }
  }, { dependencies: [loading] })

  const memberOptions: SelectOption[] = members.map((m) => ({
    id: m.id,
    codeOrId: m.member_code,
    name: m.full_name,
    subtitle: m.email || m.phone || undefined,
  }))

  const trainerOptions: SelectOption[] = trainers.map((t) => ({
    id: t.id,
    codeOrId: `ID #${t.id}`,
    name: t.full_name,
    subtitle: t.specialties?.slice(0, 2).join(', ') || t.email,
  }))

  const filtered = statusFilter === 'all' ? sessions : sessions.filter((s) => s.status === statusFilter)

  const pendingRequests = sessions.filter((s) => s.status === 'pending')
  const upcoming = sessions.filter((s) => s.status === 'scheduled' || s.status === 'confirmed').length
  const done = sessions.filter((s) => s.status === 'completed').length

  return (
    <div ref={containerRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6 space-y-8">
      <SEO title="PT Sessions" description="Manage personal training sessions at The DGym." noIndex />
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Personal Training</h1>
          <p className="text-sm text-white/50 mt-1">
            Approve booking requests and track 1-on-1 personal training sessions.
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="shrink-0 bg-red text-white text-sm font-semibold px-4 py-2.5 rounded-lg hover:bg-red/80 transition-colors"
        >
          + Schedule PT
        </button>
      </div>

      {/* Pending Requests Alert Banner */}
      {pendingRequests.length > 0 && (
        <div className="bg-amber-400/10 border border-amber-400/30 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-amber-400 animate-pulse shrink-0" />
            <div>
              <p className="text-sm font-bold text-amber-300">
                {pendingRequests.length} Member Booking Request{pendingRequests.length > 1 ? 's' : ''} Awaiting Approval
              </p>
              <p className="text-xs text-amber-300/70 mt-0.5">
                Review and approve or decline incoming member requests.
              </p>
            </div>
          </div>
          <button
            onClick={() => setStatusFilter('pending')}
            className="text-xs bg-amber-400 text-black font-bold px-4 py-2 rounded-lg hover:bg-amber-300 transition-colors self-start md:self-auto shrink-0 uppercase tracking-wider"
          >
            Review Requests
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Pending Approval', value: pendingRequests.length, color: 'text-amber-400' },
          { label: 'Upcoming', value: upcoming, color: 'text-blue-400' },
          { label: 'Completed', value: done, color: 'text-green-400' },
          { label: 'Declined/Cancelled', value: sessions.filter((s) => s.status === 'cancelled' || s.status === 'rejected').length, color: 'text-neutral-400' },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-transparent border border-white/[0.08] rounded-xl p-4">
            <p className="text-xs uppercase tracking-widest text-neutral-400 mb-1">{label}</p>
            <p className={`text-3xl font-bold ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 flex-wrap">
        {['all', 'pending', 'confirmed', 'scheduled', 'completed', 'rejected', 'cancelled', 'no_show'].map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors capitalize ${
              statusFilter === s
                ? 'bg-white/10 text-white border-white/20'
                : 'border-white/10 text-neutral-400 hover:text-white'
            }`}
          >
            {s.replace('_', ' ')}
            {s === 'pending' && pendingRequests.length > 0 && (
              <span className="ml-1.5 px-1.5 py-0.2 rounded-full bg-amber-400 text-black font-bold text-[10px]">
                {pendingRequests.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="bg-transparent border-0 rounded-none">
        {loading ? (
          <div className="p-8 text-center text-neutral-400 text-sm">Loading sessions…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-neutral-400 text-sm">No PT sessions found.</div>
        ) : (
          <CollapsibleTablePreview
            key={statusFilter}
            rowCount={filtered.length}
            itemLabel="PT sessions"
            collapsedMaxHeight={340}
          >
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="whitespace-nowrap">Member</TableHead>
                  <TableHead className="whitespace-nowrap">Trainer</TableHead>
                  <TableHead className="whitespace-nowrap">Scheduled</TableHead>
                  <TableHead className="whitespace-nowrap">Status</TableHead>
                  <TableHead className="text-right whitespace-nowrap">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <AnimatePresence initial={false}>
                  {filtered.map((s, idx) => (
                    <PTRow key={s.id} session={s} index={idx} onUpdate={loadData} />
                  ))}
                </AnimatePresence>
              </TableBody>
            </Table>
          </CollapsibleTablePreview>
        )}
      </div>

      {showCreate && (
        <CreatePTModal
          memberOptions={memberOptions}
          trainerOptions={trainerOptions}
          onClose={() => setShowCreate(false)}
          onCreated={loadData}
        />
      )}
    </div>
  )
}

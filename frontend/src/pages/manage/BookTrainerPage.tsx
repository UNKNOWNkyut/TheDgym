import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { useAuth } from '@/context/AuthContext'
import { SEO } from '@/components/ui/SEO'
import { OFFICIAL_PT_PACKAGES, type OfficialPTPackage } from '@/constants/coaches'
import { api } from '@/services/api'
import type { PTSession, TrainerProfile } from '@/types/auth'

const TIME_SLOTS = [
  '07:00 AM',
  '08:30 AM',
  '10:00 AM',
  '01:00 PM',
  '02:30 PM',
  '04:00 PM',
  '05:30 PM',
  '07:00 PM',
] as const

const DURATION_OPTIONS = [60, 90] as const

const STATUS_BADGES: Record<string, { label: string; style: string }> = {
  pending: {
    label: 'Pending Approval',
    style: 'text-amber-400',
  },
  confirmed: {
    label: 'Confirmed',
    style: 'text-emerald-400',
  },
  scheduled: {
    label: 'Scheduled',
    style: 'text-blue-400',
  },
  rejected: {
    label: 'Declined',
    style: 'text-red-400',
  },
  completed: {
    label: 'Completed',
    style: 'text-emerald-400',
  },
  cancelled: {
    label: 'Cancelled',
    style: 'text-neutral-400',
  },
  no_show: {
    label: 'No Show',
    style: 'text-orange-400',
  },
}

const PAYMENT_BADGES: Record<string, { label: string; style: string }> = {
  paid: {
    label: 'Paid',
    style: 'text-emerald-400',
  },
  pending: {
    label: 'Payment Pending',
    style: 'text-sky-400',
  },
  failed: {
    label: 'Payment Failed',
    style: 'text-red-400',
  },
  unpaid: {
    label: 'Payment Required',
    style: 'text-amber-300',
  },
}

const PENDING_CHECKOUT_STORAGE_KEY = 'dgym_pending_xendit_checkout'

function savePendingCheckout(invoiceId: string, externalId?: string): void {
  try {
    sessionStorage.setItem(
      PENDING_CHECKOUT_STORAGE_KEY,
      JSON.stringify({ invoiceId, externalId: externalId ?? null }),
    )
  } catch {
    // Ignore storage unavailability
  }
}

function toLocalDateInputValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function resolveInitialPackage(packageParam: string | null): OfficialPTPackage {
  if (packageParam) {
    const normalized = packageParam.trim().toLowerCase()
    const match = OFFICIAL_PT_PACKAGES.find((pkg) => pkg.id.toLowerCase() === normalized)
    if (match) return match
  }
  return OFFICIAL_PT_PACKAGES[0]
}

function findPreferredTrainerId(
  trainers: TrainerProfile[],
  pkg: OfficialPTPackage,
): number | null {
  if (trainers.length === 0) return null
  const labelLower = pkg.coachesLabel.toLowerCase()
  const preferred = trainers.find((trainer) =>
    labelLower.includes(trainer.full_name.trim().toLowerCase()),
  )
  return preferred ? preferred.id : trainers[0].id
}

function buildSlotDate(dateStr: string, slot: string): Date | null {
  const dateParts = dateStr.split('-').map(Number)
  if (dateParts.length !== 3 || dateParts.some((n) => !Number.isFinite(n))) {
    return null
  }
  const [year, month, day] = dateParts

  const [time, period] = slot.split(' ')
  if (!time || !period) return null
  const [rawH, rawM] = time.split(':').map(Number)
  if (!Number.isFinite(rawH) || !Number.isFinite(rawM)) return null

  let hours = rawH
  if (period === 'PM' && hours < 12) hours += 12
  if (period === 'AM' && hours === 12) hours = 0

  const constructed = new Date(year, month - 1, day, hours, rawM, 0, 0)
  if (Number.isNaN(constructed.getTime())) return null
  return constructed
}

export function BookTrainerPage() {
  const { user } = useAuth()

  if (user && (user.role === 'user' || (user.role === 'member' && !user.has_active_membership))) {
    return <Navigate to="/dashboard" replace />
  }

  return <BookTrainerContent />
}

function BookTrainerContent() {
  const [searchParams] = useSearchParams()
  const initialPackage = resolveInitialPackage(searchParams.get('package'))

  const [trainers, setTrainers] = useState<TrainerProfile[]>([])
  const [myBookings, setMyBookings] = useState<PTSession[]>([])
  const [selectedTrainer, setSelectedTrainer] = useState<number | null>(null)
  const [minDate] = useState<string>(() => toLocalDateInputValue(new Date()))
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    return toLocalDateInputValue(tomorrow)
  })
  const [selectedSlot, setSelectedSlot] = useState<string>(TIME_SLOTS[0])
  const [selectedPackageId, setSelectedPackageId] = useState<string>(initialPackage.id)
  const [duration, setDuration] = useState<number>(initialPackage.durationMinutes)
  const [notes, setNotes] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [payingId, setPayingId] = useState<number | null>(null)
  const [cancellingId, setCancellingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'book' | 'history'>(() =>
    searchParams.get('tab') === 'history' ? 'history' : 'book',
  )

  const selectedPkg =
    OFFICIAL_PT_PACKAGES.find((p) => p.id === selectedPackageId) ?? OFFICIAL_PT_PACKAGES[0]

  const containerRef = useRef<HTMLDivElement>(null)
  const initialPackageRef = useRef(initialPackage)

  useEffect(() => {
    let active = true
    Promise.all([api.getAvailableTrainers(), api.getMyBookings()])
      .then(([trainersData, bookingsData]) => {
        if (!active) return
        setTrainers(trainersData)
        setMyBookings(bookingsData)
        setSelectedTrainer((prev) => prev ?? findPreferredTrainerId(trainersData, initialPackageRef.current))
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Failed to load booking details.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useGSAP(
    () => {
      if (loading || !containerRef.current) return
      gsap.from(containerRef.current, {
        opacity: 0,
        y: 16,
        duration: 0.45,
        ease: 'power2.out',
      })
    },
    { scope: containerRef, dependencies: [loading] },
  )

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedTrainer) {
      setError('Please choose an instructor.')
      return
    }
    if (!selectedDate) {
      setError('Please choose a preferred date.')
      return
    }

    const bookingDate = buildSlotDate(selectedDate, selectedSlot)
    if (!bookingDate) {
      setError('Invalid date or time slot selected.')
      return
    }
    if (bookingDate.getTime() <= Date.now()) {
      setError('Please select a future date and time slot.')
      return
    }

    setSubmitting(true)
    setError(null)
    setSuccessMsg(null)

    try {
      const res = await api.createPTPaymentCheckout({
        trainer_id: selectedTrainer,
        package_id: selectedPackageId,
        scheduled_at: bookingDate.toISOString(),
        duration_minutes: duration,
        notes: notes.trim() || undefined,
      })

      if (res?.invoice_url) {
        if (res.invoice_id) {
          savePendingCheckout(res.invoice_id, res.external_id)
        }
        window.location.assign(res.invoice_url)
        return
      }

      setSuccessMsg('Your booking request has been created. Complete payment in My Bookings.')
      setNotes('')
      const updatedBookings = await api.getMyBookings()
      setMyBookings(updatedBookings)
      setActiveTab('history')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to initiate PT checkout.')
    } finally {
      setSubmitting(false)
    }
  }

  const handlePayBooking = async (booking: PTSession) => {
    setPayingId(booking.id)
    setError(null)
    try {
      const res = await api.createPTPaymentCheckout({
        pt_session_id: booking.id,
        package_id: booking.package_id || undefined,
      })
      if (res?.invoice_url) {
        if (res.invoice_id) {
          savePendingCheckout(res.invoice_id, res.external_id)
        }
        window.location.assign(res.invoice_url)
        return
      }
      setError('Failed to generate payment checkout URL. Please try again.')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to initiate PT payment.')
    } finally {
      setPayingId(null)
    }
  }

  const handleCancelBooking = async (sessionId: number) => {
    setCancellingId(sessionId)
    setError(null)
    try {
      await api.cancelPTSession(sessionId)
      const updated = await api.getMyBookings()
      setMyBookings(updated)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to cancel session.')
    } finally {
      setCancellingId(null)
    }
  }

  return (
    <div ref={containerRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6 space-y-8">
      <SEO title="Book a Trainer" description="Schedule 1-on-1 personal training sessions at The DGym." noIndex />
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/8 pb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
            Book a Fitness Instructor
          </h1>
          <p className="text-sm text-white/60 mt-1">
            Choose your certified coach, select a slot, and submit your 1-on-1 session request.
          </p>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex bg-white/5 p-1 rounded-xl border border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('book')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${
              activeTab === 'book'
                ? 'bg-red text-white shadow-sm'
                : 'text-white/60 hover:text-white'
            }`}
          >
            New Booking
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'history'
                ? 'bg-red text-white shadow-sm'
                : 'text-white/60 hover:text-white'
            }`}
          >
            My Bookings
            {myBookings.some((b) => b.status === 'pending') && (
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red/10 border border-red/20 text-red-400 text-sm">
          {error}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="p-4 rounded-xl bg-green-400/10 border border-green-400/20 text-green-400 text-sm font-medium"
        >
          {successMsg}
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center text-white/50 text-sm">
          Loading coaches and schedules…
        </div>
      ) : activeTab === 'book' ? (
        <form onSubmit={handleSubmit} className="space-y-8">
          {/* STEP 1: View & Choose Instructor */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-red/20 text-red text-xs font-bold flex items-center justify-center border border-red/30">
                1
              </span>
              <h2 className="text-base font-semibold text-white">Choose Your Instructor</h2>
            </div>

            {trainers.length === 0 ? (
              <div className="rounded-2xl p-6 border border-white/[0.08] bg-transparent text-sm text-white/60">
                No active fitness instructors are available for online booking right now. Please contact
                front desk staff for assistance.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {trainers.map((t) => {
                  const isSelected = selectedTrainer === t.id
                  return (
                    <button
                      type="button"
                      key={t.id}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedTrainer(t.id)}
                      className={`cursor-pointer rounded-2xl p-5 border transition-all text-left w-full ${
                        isSelected
                          ? 'bg-red/10 border-red/40 ring-1 ring-red/40'
                          : 'bg-transparent border-white/[0.08] hover:border-white/20 hover:bg-white/[0.02]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-white font-bold text-sm uppercase shrink-0">
                            {t.full_name.slice(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-white truncate">{t.full_name}</h3>
                            <p className="text-xs text-white/50 truncate">{t.email}</p>
                          </div>
                        </div>
                        <span
                          className={`text-xs px-2.5 py-1 rounded-full border uppercase tracking-wider font-semibold shrink-0 ${
                            isSelected
                              ? 'bg-red text-white border-red'
                              : 'bg-white/5 text-white/55 border-white/10'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </span>
                      </div>

                      <p className="text-xs text-white/65 line-clamp-2 mt-2 leading-relaxed">
                        {t.bio ||
                          'Certified fitness coach specializing in strength and body recomposition.'}
                      </p>

                      <div className="flex flex-wrap gap-1.5 mt-3">
                        {t.specialties.map((spec) => (
                          <span
                            key={spec}
                            className="text-[10px] uppercase tracking-wider text-white/75 bg-transparent border-0"
                          >
                            {spec}
                          </span>
                        ))}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* STEP 2: PT Session & Schedule */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-red/20 text-red text-xs font-bold flex items-center justify-center border border-red/30">
                2
              </span>
              <h2 className="text-base font-semibold text-white">PT Session</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {OFFICIAL_PT_PACKAGES.map((pkg) => {
                const isPkgSelected = selectedPackageId === pkg.id
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    aria-pressed={isPkgSelected}
                    onClick={() => {
                      setSelectedPackageId(pkg.id)
                      setDuration(pkg.durationMinutes)
                    }}
                    className={`rounded-2xl p-4 border text-left transition-all cursor-pointer ${
                      isPkgSelected
                        ? 'bg-red/10 border-red/40 ring-1 ring-red/40'
                        : 'bg-transparent border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[11px] uppercase tracking-wider text-red font-semibold">
                        PT Package
                      </span>
                      <span className="text-[11px] text-white/50">
                        {pkg.durationMinutes} mins
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-bold text-white">{pkg.name}</p>
                      <span className="text-sm font-extrabold text-white shrink-0 tabular-nums">
                        {pkg.priceFormatted}
                      </span>
                    </div>
                    <p className="text-xs text-white/55 mt-1">{pkg.coachesLabel}</p>
                  </button>
                )
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-transparent p-6 rounded-2xl border border-white/[0.08]">
              <div>
                <label
                  htmlFor="booking-preferred-date"
                  className="text-xs uppercase tracking-widest text-white/50 block mb-2"
                >
                  Preferred Date
                </label>
                <input
                  id="booking-preferred-date"
                  type="date"
                  required
                  min={minDate}
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-red/50 transition-colors"
                />
                <p className="text-xs text-neutral-400 mt-2">
                  Select a future date and time slot for instructor confirmation.
                </p>
              </div>

              <div>
                <span className="text-xs uppercase tracking-widest text-white/50 block mb-2">
                  Duration
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {DURATION_OPTIONS.map((d) => (
                    <button
                      type="button"
                      key={d}
                      aria-pressed={duration === d}
                      onClick={() => setDuration(d)}
                      className={`py-3 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                        duration === d
                          ? 'bg-red/10 border-red/40 text-red font-bold'
                          : 'bg-white/5 border-white/10 text-white/60 hover:text-white'
                      }`}
                    >
                      {d} Minutes
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-2">
                <span className="text-xs uppercase tracking-widest text-white/50 block mb-2">
                  Available Time Slots
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {TIME_SLOTS.map((slot) => {
                    const isSlotSelected = selectedSlot === slot
                    return (
                      <button
                        type="button"
                        key={slot}
                        aria-pressed={isSlotSelected}
                        onClick={() => setSelectedSlot(slot)}
                        className={`py-2.5 px-3 rounded-xl border text-xs transition-all text-center cursor-pointer ${
                          isSlotSelected
                            ? 'bg-red text-white border-red font-bold shadow-sm'
                            : 'bg-white/5 border-white/10 text-white/75 hover:text-white hover:border-white/20'
                        }`}
                      >
                        {slot}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* STEP 3: Goals & Notes */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-red/20 text-red text-xs font-bold flex items-center justify-center border border-red/30">
                3
              </span>
              <h2 className="text-base font-semibold text-white">Focus &amp; Training Goals</h2>
            </div>

            <div className="bg-transparent p-6 rounded-2xl border border-white/[0.08]">
              <label
                htmlFor="booking-notes"
                className="text-xs uppercase tracking-widest text-white/50 block mb-2"
              >
                Session Goals / Remarks (Optional)
              </label>
              <textarea
                id="booking-notes"
                rows={3}
                maxLength={850}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Form check for Barbell Squat, pre-competition tune-up, or boxing footwork focus..."
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-neutral-400 focus:outline-none focus:border-red/50 transition-colors resize-none"
              />
            </div>
          </div>

          {/* Submit Action */}
          <div className="pt-2 space-y-2">
            <button
              type="submit"
              disabled={submitting || trainers.length === 0}
              className="w-full md:w-auto bg-red hover:bg-red/80 text-white font-bold px-8 py-3.5 rounded-xl text-sm transition-all shadow-lg hover:shadow-red/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting
                ? 'Redirecting to Payment…'
                : `Proceed to Payment (${selectedPkg.priceFormatted})`}
            </button>
            <p className="text-xs text-white/50">
              Secure checkout via GCash, Maya, QR Ph, or Cards. Your coach is notified immediately once payment clears.
            </p>
          </div>
        </form>
      ) : (
        /* MY BOOKINGS & STATUS LIST */
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">Your Bookings &amp; Status</h2>
            <button
              type="button"
              onClick={() => setActiveTab('book')}
              className="text-xs text-red hover:underline uppercase tracking-wider cursor-pointer"
            >
              + Book Another Session
            </button>
          </div>

          {myBookings.length === 0 ? (
            <div className="bg-transparent border border-white/[0.08] rounded-2xl p-12 text-center text-white/50">
              <p className="text-sm font-medium text-white mb-1">No bookings recorded yet.</p>
              <p className="text-xs text-white/50 mb-4">
                Select your fitness instructor and submit your first booking request.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('book')}
                className="bg-red text-white text-xs font-semibold px-4 py-2 rounded-lg hover:bg-red/80 transition-colors cursor-pointer"
              >
                Book Now
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myBookings.map((b) => {
                const badge = STATUS_BADGES[b.status] || {
                  label: b.status,
                  style: 'text-white/50 bg-white/5 border-white/10',
                }
                const paymentState = b.payment_status || 'unpaid'
                const payBadge = PAYMENT_BADGES[paymentState] || PAYMENT_BADGES.unpaid
                const priceNum = Number(b.price_php || 0)
                const formattedPrice =
                  priceNum > 0 ? `₱${priceNum.toLocaleString('en-PH')}` : null

                const canCancel =
                  b.payment_status !== 'paid' &&
                  (b.status === 'pending' || b.status === 'confirmed' || b.status === 'scheduled')
                const canPay =
                  b.payment_status !== 'paid' &&
                  b.status !== 'cancelled' &&
                  b.status !== 'rejected' &&
                  b.status !== 'completed'
                const isCancelling = cancellingId === b.id
                const isPaying = payingId === b.id

                return (
                  <div
                    key={b.id}
                    className="bg-transparent border border-white/[0.08] rounded-2xl p-5 hover:border-white/20 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span
                          className={`text-xs font-semibold uppercase tracking-wider bg-transparent border-0 ${badge.style}`}
                        >
                          {badge.label}
                        </span>
                        <span
                          className={`text-xs font-semibold uppercase tracking-wider bg-transparent border-0 ${payBadge.style}`}
                        >
                          {paymentState === 'paid' && formattedPrice
                            ? `Paid • ${formattedPrice}`
                            : payBadge.label}
                        </span>
                        <span className="text-xs text-white/50">Booking #{b.id}</span>
                      </div>

                      <h3 className="text-base font-bold text-white">
                        {b.trainer_name ? `Coach: ${b.trainer_name}` : 'Instructor Assigned'}
                        {b.package_name ? (
                          <span className="text-xs font-medium text-white/60 ml-2">
                            • {b.package_name}
                          </span>
                        ) : null}
                      </h3>

                      <p className="text-xs text-white/60">
                        {new Date(b.scheduled_at).toLocaleDateString('en-PH', {
                          weekday: 'long',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}{' '}
                        at{' '}
                        {new Date(b.scheduled_at).toLocaleTimeString('en-PH', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        ({b.duration_minutes} mins)
                      </p>

                      {b.notes && <p className="text-xs text-white/60 italic mt-1">&quot;{b.notes}&quot;</p>}

                      {b.rejection_reason && (
                        <div className="p-2.5 rounded-lg bg-red/10 border border-red/20 text-xs text-red-400 mt-2">
                          <span className="font-bold">Declined reason: </span>
                          {b.rejection_reason}
                        </div>
                      )}

                      {b.coach_notes && (
                        <div className="p-2.5 rounded-lg bg-green-400/10 border border-green-400/20 text-xs text-green-400 mt-2">
                          <span className="font-bold">Coach remarks: </span>
                          {b.coach_notes}
                        </div>
                      )}
                    </div>

                    {(canPay || canCancel) && (
                      <div className="shrink-0 pt-2 md:pt-0 flex items-center gap-2 flex-wrap">
                        {canPay && (
                          <button
                            type="button"
                            disabled={isPaying || isCancelling}
                            onClick={() => void handlePayBooking(b)}
                            className="text-xs bg-red hover:bg-red/85 text-white font-semibold px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isPaying
                              ? 'Redirecting…'
                              : paymentState === 'failed' || paymentState === 'pending'
                                ? 'Retry Payment'
                                : formattedPrice
                                  ? `Pay Now (${formattedPrice})`
                                  : 'Pay Now'}
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            disabled={isCancelling || isPaying}
                            onClick={() => handleCancelBooking(b.id)}
                            className="bg-transparent border-0 px-0 py-1 rounded-sm text-xs font-medium text-zinc-900 dark:text-white hover:text-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isCancelling ? 'Cancelling…' : 'Cancel Booking'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

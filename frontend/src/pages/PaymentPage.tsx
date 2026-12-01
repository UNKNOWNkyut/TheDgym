import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react'
import { SEO } from '@/components/ui/SEO'
import { Badge } from '@/components/ui/Badge'
import { useDotTheme } from '@/components/ui/dot-pattern'
import {
  authPrimaryPillBtnClass,
  authSecondaryPillBtnClass,
} from '@/components/auth/onboardingStyles'
import { useAuth } from '@/context/AuthContext'
import { ALL_PUBLIC_PLANS, getPublicPlanBySlug, type PlanSlug } from '@/constants/plans'
import { api } from '@/services/api'
import type { PaymentVerifyResponse } from '@/types/auth'

const PENDING_CHECKOUT_STORAGE_KEY = 'dgym_pending_xendit_checkout'
const FRONT_DESK_ONLY_SLUGS = new Set<PlanSlug>(['student-monthly', 'senior-pwd-monthly'])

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

function readPendingCheckoutId(externalIdParam: string | null): string | null {
  try {
    const raw = sessionStorage.getItem(PENDING_CHECKOUT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { invoiceId?: unknown; externalId?: unknown }
    if (typeof parsed.invoiceId !== 'string' || !parsed.invoiceId.trim()) return null
    if (externalIdParam && parsed.externalId && parsed.externalId !== externalIdParam) {
      return null
    }
    return parsed.invoiceId
  } catch {
    return null
  }
}

function clearPendingCheckout(): void {
  try {
    sessionStorage.removeItem(PENDING_CHECKOUT_STORAGE_KEY)
  } catch {
    // Ignore storage unavailability
  }
}

export function PaymentPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { user, isAuthenticated, isLoading: isAuthLoading, refreshUser } = useAuth()
  const containerRef = useRef<HTMLDivElement>(null)
  const verifiedLookupRef = useRef<string | null>(null)

  const statusParam = searchParams.get('status')
  const typeParam = searchParams.get('type')
  const ptSessionIdParam = searchParams.get('pt_session_id')
  const invoiceIdParam = searchParams.get('invoice_id')
  const externalIdParam = searchParams.get('external_id')
  const selectedSlug = searchParams.get('plan') || 'monthly'

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Verification state for redirected returns
  const [isVerifying, setIsVerifying] = useState<boolean>(false)
  const [verifyResult, setVerifyResult] = useState<PaymentVerifyResponse | null>(null)
  const [verifyError, setVerifyError] = useState<string | null>(null)

  const isPTPayment =
    typeParam === 'pt' ||
    Boolean(externalIdParam?.startsWith('DGMPT-')) ||
    verifyResult?.payment_type === 'pt_session'

  const activePlan = getPublicPlanBySlug(selectedSlug) ?? ALL_PUBLIC_PLANS[1] // Default to Monthly
  const isFrontDeskOnly = FRONT_DESK_ONLY_SLUGS.has(activePlan.slug)
  const lookupId = invoiceIdParam || externalIdParam || readPendingCheckoutId(externalIdParam)

  const backPath =
    isPTPayment && isAuthenticated
      ? '/dashboard/book?tab=history'
      : isAuthenticated
        ? '/dashboard'
        : '/membership'
  const backLabel =
    isPTPayment && isAuthenticated
      ? 'Back to PT Bookings'
      : isAuthenticated
        ? 'Back to Athlete Portal'
        : 'Back to Membership Plans'

  useGSAP(
    () => {
      if (!containerRef.current) return
      gsap.fromTo(
        containerRef.current,
        { opacity: 0, y: 20 },
        { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out' },
      )
    },
    { scope: containerRef, dependencies: [statusParam] },
  )

  const verifyCheckout = useCallback(
    async (targetId: string, isActiveCheck?: () => boolean) => {
      setIsVerifying(true)
      setVerifyError(null)
      try {
        const res = await api.verifyPayment(targetId)
        if (isActiveCheck && !isActiveCheck()) return
        setVerifyResult(res)
        if (res.membership_activated || res.pt_payment_confirmed) {
          clearPendingCheckout()
          if (res.membership_activated) {
            await refreshUser()
          }
        }
      } catch (err) {
        if (isActiveCheck && !isActiveCheck()) return
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to verify payment status with gateway.'
        setVerifyError(msg)
      } finally {
        if (!isActiveCheck || isActiveCheck()) {
          setIsVerifying(false)
        }
      }
    },
    [refreshUser],
  )

  // Clear pending checkout marker when user cancels or checkout fails
  useEffect(() => {
    if (statusParam === 'failed') {
      clearPendingCheckout()
    }
  }, [statusParam])

  // Auto-verify if returning from Xendit checkout
  useEffect(() => {
    if (statusParam !== 'success' || isAuthLoading || !isAuthenticated || !lookupId) {
      return
    }
    if (verifiedLookupRef.current === lookupId) {
      return
    }
    verifiedLookupRef.current = lookupId
    let isMounted = true
    void verifyCheckout(lookupId, () => isMounted)
    return () => {
      isMounted = false
    }
  }, [statusParam, isAuthLoading, isAuthenticated, lookupId, verifyCheckout])

  const handleCheckout = async () => {
    if (!isAuthenticated || isFrontDeskOnly) return
    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      const res = await api.createPaymentCheckout({
        plan_slug: activePlan.slug,
      })

      if (res?.invoice_url) {
        if (res.invoice_id) {
          savePendingCheckout(res.invoice_id, res.external_id)
        }
        // Redirect to Xendit's secure hosted payment page
        window.location.assign(res.invoice_url)
      } else {
        setErrorMessage('Failed to generate checkout invoice. Please try again.')
        setIsSubmitting(false)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to payment gateway.'
      setErrorMessage(msg)
      setIsSubmitting(false)
    }
  }

  const handleRetryPTCheckout = async () => {
    const parsedSessionId = Number(ptSessionIdParam)
    if (!isAuthenticated || !Number.isInteger(parsedSessionId) || parsedSessionId <= 0) {
      navigate('/dashboard/book?tab=history')
      return
    }
    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      const res = await api.createPTPaymentCheckout({
        pt_session_id: parsedSessionId,
      })
      if (res?.invoice_url) {
        if (res.invoice_id) {
          savePendingCheckout(res.invoice_id, res.external_id)
        }
        window.location.assign(res.invoice_url)
        return
      }
      setErrorMessage('Failed to generate PT checkout invoice. Please try again.')
      setIsSubmitting(false)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to initiate PT checkout.'
      setErrorMessage(msg)
      setIsSubmitting(false)
    }
  }

  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const logoSrc = isLight ? '/assets/logos/thedgym-light.png' : '/assets/logos/thedgym.png'

  const cardShellCls = isLight
    ? 'rounded-3xl border border-zinc-900/15 bg-[#F5F4F0] text-zinc-950 p-7 sm:p-10 space-y-7 shadow-[0_24px_70px_rgba(0,0,0,0.08)] transition-colors duration-300'
    : 'rounded-3xl border border-white/10 bg-[#121214] text-zinc-50 p-7 sm:p-10 space-y-7 shadow-[0_24px_80px_rgba(0,0,0,0.65)] transition-colors duration-300'
  const innerPanelCls = isLight
    ? 'rounded-2xl border border-zinc-900/12 bg-white'
    : 'rounded-2xl border border-white/10 bg-[#0B0B0D]'
  const headingCls = isLight ? 'text-zinc-950' : 'text-zinc-50'
  const mutedTextCls = isLight ? 'text-zinc-600' : 'text-zinc-400'
  const subtleDividerCls = isLight ? 'border-zinc-900/10' : 'border-white/10'
  const primaryPillBtn = authPrimaryPillBtnClass(isLight)
  const secondaryPillBtn = authSecondaryPillBtnClass(isLight)
  const crimsonPillBtn = [
    'h-12 w-full rounded-full px-6 bg-red hover:bg-red-hover text-white text-sm font-semibold',
    'inline-flex items-center justify-center gap-2 transition-colors duration-200 cursor-pointer',
    'shadow-[0_8px_24px_rgba(229,9,19,0.28)] disabled:opacity-45 disabled:cursor-not-allowed',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2',
    isLight ? 'focus-visible:ring-offset-[#F5F4F0]' : 'focus-visible:ring-offset-[#121214]',
  ].join(' ')
  const errorBannerCls = isLight
    ? 'flex items-start gap-2.5 px-4 py-3 rounded-2xl border border-red/30 bg-red/8 text-red-800 text-xs sm:text-sm'
    : 'flex items-start gap-2.5 px-4 py-3 rounded-2xl border border-red/30 bg-red/10 text-red-100 text-xs sm:text-sm'
  const warningBannerCls = isLight
    ? 'p-4 rounded-2xl border border-amber-600/25 bg-amber-500/10 text-amber-950 text-xs space-y-1.5'
    : 'p-4 rounded-2xl border border-amber-500/25 bg-amber-500/8 text-amber-200 text-xs space-y-1.5'

  const renderBrandHeader = () => (
    <div className="text-center">
      <Link to="/" aria-label="The DGym Home" className="inline-flex items-center">
        <img
          src={logoSrc}
          alt="The DGym"
          width={140}
          height={44}
          className="h-10 w-auto mx-auto object-contain"
        />
      </Link>
    </div>
  )

  return (
    <>
      <SEO
        title="Checkout & Payment"
        description="Secure online membership payment via GCash, Maya, QR Ph, & Cards for The DGym Rosario, Batangas."
      />

      <section className="min-h-[calc(100vh-5rem)] flex flex-col items-center justify-center py-8 sm:py-12 px-4 sm:px-6">
        <div ref={containerRef} className="relative z-10 w-full max-w-2xl space-y-5">
          <Link
            to={backPath}
            className={`inline-flex items-center gap-2 text-xs font-medium tracking-wide transition-colors ${
              isLight ? 'text-zinc-600 hover:text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{backLabel}</span>
          </Link>

          {/* CASE 1: RETURN FROM PAYMENT CHECKOUT */}
          {statusParam === 'success' ? (
            (() => {
              const isConfirmed = Boolean(
                verifyResult?.membership_activated || verifyResult?.pt_payment_confirmed,
              )
              const isPendingGateway = Boolean(verifyResult && !isConfirmed)
              const needsSignIn = !isAuthLoading && !isAuthenticated
              const isChecking = isAuthLoading || isVerifying
              const redirectTarget = `${location.pathname}${location.search}`

              const iconBoxCls = isConfirmed
                ? isLight
                  ? 'border-emerald-600/25 bg-emerald-500/12 text-emerald-700'
                  : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
                : isChecking
                  ? isLight
                    ? 'border-sky-600/25 bg-sky-500/12 text-sky-700'
                    : 'border-sky-500/25 bg-sky-500/10 text-sky-400'
                  : isLight
                    ? 'border-amber-600/25 bg-amber-500/12 text-amber-700'
                    : 'border-amber-500/25 bg-amber-500/10 text-amber-400'

              const statusEyebrowCls = isConfirmed
                ? isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-400'
                : isChecking
                  ? isLight
                    ? 'text-sky-700'
                    : 'text-sky-400'
                  : isLight
                    ? 'text-amber-700'
                    : 'text-amber-400'

              const statusEyebrowText = isConfirmed
                ? isPTPayment
                  ? 'PT Booking Paid • Verified'
                  : 'Transaction Verified'
                : isChecking
                  ? 'Gateway Verification In Progress'
                  : isPendingGateway
                    ? `Gateway Status: ${verifyResult?.invoice_status || 'PENDING'}`
                    : 'Verification Required'

              const statusHeadingText = isChecking
                ? 'Verifying Payment...'
                : isConfirmed
                  ? isPTPayment
                    ? 'PT Payment Confirmed!'
                    : 'Payment Confirmed!'
                  : isPendingGateway
                    ? 'Payment Pending Settlement'
                    : needsSignIn
                      ? 'Sign In to Verify Payment'
                      : 'Unable to Confirm Payment'

              const statusBodyText = isChecking
                ? 'Confirming your transaction with our payment gateway. Please wait a moment...'
                : isConfirmed
                  ? isPTPayment
                    ? 'Your personal training package payment has been verified and recorded. Your assigned coach has been notified to confirm your schedule.'
                    : 'Your membership pass has been activated in the system. Your active plan details are now available in your member portal.'
                  : isPendingGateway
                    ? 'Our payment gateway has not marked this invoice as paid yet. If you completed the payment just now, check again in a few seconds.'
                    : needsSignIn
                      ? isPTPayment
                        ? 'Please sign in to your account so we can securely verify your invoice and confirm your PT booking.'
                        : 'Please sign in to your account so we can securely verify your invoice and activate your membership pass.'
                      : verifyError ||
                        'Missing a verifiable invoice reference for this redirect. Please retry verification or start checkout again.'

              return (
                <div className={cardShellCls}>
                  {renderBrandHeader()}

                  <div className="text-center space-y-4">
                    <div
                      className={`w-16 h-16 rounded-2xl border flex items-center justify-center mx-auto ${iconBoxCls}`}
                    >
                      {isChecking ? (
                        <Loader2 className="w-8 h-8 animate-spin" />
                      ) : isConfirmed ? (
                        <CheckCircle2 className="w-8 h-8" />
                      ) : isPendingGateway ? (
                        <Clock className="w-8 h-8" />
                      ) : (
                        <AlertCircle className="w-8 h-8" />
                      )}
                    </div>

                    <div className="space-y-2 max-w-md mx-auto">
                      <span
                        className={`text-xs font-semibold uppercase tracking-widest ${statusEyebrowCls}`}
                      >
                        {statusEyebrowText}
                      </span>
                      <h1 className={`text-2xl sm:text-[1.85rem] font-semibold tracking-tight ${headingCls}`}>
                        {statusHeadingText}
                      </h1>
                      <p className={`text-sm leading-relaxed ${mutedTextCls}`}>{statusBodyText}</p>
                    </div>
                  </div>

                  {/* Status summary panel */}
                  <div className={`${innerPanelCls} p-5 space-y-3`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className={`uppercase tracking-widest ${mutedTextCls}`}>
                        {isPTPayment ? 'Payment Status' : 'Activation Status'}
                      </span>
                      {isChecking ? (
                        <Badge variant="info">Checking Gateway</Badge>
                      ) : isConfirmed ? (
                        <Badge variant="success">
                          {isPTPayment ? 'Paid & Recorded' : 'Active & Ready'}
                        </Badge>
                      ) : isPendingGateway ? (
                        <Badge variant="warning">{verifyResult?.invoice_status || 'Pending'}</Badge>
                      ) : (
                        <Badge variant="danger">Unverified</Badge>
                      )}
                    </div>
                    {verifyResult?.package_name && (
                      <div className="flex items-center justify-between text-xs">
                        <span className={`uppercase tracking-widest ${mutedTextCls}`}>PT Package</span>
                        <span className={`font-medium ${headingCls}`}>{verifyResult.package_name}</span>
                      </div>
                    )}
                    {verifyResult?.trainer_name && (
                      <div className="flex items-center justify-between text-xs">
                        <span className={`uppercase tracking-widest ${mutedTextCls}`}>Assigned Coach</span>
                        <span className={`font-medium ${headingCls}`}>{verifyResult.trainer_name}</span>
                      </div>
                    )}
                    {verifyResult?.amount !== undefined && (
                      <div className="flex items-center justify-between text-xs">
                        <span className={`uppercase tracking-widest ${mutedTextCls}`}>Invoice Amount</span>
                        <span className={`font-semibold tabular-nums ${headingCls}`}>
                          ₱{Number(verifyResult.amount).toLocaleString()}
                        </span>
                      </div>
                    )}
                    {(externalIdParam || verifyResult?.invoice_id) && (
                      <div className="flex items-center justify-between text-xs gap-4">
                        <span className={`uppercase tracking-widest ${mutedTextCls}`}>Reference Code</span>
                        <span className={`font-mono truncate ${mutedTextCls}`}>
                          {externalIdParam || verifyResult?.invoice_id}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3">
                    {isConfirmed ? (
                      isPTPayment ? (
                        <>
                          <Link
                            to="/dashboard/book?tab=history"
                            className={`${primaryPillBtn} w-full sm:w-auto`}
                          >
                            View My PT Bookings
                          </Link>
                          <Link to="/dashboard" className={`${secondaryPillBtn} w-full sm:w-auto`}>
                            Go to Athlete Portal
                          </Link>
                        </>
                      ) : (
                        <>
                          <Link to="/dashboard" className={`${primaryPillBtn} w-full sm:w-auto`}>
                            Go to Athlete Portal
                          </Link>
                          <Link to="/membership" className={`${secondaryPillBtn} w-full sm:w-auto`}>
                            View All Plans
                          </Link>
                        </>
                      )
                    ) : needsSignIn ? (
                      <Link
                        to={`/login?redirect=${encodeURIComponent(redirectTarget)}`}
                        className={`${primaryPillBtn} w-full sm:w-auto`}
                      >
                        Sign In to Verify
                      </Link>
                    ) : (
                      <>
                        {lookupId && (
                          <button
                            type="button"
                            disabled={isVerifying}
                            onClick={() => void verifyCheckout(lookupId)}
                            className={`${primaryPillBtn} w-full sm:w-auto`}
                          >
                            {isVerifying && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>{isPendingGateway ? 'Check Status Again' : 'Retry Verification'}</span>
                          </button>
                        )}
                        {isPTPayment ? (
                          <Link
                            to="/dashboard/book?tab=history"
                            className={`${secondaryPillBtn} w-full sm:w-auto`}
                          >
                            Back to PT Bookings
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSearchParams({ plan: activePlan.slug })}
                            className={`${secondaryPillBtn} w-full sm:w-auto`}
                          >
                            Back to Checkout
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )
            })()
          ) : statusParam === 'failed' ? (
            /* CASE 2: FAILED OR CANCELLED CHECKOUT */
            <div className={cardShellCls}>
              {renderBrandHeader()}

              <div className="text-center space-y-4">
                <div
                  className={`w-16 h-16 rounded-2xl border flex items-center justify-center mx-auto ${
                    isLight
                      ? 'border-red/30 bg-red/8 text-red-700'
                      : 'border-red/30 bg-red/10 text-red-400'
                  }`}
                >
                  <AlertCircle className="w-8 h-8" />
                </div>

                <div className="space-y-2 max-w-md mx-auto">
                  <h1 className={`text-2xl sm:text-[1.85rem] font-semibold tracking-tight ${headingCls}`}>
                    Checkout Cancelled
                  </h1>
                  <p className={`text-sm leading-relaxed ${mutedTextCls}`}>
                    {isPTPayment
                      ? 'Your PT payment session was cancelled or expired. Your booking slot remains saved—you can retry payment anytime from My Bookings.'
                      : 'The payment session was cancelled or timed out. No amount has been deducted from your account.'}
                  </p>
                </div>
              </div>

              {errorMessage && (
                <div role="alert" className={errorBannerCls}>
                  <AlertCircle className="w-4 h-4 shrink-0 text-red mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3">
                {isPTPayment ? (
                  <>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleRetryPTCheckout()}
                      className={`${crimsonPillBtn} sm:w-auto`}
                    >
                      {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Retry PT Payment</span>
                    </button>
                    <Link
                      to="/dashboard/book?tab=history"
                      className={`${secondaryPillBtn} w-full sm:w-auto`}
                    >
                      Back to PT Bookings
                    </Link>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setSearchParams({ plan: activePlan.slug })}
                      className={`${primaryPillBtn} w-full sm:w-auto`}
                    >
                      Try Again
                    </button>
                    <Link to="/membership" className={`${secondaryPillBtn} w-full sm:w-auto`}>
                      Back to Plans
                    </Link>
                  </>
                )}
              </div>
            </div>
          ) : (
            /* CASE 3: ACTIVE CHECKOUT INTERFACE */
            <div className={cardShellCls}>
              {renderBrandHeader()}

              {/* Header Title */}
              <div
                className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-5 border-b ${subtleDividerCls}`}
              >
                <div>
                  <h1 className={`text-2xl sm:text-[1.85rem] font-semibold tracking-tight ${headingCls}`}>
                    Membership Activation
                  </h1>
                  <p className={`text-xs sm:text-sm mt-1 ${mutedTextCls}`}>
                    Choose your pass and complete payment online.
                  </p>
                </div>
                <div className={`inline-flex items-center gap-2 text-xs shrink-0 ${mutedTextCls}`}>
                  <ShieldCheck
                    className={`w-4 h-4 ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}
                  />
                  <span>Secure Payment Gateway</span>
                </div>
              </div>

              {/* Plan Switcher Cards */}
              <div className="space-y-2.5">
                <span className={`block text-xs uppercase tracking-widest font-medium ${mutedTextCls}`}>
                  Select Membership Tier
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {ALL_PUBLIC_PLANS.map((plan) => {
                    const isCurrent = plan.slug === activePlan.slug
                    const tierCardCls = isCurrent
                      ? isLight
                        ? 'border-red bg-red/[0.06] ring-2 ring-red/25 text-zinc-950'
                        : 'border-red bg-red/[0.09] ring-2 ring-red/30 text-white'
                      : isLight
                        ? 'border-zinc-900/15 bg-white text-zinc-700 hover:text-zinc-950 hover:border-zinc-900/35'
                        : 'border-white/12 bg-[#0B0B0D] text-zinc-300 hover:text-white hover:border-white/30'

                    return (
                      <button
                        key={plan.slug}
                        type="button"
                        aria-pressed={isCurrent}
                        onClick={() => {
                          setSearchParams({ plan: plan.slug })
                        }}
                        className={`flex flex-col items-start p-3.5 rounded-2xl border text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${tierCardCls}`}
                      >
                        <span className="text-xs font-semibold uppercase tracking-tight">
                          {plan.name}
                        </span>
                        <span className={`text-sm font-bold mt-1 tabular-nums ${headingCls}`}>
                          {plan.priceFormatted}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Selected Plan Details Panel */}
              <div className={`${innerPanelCls} p-5 sm:p-6 space-y-5`}>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className={`text-lg sm:text-xl font-semibold tracking-tight ${headingCls}`}>
                        {activePlan.name}
                      </h2>
                      {activePlan.badge && (
                        <Badge variant={activePlan.highlight ? 'red' : 'default'}>
                          {activePlan.badge}
                        </Badge>
                      )}
                    </div>
                    <p className={`text-xs mt-1.5 leading-relaxed ${mutedTextCls}`}>
                      {activePlan.description}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`text-2xl font-bold tabular-nums ${headingCls}`}>
                      {activePlan.priceFormatted}
                    </p>
                    <p className={`text-xs ${mutedTextCls}`}>{activePlan.period}</p>
                  </div>
                </div>

                {/* Features Checklist */}
                <div className={`pt-4 border-t ${subtleDividerCls} grid grid-cols-1 sm:grid-cols-2 gap-2.5`}>
                  {activePlan.features.map((feat) => (
                    <div
                      key={feat}
                      className={`flex items-center gap-2 text-xs ${
                        isLight ? 'text-zinc-700' : 'text-zinc-300'
                      }`}
                    >
                      <Check
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isLight ? 'text-emerald-700' : 'text-emerald-400'
                        }`}
                      />
                      <span>{feat}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Supported Payment Channels */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className={`text-xs uppercase tracking-widest font-medium ${mutedTextCls}`}>
                    Accepted Payment Channels
                  </span>
                  <span className={`text-xs ${mutedTextCls}`}>Zero Convenience Fee</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className={`${innerPanelCls} flex items-center gap-2.5 p-3`}>
                    <Smartphone
                      className={`w-4 h-4 shrink-0 ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}
                    />
                    <div>
                      <p className={`text-xs font-semibold ${headingCls}`}>GCash</p>
                      <p className={`text-[10px] uppercase ${mutedTextCls}`}>e-Wallet</p>
                    </div>
                  </div>

                  <div className={`${innerPanelCls} flex items-center gap-2.5 p-3`}>
                    <Smartphone
                      className={`w-4 h-4 shrink-0 ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}
                    />
                    <div>
                      <p className={`text-xs font-semibold ${headingCls}`}>Maya</p>
                      <p className={`text-[10px] uppercase ${mutedTextCls}`}>e-Wallet</p>
                    </div>
                  </div>

                  <div className={`${innerPanelCls} flex items-center gap-2.5 p-3`}>
                    <QrCode
                      className={`w-4 h-4 shrink-0 ${isLight ? 'text-amber-700' : 'text-amber-400'}`}
                    />
                    <div>
                      <p className={`text-xs font-semibold ${headingCls}`}>QR Ph</p>
                      <p className={`text-[10px] uppercase ${mutedTextCls}`}>All Banks</p>
                    </div>
                  </div>

                  <div className={`${innerPanelCls} flex items-center gap-2.5 p-3`}>
                    <CreditCard
                      className={`w-4 h-4 shrink-0 ${isLight ? 'text-sky-700' : 'text-sky-400'}`}
                    />
                    <div>
                      <p className={`text-xs font-semibold ${headingCls}`}>Cards</p>
                      <p className={`text-[10px] uppercase ${mutedTextCls}`}>Visa/Mastercard</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Error Banner */}
              {errorMessage && (
                <div role="alert" className={errorBannerCls}>
                  <AlertCircle className="w-4 h-4 shrink-0 text-red mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Account / Action Area */}
              {isFrontDeskOnly ? (
                <div className={`space-y-4 pt-5 border-t ${subtleDividerCls}`}>
                  <div className={warningBannerCls}>
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertCircle
                        className={`w-4 h-4 shrink-0 ${isLight ? 'text-amber-700' : 'text-amber-400'}`}
                      />
                      <span>
                        Front-Desk ID Verification Required ({activePlan.requirement || 'Valid ID Required'})
                      </span>
                    </p>
                    <p className={`leading-relaxed ${isLight ? 'text-amber-900/85' : 'text-amber-200/80'}`}>
                      Discounted {activePlan.name} passes are processed exclusively in person at
                      The DGym Rosario front desk so our staff can verify your qualifying ID before
                      activation.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-3">
                    <Link to="/contact" className={`${primaryPillBtn} w-full sm:flex-1`}>
                      View Front Desk Hours &amp; Location
                    </Link>
                    <button
                      type="button"
                      onClick={() => setSearchParams({ plan: 'monthly' })}
                      className={`${secondaryPillBtn} w-full sm:w-auto`}
                    >
                      Switch to Monthly (₱1,999)
                    </button>
                  </div>
                </div>
              ) : isAuthenticated ? (
                <div className={`space-y-4 pt-5 border-t ${subtleDividerCls}`}>
                  <div
                    className={`${innerPanelCls} flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs px-4 py-3`}
                  >
                    <span className={mutedTextCls}>
                      Paying as:{' '}
                      <strong className={`font-semibold ${headingCls}`}>{user?.full_name}</strong> (
                      {user?.email})
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        isLight ? 'text-emerald-700' : 'text-emerald-400'
                      }`}
                    >
                      {user?.phone ? user.phone : 'No phone set (Update in Account)'}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleCheckout}
                    className={crimsonPillBtn}
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Lock className="w-4 h-4" />
                    )}
                    <span>
                      {isSubmitting
                        ? 'Connecting to Gateway…'
                        : `Proceed to Secure Payment (${activePlan.priceFormatted})`}
                    </span>
                    {!isSubmitting && <ExternalLink className="w-4 h-4 opacity-80" />}
                  </button>

                  <p className={`text-center text-xs leading-relaxed ${mutedTextCls}`}>
                    You will be redirected to our encrypted checkout portal to finalize your
                    payment. Upon completion, access activates directly in your member portal.
                  </p>
                </div>
              ) : (
                <div className={`space-y-4 pt-5 border-t ${subtleDividerCls}`}>
                  <div className={warningBannerCls}>
                    <p className="font-semibold flex items-center gap-1.5">
                      <Sparkles
                        className={`w-3.5 h-3.5 ${isLight ? 'text-amber-700' : 'text-amber-400'}`}
                      />
                      <span>Sign In Required</span>
                    </p>
                    <p className={isLight ? 'text-amber-900/85' : 'text-amber-200/80'}>
                      Please sign in or create an account to link this membership pass directly to
                      your athlete RFID keycard profile.
                    </p>
                  </div>

                  <Link
                    to={`/login?redirect=${encodeURIComponent(`/payment?plan=${activePlan.slug}`)}`}
                    className={`${primaryPillBtn} w-full`}
                  >
                    Sign In to Proceed
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  )
}

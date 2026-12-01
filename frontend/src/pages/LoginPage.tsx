
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, ChevronDown, Eye, EyeOff } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useDotTheme } from '@/components/ui/dot-pattern'
import { SEO } from '@/components/ui/SEO'
import { CinemaCountOverlay } from '@/components/ui/CinemaCountOverlay'
import { IdScannerStep, type IdScanCompletedData } from '@/components/auth/IdScannerStep'
import { FaceLivenessStep, type FaceLivenessResult } from '@/components/auth/FaceLivenessStep'
import type { LoginChallengeResponse, User } from '@/types/auth'

const DEMO_ACCOUNTS = [
  { role: 'Admin', email: 'admin@thedgym.com', pass: 'admin12345', badge: 'Full Access' },
  { role: 'Trainer', email: 'trainer@thedgym.com', pass: 'trainer12345', badge: 'Coach' },
  { role: 'Active Member', email: 'member@thedgym.com', pass: 'member12345', badge: 'Verified Plan' },
  { role: 'Registered User', email: 'user@thedgym.com', pass: 'user12345', badge: 'No Plan' },
  { role: 'Nicole Reyes', email: 'nicole.reyes@thedgym.com', pass: 'member12345', badge: 'Verified Plan' },
  { role: 'Christian Bautista', email: 'christian.bautista@thedgym.com', pass: 'member12345', badge: 'Verified Plan' },
  { role: 'Jasmine Villanueva', email: 'jasmine.villanueva@thedgym.com', pass: 'member12345', badge: 'Verified Plan' },
  { role: 'Harry Collantes', email: 'harry.collantes@gmail.com', pass: 'member12345', badge: 'At-Risk' },
]

function sanitizeInternalRedirect(raw: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null
  }
  return trimmed
}

function resolvePostLoginDestination(loggedInUser: User, redirectTarget: string | null): string {
  const defaultDest =
    loggedInUser.role === 'admin'
      ? '/manage'
      : loggedInUser.role === 'trainer'
        ? '/dashboard'
        : loggedInUser.has_active_membership
          ? '/dashboard'
          : '/'

  if (
    !redirectTarget ||
    redirectTarget === '/' ||
    redirectTarget === '/dashboard' ||
    redirectTarget.startsWith('/login')
  ) {
    return defaultDest
  }
  if ((loggedInUser.role === 'member' || loggedInUser.role === 'user') && redirectTarget.startsWith('/manage')) {
    return defaultDest
  }
  return redirectTarget
}

function getDemoBadgeClass(badge: string, isLight: boolean): string {
  switch (badge) {
    case 'Verified Plan':
      return isLight
        ? 'bg-emerald-600/10 text-emerald-700 border border-emerald-600/25'
        : 'bg-green-500/10 text-green-400 border border-green-500/25'
    case 'No Plan':
      return isLight
        ? 'bg-amber-600/10 text-amber-800 border border-amber-600/25'
        : 'bg-amber-500/10 text-amber-400 border border-amber-500/25'
    case 'At-Risk':
      return isLight
        ? 'bg-red-600/10 text-red-700 border border-red-600/25'
        : 'bg-red-500/10 text-red-400 border border-red-500/25'
    default:
      return isLight
        ? 'bg-zinc-900/5 text-zinc-600 border border-zinc-900/10'
        : 'bg-white/5 text-neutral-400 border border-white/10'
  }
}

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showDemoLogins, setShowDemoLogins] = useState(false)
  const [challenge, setChallenge] = useState<LoginChallengeResponse | null>(null)
  const [enrollIdData, setEnrollIdData] = useState<IdScanCompletedData | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [showLoading, setShowLoading] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const googleBtnContainerRef = useRef<HTMLDivElement>(null)
  const [gisLoaded, setGisLoaded] = useState(false)

  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const reduceMotion = useReducedMotion()

  const {
    login,
    loginWithGoogle,
    verifyFaceLogin,
    enrollFaceAndLogin,
    isLoading,
    error,
    clearError,
  } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()

  // Redirect destination after login (validated against open redirects)
  const stateFrom = (location.state as { from?: { pathname: string; search?: string } })?.from
  const rawFrom =
    searchParams.get('redirect') ||
    (stateFrom ? `${stateFrom.pathname}${stateFrom.search || ''}` : null)
  const redirectTarget = sanitizeInternalRedirect(rawFrom)

  // Animate card entrance
  useGSAP(() => {
    if (!cardRef.current) return
    gsap.fromTo(
      cardRef.current,
      { opacity: 0, y: 24, scale: 0.985 },
      { opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' },
    )
  }, [Boolean(challenge), Boolean(enrollIdData)])

  const completeAuthenticatedSession = useCallback(
    (loggedInUser: User) => {
      navigate(resolvePostLoginDestination(loggedInUser, redirectTarget), { replace: true })
    },
    [navigate, redirectTarget],
  )

  const handleResetChallenge = () => {
    setChallenge(null)
    setEnrollIdData(null)
    setValidationError(null)
    clearError()
  }

  const authenticateWithPassword = async (targetEmail: string, targetPassword: string) => {
    try {
      const challengeRes = await login({ email: targetEmail, password: targetPassword })
      if (challengeRes.requires_face_verification) {
        setEnrollIdData(null)
        setChallenge(challengeRes)
      } else if (challengeRes.authenticated_user) {
        setShowLoading(true)
        await new Promise<void>((resolve) => setTimeout(resolve, 750))
        completeAuthenticatedSession(challengeRes.authenticated_user)
      }
    } catch {
      setShowLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setValidationError(null)
    clearError()

    if (!email || !email.includes('@')) {
      setValidationError('Please enter a valid email address.')
      return
    }
    if (!password) {
      setValidationError('Please enter your password.')
      return
    }

    await authenticateWithPassword(email, password)
  }

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setValidationError(null)
      clearError()
      try {
        const challengeRes = await loginWithGoogle(credential)
        if (challengeRes.requires_face_verification) {
          setEnrollIdData(null)
          setChallenge(challengeRes)
        } else if (challengeRes.authenticated_user) {
          setShowLoading(true)
          await new Promise<void>((resolve) => setTimeout(resolve, 750))
          completeAuthenticatedSession(challengeRes.authenticated_user)
        }
      } catch {
        setShowLoading(false)
      }
    },
    [clearError, completeAuthenticatedSession, loginWithGoogle],
  )

  const handleFaceVerified = async (result: FaceLivenessResult) => {
    if (!challenge) return
    setValidationError(null)
    clearError()
    setShowLoading(true)

    try {
      const authPromise = challenge.enrollment_required
        ? (() => {
            if (!enrollIdData || typeof result.idMatchScore !== 'number') {
              throw new Error('Please scan your valid ID first to complete biometric enrollment.')
            }
            return enrollFaceAndLogin({
              challenge_token: challenge.challenge_token,
              face_descriptor: result.descriptor,
              liveness_passed: result.livenessPassed,
              id_type: enrollIdData.idType,
              id_number: enrollIdData.idNumber || undefined,
              id_ocr_name: enrollIdData.idOcrName || undefined,
              id_face_match_score: result.idMatchScore,
              id_image_base64: enrollIdData.idImageBase64,
              live_image_base64: result.liveImageBase64,
            })
          })()
        : verifyFaceLogin({
            challenge_token: challenge.challenge_token,
            face_descriptor: result.descriptor,
            liveness_passed: result.livenessPassed,
            live_image_base64: result.liveImageBase64,
          })

      const [loggedInUser] = await Promise.all([
        authPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 800)),
      ])

      completeAuthenticatedSession(loggedInUser)
    } catch {
      setShowLoading(false)
    }
  }

  const initializeGoogleWidget = useCallback(
    (clientId: string) => {
      const googleApi =
        typeof window !== 'undefined'
          ? (window as unknown as {
              google?: {
                accounts?: {
                  id?: {
                    initialize: (cfg: {
                      client_id: string
                      callback: (res: { credential?: string }) => void
                    }) => void
                    renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void
                    prompt: () => void
                  }
                }
              }
            }).google
          : undefined

      if (!googleApi?.accounts?.id) return false

      googleApi.accounts.id.initialize({
        client_id: clientId,
        callback: (res: { credential?: string }) => {
          if (res?.credential) {
            void handleGoogleCredential(res.credential)
          }
        },
      })

      if (googleBtnContainerRef.current) {
        googleBtnContainerRef.current.innerHTML = ''
        const containerWidth = Math.min(
          Math.max(googleBtnContainerRef.current.offsetWidth || 360, 200),
          400,
        )
        googleApi.accounts.id.renderButton(googleBtnContainerRef.current, {
          theme: isLight ? 'outline' : 'filled_black',
          size: 'large',
          shape: 'pill',
          width: containerWidth,
          text: 'signin_with',
          logo_alignment: 'left',
        })
        setGisLoaded(true)
      }

      try {
        googleApi.accounts.id.prompt()
      } catch {
        // Ignore One Tap prompt errors if dismissed or in cooldown
      }
      return true
    },
    [handleGoogleCredential, isLight],
  )

  useEffect(() => {
    if (challenge) return
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
    if (!clientId) return

    let intervalId: ReturnType<typeof setInterval> | undefined
    const tryInit = () => {
      if (initializeGoogleWidget(clientId) && intervalId) {
        clearInterval(intervalId)
        intervalId = undefined
      }
    }

    if (!initializeGoogleWidget(clientId)) {
      intervalId = setInterval(tryInit, 250)
    }

    return () => {
      if (intervalId) clearInterval(intervalId)
    }
  }, [initializeGoogleWidget, challenge])

  const handleGoogleSignInClick = () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
    if (!clientId) {
      setValidationError('Google Client ID is not yet configured. Please set VITE_GOOGLE_CLIENT_ID in your environment file.')
      return
    }

    if (!initializeGoogleWidget(clientId)) {
      setValidationError('Google Sign-In SDK is loading. Please check your internet connection and refresh.')
    }
  }

  const fillDemo = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail)
    setPassword(demoPass)
    setValidationError(null)
    clearError()
    void authenticateWithPassword(demoEmail, demoPass)
  }

  const logoSrc = isLight ? '/assets/logos/thedgym-light.png' : '/assets/logos/thedgym.png'
  const pillInputClass = [
    'w-full h-11 sm:h-12 rounded-full px-5 text-sm border transition-colors',
    'focus:outline-none focus:ring-2 focus:ring-red/40',
    isLight
      ? 'bg-white border-zinc-900/25 text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-900'
      : 'bg-[#0B0B0D] border-white/15 text-zinc-100 placeholder:text-zinc-500 focus:border-white/35',
  ].join(' ')

  return (
    <>
      <SEO
        title="Sign In"
        description="Sign in to The DGym member and staff portal."
        canonical="https://thedgym.com/login"
      />

      {/* Transition Loading Counter */}
      <CinemaCountOverlay visible={showLoading} durationMs={750} label="Signing in" />

      <div className="min-h-[calc(100vh-5rem)] flex flex-col items-center justify-center py-8 sm:py-12 px-4 sm:px-6">
        {challenge ? (
          <div
            ref={cardRef}
            className={`relative z-10 w-full max-w-2xl p-6 sm:p-8 md:p-10 rounded-3xl border transition-colors duration-300 ${
              isLight
                ? 'bg-[#F5F4F0] text-zinc-950 border-zinc-900/15 shadow-[0_24px_70px_rgba(0,0,0,0.08)]'
                : 'bg-[#121214] text-zinc-50 border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.65)]'
            }`}
          >
            {/* Header */}
            <div className="text-center mb-7">
              <Link to="/" className="inline-flex items-center mb-4">
                <img
                  src={logoSrc}
                  alt="The DGym"
                  width={140}
                  height={44}
                  className="h-9 w-auto mx-auto object-contain"
                />
              </Link>
              <h1 className={`text-2xl md:text-3xl font-semibold tracking-tight ${isLight ? 'text-zinc-950' : 'text-zinc-50'}`}>
                {challenge.enrollment_required
                  ? 'First-Login Biometric Setup'
                  : 'Face 2-Step Verification'}
              </h1>
              <p className={`text-xs uppercase tracking-widest mt-1.5 ${isLight ? 'text-zinc-600' : 'text-zinc-400'}`}>
                {challenge.user.full_name} • Role: {challenge.user.role}
              </p>
            </div>

            {(validationError || error) && (
              <div
                role="alert"
                className={`mb-6 p-4 rounded-xl border flex items-start gap-3 text-sm ${
                  isLight
                    ? 'border-red/30 bg-red/8 text-red-800'
                    : 'border-red/30 bg-red/10 text-red-100'
                }`}
              >
                <span>{validationError || error}</span>
              </div>
            )}

            <div className="space-y-5">
              {challenge.enrollment_required && !enrollIdData ? (
                <IdScannerStep
                  title="One-Time Valid ID Enrollment"
                  subtitle="Your account needs biometric enrollment before accessing your workspace. Scan or upload a valid Philippine ID."
                  initialFullName={challenge.user.full_name}
                  confirmLabel="Continue to Live Face Enrollment →"
                  onBack={handleResetChallenge}
                  onConfirm={(data) => {
                    setValidationError(null)
                    clearError()
                    setEnrollIdData(data)
                  }}
                />
              ) : (
                <FaceLivenessStep
                  mode={challenge.enrollment_required ? 'enroll_match' : 'verify'}
                  title={
                    challenge.enrollment_required
                      ? 'Complete Biometric Enrollment'
                      : 'Verify Your Identity'
                  }
                  subtitle={
                    challenge.enrollment_required
                      ? 'Match your live face to your scanned ID to activate 2-step face login.'
                      : 'Align your face in the frame and blink or turn your head slightly to complete sign-in.'
                  }
                  referenceIdDescriptor={enrollIdData?.idDescriptor}
                  submitting={isLoading || showLoading}
                  onVerified={handleFaceVerified}
                  onBack={
                    challenge.enrollment_required
                      ? () => setEnrollIdData(null)
                      : handleResetChallenge
                  }
                  backLabel={
                    challenge.enrollment_required
                      ? '← Rescan Valid ID'
                      : '← Use a different account'
                  }
                />
              )}
            </div>
          </div>
        ) : (
          <div className="relative z-10 w-full max-w-5xl">
            <div
              ref={cardRef}
              className={`w-full rounded-3xl overflow-hidden border grid grid-cols-1 lg:grid-cols-2 transition-colors duration-300 ${
                isLight
                  ? 'border-zinc-900/15 shadow-[0_24px_70px_rgba(0,0,0,0.08)]'
                  : 'border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.65)]'
              }`}
            >
              {/* Left Column — Form Panel */}
              <div
                className={`p-7 sm:p-10 lg:p-12 flex flex-col justify-between transition-colors duration-300 ${
                  isLight ? 'bg-[#F5F4F0] text-zinc-950' : 'bg-[#121214] text-zinc-50'
                }`}
              >
                {/* Top Utility Row */}
                <div className="flex items-center justify-between gap-4 mb-10">
                  <Link
                    to="/"
                    aria-label="The DGym Home"
                    className="inline-flex items-center transition-opacity hover:opacity-85"
                  >
                    <img
                      src={logoSrc}
                      alt="The DGym"
                      width={140}
                      height={44}
                      className="h-9 sm:h-10 w-auto object-contain"
                    />
                  </Link>

                  <Link
                    to="/faq"
                    className={`text-xs sm:text-sm font-medium transition-colors ${
                      isLight
                        ? 'text-zinc-600 hover:text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    Need help?
                  </Link>
                </div>

                {/* Auth Form Content */}
                <div className="my-auto">
                  <div className="mb-7">
                    <h1
                      className={`text-2xl sm:text-[1.75rem] font-semibold tracking-tight ${
                        isLight ? 'text-zinc-950' : 'text-zinc-50'
                      }`}
                    >
                      Sign in to TheDGym
                    </h1>
                    <p
                      className={`mt-2 text-sm leading-relaxed ${
                        isLight ? 'text-zinc-600' : 'text-zinc-400'
                      }`}
                    >
                      Access your memberships, classes, and coaching sessions.
                    </p>
                  </div>

                  {/* Error Banner */}
                  {(validationError || error) && (
                    <div
                      role="alert"
                      className={`mb-5 px-4 py-3 rounded-2xl border flex items-start gap-2.5 text-sm ${
                        isLight
                          ? 'border-red/30 bg-red/8 text-red-800'
                          : 'border-red/30 bg-red/10 text-red-100'
                      }`}
                    >
                      <svg
                        width="17"
                        height="17"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="text-red shrink-0 mt-0.5"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span>{validationError || error}</span>
                    </div>
                  )}

                  {/* Google OAuth Pill Button */}
                  <div className="w-full flex flex-col items-center justify-center">
                    <div
                      ref={googleBtnContainerRef}
                      className={`w-full flex justify-center min-h-[44px] ${
                        gisLoaded ? 'block' : 'hidden'
                      }`}
                    />

                    {!gisLoaded && (
                      <button
                        type="button"
                        onClick={handleGoogleSignInClick}
                        disabled={isLoading || showLoading}
                        className={`w-full h-11 sm:h-12 rounded-full border flex items-center justify-center gap-2.5 text-sm font-semibold transition-colors duration-150 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
                          isLight
                            ? 'border-zinc-900/25 bg-transparent text-zinc-900 hover:bg-black/[0.04]'
                            : 'border-white/20 bg-transparent text-zinc-100 hover:bg-white/[0.05]'
                        }`}
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          />
                        </svg>
                        <span>Google</span>
                      </button>
                    )}
                  </div>

                  {/* Minimal Centered Separator */}
                  <div className="my-5 text-center">
                    <span
                      className={`text-xs font-medium ${
                        isLight ? 'text-zinc-500' : 'text-zinc-400'
                      }`}
                    >
                      or
                    </span>
                  </div>

                  {/* Email & Password Form */}
                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                      <label
                        htmlFor="login-email"
                        className={`block text-xs sm:text-[13px] font-medium mb-2 ${
                          isLight ? 'text-zinc-900' : 'text-zinc-100'
                        }`}
                      >
                        Email address
                      </label>
                      <input
                        id="login-email"
                        type="email"
                        name="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        className={pillInputClass}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <label
                          htmlFor="login-password"
                          className={`text-xs sm:text-[13px] font-medium ${
                            isLight ? 'text-zinc-900' : 'text-zinc-100'
                          }`}
                        >
                          Password
                        </label>
                        <Link
                          to="/forgot-password"
                          className={`text-xs font-medium transition-colors ${
                            isLight
                              ? 'text-zinc-600 hover:text-zinc-950'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          Forgot password?
                        </Link>
                      </div>
                      <div className="relative">
                        <input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          name="password"
                          autoComplete="current-password"
                          placeholder="Enter your password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                          className={`${pillInputClass} pr-12`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className={`absolute right-4 top-1/2 -translate-y-1/2 p-1 rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
                            isLight
                              ? 'text-zinc-500 hover:text-zinc-900'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isLoading || showLoading}
                      className={`w-full h-12 rounded-full text-sm font-semibold flex items-center justify-center gap-2 transition-colors duration-200 cursor-pointer disabled:opacity-50 mt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2 ${
                        isLight
                          ? 'bg-[#09080A] text-white hover:bg-zinc-800 focus-visible:ring-offset-[#F5F4F0]'
                          : 'bg-white text-zinc-950 hover:bg-zinc-200 focus-visible:ring-offset-[#121214]'
                      }`}
                    >
                      <span>{isLoading ? 'Signing in...' : 'Sign in'}</span>
                      {!isLoading && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  </form>

                  {/* Footer Registration Prompt */}
                  <p
                    className={`mt-6 text-xs sm:text-[13px] ${
                      isLight ? 'text-zinc-600' : 'text-zinc-400'
                    }`}
                  >
                    New to TheDGym?{' '}
                    <Link
                      to="/register"
                      className={`font-semibold hover:underline underline-offset-2 transition-colors ${
                        isLight
                          ? 'text-zinc-950 hover:text-red'
                          : 'text-white hover:text-red'
                      }`}
                    >
                      Create an account
                    </Link>
                  </p>
                </div>

                <div className="hidden lg:block h-2" aria-hidden="true" />
              </div>

              {/* Right Column — Persistent Dark Atmospheric Showcase Panel */}
              <div className="hidden lg:flex relative overflow-hidden bg-[#080709] min-h-[620px] items-center justify-center select-none">
                <img
                  src="/assets/images/dgym_bg.jpg"
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover object-[74%_center] opacity-65"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/65"
                />

                {/* Concentric Rings Stage + Centered Logo + Floating Pillars */}
                <div className="relative z-10 w-[440px] h-[440px] flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute w-[420px] h-[420px] rounded-full border border-white/[0.17]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute w-[330px] h-[330px] rounded-full border border-white/[0.17]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute w-[240px] h-[240px] rounded-full border border-white/[0.18]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute w-[148px] h-[148px] rounded-full border border-white/[0.2]"
                  />

                  {/* Center Brand Mark */}
                  <img
                    src="/assets/logos/thedgym.png"
                    alt="The DGym"
                    width={120}
                    height={38}
                    className="relative z-10 h-11 w-auto object-contain drop-shadow-[0_6px_24px_rgba(0,0,0,0.85)]"
                  />

                  {/* Floating Crimson Pillars */}
                  <motion.span
                    animate={reduceMotion ? undefined : { y: [0, -5, 0] }}
                    transition={
                      reduceMotion
                        ? undefined
                        : { duration: 5.2, repeat: Infinity, ease: 'easeInOut' }
                    }
                    className="absolute top-[40px] left-1/2 -translate-x-1/2 bg-[#B91C1C] text-white text-xs font-medium tracking-wide px-5 py-1.5 rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                  >
                    Habits
                  </motion.span>

                  <motion.span
                    animate={reduceMotion ? undefined : { y: [0, -5, 0] }}
                    transition={
                      reduceMotion
                        ? undefined
                        : { duration: 6, delay: 0.7, repeat: Infinity, ease: 'easeInOut' }
                    }
                    className="absolute top-[53%] -translate-y-1/2 right-[8px] bg-[#B91C1C] text-white text-xs font-medium tracking-wide px-5 py-1.5 rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                  >
                    Spirit
                  </motion.span>

                  <motion.span
                    animate={reduceMotion ? undefined : { y: [0, -5, 0] }}
                    transition={
                      reduceMotion
                        ? undefined
                        : { duration: 5.6, delay: 1.3, repeat: Infinity, ease: 'easeInOut' }
                    }
                    className="absolute bottom-[92px] left-[40px] bg-[#B91C1C] text-white text-xs font-medium tracking-wide px-5 py-1.5 rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
                  >
                    Consistency
                  </motion.span>
                </div>
              </div>
            </div>

            {/* Collapsible Dev-Only Quick Demo Accounts Strip (Hidden in Production) */}
            {import.meta.env.DEV && (
              <div className="mt-5 flex flex-col items-center">
                <button
                  type="button"
                  aria-expanded={showDemoLogins}
                  onClick={() => setShowDemoLogins((prev) => !prev)}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
                    isLight
                      ? 'border-zinc-900/15 bg-white/80 text-zinc-700 hover:text-zinc-950 hover:border-zinc-900/30'
                      : 'border-white/12 bg-[#121214]/90 text-zinc-400 hover:text-white hover:border-white/25'
                  }`}
                >
                  <span>Dev Demo Logins ({DEMO_ACCOUNTS.length})</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      showDemoLogins ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <AnimatePresence initial={false}>
                  {showDemoLogins && (
                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                      transition={{ duration: reduceMotion ? 0 : 0.18 }}
                      className={`mt-3 w-full max-w-2xl rounded-2xl border p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 ${
                        isLight
                          ? 'bg-[#F5F4F0]/95 border-zinc-900/15 shadow-lg'
                          : 'bg-[#121214]/95 border-white/10 shadow-2xl'
                      }`}
                    >
                      {DEMO_ACCOUNTS.map((acc) => (
                        <button
                          key={acc.email}
                          type="button"
                          onClick={() => fillDemo(acc.email, acc.pass)}
                          disabled={isLoading || showLoading}
                          className={`p-2.5 rounded-xl border text-left transition-colors disabled:opacity-50 cursor-pointer group ${
                            isLight
                              ? 'border-zinc-900/10 bg-white hover:border-zinc-900/30'
                              : 'border-white/8 bg-[#0B0B0D] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className={`text-xs font-semibold truncate group-hover:text-red transition-colors ${
                                isLight ? 'text-zinc-900' : 'text-white'
                              }`}
                            >
                              {acc.role}
                            </span>
                            <span
                              className={`text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ${getDemoBadgeClass(
                                acc.badge,
                                isLight,
                              )}`}
                            >
                              {acc.badge}
                            </span>
                          </div>
                          <p
                            className={`text-[10px] truncate mt-0.5 ${
                              isLight ? 'text-zinc-500' : 'text-neutral-400'
                            }`}
                          >
                            {acc.email}
                          </p>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}

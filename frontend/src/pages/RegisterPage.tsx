import { useState, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { ArrowRight, Check, Eye, EyeOff } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useDotTheme } from '@/components/ui/dot-pattern'
import { SEO } from '@/components/ui/SEO'
import { CinemaCountOverlay } from '@/components/ui/CinemaCountOverlay'
import { PUBLIC_PLANS } from '@/constants/plans'
import { OnboardingShell } from '@/components/auth/OnboardingShell'
import {
  authLabelClass,
  authPillInputClass,
  authPrimaryPillBtnClass,
  authSecondaryPillBtnClass,
  type OnboardingStepId,
} from '@/components/auth/onboardingStyles'

function getStepConfig(step: OnboardingStepId) {
  if (step === 'plan') {
    return {
      title: 'Start Your Training Plan?',
      subtitle:
        'Select a membership plan to proceed to payment, or skip to finish creating your registered account.',
      maxWidthClass: 'max-w-3xl',
    }
  }
  return {
    title: 'Create Account',
    subtitle: 'Join The DGym Rosario Batangas',
    maxWidthClass: 'max-w-lg',
  }
}

export function RegisterPage() {
  const [step, setStep] = useState<OnboardingStepId>('account')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [acceptedLegal, setAcceptedLegal] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [showLoading, setShowLoading] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)

  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const { register, isLoading, error, clearError } = useAuth()
  const navigate = useNavigate()

  useGSAP(() => {
    if (!cardRef.current) return
    gsap.fromTo(
      cardRef.current,
      { opacity: 0, y: 20, scale: 0.985 },
      { opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' },
    )
  }, [step])

  const handleAccountNext = (e: React.FormEvent) => {
    e.preventDefault()
    setValidationError(null)
    clearError()

    if (!fullName.trim()) {
      setValidationError('Please enter your full name.')
      return
    }
    if (!email || !email.includes('@')) {
      setValidationError('Please enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setValidationError('Password must be at least 8 characters long.')
      return
    }
    if (password !== confirmPassword) {
      setValidationError('Passwords do not match.')
      return
    }
    if (!acceptedLegal) {
      setValidationError('Please read and agree to the Privacy Policy and Terms & Conditions.')
      return
    }

    setStep('plan')
  }

  const handleCompleteRegistration = async (withPlan: boolean) => {
    setValidationError(null)
    clearError()

    if (!acceptedLegal) {
      setValidationError('Please read and agree to the Privacy Policy and Terms & Conditions.')
      setStep('account')
      return
    }

    setShowLoading(true)

    const chosenSlug = withPlan ? selectedPlan : null

    try {
      await Promise.all([
        register({
          full_name: fullName.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          plan_slug: chosenSlug ?? undefined,
          password,
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 800)),
      ])

      if (chosenSlug) {
        navigate(`/payment?plan=${encodeURIComponent(chosenSlug)}`, { replace: true })
      } else {
        navigate('/', { replace: true })
      }
    } catch {
      setShowLoading(false)
    }
  }

  const stepConfig = getStepConfig(step)
  const labelCls = authLabelClass(isLight)
  const inputCls = authPillInputClass(isLight)
  const primaryBtnCls = authPrimaryPillBtnClass(isLight)
  const secondaryBtnCls = authSecondaryPillBtnClass(isLight)

  return (
    <>
      <SEO
        title="Create an Account"
        description="Register for a DGym account in Rosario, Batangas."
        canonical="https://thedgym.com/register"
      />

      {/* Transition Loading Counter */}
      <CinemaCountOverlay visible={showLoading} durationMs={750} label="Creating your account" />

      <OnboardingShell
        step={step}
        title={stepConfig.title}
        subtitle={stepConfig.subtitle}
        maxWidthClass={stepConfig.maxWidthClass}
        error={validationError || error}
        cardRef={cardRef}
      >
        {/* STEP 1: Account Information */}
        {step === 'account' && (
          <form onSubmit={handleAccountNext} className="space-y-4">
            <div>
              <label htmlFor="register-full-name" className={`${labelCls} mb-2`}>
                Full Name
              </label>
              <input
                id="register-full-name"
                type="text"
                name="fullName"
                autoComplete="name"
                placeholder="Juan De La Cruz"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="register-email" className={`${labelCls} mb-2`}>
                Email address
              </label>
              <input
                id="register-email"
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="register-phone" className={`${labelCls} mb-2`}>
                Phone Number (Optional)
              </label>
              <input
                id="register-phone"
                type="tel"
                name="phone"
                autoComplete="tel"
                placeholder="+63 123 456 7890"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="register-password" className={`${labelCls} mb-2`}>
                Password
              </label>
              <div className="relative">
                <input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="new-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className={`${inputCls} pr-12`}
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

            <div>
              <label htmlFor="register-confirm-password" className={`${labelCls} mb-2`}>
                Confirm Password
              </label>
              <div className="relative">
                <input
                  id="register-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  name="confirmPassword"
                  autoComplete="new-password"
                  placeholder="Enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className={`${inputCls} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  className={`absolute right-4 top-1/2 -translate-y-1/2 p-1 rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
                    isLight
                      ? 'text-zinc-500 hover:text-zinc-900'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <label
              htmlFor="register-legal-consent"
              className={`flex items-start gap-2.5 pt-1 text-xs leading-relaxed cursor-pointer select-none ${
                isLight ? 'text-zinc-600' : 'text-zinc-400'
              }`}
            >
              <input
                id="register-legal-consent"
                type="checkbox"
                checked={acceptedLegal}
                onChange={(e) => setAcceptedLegal(e.target.checked)}
                className={`mt-0.5 h-4 w-4 rounded border accent-red cursor-pointer shrink-0 ${
                  isLight ? 'border-zinc-900/25 bg-white' : 'border-white/25 bg-[#0B0B0D]'
                }`}
                required
              />
              <span>
                I have read and agree to the{' '}
                <Link
                  to="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`underline underline-offset-2 transition-colors ${
                    isLight ? 'text-zinc-900 hover:text-red' : 'text-zinc-200 hover:text-red'
                  }`}
                >
                  Privacy Policy
                </Link>{' '}
                and{' '}
                <Link
                  to="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`underline underline-offset-2 transition-colors ${
                    isLight ? 'text-zinc-900 hover:text-red' : 'text-zinc-200 hover:text-red'
                  }`}
                >
                  Terms &amp; Conditions
                </Link>
              </span>
            </label>

            <button
              type="submit"
              disabled={!acceptedLegal}
              className={`${primaryBtnCls} w-full mt-2`}
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <p
              className={`text-center text-xs sm:text-[13px] pt-1 ${
                isLight ? 'text-zinc-600' : 'text-zinc-400'
              }`}
            >
              Already have an account?{' '}
              <Link
                to="/login"
                className={`font-semibold hover:underline underline-offset-2 transition-colors ${
                  isLight ? 'text-zinc-950 hover:text-red' : 'text-white hover:text-red'
                }`}
              >
                Sign in
              </Link>
            </p>
          </form>
        )}

        {/* STEP 2: Training Plan Selection */}
        {step === 'plan' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {PUBLIC_PLANS.map((plan) => {
                const isSelected = selectedPlan === plan.slug
                return (
                  <button
                    key={plan.slug}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedPlan(plan.slug)}
                    className={`relative flex flex-col justify-between p-5 rounded-2xl border transition-all duration-200 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
                      isSelected
                        ? isLight
                          ? 'border-red bg-red/[0.06] ring-2 ring-red/25'
                          : 'border-red bg-red/[0.09] ring-2 ring-red/30'
                        : isLight
                          ? 'border-zinc-900/15 bg-white hover:border-zinc-900/35'
                          : 'border-white/12 bg-[#0B0B0D] hover:border-white/30'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3 min-h-[22px]">
                        {plan.badge ? (
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                              plan.highlight
                                ? 'bg-red/12 text-red border-red/30'
                                : isLight
                                  ? 'bg-zinc-900/5 text-zinc-700 border-zinc-900/12'
                                  : 'bg-white/[0.06] text-zinc-300 border-white/12'
                            }`}
                          >
                            {plan.badge}
                          </span>
                        ) : (
                          <span />
                        )}

                        {isSelected && (
                          <span className="flex items-center justify-center w-5 h-5 rounded-full bg-red text-white shrink-0">
                            <Check className="w-3 h-3" aria-hidden="true" />
                          </span>
                        )}
                      </div>

                      <div className="mb-4">
                        <h2
                          className={`text-base font-semibold uppercase tracking-wide ${
                            isLight ? 'text-zinc-950' : 'text-white'
                          }`}
                        >
                          {plan.name}
                        </h2>
                        <div className="flex items-baseline gap-1.5 mt-1">
                          <span
                            className={`font-bold text-2xl tabular-nums ${
                              isLight ? 'text-zinc-950' : 'text-white'
                            }`}
                          >
                            {plan.priceFormatted}
                          </span>
                          <span
                            className={`text-xs ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}
                          >
                            {plan.period}
                          </span>
                        </div>
                        <p
                          className={`text-xs mt-2 leading-relaxed ${
                            isLight ? 'text-zinc-600' : 'text-zinc-400'
                          }`}
                        >
                          {plan.description}
                        </p>
                      </div>
                    </div>

                    <ul
                      className={`space-y-1.5 pt-3 border-t text-xs ${
                        isLight
                          ? 'border-zinc-900/10 text-zinc-600'
                          : 'border-white/10 text-zinc-400'
                      }`}
                    >
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-2">
                          <Check
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isLight ? 'text-emerald-700' : 'text-emerald-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </button>
                )
              })}
            </div>

            <p
              className={`text-center text-xs ${isLight ? 'text-zinc-500' : 'text-zinc-400'}`}
            >
              Secure Online Checkout • GCash, Maya, QR Ph &amp; Cards
            </p>

            {/* Action Buttons */}
            <div className="space-y-3">
              <button
                type="button"
                disabled={!selectedPlan || isLoading || showLoading}
                onClick={() => handleCompleteRegistration(true)}
                className={`${primaryBtnCls} w-full`}
              >
                <span>Proceed to Payment</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                disabled={isLoading || showLoading}
                onClick={() => handleCompleteRegistration(false)}
                className={`${secondaryBtnCls} w-full`}
              >
                Skip &amp; Register
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null)
                    setStep('account')
                  }}
                  className={`text-xs transition-colors cursor-pointer ${
                    isLight ? 'text-zinc-600 hover:text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  &larr; Back to account details
                </button>
              </div>
            </div>
          </div>
        )}
      </OnboardingShell>
    </>
  )
}

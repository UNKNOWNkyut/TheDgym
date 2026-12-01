import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, Mail } from 'lucide-react'
import { SEO } from '@/components/ui/SEO'
import { useDotTheme } from '@/components/ui/dot-pattern'
import {
  authLabelClass,
  authPillInputClass,
  authPrimaryPillBtnClass,
  authSecondaryPillBtnClass,
} from '@/components/auth/onboardingStyles'
import { api } from '@/services/api'
import { extractErrorMessage } from '@/utils/formatters'
import type { ForgotPasswordResponse } from '@/types/auth'

gsap.registerPlugin()

function extractInAppResetPath(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return rawUrl.startsWith('/') ? rawUrl : `/reset-password`
  }
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ForgotPasswordResponse | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const logoSrc = isLight ? '/assets/logos/thedgym-light.png' : '/assets/logos/thedgym.png'

  useGSAP(
    () => {
      if (!cardRef.current) return
      gsap.fromTo(
        cardRef.current,
        { opacity: 0, y: 18 },
        { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' },
      )
    },
    { scope: cardRef },
  )

  const cardShellCls = isLight
    ? 'bg-[#F5F4F0] text-zinc-950 border-zinc-900/15 shadow-[0_24px_70px_rgba(0,0,0,0.08)]'
    : 'bg-[#121214] text-zinc-50 border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.65)]'
  const headingCls = isLight ? 'text-zinc-950' : 'text-zinc-50'
  const mutedTextCls = isLight ? 'text-zinc-600' : 'text-zinc-400'
  const pillInputCls = authPillInputClass(isLight)
  const primaryBtnCls = authPrimaryPillBtnClass(isLight)
  const secondaryBtnCls = authSecondaryPillBtnClass(isLight)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const trimmed = email.trim()
    if (!trimmed) {
      setError('Please enter the email address registered to your account.')
      return
    }
    setIsSubmitting(true)
    try {
      const response = await api.forgotPassword(trimmed)
      setResult(response)
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Unable to process your password reset request.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <SEO
        title="Forgot Password"
        description="Reset your The DGym account password via a secure single-use recovery link."
        noIndex
      />

      <section className="min-h-[calc(100vh-5rem)] flex flex-col items-center justify-center py-8 sm:py-12 px-4 sm:px-6">
        <div
          ref={cardRef}
          className={`relative z-10 w-full max-w-md p-7 sm:p-10 rounded-3xl border transition-colors duration-300 ${cardShellCls}`}
        >
          {/* Centered Top Brand */}
          <div className="text-center mb-7">
            <Link to="/" aria-label="The DGym Home" className="inline-flex items-center mb-5">
              <img
                src={logoSrc}
                alt="The DGym"
                width={140}
                height={44}
                className="h-10 w-auto mx-auto object-contain"
              />
            </Link>

            <h1 className={`text-2xl sm:text-[1.75rem] font-semibold tracking-tight ${headingCls}`}>
              Reset your password
            </h1>
            <p className={`mt-2 text-xs sm:text-sm leading-relaxed ${mutedTextCls}`}>
              Enter your account email and we will send you a single-use link to set a new password.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className={`mb-5 px-4 py-3 rounded-2xl border flex items-start gap-2.5 text-sm ${
                isLight
                  ? 'border-red/30 bg-red/8 text-red-800'
                  : 'border-red/30 bg-red/10 text-red-100'
              }`}
            >
              <span>{error}</span>
            </div>
          )}

          {result ? (
            <div className="space-y-6">
              <div
                className={`p-5 rounded-2xl border text-center space-y-3 ${
                  isLight ? 'bg-white border-zinc-900/12' : 'bg-[#0B0B0D] border-white/10'
                }`}
              >
                <div
                  className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${
                    isLight
                      ? 'border-emerald-600/25 bg-emerald-500/12 text-emerald-700'
                      : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
                  }`}
                >
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <p className={`text-sm font-medium ${headingCls}`}>Check your inbox</p>
                <p className={`text-xs leading-relaxed ${mutedTextCls}`}>{result.message}</p>
              </div>

              {import.meta.env.DEV && result.dev_reset_url && (
                <div
                  className={`p-4 rounded-2xl border space-y-2 text-xs ${
                    isLight
                      ? 'border-amber-600/25 bg-amber-500/10 text-amber-950'
                      : 'border-amber-500/25 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  <p className="font-semibold uppercase tracking-wider text-[10px]">
                    Local Development Reset Link
                  </p>
                  <Link
                    to={extractInAppResetPath(result.dev_reset_url)}
                    className={`inline-flex items-center gap-1.5 font-medium underline break-all ${
                      isLight ? 'text-zinc-900 hover:text-red' : 'text-white hover:text-red'
                    }`}
                  >
                    <span>Open Reset Password Page</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </Link>
                </div>
              )}

              <div className="space-y-3">
                <Link to="/login" className={`${primaryBtnCls} w-full`}>
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Sign In</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null)
                    setError(null)
                  }}
                  className={`${secondaryBtnCls} w-full`}
                >
                  Send another link
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="forgot-email" className={`${authLabelClass(isLight)} mb-2`}>
                  Email address
                </label>
                <div className="relative">
                  <input
                    id="forgot-email"
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@thedgym.ph"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className={`${pillInputCls} pl-11`}
                  />
                  <Mail
                    className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none ${
                      isLight ? 'text-zinc-500' : 'text-zinc-500'
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={`${primaryBtnCls} w-full`}
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Send Reset Link</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>

              <div className="text-center pt-1">
                <Link
                  to="/login"
                  className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                    isLight ? 'text-zinc-600 hover:text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Back to Sign In</span>
                </Link>
              </div>
            </form>
          )}
        </div>
      </section>
    </>
  )
}

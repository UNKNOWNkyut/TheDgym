import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react'
import { SEO } from '@/components/ui/SEO'
import { useDotTheme } from '@/components/ui/dot-pattern'
import {
  authLabelClass,
  authPillInputClass,
  authPrimaryPillBtnClass,
} from '@/components/auth/onboardingStyles'
import { api } from '@/services/api'
import { extractErrorMessage } from '@/utils/formatters'

gsap.registerPlugin()

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const token = (searchParams.get('token') || '').trim()

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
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

  useEffect(() => {
    if (!successMessage) return undefined
    const timer = window.setTimeout(() => {
      navigate('/login', { replace: true })
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [successMessage, navigate])

  const cardShellCls = isLight
    ? 'bg-[#F5F4F0] text-zinc-950 border-zinc-900/15 shadow-[0_24px_70px_rgba(0,0,0,0.08)]'
    : 'bg-[#121214] text-zinc-50 border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.65)]'
  const headingCls = isLight ? 'text-zinc-950' : 'text-zinc-50'
  const mutedTextCls = isLight ? 'text-zinc-600' : 'text-zinc-400'
  const eyeBtnCls = `absolute right-3.5 top-1/2 -translate-y-1/2 transition-colors p-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red rounded-full ${
    isLight ? 'text-zinc-500 hover:text-zinc-900' : 'text-zinc-500 hover:text-zinc-200'
  }`
  const pillInputCls = authPillInputClass(isLight)
  const primaryBtnCls = authPrimaryPillBtnClass(isLight)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.')
      return
    }

    setIsSubmitting(true)
    try {
      const response = await api.resetPassword({
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      })
      setSuccessMessage(response.message)
    } catch (err: unknown) {
      setError(
        extractErrorMessage(
          err,
          'This password reset link is invalid or has expired. Please request a new one.',
        ),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <SEO
        title="Choose New Password"
        description="Set a new password for your The DGym account."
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
              Set a new password
            </h1>
            <p className={`mt-2 text-xs sm:text-sm leading-relaxed ${mutedTextCls}`}>
              Choose a strong password with at least 8 characters to secure your account.
            </p>
          </div>

          {!token ? (
            <div className="space-y-6">
              <div
                role="alert"
                className={`p-5 rounded-2xl border text-center space-y-3 ${
                  isLight ? 'bg-white border-zinc-900/12' : 'bg-[#0B0B0D] border-white/10'
                }`}
              >
                <div
                  className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${
                    isLight
                      ? 'border-red/30 bg-red/8 text-red-700'
                      : 'border-red/30 bg-red/10 text-red-400'
                  }`}
                >
                  <AlertCircle className="w-6 h-6" />
                </div>
                <p className={`text-sm font-semibold ${headingCls}`}>Invalid Reset Link</p>
                <p className={`text-xs leading-relaxed ${mutedTextCls}`}>
                  No password reset token was found in this URL. Please request a fresh recovery link.
                </p>
              </div>

              <Link to="/forgot-password" className={`${primaryBtnCls} w-full`}>
                <span>Request New Reset Link</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          ) : successMessage ? (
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
                <p className={`text-sm font-semibold ${headingCls}`}>Password Updated</p>
                <p className={`text-xs leading-relaxed ${mutedTextCls}`}>
                  {successMessage} Redirecting you to sign in…
                </p>
              </div>

              <Link to="/login" className={`${primaryBtnCls} w-full`}>
                <span>Sign In Now</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className={`px-4 py-3 rounded-2xl border space-y-1.5 text-sm ${
                    isLight
                      ? 'border-red/30 bg-red/8 text-red-800'
                      : 'border-red/30 bg-red/10 text-red-100'
                  }`}
                >
                  <p>{error}</p>
                  <Link
                    to="/forgot-password"
                    className={`inline-block text-xs font-medium underline ${
                      isLight ? 'text-red-900 hover:text-zinc-950' : 'text-white hover:text-zinc-200'
                    }`}
                  >
                    Request a fresh link
                  </Link>
                </div>
              )}

              <div>
                <label htmlFor="reset-new-password" className={`${authLabelClass(isLight)} mb-2`}>
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="reset-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    name="newPassword"
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={8}
                    maxLength={128}
                    required
                    className={`${pillInputCls} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    className={eyeBtnCls}
                  >
                    {showNewPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className={`${authLabelClass(isLight)} mb-2`}
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id="reset-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    autoComplete="new-password"
                    placeholder="Re-enter your new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    minLength={8}
                    maxLength={128}
                    required
                    className={`${pillInputCls} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className={eyeBtnCls}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={`${primaryBtnCls} w-full mt-2`}
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Reset Password</span>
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

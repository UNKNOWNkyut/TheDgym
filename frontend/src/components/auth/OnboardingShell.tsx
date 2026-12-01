import type { ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import { useDotTheme } from '@/components/ui/dot-pattern'
import { ONBOARDING_STEPS, type OnboardingStepId } from '@/components/auth/onboardingStyles'

function getProgressBarClass(
  status: 'active' | 'done' | 'bypassed' | 'upcoming',
  isLight: boolean,
): string {
  if (status === 'active') return 'bg-[#B91C1C]'
  if (status === 'done') return isLight ? 'bg-zinc-900' : 'bg-white/90'
  if (status === 'bypassed') return isLight ? 'bg-zinc-300/60' : 'bg-zinc-800'
  return isLight ? 'bg-zinc-300' : 'bg-white/80'
}

function getProgressLabelClass(
  status: 'active' | 'done' | 'bypassed' | 'upcoming',
  isLight: boolean,
): string {
  if (status === 'active') return 'text-red font-semibold'
  if (status === 'done') return isLight ? 'text-zinc-800 font-medium' : 'text-zinc-200 font-medium'
  if (status === 'bypassed') return isLight ? 'text-zinc-400/80' : 'text-zinc-600'
  return isLight ? 'text-zinc-500' : 'text-zinc-500'
}

interface OnboardingShellProps {
  step: OnboardingStepId
  title: string
  subtitle: string
  maxWidthClass?: string
  biometricEnabled?: boolean
  error?: string | null
  cardRef?: RefObject<HTMLDivElement | null>
  children: ReactNode
}

export function OnboardingShell({
  step,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  biometricEnabled = true,
  error,
  cardRef,
  children,
}: OnboardingShellProps) {
  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const logoSrc = isLight ? '/assets/logos/thedgym-light.png' : '/assets/logos/thedgym.png'
  const currentIdx = ONBOARDING_STEPS.findIndex((s) => s.id === step)

  return (
    <div className="min-h-[calc(100vh-5rem)] flex flex-col items-center justify-center py-8 sm:py-12 px-4 sm:px-6">
      <div
        ref={cardRef}
        className={`relative z-10 w-full ${maxWidthClass} p-7 sm:p-10 rounded-3xl border transition-all duration-300 ${
          isLight
            ? 'bg-[#F5F4F0] text-zinc-950 border-zinc-900/15 shadow-[0_24px_70px_rgba(0,0,0,0.08)]'
            : 'bg-[#121214] text-zinc-50 border-white/10 shadow-[0_24px_80px_rgba(0,0,0,0.65)]'
        }`}
      >
        {/* Centered Top Brand & Step Heading */}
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

          <h1
            className={`text-2xl sm:text-[1.85rem] font-semibold tracking-tight ${
              isLight ? 'text-zinc-950' : 'text-zinc-50'
            }`}
          >
            {title}
          </h1>
          <p
            className={`mt-1.5 text-xs sm:text-sm max-w-md mx-auto leading-relaxed ${
              isLight ? 'text-zinc-600' : 'text-zinc-400'
            }`}
          >
            {subtitle}
          </p>
        </div>

        {/* Shared Error Alert */}
        {error && (
          <div
            role="alert"
            className={`mb-6 px-4 py-3 rounded-2xl border flex items-start gap-2.5 text-sm ${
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
            <span>{error}</span>
          </div>
        )}

        {/* Active Step Content */}
        <div>{children}</div>

        {/* Synchronized 4-Step Segmented Bottom Progress Bar */}
        <div
          aria-label="Registration progress"
          className="grid grid-cols-4 gap-2.5 sm:gap-3 pt-7 mt-7 max-w-md mx-auto"
        >
          {ONBOARDING_STEPS.map((item, idx) => {
            const isBypassed =
              !biometricEnabled && (item.id === 'id_scan' || item.id === 'face_liveness')
            let status: 'active' | 'done' | 'bypassed' | 'upcoming' = 'upcoming'
            if (idx === currentIdx) {
              status = 'active'
            } else if (isBypassed) {
              status = 'bypassed'
            } else if (idx < currentIdx) {
              status = 'done'
            }

            return (
              <div
                key={item.id}
                aria-current={status === 'active' ? 'step' : undefined}
                className="text-center"
              >
                <div
                  className={`h-1.5 rounded-full transition-colors duration-300 ${getProgressBarClass(
                    status,
                    isLight,
                  )}`}
                />
                <p
                  className={`mt-2 text-[10px] uppercase tracking-[0.14em] truncate transition-colors duration-200 ${getProgressLabelClass(
                    status,
                    isLight,
                  )}`}
                >
                  {item.label}
                </p>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

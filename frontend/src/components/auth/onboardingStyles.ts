export type OnboardingStepId = 'account' | 'id_scan' | 'face_liveness' | 'plan'

export const ONBOARDING_STEPS: readonly { id: OnboardingStepId; label: string }[] = [
  { id: 'account', label: 'ACCOUNT' },
  { id: 'id_scan', label: 'VALID ID' },
  { id: 'face_liveness', label: 'FACE SCAN' },
  { id: 'plan', label: 'PLAN' },
] as const

export function authLabelClass(isLight: boolean): string {
  return `block text-xs sm:text-[13px] font-medium ${
    isLight ? 'text-zinc-900' : 'text-zinc-100'
  }`
}

export function authPillInputClass(isLight: boolean): string {
  return [
    'w-full h-11 sm:h-12 rounded-full px-5 text-sm border transition-colors',
    'focus:outline-none focus:ring-2 focus:ring-red/40',
    isLight
      ? 'bg-white border-zinc-900/25 text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-900'
      : 'bg-[#0B0B0D] border-white/15 text-zinc-100 placeholder:text-zinc-500 focus:border-white/35',
  ].join(' ')
}

export function authPrimaryPillBtnClass(isLight: boolean): string {
  return [
    'h-12 rounded-full px-6 text-sm font-semibold inline-flex items-center justify-center gap-2',
    'transition-colors duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2',
    isLight
      ? 'bg-[#09080A] text-white hover:bg-zinc-800 focus-visible:ring-offset-[#F5F4F0]'
      : 'bg-white text-zinc-950 hover:bg-zinc-200 focus-visible:ring-offset-[#121214]',
  ].join(' ')
}

export function authSecondaryPillBtnClass(isLight: boolean): string {
  return [
    'h-11 rounded-full px-5 border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2',
    'transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red',
    isLight
      ? 'border-zinc-900/20 bg-white/70 text-zinc-900 hover:bg-white hover:border-zinc-900/40'
      : 'border-white/15 bg-transparent text-zinc-200 hover:bg-white/[0.06] hover:text-white hover:border-white/30',
  ].join(' ')
}

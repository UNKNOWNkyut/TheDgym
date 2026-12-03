import { useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dumbbell, Flame, Shield } from 'lucide-react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { useAuth } from '@/context/AuthContext'
import { SEO } from '@/components/ui/SEO'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { GlowGlassCard } from '@/components/ui/GlowGlassCard'
import {
  EXTENDED_PLANS,
  MEMBERSHIP_INCLUSIONS,
  PAYMENT_METHOD_OPTIONS,
  PUBLIC_PLANS,
} from '@/constants/plans'

gsap.registerPlugin(ScrollTrigger)

const FACILITY_PILLARS = [
  {
    id: 'strength-barbell',
    title: 'Strength & Barbell',
    description:
      'UNLIMITED ACCESS TO ROGUE BARBELLS, POWER RACKS, DEADLIFT PLATFORMS, AND FULL DUMBBELL RUNS.',
    href: '/about',
    icon: Dumbbell,
  },
  {
    id: 'tabata-hiit',
    title: 'Group Conditioning',
    description:
      'COMPLIMENTARY 6:00 PM TABATA & HIIT CLASSES ENGINEERED FOR STAMINA, SPEED, AND CONSISTENCY.',
    href: '/classes',
    icon: Flame,
  },
  {
    id: 'coaching-access',
    title: '1-on-1 Coaching',
    description:
      'PERSONALIZED STRENGTH, BODY RECOMPOSITION, AND 90-MINUTE BOXING SESSIONS WITH CERTIFIED COACHES.',
    href: '/trainers',
    icon: Shield,
  },
] as const

export function MembershipPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const heroRef = useRef<HTMLDivElement>(null)
  const plansRef = useRef<HTMLDivElement>(null)

  useGSAP(() => {
    if (!heroRef.current) return
    gsap.fromTo(
      heroRef.current.querySelectorAll('.hero-item'),
      { opacity: 0, y: 36 },
      { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out', stagger: 0.1 }
    )
  }, { scope: heroRef })

  useGSAP(() => {
    if (!plansRef.current) return
    plansRef.current.querySelectorAll('.plan-card').forEach((el, i) => {
      gsap.fromTo(el, { opacity: 0, y: 40 }, {
        opacity: 1, y: 0, duration: 0.6, ease: 'power3.out', delay: i * 0.08,
        clearProps: 'transform,opacity',
        scrollTrigger: { trigger: el, start: 'top 90%', once: true },
      })
    })
  }, { scope: plansRef })

  const handleAvailPlan = (slug: string) => {
    navigate(`/payment?plan=${encodeURIComponent(slug)}`)
  }

  return (
    <>
      <SEO
        title="Membership Plans"
        description="View The DGym membership plans. Day passes, monthly, and quarterly options. High End Premium Fitness Gym."
        canonical="https://thedgym.com/membership"
        ogImage="/assets/images/dgym_bg.jpg"
      />

      {/* Hero */}
      <div ref={heroRef} className="border-b border-zinc-200 dark:border-white/8 section-padding">
        <div className="container-dgym">
          <h1 className="hero-item font-display text-5xl md:text-7xl font-black uppercase tracking-tight text-zinc-950 dark:text-white mb-4 max-w-2xl">
            Plans That Fit<br />Your Training
          </h1>
          <p className="hero-item text-lg text-zinc-600 dark:text-zinc-400 max-w-lg leading-relaxed">
            Simple, transparent options for lifters and fitness enthusiasts.
          </p>
        </div>
      </div>

      {/* Plans */}
      <div ref={plansRef} className="container-dgym section-padding">
        <div className="plan-focus-grid grid grid-cols-1 md:grid-cols-3 gap-5 max-w-5xl mx-auto">
          {PUBLIC_PLANS.map((plan) => {
            const isUserCurrentPlan = Boolean(
              user?.has_active_membership && user.plan_name?.toLowerCase().includes(plan.name.toLowerCase()),
            )
            return (
              <div
                key={plan.slug}
                className={[
                  'plan-card plan-focus-card relative flex flex-col rounded-2xl border p-8',
                  plan.highlight
                    ? 'bg-surface border-red/35 shadow-[0_0_40px_rgba(229,9,19,0.12)]'
                    : 'bg-surface border-white/8',
                ].join(' ')}
              >
                {/* Badge */}
                {plan.badge && (
                  <div className="absolute -top-3 left-6">
                    <span
                      className={`inline-flex items-center px-3 py-0.5 rounded-full text-xs font-semibold tracking-wide ${
                        plan.highlight
                          ? 'bg-red text-white shadow-sm'
                          : 'bg-zinc-800 text-zinc-200 border border-white/15'
                      }`}
                    >
                      {plan.badge}
                    </span>
                  </div>
                )}

                <div className="mb-6">
                  <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-white mb-2">
                    {plan.name}
                  </h2>
                  <div className="flex items-baseline gap-2 mb-3">
                    <span className="text-4xl font-bold text-white tracking-tight">
                      {plan.priceFormatted}
                    </span>
                    <span className="text-sm text-zinc-300">{plan.period}</span>
                  </div>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    {plan.description}
                  </p>
                </div>

                {/* Features */}
                <ul className="space-y-3 mb-8 flex-1">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-3 text-sm text-zinc-200">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 mt-0.5" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      {f}
                    </li>
                  ))}
                </ul>

                {isUserCurrentPlan ? (
                  <Button fullWidth variant="secondary" disabled>
                    Current Active Plan ✓
                  </Button>
                ) : (
                  <Button
                    fullWidth
                    variant={plan.highlight ? 'primary' : 'secondary'}
                    onClick={() => handleAvailPlan(plan.slug)}
                  >
                    Avail This Plan
                  </Button>
                )}
              </div>
            )
          })}
        </div>

        {/* Extended Packages & ID-Verified Discounts */}
        <div className="max-w-5xl mx-auto mt-16">
          <div className="mb-6">
            <h2 className="font-display text-2xl md:text-3xl font-bold uppercase tracking-tight text-zinc-950 dark:text-white">
              Student, Senior / PWD & Long-Term Rates
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {EXTENDED_PLANS.map((plan) => {
              const isUserCurrentPlan = Boolean(
                user?.has_active_membership &&
                  user.plan_name?.toLowerCase() === plan.name.toLowerCase(),
              )
              return (
                <GlowGlassCard
                  key={plan.slug}
                  className="plan-card rounded-2xl"
                  innerClassName="flex flex-col justify-between p-6"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      {plan.badge && (
                        <Badge variant="default" size="sm" onDark>
                          {plan.badge}
                        </Badge>
                      )}
                    </div>
                    <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white mb-1">
                      {plan.name}
                    </h3>
                    <div className="flex items-baseline gap-1.5 mb-2">
                      <span className="text-2xl font-bold text-white">
                        {plan.priceFormatted}
                      </span>
                      <span className="text-xs text-zinc-300">{plan.period}</span>
                    </div>
                    {plan.requirement && (
                      <p className="text-xs text-zinc-300 mb-4 leading-relaxed">
                        {plan.requirement}
                      </p>
                    )}
                  </div>

                  {isUserCurrentPlan ? (
                    <Button fullWidth size="sm" variant="secondary" disabled>
                      Current Plan ✓
                    </Button>
                  ) : (
                    <Button
                      fullWidth
                      size="sm"
                      variant="secondary"
                      onClick={() => handleAvailPlan(plan.slug)}
                    >
                      Avail This Plan
                    </Button>
                  )}
                </GlowGlassCard>
              )
            })}
          </div>
        </div>

        {/* Facility & Coaching Pillars (Relocated from Home) */}
        <div className="max-w-5xl mx-auto mt-16">
          <div className="mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl md:text-3xl font-bold uppercase tracking-tight text-zinc-950 dark:text-white">
                Beyond Training
              </h2>
            </div>
            <p className="text-xs uppercase tracking-[0.12em] leading-relaxed text-zinc-600 dark:text-neutral-300 max-w-md">
              Comprehensive strength facilities, structured group conditioning, and flexible passes tailored to dedicated athletes.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {FACILITY_PILLARS.map((card) => {
              const IconComp = card.icon
              return (
                <GlowGlassCard
                  key={card.id}
                  to={card.href}
                  className="plan-card group rounded-2xl"
                  innerClassName="p-7 flex flex-col justify-between min-h-[260px]"
                >
                  <div className="w-12 h-12 rounded-lg bg-[#161519] border border-white/12 flex items-center justify-center text-red-400 shadow-[0_0_24px_rgba(229,9,19,0.2)] group-hover:scale-105 transition-transform duration-200">
                    <IconComp className="w-5 h-5" aria-hidden="true" />
                  </div>

                  <div className="space-y-2.5 pt-8">
                    <h3 className="font-display text-xl font-bold tracking-tight text-white">
                      {card.title}
                    </h3>
                    <p className="text-xs uppercase tracking-[0.1em] leading-relaxed text-zinc-300">
                      {card.description}
                    </p>
                  </div>
                </GlowGlassCard>
              )
            })}
          </div>
        </div>

        {/* Official Inclusions, Payment Channels & Policy */}
        <div className="max-w-5xl mx-auto mt-12 rounded-2xl border border-white/10 bg-surface p-6 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-300 mb-3">
              Membership Inclusions
            </p>
            <ul className="space-y-2.5">
              {MEMBERSHIP_INCLUSIONS.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm text-zinc-200">
                  <span className="text-red-400 font-bold">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-zinc-300 mb-2">
                Accepted Payment Methods
              </p>
              <div className="flex flex-wrap gap-2">
                {PAYMENT_METHOD_OPTIONS.slice(0, 6).map((pm) => (
                  <span
                    key={pm.value}
                    className="px-3 py-1 rounded-lg border border-white/15 bg-white/[0.04] text-xs text-zinc-200"
                  >
                    {pm.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 space-y-1.5 text-xs text-zinc-300 leading-relaxed">
              <p>
                <strong className="text-white">Annual Membership Card:</strong> Valid for 12 months; annual renewal is ₱1,000 (requires at least a 3-month gym subscription).
              </p>
              <p>
                <strong className="text-white">Cancellation Policy:</strong> All memberships, packages, and day passes are strictly non-refundable. Personal training is available as an add-on.
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

import { useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Minus, Plus } from 'lucide-react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { ALL_PUBLIC_PLANS, PUBLIC_PLANS } from '@/constants/plans'
import { OFFICIAL_COACHES } from '@/constants/coaches'
import { GYM_INFO } from '@/constants/gymInfo'
import { SEO } from '@/components/ui/SEO'
import { useDotTheme } from '@/components/ui/dot-pattern'
import {
  CinemaCurtainImage,
  CinemaHeading,
  CinemaTextLines,
  HeroPhotoReel,
  ViewfinderBrackets,
} from '@/components/ui/CinemaReveal'
import {
  FloorShutterGallery,
  PhilosophyDeckGallery,
} from '@/components/ui/ScrollExpandingGalleries'

gsap.registerPlugin(ScrollTrigger)

const HERO_REEL_PHOTOS = [
  { src: '/assets/images/hero-1.jpg', alt: 'Coach instructing athletes beside plate-loaded rack at The DGym' },
  { src: '/assets/images/hero-2.jpg', alt: 'Athlete training leg extensions on selectorized machine at The DGym' },
  { src: '/assets/images/hero-3.jpg', alt: 'DGym athletes in official crimson and black team apparel' },
  { src: '/assets/images/hero-4.jpg', alt: 'Evening group core and conditioning class on The DGym turf' },
  { src: '/assets/images/hero-5.jpg', alt: 'Heavy plate-loaded machines and Technogym weights at The DGym' },
  { src: '/assets/images/hero-6.jpg', alt: '1-on-1 personal training coaching and posture spot at The DGym' },
  { src: '/assets/images/hero-7.jpg', alt: 'Athlete performing seated cable rows on the strength floor' },
  { src: '/assets/images/hero-8.jpg', alt: 'Lower-body leg press training on crimson equipment at The DGym' },
] as const

const PHILOSOPHY_DECK = [
  {
    src: '/assets/images/img18.jpg',
    caption: 'Competition Powerlifting Platforms & Rogue Barbells',
  },
  {
    src: '/assets/images/img7.jpg',
    caption: 'Full Technogym Dumbbell Run up to 40 kg',
  },
  {
    src: '/assets/images/img12.jpg',
    caption: 'Conditioning Floor & 6:00 PM Group Classes',
  },
] as const

const FLOOR_ZONES = [
  {
    id: 'strength',
    label: 'Strength Zone',
    caption: 'Competition deadlift platforms, Rogue power bars, and calibrated plate-loaded rigs.',
    src: '/assets/images/dgym_bg.jpg',
  },
  {
    id: 'conditioning',
    label: 'Conditioning',
    caption: 'Complimentary daily 6:00 PM Tabata & HIIT sessions focused on metabolic work capacity.',
    src: '/assets/images/img12.jpg',
  },
  {
    id: 'coaching',
    label: 'Coaching Bay',
    caption: 'Dedicated biomechanics feedback, 90-minute boxing padwork, and progressive tracking.',
    src: '/assets/images/img10.jpg',
  },
] as const

const DAY_PASS_PRICE =
  PUBLIC_PLANS.find((plan) => plan.slug === 'day-pass')?.priceFormatted ?? '₱400'

const COACH_NAMES_SUMMARY = OFFICIAL_COACHES.map((c) => c.name).join(', ')

const HOME_FAQS = [
  {
    question: 'Is The DGym suitable for beginners?',
    answer:
      'Yes. Our coaches provide form assessments, equipment orientation, and scalable programming so beginners build confidence safely from day one.',
  },
  {
    question: 'Can I try the gym before committing to a monthly plan?',
    answer: `Yes. Start with our ${DAY_PASS_PRICE} Day Pass to train on the floor before choosing from our ${ALL_PUBLIC_PLANS.length} membership tiers.`,
  },
  {
    question: 'What is included in a standard membership?',
    answer:
      'Full access to cardio and strength equipment, complimentary 6:00 PM Tabata & HIIT classes, lockers, Wi-Fi lounge, and NFC Smart Keycard entry.',
  },
  {
    question: 'Do you offer 1-on-1 coaching and boxing training?',
    answer: `Yes. ${COACH_NAMES_SUMMARY} lead dedicated personal training and 90-minute boxing sessions bookable through your portal.`,
  },
] as const

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function HomePage() {
  const { theme } = useDotTheme()
  const isLight = theme === 'light'

  const heroRef = useRef<HTMLElement>(null)
  const coachOverlayRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const [deckIndex, setDeckIndex] = useState(0)
  const [floorIndex, setFloorIndex] = useState(0)
  const [openFaq, setOpenFaq] = useState(0)
  const faqBaseId = useId()

  // Contact Inquiry Form State (Screenshot 6)
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contactTopic, setContactTopic] = useState('')
  const [contactMessage, setContactMessage] = useState('')
  const [contactError, setContactError] = useState('')
  const [contactDraftSentTo, setContactDraftSentTo] = useState<string | null>(null)

  const prefersReduced = () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // Hero above-the-fold choreography
  useGSAP(
    () => {
      if (prefersReduced() || !heroRef.current) return
      const items = heroRef.current.querySelectorAll('.hero-entrance')
      if (!items.length) return
      gsap.fromTo(
        items,
        { opacity: 0, y: 28 },
        {
          opacity: 1,
          y: 0,
          duration: 0.8,
          stagger: 0.1,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
        },
      )
    },
    { scope: heroRef },
  )

  // Portfolio Works.jsx-inspired GPU clipPath hover wipe on coach rows
  const handleCoachEnter = (slug: string) => {
    if (prefersReduced() || typeof window === 'undefined' || window.innerWidth < 768) return
    const overlay = coachOverlayRefs.current[slug]
    if (!overlay) return
    gsap.killTweensOf(overlay)
    gsap.fromTo(
      overlay,
      { clipPath: 'polygon(0 100%, 100% 100%, 100% 100%, 0 100%)' },
      {
        clipPath: 'polygon(0 0%, 100% 0%, 100% 100%, 0% 100%)',
        duration: 0.24,
        ease: 'power2.out',
      },
    )
  }

  const handleCoachLeave = (slug: string) => {
    if (prefersReduced() || typeof window === 'undefined' || window.innerWidth < 768) return
    const overlay = coachOverlayRefs.current[slug]
    if (!overlay) return
    gsap.killTweensOf(overlay)
    gsap.to(overlay, {
      clipPath: 'polygon(0 100%, 100% 100%, 100% 100%, 0 100%)',
      duration: 0.22,
      ease: 'power2.in',
    })
  }

  const handleContactSubmit = (e: FormEvent) => {
    e.preventDefault()
    const cleanName = contactName.trim()
    const cleanEmail = contactEmail.trim()
    const cleanMsg = contactMessage.trim()
    if (!cleanName || !EMAIL_RE.test(cleanEmail) || !cleanMsg) {
      setContactError('Please enter your name, a valid email address, and your message.')
      return
    }
    setContactError('')
    const subject = encodeURIComponent(
      `The DGym Inquiry${contactTopic.trim() ? `: ${contactTopic.trim()}` : ''}`,
    )
    const body = encodeURIComponent(
      `Name: ${cleanName}\nEmail: ${cleanEmail}\nProgram/Plan: ${
        contactTopic.trim() || 'General Inquiry'
      }\n\n${cleanMsg}`,
    )
    window.location.href = `${GYM_INFO.emailHref}?subject=${subject}&body=${body}`
    setContactDraftSentTo(cleanEmail)
    setContactName('')
    setContactEmail('')
    setContactTopic('')
    setContactMessage('')
  }

  const cardSurface = isLight
    ? 'bg-white border-zinc-200 shadow-sm'
    : 'bg-[#0D0C0F]/90 border-white/12'
  const mutedText = isLight ? 'text-zinc-600' : 'text-neutral-300'

  return (
    <>
      <SEO
        description="High End Premium Weightlifting, Powerlifting, and Fitness Gym. Free weights, competition platforms, and 1-on-1 coaching."
        canonical="https://thedgym.com/"
        ogImage="/assets/images/dgym_bg.jpg"
      />

      {/* 1. CINEMATIC HERO — Bold Headline, Curved Marquee & Crimson Light Leaks */}
      <section
        id="hero"
        ref={heroRef}
        className="relative min-h-[100svh] flex flex-col justify-center overflow-hidden pt-20 sm:pt-24 pb-12"
        aria-label="The DGym — Strength & Performance Gym"
      >
        <ViewfinderBrackets
          className="inset-x-4 sm:inset-x-8 top-16 sm:top-20 bottom-12 sm:bottom-14"
          colorClass={isLight ? 'border-zinc-500/40' : 'border-white/50'}
        />

        {/* Ambient Left & Right Vertical Crimson Light Leaks matching dg-cinema */}
        {!isLight && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none z-30 absolute inset-y-8 left-[4%] sm:left-[7%] w-12 sm:w-20 bg-gradient-to-b from-transparent via-red/50 to-transparent blur-2xl opacity-85"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none z-30 absolute inset-y-8 right-[4%] sm:right-[7%] w-12 sm:w-20 bg-gradient-to-b from-transparent via-red/50 to-transparent blur-2xl opacity-85"
            />
          </>
        )}

        <div className="relative z-20 w-full flex flex-col items-center">
          {/* Separated Hero Display Title (zero overlap with marquee) */}
          <div className="hero-entrance relative z-20 px-4 text-center mb-5 sm:mb-7 md:mb-8 max-w-6xl mx-auto">
            <h1
              className={
                isLight
                  ? 'font-display text-3xl sm:text-5xl md:text-6xl lg:text-[4.25rem] xl:text-[4.75rem] font-bold uppercase tracking-tight text-zinc-900 leading-[1.06]'
                  : 'cinema-heading-h1 !text-[clamp(2rem,5.2vw,4.75rem)] !leading-[1.06]'
              }
            >
              BUILD CONSISTENCY
              <span className="block">BUILD HABITS</span>
            </h1>
          </div>

          {/* Smooth Curved DG-Cinema Perspective Photo Reel */}
          <div className="hero-entrance w-full">
            <HeroPhotoReel photos={HERO_REEL_PHOTOS} isLight={isLight} />
          </div>

          {/* Centered Uppercase Editorial Statement & Pill Actions */}
          <div className="hero-entrance max-w-xl mx-auto px-6 text-center mt-6 space-y-5">
            <p
              className={`text-xs sm:text-sm uppercase tracking-[0.14em] leading-relaxed ${
                isLight ? 'text-zinc-700' : 'text-neutral-200'
              }`}
            >
              We build strength, conditioning, and athletic consistency. Engineered for serious training.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-4">
              <Link to="/membership" className="cinema-pill-btn">
                <span>Avail Membership</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link
                to="/classes"
                className={`inline-flex items-center justify-center gap-2 rounded-full border-0 bg-transparent px-7 py-4 text-xs font-semibold uppercase tracking-[0.14em] transition-colors duration-200 hover:underline underline-offset-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
                  isLight
                    ? 'text-zinc-700 hover:text-zinc-950'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                <span>Explore Classes</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. PHILOSOPHY — Stacked Interactive Deck & Numbered Pillars (Screenshot 2) */}
      <section id="philosophy" className="overflow-x-clip py-24 md:py-32 px-4 sm:px-6 lg:px-7 max-w-[1680px] mx-auto">
        <CinemaHeading
          title="We Build Real Strength"
          isLight={isLight}
          className="mb-14 md:mb-20"
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
          {/* Interactive Stacked Photo Deck matching Screenshot 2 */}
          <div className="lg:col-span-6">
            <PhilosophyDeckGallery
              items={PHILOSOPHY_DECK}
              activeIndex={deckIndex}
              onAdvance={() => setDeckIndex((prev) => (prev + 1) % PHILOSOPHY_DECK.length)}
              isLight={isLight}
            />
          </div>

          {/* 01 / 02 / 03 Staggered Philosophy Copy */}
          <div className="lg:col-span-6 space-y-10">
            <div className="space-y-2.5">
              <span className="block text-xs font-bold tracking-[0.2em] cinema-red-glow">01</span>
              <CinemaTextLines
                lines={[
                  'Competition deadlift platforms, Rogue power bars, and full Technogym dumbbell runs up to 40 kg.',
                ]}
                lineClassName={`text-sm sm:text-base uppercase tracking-[0.1em] leading-relaxed ${
                  isLight ? 'text-zinc-800' : 'text-neutral-200'
                }`}
              />
            </div>

            <div className="space-y-2.5">
              <span className="block text-xs font-bold tracking-[0.2em] cinema-red-glow">02</span>
              <CinemaTextLines
                lines={[
                  'Complimentary daily 6:00 PM Tabata and HIIT classes included with active memberships.',
                ]}
                lineClassName={`text-sm sm:text-base uppercase tracking-[0.1em] leading-relaxed ${
                  isLight ? 'text-zinc-800' : 'text-neutral-200'
                }`}
              />
            </div>

            <div className="space-y-2.5">
              <span className="block text-xs font-bold tracking-[0.2em] cinema-red-glow">03</span>
              <CinemaTextLines
                lines={[
                  'Frictionless NFC Smart Keycard gate entry synchronized with personalized workout & coach portals.',
                ]}
                lineClassName={`text-sm sm:text-base uppercase tracking-[0.1em] leading-relaxed ${
                  isLight ? 'text-zinc-800' : 'text-neutral-200'
                }`}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. FLAGSHIP FLOOR — Shutter Edge Mirror Showcase (Screenshot 3) */}
      <section id="floor" className="overflow-x-clip py-24 md:py-32 px-4 sm:px-6 lg:px-7 max-w-[1680px] mx-auto">
        <CinemaHeading
          title="Strength Floor"
          isLight={isLight}
          className="mb-10"
        />

        {/* Stepped Filmstrip Shutter Stage matching Screenshot 3 */}
        <FloorShutterGallery
          zones={FLOOR_ZONES}
          activeIndex={floorIndex}
          onSelectZone={setFloorIndex}
          isLight={isLight}
        />
      </section>

      {/* 4. TEAM & COMMUNITY — Viewfinder Curtain Photo + Portfolio Works Hover Rows (Screenshot 4) */}
      <section id="team" className="py-24 md:py-32 px-4 sm:px-6 lg:px-7 max-w-[1680px] mx-auto space-y-14">
        <CinemaHeading
          title="Join Us"
          description="Train alongside dedicated coaches built to push technique, accountability, and longevity."
          isLight={isLight}
          rightSlot={
            <Link to="/trainers" className="cinema-pill-btn">
              <span>Meet Coaches</span>
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          }
        />

        {/* Framed Widescreen Community Photo with Viewfinder Brackets */}
        <div className="border border-white/15 bg-surface">
          <CinemaCurtainImage
            src="/assets/images/img6.jpg"
            alt="Coach-led strength and conditioning community at The DGym"
            aspectClass="aspect-[16/9]"
            showBrackets
            overlay={
              <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/25" />
            }
          />
        </div>

        {/* Portfolio Works.jsx-Inspired Interactive Coach Rows */}
        <div className={`divide-y border-y ${isLight ? 'divide-zinc-300 border-zinc-300' : 'divide-white/12 border-white/12'}`}>
          {OFFICIAL_COACHES.map((coach) => (
            <Link
              key={coach.name}
              to="/trainers"
              onMouseEnter={() => handleCoachEnter(coach.name)}
              onMouseLeave={() => handleCoachLeave(coach.name)}
              className="group relative block py-6 px-4 sm:px-6 overflow-hidden transition-colors"
            >
              {/* GPU Clip-Path Hover Wipe Background */}
              <div
                ref={(el) => {
                  coachOverlayRefs.current[coach.name] = el
                }}
                aria-hidden="true"
                style={{ clipPath: 'polygon(0 100%, 100% 100%, 100% 100%, 0 100%)' }}
                className="pointer-events-none hidden md:block absolute inset-0 bg-red -z-10"
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-transform duration-300 md:group-hover:translate-x-2">
                <div className="flex items-baseline gap-4">
                  <h3
                    className={`font-display text-xl sm:text-2xl font-bold uppercase tracking-tight transition-colors ${
                      isLight
                        ? 'text-zinc-900 md:group-hover:text-white'
                        : 'text-white'
                    }`}
                  >
                    {coach.name}
                  </h3>
                  <span
                    className={`text-xs uppercase tracking-[0.16em] transition-colors ${
                      isLight
                        ? 'text-zinc-600 md:group-hover:text-white/90'
                        : 'text-neutral-400 md:group-hover:text-white/90'
                    }`}
                  >
                    {coach.role}
                  </span>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <span
                    className={`text-xs uppercase tracking-wider px-2.5 py-1 border transition-colors ${
                      isLight
                        ? 'border-zinc-300 text-zinc-700 md:group-hover:border-white/40 md:group-hover:text-white'
                        : 'border-white/15 text-neutral-300 md:group-hover:border-white/40 md:group-hover:text-white'
                    }`}
                  >
                    {coach.specialties[0] ?? coach.primaryFocus}
                  </span>
                  <ArrowUpRight
                    className={`w-5 h-5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${
                      isLight
                        ? 'text-red md:group-hover:text-white'
                        : 'text-red md:group-hover:text-white'
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 5. COMPACT EDITORIAL FAQ */}
      <section id="faq" className="py-20 md:py-28 px-4 sm:px-6 lg:px-7 max-w-[1680px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start pt-4">
          <div className="lg:col-span-4 space-y-2">
            <h3 className={`font-display text-2xl sm:text-3xl font-bold uppercase ${isLight ? 'text-zinc-900' : 'text-white'}`}>
              Common Questions
            </h3>
            <p className={`text-sm leading-relaxed ${mutedText}`}>
              Quick answers on passes, 6:00 PM group classes, coaching, and NFC entry.
            </p>
          </div>

          <div className={`lg:col-span-8 divide-y border-y ${isLight ? 'divide-zinc-300 border-zinc-300' : 'divide-white/12 border-white/12'}`}>
            {HOME_FAQS.map((item, idx) => {
              const isOpen = openFaq === idx
              const btnId = `${faqBaseId}-btn-${idx}`
              const panelId = `${faqBaseId}-panel-${idx}`
              return (
                <div key={item.question} className="py-5">
                  <button
                    id={btnId}
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="w-full flex items-center justify-between gap-4 text-left cursor-pointer group"
                  >
                    <span
                      className={`text-base font-semibold transition-colors ${
                        isOpen ? 'text-red' : isLight ? 'text-zinc-900 group-hover:text-red' : 'text-white group-hover:text-red'
                      }`}
                    >
                      {item.question}
                    </span>
                    <span className="shrink-0 text-neutral-400">
                      {isOpen ? <Minus className="w-4 h-4 text-red" /> : <Plus className="w-4 h-4" />}
                    </span>
                  </button>
                  <div id={panelId} role="region" aria-labelledby={btnId} hidden={!isOpen}>
                    <p className={`mt-3 text-sm leading-relaxed pr-8 ${mutedText}`}>{item.answer}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* 6. CONTACT INQUIRY — Minimalist Line Inputs & Pill Submit (Screenshot 6: DROP US A LINE!) */}
      <section id="contact" className="py-24 md:py-32 px-4 sm:px-6 lg:px-7 max-w-[1680px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
          {/* Left Giant Display Title & Facility Details */}
          <div className="lg:col-span-5 space-y-8">
            <CinemaHeading
              title="Drop Us A Line!"
              isLight={isLight}
            />

            <div className={`space-y-2 text-sm leading-relaxed ${mutedText}`}>
              <p className={`font-semibold ${isLight ? 'text-zinc-900' : 'text-white'}`}>
                {GYM_INFO.operatingHoursSummary}
              </p>
              <p className="pt-1">
                <a href={GYM_INFO.phoneHref} className="text-red font-semibold hover:underline tabular-nums">
                  {GYM_INFO.phoneDisplay}
                </a>
                {' • '}
                <a href={GYM_INFO.emailHref} className="hover:underline break-all">
                  {GYM_INFO.email}
                </a>
              </p>
              <p className="pt-2">
                <Link to="/contact" className="text-red font-semibold hover:underline">
                  Visit our Contact page for full address &amp; directions →
                </Link>
              </p>
            </div>
          </div>

          {/* Right Bottom-Border Form matching Screenshot 6 */}
          <div className="lg:col-span-7">
            {contactDraftSentTo ? (
              <div className={`border p-8 space-y-4 ${cardSurface}`}>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-red">
                  Inquiry Draft Opened
                </p>
                <p className={`text-sm leading-relaxed ${mutedText}`}>
                  Your email client opened a pre-filled inquiry from{' '}
                  <span className={isLight ? 'text-zinc-900 font-semibold' : 'text-white font-semibold'}>
                    {contactDraftSentTo}
                  </span>{' '}
                  addressed to{' '}
                  <a href={GYM_INFO.emailHref} className="text-red underline">
                    {GYM_INFO.email}
                  </a>
                  .
                </p>
                <button
                  type="button"
                  onClick={() => setContactDraftSentTo(null)}
                  className="cinema-pill-btn cursor-pointer"
                >
                  Send Another Inquiry
                </button>
              </div>
            ) : (
              <form onSubmit={handleContactSubmit} noValidate className="space-y-8">
                <div>
                  <label htmlFor="home-contact-name" className="sr-only">
                    Name
                  </label>
                  <input
                    id="home-contact-name"
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Name"
                    required
                    className={`cinema-input ${isLight ? '!text-zinc-900 !border-zinc-400' : ''}`}
                  />
                </div>

                <div>
                  <label htmlFor="home-contact-email" className="sr-only">
                    Email
                  </label>
                  <input
                    id="home-contact-email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="Email"
                    required
                    className={`cinema-input ${isLight ? '!text-zinc-900 !border-zinc-400' : ''}`}
                  />
                </div>

                <div>
                  <label htmlFor="home-contact-topic" className="sr-only">
                    Program or Membership Plan
                  </label>
                  <input
                    id="home-contact-topic"
                    type="text"
                    value={contactTopic}
                    onChange={(e) => setContactTopic(e.target.value)}
                    placeholder="Program or Membership Plan"
                    className={`cinema-input ${isLight ? '!text-zinc-900 !border-zinc-400' : ''}`}
                  />
                </div>

                <div>
                  <label htmlFor="home-contact-message" className="sr-only">
                    Message
                  </label>
                  <textarea
                    id="home-contact-message"
                    rows={3}
                    maxLength={1000}
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    placeholder="Message"
                    required
                    className={`cinema-input resize-y ${isLight ? '!text-zinc-900 !border-zinc-400' : ''}`}
                  />
                  <div className="flex justify-end mt-1.5">
                    <span className="text-[11px] text-neutral-400 tabular-nums">
                      {1000 - contactMessage.length} symbols
                    </span>
                  </div>
                </div>

                {contactError && (
                  <p role="alert" className="text-xs font-medium text-red-400">
                    {contactError}
                  </p>
                )}

                <button type="submit" className="cinema-pill-btn w-full cursor-pointer">
                  Send Message
                </button>
              </form>
            )}
          </div>
        </div>
      </section>
    </>
  )
}

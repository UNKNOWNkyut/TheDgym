import { useRef, type ReactNode } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Observer } from 'gsap/Observer'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(ScrollTrigger, Observer)

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

interface ViewfinderBracketsProps {
  className?: string
  colorClass?: string
}

/** Delicate L-shaped viewfinder frame brackets inspired by cinema camera gates. */
export function ViewfinderBrackets({
  className = 'inset-4 sm:inset-6',
  colorClass = 'border-white/55',
}: ViewfinderBracketsProps) {
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute ${className} z-20`}>
      <span className={`absolute top-0 left-0 w-4 h-4 border-t border-l ${colorClass}`} />
      <span className={`absolute top-0 right-0 w-4 h-4 border-t border-r ${colorClass}`} />
      <span className={`absolute bottom-0 left-0 w-4 h-4 border-b border-l ${colorClass}`} />
      <span className={`absolute bottom-0 right-0 w-4 h-4 border-b border-r ${colorClass}`} />
    </div>
  )
}

interface CinemaHeadingProps {
  title: string
  description?: string
  align?: 'left' | 'center'
  rightSlot?: ReactNode
  isLight?: boolean
  className?: string
}

/** Portfolio-inspired clip-masked upward display heading reveal with subtle Benzin glow. */
export function CinemaHeading({
  title,
  description,
  align = 'left',
  rightSlot,
  isLight = false,
  className = '',
}: CinemaHeadingProps) {
  const scopeRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      if (prefersReducedMotion() || !scopeRef.current) return
      const items = scopeRef.current.querySelectorAll('.cinema-mask-item')
      if (!items.length) return
      gsap.fromTo(
        items,
        { opacity: 0, y: 42 },
        {
          opacity: 1,
          y: 0,
          duration: 0.85,
          stagger: 0.09,
          ease: 'circ.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: scopeRef.current,
            start: 'top 88%',
            once: true,
          },
        },
      )
    },
    { scope: scopeRef },
  )

  const centered = align === 'center'

  return (
    <div
      ref={scopeRef}
      className={`flex flex-col ${
        rightSlot && !centered ? 'md:flex-row md:items-end justify-between gap-6' : centered ? 'items-center text-center' : ''
      } ${className}`}
    >
      <div className={centered ? 'max-w-3xl space-y-3' : 'space-y-3 max-w-3xl'}>
        <div className="overflow-hidden py-2 -my-1">
          <h2
            className={`cinema-mask-item ${
              isLight
                ? 'font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-zinc-900 leading-[1.06]'
                : 'cinema-heading-h2'
            }`}
          >
            {title}
          </h2>
        </div>
        {description && (
          <div className="overflow-hidden">
            <p
              className={`cinema-mask-item text-xs sm:text-sm uppercase tracking-[0.14em] leading-relaxed max-w-xl ${
                centered ? 'mx-auto' : ''
              } ${isLight ? 'text-zinc-600' : 'text-neutral-300'}`}
            >
              {description}
            </p>
          </div>
        )}
      </div>

      {rightSlot && (
        <div className="shrink-0 overflow-visible">
          <div className="cinema-mask-item">{rightSlot}</div>
        </div>
      )}
    </div>
  )
}

interface CinemaCurtainImageProps {
  src: string
  alt: string
  aspectClass?: string
  showBrackets?: boolean
  grayscale?: boolean
  priority?: boolean
  className?: string
  overlay?: ReactNode
}

/** Showcase image container with optional viewfinder brackets and overlay scrim. */
export function CinemaCurtainImage({
  src,
  alt,
  aspectClass = 'aspect-[16/10]',
  showBrackets = false,
  grayscale = false,
  priority = false,
  className = '',
  overlay,
}: CinemaCurtainImageProps) {
  return (
    <div className={`relative overflow-hidden ${aspectClass} ${className}`}>
      <img
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        className={`w-full h-full object-cover transition-transform duration-700 ${
          grayscale ? 'grayscale contrast-125 group-hover:grayscale-0 group-hover:scale-105' : ''
        }`}
      />
      {overlay}
      {showBrackets && <ViewfinderBrackets className="inset-3 sm:inset-5" />}
    </div>
  )
}

interface CinemaTextLinesProps {
  lines: readonly string[]
  className?: string
  lineClassName?: string
}

/** Staggered GPU scroll-reveal lines matching portfolio AnimatedTextLines timing. */
export function CinemaTextLines({
  lines,
  className = '',
  lineClassName = '',
}: CinemaTextLinesProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      if (prefersReducedMotion() || !containerRef.current) return
      const nodes = containerRef.current.querySelectorAll('.cinema-text-line')
      if (!nodes.length) return
      gsap.fromTo(
        nodes,
        { y: 36, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.85,
          stagger: 0.14,
          ease: 'circ.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: containerRef.current,
            start: 'top 90%',
            once: true,
          },
        },
      )
    },
    { scope: containerRef },
  )

  return (
    <div ref={containerRef} className={className}>
      {lines.map((line, i) => (
        <span key={`${i}-${line.slice(0, 12)}`} className={`cinema-text-line block ${lineClassName}`}>
          {line}
        </span>
      ))}
    </div>
  )
}

interface ReelPhoto {
  src: string
  alt: string
}

interface HeroPhotoReelProps {
  photos: readonly ReelPhoto[]
  isLight?: boolean
  className?: string
}

/**
 * Infinite GPU-accelerated horizontal photo reel with scroll-velocity pulse
 * and subtle dark edge curtains matching Did Global Cinema's hero reel.
 */
const HERO_REEL_MASK_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1000 320' preserveAspectRatio='none'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0%25' y1='0%25' x2='100%25' y2='0%25'%3E%3Cstop offset='0%25' stop-color='white' stop-opacity='0'/%3E%3Cstop offset='10%25' stop-color='white' stop-opacity='1'/%3E%3Cstop offset='90%25' stop-color='white' stop-opacity='1'/%3E%3Cstop offset='100%25' stop-color='white' stop-opacity='0'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M0,0 Q500,46 1000,0 L1000,320 Q500,274 0,320 Z' fill='url(%23g)'/%3E%3C/svg%3E\")"

export function HeroPhotoReel({ photos, isLight = false, className = '' }: HeroPhotoReelProps) {
  const reelRef = useRef<HTMLDivElement>(null)
  const loopTweenRef = useRef<gsap.core.Tween | null>(null)
  const isHoveredRef = useRef(false)
  const reducedMotion = prefersReducedMotion()

  useGSAP(
    () => {
      if (reducedMotion || !reelRef.current) return
      const track = reelRef.current.querySelector('.reel-track')
      if (!track) return

      const loopTween = gsap.to(track, {
        xPercent: -50,
        force3D: true,
        duration: 34,
        ease: 'none',
        repeat: -1,
      })
      loopTweenRef.current = loopTween

      const scrollBoost = Observer.create({
        type: 'wheel,touch',
        onChangeY(self) {
          if (isHoveredRef.current) return
          const boost = self.deltaY >= 0 ? 2.4 : -1.8
          gsap
            .timeline({ defaults: { ease: 'none' } })
            .to(loopTween, { timeScale: boost, duration: 0.2, overwrite: true })
            .to(loopTween, { timeScale: 1, duration: 1.0 }, '+=0.15')
        },
      })

      return () => {
        scrollBoost.kill()
        loopTween.kill()
        loopTweenRef.current = null
      }
    },
    { scope: reelRef, dependencies: [reducedMotion] },
  )

  const handleMouseEnter = () => {
    isHoveredRef.current = true
    if (loopTweenRef.current) {
      gsap.to(loopTweenRef.current, {
        timeScale: 0,
        duration: 0.35,
        ease: 'power2.out',
        overwrite: true,
      })
    }
  }

  const handleMouseLeave = () => {
    isHoveredRef.current = false
    if (loopTweenRef.current) {
      gsap.to(loopTweenRef.current, {
        timeScale: 1,
        duration: 0.45,
        ease: 'power2.inOut',
        overwrite: true,
      })
    }
  }

  const renderGroup = (groupKey: string, isDuplicate = false) => (
    <div
      key={groupKey}
      aria-hidden={isDuplicate || undefined}
      className="flex shrink-0 items-center gap-5 sm:gap-7 md:gap-9 pr-5 sm:pr-7 md:pr-9"
    >
      {photos.map((photo, idx) => (
        <div
          key={`${groupKey}-${photo.src}-${idx}`}
          className={`shrink-0 w-52 sm:w-60 md:w-68 lg:w-72 h-52 sm:h-60 md:h-[264px] overflow-hidden border bg-surface shadow-2xl ${
            isLight ? 'border-zinc-900/10' : 'border-white/10'
          }`}
        >
          <img
            src={photo.src}
            alt={isDuplicate ? '' : photo.alt}
            loading={!isDuplicate && idx < 5 ? 'eager' : 'lazy'}
            className="w-full h-full object-cover contrast-115 brightness-95 hover:scale-105 transition-transform duration-700"
          />
        </div>
      ))}
    </div>
  )

  return (
    <div
      ref={reelRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`relative w-full py-1 ${
        reducedMotion ? 'overflow-x-auto' : 'overflow-hidden'
      } ${className}`}
      style={{
        maskImage: HERO_REEL_MASK_SVG,
        WebkitMaskImage: HERO_REEL_MASK_SVG,
        maskSize: '100% 100%',
        WebkitMaskSize: '100% 100%',
        maskRepeat: 'no-repeat',
        WebkitMaskRepeat: 'no-repeat',
      }}
    >
      <div className="reel-track flex w-max items-center will-change-transform">
        {renderGroup('primary', false)}
        {!reducedMotion && renderGroup('clone', true)}
      </div>
    </div>
  )
}

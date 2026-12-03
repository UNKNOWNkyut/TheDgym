import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'

const INTRO_STORAGE_KEY = 'dgym_cinema_intro_v2'

const PUBLIC_INTRO_ROUTES = new Set([
  '/',
  '/about',
  '/membership',
  '/classes',
  '/trainers',
  '/contact',
  '/faq',
  '/privacy',
  '/terms',
])

const SHUTTER_COLUMNS = [0, 1, 2, 3] as const

function shouldSkipIntroInitial(): boolean {
  if (typeof window === 'undefined') return true
  if (new URLSearchParams(window.location.search).get('intro') === '1') return false
  try {
    return sessionStorage.getItem(INTRO_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function CinemaIntroLoader() {
  const { pathname } = useLocation()
  const overlayRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const counterRef = useRef<HTMLDivElement>(null)
  const [dismissed, setDismissed] = useState<boolean>(shouldSkipIntroInitial)

  const normalizedPath = pathname.replace(/\/+$/, '') || '/'
  const shouldRender = !dismissed && PUBLIC_INTRO_ROUTES.has(normalizedPath)

  useGSAP(
    () => {
      if (!shouldRender || !overlayRef.current) return

      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const countDuration = reducedMotion ? 0.75 : 1.1
      const sweepInDuration = reducedMotion ? 0.28 : 0.42
      const sweepOutDuration = reducedMotion ? 0.3 : 0.46
      const stagger = reducedMotion ? 0.03 : 0.055

      const markAndDismiss = () => {
        try {
          sessionStorage.setItem(INTRO_STORAGE_KEY, 'true')
        } catch {
          // Ignore sessionStorage restrictions in private browsing
        }
        setDismissed(true)
      }

      const safetyTimer = window.setTimeout(markAndDismiss, 2700)

      const stripes = overlayRef.current.querySelectorAll('.cinema-shutter-stripe')
      gsap.set(stripes, { scaleX: 0, transformOrigin: 'left center' })

      const counter = { val: 0 }
      const tl = gsap.timeline({
        onComplete: () => {
          window.clearTimeout(safetyTimer)
          markAndDismiss()
        },
      })

      tl.to(counter, {
        val: 100,
        duration: countDuration,
        ease: 'power2.inOut',
        onUpdate: () => {
          if (counterRef.current) {
            counterRef.current.textContent = `${Math.round(counter.val)}%`
          }
        },
      })
        .to(
          stripes,
          {
            scaleX: 1,
            duration: sweepInDuration,
            stagger,
            ease: 'power3.inOut',
          },
          '+=0.06',
        )
        .add(() => {
          if (stageRef.current) {
            gsap.set(stageRef.current, { autoAlpha: 0 })
          }
        })
        .set(stripes, { transformOrigin: 'right center' })
        .to(stripes, {
          scaleX: 0,
          duration: sweepOutDuration,
          stagger,
          ease: 'power3.inOut',
        })

      return () => {
        window.clearTimeout(safetyTimer)
        tl.kill()
      }
    },
    { scope: overlayRef, dependencies: [shouldRender] },
  )

  if (!shouldRender || typeof document === 'undefined') return null

  return createPortal(
    <div ref={overlayRef} role="status" aria-live="polite" aria-label="Loading The DGym">
      {/* Stage 1: Dark canvas & centered percentage counter */}
      <div
        ref={stageRef}
        className="fixed inset-0 z-[99998] flex items-center justify-center bg-[#09080A] px-6 text-white select-none"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 45%, rgba(229, 9, 19, 0.14) 0%, rgba(9, 8, 10, 0.94) 55%, #09080A 100%)',
        }}
      >
        <div
          ref={counterRef}
          className="font-display text-4xl sm:text-5xl font-bold tracking-wider text-white tabular-nums"
        >
          0%
        </div>
      </div>

      {/* Stage 2: Four Crimson GPU Shutter Stripes */}
      <div aria-hidden="true" className="fixed inset-0 z-[99999] flex pointer-events-none">
        {SHUTTER_COLUMNS.map((col) => (
          <div
            key={col}
            className="cinema-shutter-stripe flex-1 h-full bg-red scale-x-0 origin-left will-change-transform"
          />
        ))}
      </div>
    </div>,
    document.body,
  )
}

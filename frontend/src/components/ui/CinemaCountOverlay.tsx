import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'

interface CinemaCountOverlayProps {
  visible: boolean
  durationMs?: number
  label?: string
}

/** Minimal 0%-100% counting transition overlay matching the CinemaIntroLoader preloader. */
export function CinemaCountOverlay({
  visible,
  durationMs = 750,
  label = 'Loading',
}: CinemaCountOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const counterRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      if (!visible || !counterRef.current) return

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      const durationSec = reducedMotion ? Math.min(durationMs / 1000, 0.35) : durationMs / 1000
      const counter = { val: 0 }
      counterRef.current.textContent = '0%'

      const tween = gsap.to(counter, {
        val: 100,
        duration: durationSec,
        ease: 'power2.inOut',
        onUpdate: () => {
          if (counterRef.current) {
            counterRef.current.textContent = `${Math.round(counter.val)}%`
          }
        },
      })

      return () => {
        tween.kill()
      }
    },
    { scope: overlayRef, dependencies: [visible, durationMs] },
  )

  if (!visible || typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={overlayRef}
      role="status"
      aria-live="polite"
      aria-label={label}
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-[#09080A] px-6 text-white select-none"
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
    </div>,
    document.body,
  )
}

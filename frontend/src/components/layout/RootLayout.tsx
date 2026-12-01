import { useEffect, useState, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import { ScrollProgressBar } from '@/components/layout/ScrollProgressBar'
import { BackToTop } from '@/components/layout/BackToTop'
import { DotPattern, useDotTheme } from '@/components/ui/dot-pattern'
import { useLenis } from '@/hooks/useLenis'

interface RootLayoutProps {
  children?: ReactNode
}

function formatManilaClock(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date())
}

/**
 * RootLayout wraps public pages (Home, About, Membership, Classes, Trainers, Contact).
 * Provides Lenis-GSAP scroll, Did Global Cinema film-grain dark canvas, and Light/Dark DotThemeContext.
 */
export function RootLayout({ children }: RootLayoutProps) {
  useLenis()
  const location = useLocation()
  const hideFooter = [
    '/login',
    '/register',
    '/payment',
    '/forgot-password',
    '/reset-password',
  ].includes(location.pathname)
  const isHome = location.pathname === '/'

  const { theme, setTheme } = useDotTheme()

  const [clockText, setClockText] = useState<string>(() => formatManilaClock())

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(formatManilaClock())
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  const isLight = theme === 'light'

  return (
      <div
        data-dot-theme={theme}
        className={[
          'relative min-h-screen transition-colors duration-500 font-body',
          isLight ? 'bg-[#f4f4f6] text-zinc-900' : 'bg-[#09080a] text-white',
        ].join(' ')}
      >
        {/* Subtle dot grid layer across all public pages (dark & light) */}
        <div
          className={[
            'pointer-events-none fixed inset-0 z-0 transition-opacity duration-500',
            isLight ? 'opacity-70' : 'opacity-25',
          ].join(' ')}
          aria-hidden="true"
        >
          <DotPattern
            width={24}
            height={24}
            cx={1}
            cy={1}
            cr={1}
            className={
              isLight
                ? 'fill-zinc-400/75 md:fill-zinc-500/70'
                : 'fill-slate-500/40 md:fill-slate-400/50'
            }
          />
        </div>

        {/* Accessibility: skip to main content */}
        <a href="#main-content" className="skip-to-content">
          Skip to content
        </a>

        {/* Scroll progress indicator */}
        <ScrollProgressBar />

        {/* Desktop Cinema Bar & Mobile Staggered Menu */}
        <Header />

        {/* Page content */}
        <main
          id="main-content"
          tabIndex={-1}
          className={`relative z-10 flex flex-col min-h-screen ${
            isHome ? 'pt-0' : 'pt-20 md:pt-24'
          }`}
          style={{ outline: 'none' }}
        >
          {children || <Outlet />}
        </main>

        {/* Footer (hidden on /login) */}
        {!hideFooter && (
          <div className="relative z-10">
            <Footer />
          </div>
        )}

        {/* Persistent Minimalist Bottom HUD (Theme switcher + Live Manila Time) */}
        <div
          aria-label="Theme and local time indicator"
          className="hidden md:flex fixed bottom-5 inset-x-8 z-30 items-center justify-between pointer-events-none text-[11px] font-medium tracking-[0.2em] uppercase"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2.5 bg-transparent">
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={!isLight}
              className={`cursor-pointer transition-colors ${
                !isLight
                  ? 'text-white font-semibold'
                  : 'text-zinc-500 hover:text-zinc-900'
              }`}
            >
              DARK
            </button>
            <span aria-hidden="true" className={isLight ? 'text-zinc-400' : 'text-neutral-600'}>
              /
            </span>
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={isLight}
              className={`cursor-pointer transition-colors ${
                isLight
                  ? 'text-zinc-900 font-semibold'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              LIGHT
            </button>
          </div>

          <span
            aria-label="Current Rosario Batangas local time"
            className={`tabular-nums ${isLight ? 'text-zinc-700' : 'text-neutral-200'}`}
          >
            {clockText}
          </span>
        </div>

        {/* Back to top */}
        <BackToTop />
      </div>
  )
}

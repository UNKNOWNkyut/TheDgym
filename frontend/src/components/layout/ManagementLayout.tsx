import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { DotPattern, useDotTheme } from '@/components/ui/dot-pattern'
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton'
import { MemberAccountMenu } from '@/components/layout/MemberAccountMenu'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { getInitials } from '@/utils/formatters'
import type { UserRole } from '@/types/auth'

interface NavConfig {
  label: string
  href: string
  roles?: UserRole[]
  icon: ReactNode
}

function NavIcon({ d }: { d: string }) {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={d} />
    </svg>
  )
}

const NAV_ITEMS: NavConfig[] = [
  {
    label: 'Management Hub',
    href: '/manage',
    roles: ['admin'],
    icon: <NavIcon d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />,
  },
  {
    label: 'My Dashboard',
    href: '/dashboard',
    roles: ['trainer', 'member', 'user'],
    icon: <NavIcon d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />,
  },
  {
    label: 'Members',
    href: '/manage/members',
    roles: ['admin', 'trainer'],
    icon: <NavIcon d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />,
  },
  {
    label: '+ Register Member',
    href: '/manage/members/new',
    roles: ['admin'],
    icon: <NavIcon d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />,
  },
  {
    label: 'Plans',
    href: '/manage/plans',
    roles: ['admin'],
    icon: <NavIcon d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />,
  },
  {
    label: 'Visits',
    href: '/manage/visits',
    roles: ['admin'],
    icon: <NavIcon d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />,
  },
  {
    label: 'Phone NFC Scanner',
    href: '/manage/scanner',
    roles: ['admin'],
    icon: <NavIcon d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />,
  },
  {
    label: 'Classes',
    href: '/manage/classes',
    roles: ['admin', 'trainer'],
    icon: <NavIcon d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />,
  },
  {
    label: 'PT Sessions',
    href: '/manage/pt-sessions',
    roles: ['trainer'],
    icon: <NavIcon d="M13 10V3L4 14h7v7l9-11h-7z" />,
  },
  {
    label: 'Users',
    href: '/manage/users',
    roles: ['admin'],
    icon: <NavIcon d="M5.121 17.804A13.937 13.937 0 0112 16c2.5 0 4.847.655 6.879 1.804M15 10a3 3 0 11-6 0 3 3 0 016 0z" />,
  },
  {
    label: 'Audit',
    href: '/manage/audit',
    roles: ['admin'],
    icon: <NavIcon d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />,
  },

  {
    label: 'Finance',
    href: '/manage/finance',
    roles: ['admin'],
    icon: <NavIcon d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />,
  },

  {
    label: 'Expenses',
    href: '/manage/expenses',
    roles: ['admin'],
    icon: <NavIcon d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z" />,
  },
  {
    label: 'Analytics & Churn',
    href: '/manage/analytics',
    roles: ['admin'],
    icon: <NavIcon d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />,
  },
  {
    label: 'Your Plan',
    href: '/dashboard/plan',
    roles: ['member'],
    icon: <NavIcon d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />,
  },
  {
    label: 'Book a Coach',
    href: '/dashboard/book',
    roles: ['member'],
    icon: <NavIcon d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />,
  },
]

export function ManagementLayout() {
  const { user, logout } = useAuth()
  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const location = useLocation()
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!sidebarOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sidebarOpen])

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  const filteredNav = NAV_ITEMS.filter((item) => {
    if (!item.roles) return true
    if (!user || !item.roles.includes(user.role)) return false

    // Hide Your Plan and Book a Coach unless user is an active paid member
    if (item.href === '/dashboard/book' || item.href === '/dashboard/plan') {
      return user.role === 'member' && Boolean(user.has_active_membership)
    }

    return true
  })

  const portalSubtitle =
    user?.role === 'admin'
      ? 'Admin Portal'
      : user?.role === 'trainer'
        ? 'Coach Portal'
        : user?.role === 'user'
          ? 'User Portal'
          : 'Member Portal'

  const focusRing =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2 focus-visible:ring-offset-background'

  return (
    <div className="portal-shell relative h-screen w-screen bg-background text-white flex overflow-hidden font-body transition-colors duration-300">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/75 z-40 md:hidden backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed top-0 left-0 h-full w-64 bg-surface border-r border-white/10 flex flex-col z-40 transform transition-transform duration-300 md:relative md:translate-x-0 shrink-0 select-none ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
      >
        <div className="p-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={isLight ? '/assets/logos/thedgym-light.png' : '/assets/logos/thedgym.png'}
              alt="The DGym"
              className={`h-10 w-auto object-contain${isLight ? '' : ' drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]'}`}
            />
            <div>
              <p className="text-xs font-bold text-white uppercase tracking-wider leading-none">
                The DGym
              </p>
              <p className="text-xs text-neutral-400 mt-1 font-medium">
                {portalSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className={`md:hidden p-1.5 rounded-lg text-neutral-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${focusRing}`}
          >
            ✕
          </button>
        </div>

        <nav aria-label="Portal navigation" className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 px-3 py-1.5">
            Navigation
          </p>

          {filteredNav.map((item) => {
            const isExact = location.pathname === item.href
            const isSub =
              item.href !== '/manage' &&
              item.href !== '/dashboard' &&
              location.pathname.startsWith(item.href)
            const isActive = isExact || isSub

            return (
              <Link
                key={item.href}
                to={item.href}
                onClick={() => setSidebarOpen(false)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${focusRing} ${
                  isActive
                    ? 'bg-transparent border-0 text-red font-semibold'
                    : 'bg-transparent border-0 font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                <span className={isActive ? 'text-red' : 'text-current'}>{item.icon}</span>
                {item.label}
              </Link>
            )
          })}
        </nav>

        {user &&
          (user.role === 'member' || user.role === 'user' ? (
            <MemberAccountMenu user={user} onLogout={handleLogout} />
          ) : (
            <div className="p-4 border-t border-white/10 bg-surface/80">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-full bg-red text-white flex items-center justify-center font-bold text-xs uppercase shrink-0 shadow-sm">
                  {getInitials(user.full_name) || user.full_name.slice(0, 2)}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white truncate leading-tight">
                      {user.full_name}
                    </p>
                    <ThemeToggleButton />
                  </div>
                  <div className="mt-1">
                    <span className="text-xs font-medium text-zinc-900 dark:text-white bg-transparent border-0">
                      {user.role}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium text-neutral-200 hover:text-red-300 hover:bg-white/[0.06] transition-colors flex items-center gap-2 border border-white/10 cursor-pointer ${focusRing}`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                  />
                </svg>
                Sign Out
              </button>
            </div>
          ))}
      </aside>

      <div className="relative flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <div
          className={`pointer-events-none absolute inset-0 z-0 transition-opacity duration-300 ${isLight ? 'opacity-65' : 'opacity-20'}`}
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

        <header className="relative z-30 shrink-0 flex items-center justify-between px-4 sm:px-6 lg:px-7 py-3.5 border-b border-white/10 bg-background/90 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setSidebarOpen(true)}
              className={`md:hidden p-2 rounded-lg text-neutral-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${focusRing}`}
              aria-label="Open menu"
              aria-expanded={sidebarOpen}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            {/* Back to Home - Visible ONLY for member or registered user, NOT for admin, staff, or trainer */}
            {user && (user.role === 'member' || user.role === 'user') && (
              <Link
                to="/"
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/12 bg-surface hover:bg-surface-2 hover:border-white/25 text-xs font-medium text-neutral-200 hover:text-white transition-all duration-150 group ${focusRing}`}
                title="Return to Public Website"
              >
                <svg
                  className="w-3.5 h-3.5 text-neutral-400 group-hover:text-white transition-transform group-hover:-translate-x-0.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
                <span>Back to Home</span>
              </Link>
            )}
          </div>

          {/* Right Side: Notification Bell for all accounts */}
          <div className="flex items-center gap-3">
            {user && <NotificationBell user={user} />}
          </div>
        </header>

        <main className="relative z-10 flex-1 overflow-y-auto min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

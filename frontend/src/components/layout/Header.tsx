import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { useDotTheme } from '@/components/ui/dot-pattern'
import {
  StaggeredMenu,
  type StaggeredMenuItem,
  type StaggeredMenuSocialItem,
} from '@/components/ui/StaggeredMenu'
import { GYM_INFO } from '@/constants/gymInfo'
import type { UserRole } from '@/types/auth'

const SOCIAL_ITEMS: StaggeredMenuSocialItem[] = [
  { label: 'Facebook', link: GYM_INFO.facebookUrl },
  { label: 'Email', link: GYM_INFO.emailHref },
  { label: 'Call Us', link: GYM_INFO.phoneHref },
]

const ROLE_PROFILE_TARGETS: Record<UserRole, { label: string; link: string; ariaLabel: string }> = {
  admin: { label: 'Manage', link: '/manage', ariaLabel: 'Go to Management Hub' },
  trainer: { label: 'Portal', link: '/dashboard', ariaLabel: 'Go to Coach Portal' },
  member: { label: 'Portal', link: '/dashboard', ariaLabel: 'Go to Member Portal' },
  user: { label: 'Portal', link: '/dashboard', ariaLabel: 'Go to User Portal' },
}

const DESKTOP_NAV_LINKS = [
  { label: 'About Us', href: '/about' },
  { label: 'Plans', href: '/membership' },
  { label: 'Classes', href: '/classes' },
  { label: 'Coaches', href: '/trainers' },
  { label: 'Contact', href: '/contact' },
] as const

const PUBLIC_MENU_ITEMS: StaggeredMenuItem[] = [
  { label: 'Home', link: '/', ariaLabel: 'Go to Home' },
  { label: 'About', link: '/about', ariaLabel: 'Go to About' },
  { label: 'Membership', link: '/membership', ariaLabel: 'Go to Membership' },
  { label: 'Classes', link: '/classes', ariaLabel: 'Go to Classes' },
  { label: 'Trainers', link: '/trainers', ariaLabel: 'Go to Trainers' },
  { label: 'Contact', link: '/contact', ariaLabel: 'Go to Contact' },
]

export function Header() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, isAuthenticated } = useAuth()
  const { theme, toggleTheme } = useDotTheme()

  const isLight = theme === 'light'
  const logoSrc = isLight ? '/assets/logos/thedgym-light.png' : '/assets/logos/thedgym.png'

  const profileTarget =
    isAuthenticated && user
      ? ROLE_PROFILE_TARGETS[user.role]
      : { label: 'Sign In', link: '/login', ariaLabel: 'Go to Sign In' }

  const menuItems: StaggeredMenuItem[] = [
    { label: 'Profile', link: profileTarget.link, ariaLabel: profileTarget.ariaLabel },
    ...PUBLIC_MENU_ITEMS,
  ]

  return (
    <>
      {/* Desktop Full-Color Logo Layer (outside mix-blend-difference so brand crimson stays intact) */}
      <div className="hidden lg:block fixed top-0 inset-x-0 z-[41] py-4 bg-transparent pointer-events-none font-body">
        <div className="w-full px-6 xl:px-8 flex items-center">
          <Link
            to="/"
            aria-label="The DGym — Home"
            className="pointer-events-auto inline-flex items-center transition-transform duration-200 hover:scale-[1.03]"
          >
            <img
              src={logoSrc}
              alt="The DGym"
              width={140}
              height={44}
              className="h-9 xl:h-10 w-auto object-contain"
            />
          </Link>
        </div>
      </div>

      {/* Desktop Transparent Editorial Navigation (per-pixel inverted over light/dark surfaces) */}
      <header className="hidden lg:block fixed top-0 inset-x-0 z-40 py-4 bg-transparent font-body mix-blend-difference pointer-events-none">
        <div className="w-full px-6 xl:px-8 flex items-center justify-between gap-6">
          {/* Layout spacer matching logo dimensions */}
          <span aria-hidden="true" className="invisible pointer-events-none inline-flex items-center">
            <img
              src={logoSrc}
              alt=""
              width={140}
              height={44}
              className="h-9 xl:h-10 w-auto object-contain"
            />
          </span>

          {/* Center Horizontal Nav Links */}
          <nav aria-label="Primary Navigation" className="pointer-events-auto flex items-center gap-12 xl:gap-16">
            {DESKTOP_NAV_LINKS.map((item) => {
              const isActive = location.pathname === item.href
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative pb-1 text-xs uppercase tracking-[0.18em] text-white after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:bg-white after:transition-transform after:duration-200 ${
                    isActive
                      ? 'font-bold after:h-[2px] after:scale-x-100'
                      : 'font-medium after:h-[1.5px] after:scale-x-0 hover:after:scale-x-100 after:origin-left'
                  }`}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>

          {/* Right Portal / Auth Action (no red dot) */}
          <Link
            to={profileTarget.link}
            aria-label={profileTarget.ariaLabel}
            className={`pointer-events-auto relative pb-1 inline-flex items-center text-xs uppercase tracking-[0.18em] text-white after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:bg-white after:transition-transform after:duration-200 ${
              location.pathname === profileTarget.link
                ? 'font-bold after:h-[2px] after:scale-x-100'
                : 'font-semibold after:h-[1.5px] after:scale-x-0 hover:after:scale-x-100 after:origin-left'
            }`}
          >
            <span>{profileTarget.label}</span>
          </Link>
        </div>
      </header>

      {/* Mobile Staggered Drawer Menu */}
      <div className="lg:hidden">
        <StaggeredMenu
          position="right"
          colors={isLight ? ['#e4e4e7', '#E5201A'] : ['#141418', '#E5201A']}
          items={menuItems}
          socialItems={SOCIAL_ITEMS}
          displaySocials
          displayItemNumbering
          logoUrl={logoSrc}
          menuButtonColor={isLight ? '#111111' : '#ffffff'}
          openMenuButtonColor={isLight ? '#111111' : '#ffffff'}
          accentColor="#E5201A"
          changeMenuColorOnOpen
          isFixed
          closeOnClickAway
          theme={theme}
          onThemeToggle={toggleTheme}
          onNavigate={(path) => navigate(path)}
        />
      </div>
    </>
  )
}

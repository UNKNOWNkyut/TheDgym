import { Link } from 'react-router-dom'
import { Mail, MapPin, Phone, ExternalLink } from 'lucide-react'
import { GYM_INFO } from '@/constants/gymInfo'
import { useDotTheme } from '@/components/ui/dot-pattern'

const FOOTER_LINKS = [
  { label: 'About', href: '/about' },
  { label: 'Memberships', href: '/membership' },
  { label: 'Classes', href: '/classes' },
  { label: 'Coaches', href: '/trainers' },
  { label: 'Your Plan', href: '/dashboard/plan' },
  { label: 'FAQs', href: '/faq' },
  { label: 'Privacy', href: '/privacy' },
  { label: 'Terms', href: '/terms' },
] as const

const CURRENT_YEAR = new Date().getFullYear()

export function Footer() {
  const { theme } = useDotTheme()
  const isLight = theme === 'light'

  return (
    <footer
      className={`mt-auto font-body pt-8 pb-14 md:pb-16 ${
        isLight ? 'text-zinc-700' : 'text-neutral-300'
      }`}
      role="contentinfo"
    >
      <div className="max-w-[1440px] mx-auto px-6 sm:px-8">
        <div
          className={`border-t pt-8 flex flex-col lg:flex-row lg:items-center justify-between gap-8 ${
            isLight ? 'border-zinc-300' : 'border-white/15'
          }`}
        >
          {/* Left: Crimson Social & Contact Actions matching Screenshot 6 */}
          <div className="flex flex-wrap items-center gap-6 sm:gap-8">
            <a
              href={GYM_INFO.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Follow The DGym Rosario Batangas on Facebook"
              className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-red hover:opacity-80 transition-opacity"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Facebook</span>
            </a>

            <a
              href={GYM_INFO.emailHref}
              className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-red hover:opacity-80 transition-opacity"
            >
              <Mail className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Email</span>
            </a>

            <a
              href={GYM_INFO.phoneHref}
              className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-red hover:opacity-80 transition-opacity"
            >
              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Call</span>
            </a>
          </div>

          {/* Center: Clean Horizontal Route Links */}
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {FOOTER_LINKS.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                className={`text-xs uppercase tracking-[0.14em] transition-colors ${
                  isLight ? 'text-zinc-600 hover:text-zinc-950' : 'text-neutral-300 hover:text-white'
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Right: Location & Copyright */}
          <div className="flex flex-col sm:items-end gap-1 text-xs">
            <p className={`inline-flex items-center gap-1.5 ${isLight ? 'text-zinc-700' : 'text-neutral-300'}`}>
              <MapPin className="w-3.5 h-3.5 text-red shrink-0" aria-hidden="true" />
              <span>{GYM_INFO.streetAddress}</span>
            </p>
            <p className={isLight ? 'text-zinc-500' : 'text-neutral-400'}>
              &copy; {CURRENT_YEAR} {GYM_INFO.facebookLabel} &bull; {GYM_INFO.operatingHoursSummary}
            </p>
          </div>
        </div>
      </div>
    </footer>
  )
}

import { MoonStar, Sun } from 'lucide-react'
import { useDotTheme } from '@/components/ui/dot-pattern'

interface ThemeToggleButtonProps {
  className?: string
}

export function ThemeToggleButton({ className = '' }: ThemeToggleButtonProps) {
  const { theme, toggleTheme } = useDotTheme()
  const isDark = theme === 'dark'

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle color theme"
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={[
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer',
        'border-black/12 text-zinc-700 hover:border-black/25 hover:bg-black/[0.05] hover:text-zinc-950',
        'dark:border-white/12 dark:text-neutral-300 dark:hover:border-white/25 dark:hover:bg-white/[0.06] dark:hover:text-white',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <MoonStar className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  )
}

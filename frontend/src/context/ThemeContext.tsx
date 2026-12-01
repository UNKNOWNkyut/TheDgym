import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { DotThemeContext, type DotThemeMode } from '@/components/ui/dot-pattern'

const THEME_STORAGE_KEY = 'dgym_dot_theme'

function readStoredTheme(): DotThemeMode {
  if (typeof window === 'undefined') return 'dark'
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    return saved === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function persistTheme(next: DotThemeMode) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next)
  } catch {
    // Ignore storage write failures in private mode
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<DotThemeMode>(readStoredTheme)

  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.setAttribute('data-dot-theme', theme)
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme

    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      meta.setAttribute('content', theme === 'light' ? '#f4f4f6' : '#09080a')
    }
  }, [theme])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return
      setThemeState(event.newValue === 'light' ? 'light' : 'dark')
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

  const setTheme = useCallback((next: DotThemeMode) => {
    setThemeState(next)
    persistTheme(next)
  }, [])

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: DotThemeMode = prev === 'dark' ? 'light' : 'dark'
      persistTheme(next)
      return next
    })
  }, [])

  return (
    <DotThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </DotThemeContext.Provider>
  )
}

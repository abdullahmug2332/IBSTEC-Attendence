'use client'

import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'

export type ThemePreference = 'light' | 'dark' | 'system'

export const THEME_STORAGE_KEY = 'daymark-theme'
const THEME_EVENT = 'daymark-theme-change'

function systemPrefersDark() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(preference: ThemePreference) {
  const root = document.documentElement
  const dark = preference === 'dark' || (preference === 'system' && systemPrefersDark())
  root.classList.toggle('dark', dark)
  root.dataset.theme = preference
  root.style.colorScheme = dark ? 'dark' : 'light'
}

function readStoredTheme(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch { /* Storage can be unavailable in private browsing. */ }
  const fallback = document.documentElement.dataset.defaultTheme
  return fallback === 'light' || fallback === 'dark' || fallback === 'system' ? fallback : 'system'
}

const NEXT_THEME: Record<ThemePreference, ThemePreference> = { light: 'dark', dark: 'system', system: 'light' }
const THEME_LABEL: Record<ThemePreference, string> = { light: 'Light', dark: 'Dark', system: 'System' }

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<ThemePreference>('system')

  useEffect(() => {
    const sync = () => {
      const current = document.documentElement.dataset.theme
      setTheme(current === 'light' || current === 'dark' || current === 'system' ? current : readStoredTheme())
    }
    sync()
    const onCustom = () => sync()
    const onStorage = (event: StorageEvent) => { if (event.key === THEME_STORAGE_KEY) sync() }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onSystemChange = () => { if (readStoredTheme() === 'system') applyTheme('system') }
    window.addEventListener(THEME_EVENT, onCustom)
    window.addEventListener('storage', onStorage)
    media.addEventListener('change', onSystemChange)
    return () => {
      window.removeEventListener(THEME_EVENT, onCustom)
      window.removeEventListener('storage', onStorage)
      media.removeEventListener('change', onSystemChange)
    }
  }, [])

  function cycle() {
    const next = NEXT_THEME[theme]
    try { window.localStorage.setItem(THEME_STORAGE_KEY, next) } catch { /* Ignore storage errors. */ }
    applyTheme(next)
    setTheme(next)
    window.dispatchEvent(new Event(THEME_EVENT))
  }

  const Icon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`.trim()}
      onClick={cycle}
      aria-label={`Color theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]]}.`}
      title={`Theme: ${THEME_LABEL[theme]} (click for ${THEME_LABEL[NEXT_THEME[theme]]})`}
      data-theme-toggle
    >
      <Icon aria-hidden="true" />
      <span className="theme-toggle-label">{THEME_LABEL[theme]}</span>
    </button>
  )
}

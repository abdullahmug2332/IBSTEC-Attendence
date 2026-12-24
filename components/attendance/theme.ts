'use client'
export type Theme = 'system' | 'light' | 'dark'
const store = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ''; if (v) localStorage.setItem(k, v); else localStorage.removeItem(k) } catch {} return '' }

/** The person's own choice on this device. Empty means: follow the company default. */
export const myTheme = () => store('theme') as Theme | ''
export function applyTheme() {
  const t = myTheme() || store('companyTheme') || 'system'
  document.documentElement.classList.toggle('dark', t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches))
}
export function setMyTheme(t: Theme | '') { store('theme', t); applyTheme() }
export function previewAccent(accent: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(accent.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? 'dark' : 'light' // readable text on the chosen color
  document.documentElement.style.setProperty('--brand-base', accent)
  document.documentElement.style.setProperty('--brand-ink', ink === 'dark' ? '#10181b' : '#ffffff')
  return ink
}
export function applyCompany(accent: string, defaultTheme: string) {
  store('companyTheme', defaultTheme); store('accent', accent); store('accentInk', previewAccent(accent)); applyTheme()
}

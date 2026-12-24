import 'server-only'

import { getControlValues, setControlValues } from '@/lib/sheets/repositories'

export type SecuritySettings = {
  sessionHours: number
  loginMaxAttempts: number
  loginWindowMinutes: number
}

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  sessionHours: 8,
  loginMaxAttempts: 8,
  loginWindowMinutes: 15,
}

const LIMITS = {
  sessionHours: { min: 1, max: 168 },
  loginMaxAttempts: { min: 3, max: 50 },
  loginWindowMinutes: { min: 1, max: 120 },
} as const

function parseNumber(raw: string | null, fallback: number, min: number, max: number) {
  if (raw === null || raw.trim() === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) return fallback
  return value
}

export async function readSecuritySettings(): Promise<SecuritySettings> {
  try {
    const values = await getControlValues(['sessionHours', 'loginMaxAttempts', 'loginWindowMinutes'])
    return {
      sessionHours: parseNumber(values.sessionHours, DEFAULT_SECURITY_SETTINGS.sessionHours, LIMITS.sessionHours.min, LIMITS.sessionHours.max),
      loginMaxAttempts: parseNumber(values.loginMaxAttempts, DEFAULT_SECURITY_SETTINGS.loginMaxAttempts, LIMITS.loginMaxAttempts.min, LIMITS.loginMaxAttempts.max),
      loginWindowMinutes: parseNumber(values.loginWindowMinutes, DEFAULT_SECURITY_SETTINGS.loginWindowMinutes, LIMITS.loginWindowMinutes.min, LIMITS.loginWindowMinutes.max),
    }
  } catch {
    return { ...DEFAULT_SECURITY_SETTINGS }
  }
}

export async function updateSecuritySettings(input: Record<string, unknown>): Promise<{ settings?: SecuritySettings; changed: string[]; error?: string }> {
  const allowed = new Set(Object.keys(LIMITS))
  if (Object.keys(input).some((key) => !allowed.has(key))) return { changed: [], error: 'The request contains unsupported security settings.' }
  const current = await readSecuritySettings()
  const next: SecuritySettings = { ...current }
  for (const key of allowed as Set<keyof SecuritySettings>) {
    if (!(key in input)) continue
    const value = Number(input[key])
    const limit = LIMITS[key]
    if (!Number.isInteger(value) || value < limit.min || value > limit.max) {
      return { changed: [], error: `${key === 'sessionHours' ? 'Session duration' : key === 'loginMaxAttempts' ? 'Login attempt limit' : 'Login lockout window'} must be a whole number between ${limit.min} and ${limit.max}.` }
    }
    next[key] = value
  }
  const changed = (Object.keys(next) as (keyof SecuritySettings)[]).filter((key) => next[key] !== current[key])
  if (changed.length) {
    await setControlValues(Object.fromEntries(changed.map((key) => [key, String(next[key])])))
  }
  return { settings: next, changed }
}

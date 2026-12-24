import 'server-only'

import type { SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore, type OperationalStore } from '@/lib/storage/repositories'
import { clockToMinutes, isValidTimeZone, parseWorkingDays } from './attendance'
import {
  DEFAULT_BRAND_COLOR, DEFAULT_THEME, isThemePreference, isValidLogoDataUrl, MAX_LOGO_DATA_LENGTH,
  normalizeHexColor, type ThemePreference,
} from './branding'

export type OperationalSettings = {
  organizationName: string
  organizationEmail: string
  organizationPhone: string
  organizationAddress: string
  organizationLogo: string
  organizationWebsite: string
  organizationTagline: string
  brandColor: string
  defaultTheme: ThemePreference
  timezone: string
  officeStart: string
  officeEnd: string
  checkInStart: string
  checkInEnd: string
  checkOutStart: string
  checkOutEnd: string
  lateAfter: string
  graceMinutes: number
  halfDayThresholdMinutes: number
  workingDays: number[]
  notificationsEnabled: boolean
  attendanceReminders: boolean
  leaveUpdates: boolean
}

export const DEFAULT_SETTINGS: OperationalSettings = {
  organizationName: 'My Organization',
  organizationEmail: '',
  organizationPhone: '',
  organizationAddress: '',
  organizationLogo: '',
  organizationWebsite: '',
  organizationTagline: '',
  brandColor: DEFAULT_BRAND_COLOR,
  defaultTheme: DEFAULT_THEME,
  timezone: 'Asia/Karachi',
  officeStart: '09:00',
  officeEnd: '18:00',
  checkInStart: '08:30',
  checkInEnd: '10:00',
  checkOutStart: '17:00',
  checkOutEnd: '20:00',
  lateAfter: '09:15',
  graceMinutes: 0,
  halfDayThresholdMinutes: 240,
  workingDays: [1, 2, 3, 4, 5],
  notificationsEnabled: true,
  attendanceReminders: true,
  leaveUpdates: true,
}

const TEXT_KEYS = ['organizationName', 'organizationEmail', 'organizationPhone', 'organizationAddress', 'organizationWebsite', 'organizationTagline'] as const
const TIME_KEYS = ['officeStart', 'officeEnd', 'checkInStart', 'checkInEnd', 'checkOutStart', 'checkOutEnd', 'lateAfter'] as const
const BOOLEAN_KEYS = ['notificationsEnabled', 'attendanceReminders', 'leaveUpdates'] as const

type SettingRow = SheetRecord & { key: string; value: string }

function storedMap(rows: SettingRow[]) {
  const map = new Map<string, string>()
  for (const row of rows) {
    if (row.key) map.set(row.key, row.value ?? '')
  }
  return map
}

export function parseSettings(rows: SettingRow[]): OperationalSettings {
  const stored = storedMap(rows)
  const pickText = (key: keyof OperationalSettings, fallback: string) => {
    const value = stored.get(key)?.trim()
    return value ? value : fallback
  }
  const pickTime = (key: keyof OperationalSettings, fallback: string) => {
    const value = stored.get(key)?.trim()
    return clockToMinutes(value) === null ? fallback : value!
  }
  const pickBoolean = (key: keyof OperationalSettings, fallback: boolean) => {
    const value = stored.get(key)?.trim().toLowerCase()
    if (value === 'true') return true
    if (value === 'false') return false
    return fallback
  }
  const pickNumber = (key: keyof OperationalSettings, fallback: number, min: number, max: number) => {
    const raw = stored.get(key)?.trim()
    if (raw === undefined || raw === '') return fallback
    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback
    return parsed
  }
  const timezone = stored.get('timezone')?.trim()
  const workingDays = stored.has('workingDays') ? parseWorkingDays(stored.get('workingDays')) : []
  const logo = stored.get('organizationLogo') ?? ''
  const brand = normalizeHexColor(stored.get('brandColor'))
  const theme = stored.get('defaultTheme')?.trim()
  return {
    organizationName: pickText('organizationName', DEFAULT_SETTINGS.organizationName),
    organizationEmail: pickText('organizationEmail', DEFAULT_SETTINGS.organizationEmail),
    organizationPhone: pickText('organizationPhone', DEFAULT_SETTINGS.organizationPhone),
    organizationAddress: pickText('organizationAddress', DEFAULT_SETTINGS.organizationAddress),
    organizationLogo: isValidLogoDataUrl(logo) && logo.length <= MAX_LOGO_DATA_LENGTH ? logo : '',
    organizationWebsite: pickText('organizationWebsite', DEFAULT_SETTINGS.organizationWebsite),
    organizationTagline: pickText('organizationTagline', DEFAULT_SETTINGS.organizationTagline),
    brandColor: brand ?? DEFAULT_SETTINGS.brandColor,
    defaultTheme: isThemePreference(theme) ? theme : DEFAULT_SETTINGS.defaultTheme,
    timezone: timezone && isValidTimeZone(timezone) ? timezone : DEFAULT_SETTINGS.timezone,
    officeStart: pickTime('officeStart', DEFAULT_SETTINGS.officeStart),
    officeEnd: pickTime('officeEnd', DEFAULT_SETTINGS.officeEnd),
    checkInStart: pickTime('checkInStart', DEFAULT_SETTINGS.checkInStart),
    checkInEnd: pickTime('checkInEnd', DEFAULT_SETTINGS.checkInEnd),
    checkOutStart: pickTime('checkOutStart', DEFAULT_SETTINGS.checkOutStart),
    checkOutEnd: pickTime('checkOutEnd', DEFAULT_SETTINGS.checkOutEnd),
    lateAfter: pickTime('lateAfter', DEFAULT_SETTINGS.lateAfter),
    graceMinutes: pickNumber('graceMinutes', DEFAULT_SETTINGS.graceMinutes, 0, 180),
    halfDayThresholdMinutes: pickNumber('halfDayThresholdMinutes', DEFAULT_SETTINGS.halfDayThresholdMinutes, 0, 720),
    workingDays: workingDays.length ? workingDays : DEFAULT_SETTINGS.workingDays,
    notificationsEnabled: pickBoolean('notificationsEnabled', DEFAULT_SETTINGS.notificationsEnabled),
    attendanceReminders: pickBoolean('attendanceReminders', DEFAULT_SETTINGS.attendanceReminders),
    leaveUpdates: pickBoolean('leaveUpdates', DEFAULT_SETTINGS.leaveUpdates),
  }
}

export async function readOperationalSettings(store?: OperationalStore): Promise<OperationalSettings> {
  const active = store ?? await getOperationalStore()
  const rows = await active.list<SettingRow>('Settings')
  return parseSettings(rows)
}

type SettingPatchValue = string | number | boolean | number[]

function normalizePatch(input: Record<string, unknown>): { patch: Partial<Record<keyof OperationalSettings, SettingPatchValue>>; error?: string } {
  const patch: Partial<Record<keyof OperationalSettings, SettingPatchValue>> = {}
  const allowed = new Set<string>([
    ...TEXT_KEYS, ...TIME_KEYS, ...BOOLEAN_KEYS, 'timezone', 'graceMinutes', 'halfDayThresholdMinutes', 'workingDays',
    'organizationLogo', 'brandColor', 'defaultTheme',
  ])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return { patch, error: `Unsupported setting: ${key}.` }
  }
  for (const key of TEXT_KEYS) {
    if (key in input) {
      const value = typeof input[key] === 'string' ? (input[key] as string).trim() : input[key]
      if (typeof value !== 'string') return { patch, error: 'Enter valid organization details.' }
      const limit = key === 'organizationAddress' ? 300 : key === 'organizationName' ? 100 : key === 'organizationWebsite' ? 200 : 120
      if (value.length > limit) return { patch, error: `Keep ${key} under ${limit} characters.` }
      patch[key] = value
    }
  }
  if ('organizationEmail' in input) {
    const email = String(patch.organizationEmail ?? '')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { patch, error: 'Enter a valid organization contact email.' }
  }
  if ('organizationWebsite' in input) {
    const website = String(patch.organizationWebsite ?? '')
    if (website && !/^https?:\/\/[^\s]+$/i.test(website)) return { patch, error: 'Enter the company website starting with http:// or https://.' }
  }
  if ('organizationLogo' in input) {
    const logo = input.organizationLogo
    if (typeof logo !== 'string') return { patch, error: 'Upload a PNG, JPEG, or WebP logo image.' }
    if (logo === '') patch.organizationLogo = ''
    else if (!isValidLogoDataUrl(logo)) return { patch, error: 'The logo must be a PNG, JPEG, or WebP image.' }
    else if (logo.length > MAX_LOGO_DATA_LENGTH) return { patch, error: 'The logo image is too large. Use an image under 500 KB.' }
    else patch.organizationLogo = logo
  }
  if ('brandColor' in input) {
    const color = normalizeHexColor(input.brandColor)
    if (!color) return { patch, error: 'Choose a valid brand color in hex format, such as #276b72.' }
    patch.brandColor = color
  }
  if ('defaultTheme' in input) {
    if (!isThemePreference(input.defaultTheme)) return { patch, error: 'Default theme must be light, dark, or system.' }
    patch.defaultTheme = input.defaultTheme
  }
  if ('organizationName' in input && !String(patch.organizationName ?? '')) return { patch, error: 'Organization name is required.' }
  if ('timezone' in input) {
    const timezone = typeof input.timezone === 'string' ? input.timezone.trim() : ''
    if (!timezone || !isValidTimeZone(timezone)) return { patch, error: 'Choose a valid IANA timezone, such as Asia/Karachi.' }
    patch.timezone = timezone
  }
  for (const key of TIME_KEYS) {
    if (key in input) {
      const value = typeof input[key] === 'string' ? (input[key] as string).trim() : ''
      if (clockToMinutes(value) === null) return { patch, error: 'Enter times in 24-hour HH:MM format.' }
      patch[key] = value
    }
  }
  for (const key of ['graceMinutes', 'halfDayThresholdMinutes'] as const) {
    if (key in input) {
      const value = Number(input[key])
      const max = key === 'graceMinutes' ? 180 : 720
      if (!Number.isInteger(value) || value < 0 || value > max) return { patch, error: `${key === 'graceMinutes' ? 'Grace period' : 'Half-day threshold'} must be a whole number between 0 and ${max}.` }
      patch[key] = value
    }
  }
  if ('workingDays' in input) {
    const raw = input.workingDays
    const days = Array.isArray(raw) ? raw.map(Number) : parseWorkingDays(String(raw ?? ''))
    if (!days.length || days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return { patch, error: 'Select at least one valid working day.' }
    patch.workingDays = Array.from(new Set(days)).sort((a, b) => a - b)
  }
  for (const key of BOOLEAN_KEYS) {
    if (key in input) {
      if (typeof input[key] !== 'boolean') return { patch, error: 'Notification preferences must be true or false.' }
      patch[key] = input[key] as boolean
    }
  }
  return { patch }
}

function validateCombined(settings: OperationalSettings): string | null {
  if ((clockToMinutes(settings.officeStart) ?? 0) > (clockToMinutes(settings.officeEnd) ?? 0)) return 'Office opening time must be before closing time.'
  const checkInStart = clockToMinutes(settings.checkInStart) ?? 0
  const checkInEnd = clockToMinutes(settings.checkInEnd) ?? 0
  const checkOutStart = clockToMinutes(settings.checkOutStart) ?? 0
  const checkOutEnd = clockToMinutes(settings.checkOutEnd) ?? 0
  const lateAfter = clockToMinutes(settings.lateAfter) ?? 0
  if (checkInStart > checkInEnd) return 'Check-in start must be before the check-in deadline.'
  if (checkOutStart > checkOutEnd) return 'Check-out start must be before the check-out deadline.'
  if (lateAfter < checkInStart || lateAfter > checkInEnd) return 'The late-arrival threshold must fall inside the check-in window.'
  if (settings.graceMinutes > checkInEnd - checkInStart) return 'Grace period cannot exceed the check-in window.'
  return null
}

export function validateSettingsObject(input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Settings must be an object.'
  const { patch, error } = normalizePatch(input as Record<string, unknown>)
  if (error) return error
  const candidate = { ...DEFAULT_SETTINGS, ...(patch as Partial<OperationalSettings>) }
  return validateCombined(candidate)
}

export async function updateOperationalSettings(store: OperationalStore | undefined, input: Record<string, unknown>): Promise<{ settings?: OperationalSettings; changed: string[]; error?: string }> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { changed: [], error: 'Enter valid settings.' }
  const active = store ?? await getOperationalStore()
  const current = await readOperationalSettings(active)
  const { patch, error } = normalizePatch(input)
  if (error) return { changed: [], error }
  const next: OperationalSettings = { ...current, ...(patch as Partial<OperationalSettings>) }
  const combinedError = validateCombined(next)
  if (combinedError) return { changed: [], error: combinedError }
  const now = new Date().toISOString()
  const changed: string[] = []
  const records: Record<string, unknown>[] = []
  for (const key of Object.keys(patch) as (keyof OperationalSettings)[]) {
    const serialized = Array.isArray(next[key]) ? (next[key] as number[]).join(',') : String(next[key])
    const previous = Array.isArray(current[key]) ? (current[key] as number[]).join(',') : String(current[key])
    if (serialized !== previous) {
      changed.push(key)
      records.push({ key, value: serialized, updatedAt: now })
    }
  }
  if (records.length) await active.upsert('Settings', records)
  return { settings: next, changed }
}

export type AttendanceStatus = 'Present' | 'Late' | 'Half Day' | 'Absent' | 'On Leave' | 'Holiday' | 'Weekend'

export function isValidTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

export function clockToMinutes(value: string | null | undefined): number | null {
  const match = String(value ?? '').match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

export function minutesToClock(total: number) {
  const safe = Math.max(0, Math.min(24 * 60 - 1, Math.round(total)))
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

export function parseWorkingDays(value: string | null | undefined): number[] {
  const days = String(value ?? '')
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
  return Array.from(new Set(days)).sort((a, b) => a - b)
}

export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function dateKeyInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function dateTimeInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date)
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''
  return { date: `${part('year')}-${part('month')}-${part('day')}`, minutes: Number(part('hour')) * 60 + Number(part('minute')) }
}

export function zonedWallTimeToUtcDate(dateKey: string, minutes: number, timeZone: string): Date | null {
  if (!isValidDateKey(dateKey) || !isValidTimeZone(timeZone) || !Number.isInteger(minutes) || minutes < 0 || minutes > 1439) return null
  const [year, month, day] = dateKey.split('-').map(Number)
  const target = Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60)
  let guess = target
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = dateTimeInZone(new Date(guess), timeZone)
    const [localYear, localMonth, localDay] = parts.date.split('-').map(Number)
    const localAsUtc = Date.UTC(localYear, localMonth - 1, localDay, Math.floor(parts.minutes / 60), parts.minutes % 60)
    const delta = target - localAsUtc
    if (delta === 0) return new Date(guess)
    guess += delta
  }
  const finalParts = dateTimeInZone(new Date(guess), timeZone)
  const [finalYear, finalMonth, finalDay] = finalParts.date.split('-').map(Number)
  const finalLocal = Date.UTC(finalYear, finalMonth - 1, finalDay, Math.floor(finalParts.minutes / 60), finalParts.minutes % 60)
  return finalLocal === target ? new Date(guess) : null
}

export function localTimeInZone(iso: string, timeZone: string, fallback = '—') {
  if (!iso) return fallback
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return fallback
  try {
    return new Intl.DateTimeFormat('en', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date)
  } catch {
    return fallback
  }
}

export function localTimeMinutesInZone(iso: string, timeZone: string): number | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  try { return dateTimeInZone(date, timeZone).minutes } catch { return null }
}

export function dayOfWeek(dateKey: string) {
  return new Date(`${dateKey}T12:00:00Z`).getUTCDay()
}

export function addDays(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function diffDays(from: string, to: string) {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000)
}

export function enumerateDates(from: string, to: string, maxDays = 366) {
  const span = diffDays(from, to)
  if (span < 0 || span + 1 > maxDays) return []
  return Array.from({ length: span + 1 }, (_, index) => addDays(from, index))
}

export function formatDateLabel(dateKey: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(date)
}

export function formatMinutesLabel(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0h 0m'
  const hours = Math.floor(minutes / 60)
  const remainder = Math.round(minutes % 60)
  return `${hours}h ${remainder}m`
}

export const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

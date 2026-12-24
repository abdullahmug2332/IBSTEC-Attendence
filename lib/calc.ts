// Pure date/attendance rules shared by the server and the browser.
export type Row = Record<string, string>
export const DEFAULT_SETTINGS = {
  companyName: 'My company', logo: '', accent: '#276b72', defaultTheme: 'system',
  timezone: 'Asia/Karachi', officeStart: '09:00', officeEnd: '18:00', graceMinutes: '15', halfDayHours: '4', workingDays: '1,2,3,4,5',
  notifyCheckins: 'yes', ipEnabled: 'no', ipAllow: '', geoEnabled: 'no', geoLat: '', geoLng: '', geoRadius: '200',
  quotaAnnual: '14', quotaSick: '8', quotaCasual: '10',
}
export type Settings = typeof DEFAULT_SETTINGS
export const LEAVE_TYPES = ['Annual', 'Sick', 'Casual', 'Unpaid', 'Other']
export const QUOTAS = { Annual: 'quotaAnnual', Sick: 'quotaSick', Casual: 'quotaCasual' } as const
export type DayStatus = 'present' | 'late' | 'half-day' | 'absent' | 'leave' | 'holiday' | 'off' | 'pending' | ''
export type Rules = { name: string; start: string; end: string; grace: number; half: number; days: string[] }

/** Working hours for one person: their shift, or the office hours when no shift is set. */
export function rulesFor(user: Row | undefined, s: Settings, shifts: Row[]): Rules {
  const x = user?.shiftId ? shifts.find((r) => r.id === user.shiftId) : undefined
  return x
    ? { name: x.name, start: x.start, end: x.end, grace: Number(x.graceMinutes), half: Number(x.halfDayHours), days: x.workingDays.split(',') }
    : { name: 'Office hours', start: s.officeStart, end: s.officeEnd, grace: Number(s.graceMinutes), half: Number(s.halfDayHours), days: s.workingDays.split(',') }
}

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
/** Signed difference in minutes, choosing the shorter way around midnight. */
const diff = (a: string, b: string) => { const d = (mins(a) - mins(b) + 1440) % 1440; return d > 720 ? d - 1440 : d }
export const span = (from: string, to: string) => (mins(to) - mins(from) + 1440) % 1440
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
export const isWorkday = (r: Rules, date: string) => r.days.includes(String(weekday(date)))

export function clock(timezone: string, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}
/** The working date. For night shifts, the hours after midnight belong to the previous day. */
export function workDate(r: Rules, timezone: string, at = new Date()) {
  const { date, time } = clock(timezone, at)
  const start = mins(r.start), end = mins(r.end)
  return end <= start && mins(time) < (start + end) / 2 ? addDays(date, -1) : date
}

export const worked = (a: Row) => (a.checkIn && a.checkOut ? Math.max(0, span(a.checkIn, a.checkOut) - Number(a.breakMinutes || 0)) : 0)
/** Status, overtime and early-leave minutes for one record. Work on a day off is all overtime. */
export function evaluate(r: Rules, a: Row) {
  const total = worked(a), out = a.checkOut
  if (!isWorkday(r, a.date)) return { status: 'present', overtime: String(total), early: '0' }
  const status = out && total < r.half * 60 ? 'half-day' : diff(a.checkIn, r.start) > r.grace ? 'late' : 'present'
  return { status, overtime: String(out ? Math.max(0, Math.min(diff(out, r.end), total)) : 0), early: String(out ? Math.max(0, -diff(out, r.end)) : 0) }
}
export const hours = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`

export type StatusData = { settings: Settings; shifts: Row[]; attendance: Row[]; leaves: Row[]; holidays: Row[]; now: string }
export const todayOf = (d: Pick<StatusData, 'settings' | 'shifts' | 'now'>, u: Row) => workDate(rulesFor(u, d.settings, d.shifts), d.settings.timezone, new Date(d.now))
export function dayStatus(d: StatusData, user: Row, date: string): DayStatus {
  const record = d.attendance.find((a) => a.userId === user.id && a.date === date)
  if (record) return record.status as DayStatus
  const today = todayOf(d, user)
  if (user.joinDate && date < user.joinDate) return ''
  if (d.holidays.some((h) => h.date === date)) return 'holiday'
  if (!isWorkday(rulesFor(user, d.settings, d.shifts), date)) return 'off'
  if (d.leaves.some((l) => l.userId === user.id && l.status === 'approved' && l.from <= date && date <= l.to)) return 'leave'
  if (user.active !== 'yes' || date > today) return ''
  return date === today ? 'pending' : 'absent'
}
export function dateRange(from: string, to: string) {
  const out: string[] = []
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d)
  return out
}
export const monthDays = (month: string) => dateRange(`${month}-01`, addDays(`${new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 1)).toISOString().slice(0, 7)}-01`, -1))

/** Working days that a leave request uses. Weekends and holidays are free. */
export const leaveDays = (l: Row, r: Rules, holidays: Row[], year = '') =>
  dateRange(l.from, l.to).filter((d) => d.startsWith(year) && isWorkday(r, d) && !holidays.some((h) => h.date === d)).length
export function balances(d: StatusData, user: Row) {
  const year = todayOf(d, user).slice(0, 4), r = rulesFor(user, d.settings, d.shifts)
  return Object.entries(QUOTAS).map(([type, key]) => ({
    type, quota: Number(d.settings[key]),
    used: d.leaves.filter((l) => l.userId === user.id && l.status === 'approved' && l.type === type).reduce((n, l) => n + leaveDays(l, r, d.holidays, year), 0),
  })).filter((b) => b.quota > 0)
}
export function distance(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180, a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return Math.round(12742000 * Math.asin(Math.sqrt(a)))
}

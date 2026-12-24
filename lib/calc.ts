// Pure date/attendance rules shared by the server and the browser.
export type Row = Record<string, string>
export const DEFAULT_SETTINGS = {
  companyName: 'My company', logo: '', accent: '#276b72', defaultTheme: 'system',
  timezone: 'Asia/Karachi', officeStart: '09:00', officeEnd: '18:00', graceMinutes: '15', halfDayHours: '4', workingDays: '1,2,3,4,5', breaks: '[]',
  notifyCheckins: 'yes', notifyBreaks: 'yes', ipEnabled: 'no', ipAllow: '', geoEnabled: 'no', geoLat: '', geoLng: '', geoRadius: '200',
  quotaAnnual: '14', quotaSick: '8', quotaCasual: '10',
}
export type Settings = typeof DEFAULT_SETTINGS
export const LEAVE_TYPES = ['Annual', 'Sick', 'Casual', 'Unpaid', 'Other']
export const QUOTAS = { Annual: 'quotaAnnual', Sick: 'quotaSick', Casual: 'quotaCasual' } as const
export type DayStatus = 'present' | 'late' | 'half-day' | 'absent' | 'leave' | 'holiday' | 'off' | 'pending' | ''
export type Break = { name: string; start: string; end: string; paid?: boolean }
export type Rules = { key: string; name: string; start: string; end: string; grace: number; half: number; days: string[]; breaks: Break[] }
export type Org = { settings: Settings; shifts: Row[]; teams: Row[] }

export function parseBreaks(v?: string): Break[] {
  try { const b = JSON.parse(v || '[]'); return Array.isArray(b) ? b : [] } catch { return [] }
}
/** Working rules for one person: their shift, else their team, else the office hours. */
export function rulesFor(user: Row | undefined, d: Org): Rules {
  const s = d.settings, team = user?.teamId ? d.teams.find((r) => r.id === user.teamId) : undefined
  const x = (user?.shiftId ? d.shifts.find((r) => r.id === user.shiftId) : undefined) ?? team
  const r = x ?? { id: 'office', name: 'Office hours', start: s.officeStart, end: s.officeEnd, graceMinutes: s.graceMinutes, halfDayHours: s.halfDayHours, workingDays: s.workingDays, breaks: s.breaks }
  return {
    key: r.id, name: team && x && x !== team ? `${team.name}, ${x.name}` : r.name, start: r.start, end: r.end,
    grace: Number(r.graceMinutes), half: Number(r.halfDayHours), days: (user?.workingDays || r.workingDays).split(','), breaks: parseBreaks(r.breaks),
  }
}

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const span = (from: string, to: string) => (mins(to) - mins(from) + 1440) % 1440
/** Minutes since the shift started (negative before it). Each shift owns the 24 hours around it, split in the middle of the free time. */
export function offset(r: Pick<Rules, 'start' | 'end'>, t: string) {
  const free = Math.floor(span(r.end, r.start) / 2)
  return ((mins(t) - mins(r.start) + free + 2880) % 1440) - free
}
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
export const isWorkday = (r: Rules, date: string) => r.days.includes(String(weekday(date)))
/** 21:05 becomes 9:05 PM. Times are saved in 24-hour form and shown with AM and PM. */
export const time12 = (t?: string) => (t ? `${mins(t) % 720 < 60 ? 12 : Math.floor((mins(t) % 720) / 60)}:${t.slice(3, 5)} ${mins(t) < 720 ? 'AM' : 'PM'}` : '')
export const range12 = (a: string, b: string) => `${time12(a)} to ${time12(b)}`
export const hours = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
export const duration = (m: number) => (m < 60 ? `${m} min` : hours(m))

export function clock(timezone: string, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}
/** The date a moment belongs to. After midnight on a night shift this is still the day the shift started. */
export function workDate(r: Rules, timezone: string, at = new Date()) {
  const { date, time } = clock(timezone, at)
  return addDays(date, Math.round((mins(time) - offset(r, time) - mins(r.start)) / 1440))
}

export const worked = (a: Row) => (a.checkIn && a.checkOut ? Math.max(0, span(a.checkIn, a.checkOut) - Number(a.breakMinutes || 0)) : 0)
/** Works out status, late, break, overtime and early minutes for one record. On a day off all work is overtime. */
export function evaluate(r: Rules, a: Row, dayOff: boolean) {
  const inn = offset(r, a.checkIn), out = a.checkOut ? inn + span(a.checkIn, a.checkOut) : null
  if (dayOff) return { status: 'present', late: '0', breakMinutes: '0', overtime: String(out === null ? 0 : out - inn), early: '0' }
  const late = inn > r.grace ? inn : 0
  if (out === null) return { status: late ? 'late' : 'present', late: String(late), breakMinutes: '0', overtime: '0', early: '0' }
  const pause = r.breaks.filter((b) => !b.paid).reduce((n, b) => { const from = offset(r, b.start); return n + Math.max(0, Math.min(out, from + span(b.start, b.end)) - Math.max(inn, from)) }, 0)
  const total = out - inn - pause, length = span(r.start, r.end)
  return {
    status: total < r.half * 60 ? 'half-day' : late ? 'late' : 'present', late: String(late), breakMinutes: String(pause),
    overtime: String(Math.max(0, Math.min(out - length, total))), early: String(Math.max(0, length - out)),
  }
}
/** Minutes late. Records from an older version have no saved value, so it is worked out from the check-in. */
export const lateBy = (r: Rules, a?: Row) => (!a ? 0 : a.late ? Number(a.late) : a.status === 'late' ? Math.max(0, offset(r, a.checkIn)) : 0)

export function breakStates(r: Rules, time: string) {
  const now = offset(r, time)
  return r.breaks.map((b) => { const from = offset(r, b.start), to = from + span(b.start, b.end); return { ...b, from, to, state: now < from ? 'upcoming' : now < to ? 'active' : 'done' } }).sort((a, b) => a.from - b.from)
}
/** Break starts and ends that already happened while this person was at work, with minutes since each one. */
export function breakEvents(r: Rules, a: Row, time: string) {
  const now = offset(r, time), inn = offset(r, a.checkIn), out = a.checkOut ? inn + span(a.checkIn, a.checkOut) : now
  return breakStates(r, time).flatMap((b) => [{ b, type: 'start', at: b.from }, { b, type: 'end', at: b.to }]).filter((e) => e.at <= now && e.at >= inn && e.at <= out).map((e) => ({ ...e, ago: now - e.at }))
}

export type StatusData = Org & { attendance: Row[]; leaves: Row[]; holidays: Row[]; now: string }
export const holidayOn = (holidays: Row[], teamId: string | undefined, date: string) => holidays.find((h) => h.date === date && (!h.teamId || h.teamId === teamId))
export const todayOf = (d: Org & { now: string }, u: Row) => workDate(rulesFor(u, d), d.settings.timezone, new Date(d.now))
export function dayStatus(d: StatusData, user: Row, date: string): DayStatus {
  const record = d.attendance.find((a) => a.userId === user.id && a.date === date)
  if (record) return record.status as DayStatus
  const today = todayOf(d, user)
  if (user.joinDate && date < user.joinDate) return ''
  if (holidayOn(d.holidays, user.teamId, date)) return 'holiday'
  if (!isWorkday(rulesFor(user, d), date)) return 'off'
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

/** Working days that a leave request uses. Days off and holidays are free. */
export const leaveDays = (l: Row, user: Row | undefined, d: Org & { holidays: Row[] }, year = '') => {
  const r = rulesFor(user, d)
  return dateRange(l.from, l.to).filter((x) => x.startsWith(year) && isWorkday(r, x) && !holidayOn(d.holidays, user?.teamId, x)).length
}
export function balances(d: StatusData, user: Row) {
  const year = todayOf(d, user).slice(0, 4), team = d.teams.find((t) => t.id === user.teamId)
  return Object.entries(QUOTAS).map(([type, key]) => ({
    type, quota: Number(team?.[key] || d.settings[key]),
    used: d.leaves.filter((l) => l.userId === user.id && l.status === 'approved' && l.type === type).reduce((n, l) => n + leaveDays(l, user, d, year), 0),
  })).filter((b) => b.quota > 0)
}
export function distance(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180, a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return Math.round(12742000 * Math.asin(Math.sqrt(a)))
}

/** Every total for one person in a period. The Employees list, Reports and the employee page all use this one function. */
export function summarize(d: StatusData, user: Row, from: string, to: string) {
  const records = d.attendance.filter((a) => a.userId === user.id && a.date >= from && a.date <= to), one = { ...d, attendance: records }
  const rules = rulesFor(user, d), today = todayOf(d, user), byDate = new Map(records.map((a) => [a.date, a]))
  const days = dateRange(from, to).map((date) => ({ date, status: dayStatus(one, user, date), record: byDate.get(date) }))
  const count = (...s: DayStatus[]) => days.filter((x) => s.includes(x.status)).length
  const sum = (f: (a: Row) => number) => records.reduce((n, a) => n + f(a), 0), lateList = records.map((a) => lateBy(rules, a)).filter((m) => m > 0)
  const present = count('present', 'late', 'half-day'), absent = count('absent'), due = present + absent, early = records.filter((a) => Number(a.early) > 0)
  // the average is taken around the shift start, so times on both sides of midnight work
  const start = Number(rules.start.slice(0, 2)) * 60 + Number(rules.start.slice(3)), mean = records.length ? (Math.round(sum((a) => offset(rules, a.checkIn)) / records.length) + start + 2880) % 1440 : 0
  return {
    days, records, present, absent, onTime: count('present'), late: count('late'), half: count('half-day'), leave: count('leave'),
    lateDays: lateList.length, lateMinutes: lateList.reduce((a, b) => a + b, 0), lateMost: Math.max(0, ...lateList),
    minutes: sum(worked), breakMinutes: sum((a) => Number(a.breakMinutes || 0)), overtime: sum((a) => Number(a.overtime || 0)), overtimeDays: records.filter((a) => Number(a.overtime) > 0).length,
    earlyDays: early.length, earlyMinutes: early.reduce((n, a) => n + Number(a.early), 0), missed: records.filter((a) => !a.checkOut && a.date < today).length,
    rate: due ? `${Math.round((present / due) * 100)}%` : '—', averageIn: records.length ? `${String(Math.floor(mean / 60)).padStart(2, '0')}:${String(mean % 60).padStart(2, '0')}` : '',
  }
}

// Pure date/attendance rules shared by the server and the browser.
export type Row = Record<string, string>
export type Settings = {
  companyName: string; timezone: string; officeStart: string; officeEnd: string
  graceMinutes: string; halfDayHours: string; workingDays: string
}
export const DEFAULT_SETTINGS: Settings = {
  companyName: 'My company', timezone: 'Asia/Karachi', officeStart: '09:00', officeEnd: '18:00',
  graceMinutes: '15', halfDayHours: '4', workingDays: '1,2,3,4,5',
}
export const LEAVE_TYPES = ['Annual', 'Sick', 'Casual', 'Unpaid', 'Other']
export type DayStatus = 'present' | 'late' | 'half-day' | 'absent' | 'leave' | 'holiday' | 'off' | 'pending' | ''

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

export function clock(timezone: string, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

/** The working date. For night shifts, the hours after midnight belong to the previous day. */
export function workDate(s: Settings, at = new Date()) {
  const { date, time } = clock(s.timezone, at)
  const start = mins(s.officeStart), end = mins(s.officeEnd)
  return end <= start && mins(time) < (start + end) / 2 ? addDays(date, -1) : date
}

export function workedMinutes(checkIn: string, checkOut: string) {
  return checkIn && checkOut ? (mins(checkOut) - mins(checkIn) + 1440) % 1440 : 0
}
export function recordStatus(s: Settings, checkIn: string, checkOut: string): 'present' | 'late' | 'half-day' {
  if (checkOut && workedMinutes(checkIn, checkOut) < Number(s.halfDayHours) * 60) return 'half-day'
  let diff = mins(checkIn) - mins(s.officeStart)
  if (diff > 720) diff -= 1440
  if (diff <= -720) diff += 1440
  return diff > Number(s.graceMinutes) ? 'late' : 'present'
}
export const hours = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`

export function dayStatus(user: Row, date: string, today: string, s: Settings, attendance: Row[], leaves: Row[], holidays: Row[]): DayStatus {
  const record = attendance.find((a) => a.userId === user.id && a.date === date)
  if (record) return record.status as DayStatus
  if (user.joinDate && date < user.joinDate) return ''
  if (holidays.some((h) => h.date === date)) return 'holiday'
  if (!s.workingDays.split(',').includes(String(weekday(date)))) return 'off'
  if (leaves.some((l) => l.userId === user.id && l.status === 'approved' && l.from <= date && date <= l.to)) return 'leave'
  if (user.active !== 'yes' || date > today) return ''
  return date === today ? 'pending' : 'absent'
}
export function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number)
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}

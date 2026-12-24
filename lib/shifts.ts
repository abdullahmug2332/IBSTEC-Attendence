import {
  addDays, clockToMinutes, dateKeyInZone, dayOfWeek, isValidDateKey, isValidTimeZone, parseWorkingDays,
  zonedWallTimeToUtcDate,
} from './attendance'

export type ShiftRow = {
  id: string
  name: string
  startTime: string
  endTime: string
  workingDays: string
  earlyCheckInMinutes: string
  lateAfterMinutes: string
  graceMinutes: string
  checkInWindowMinutes: string
  checkOutCutoffMinutes: string
  halfDayThresholdMinutes: string
  status: string
  createdAt: string
  updatedAt: string
} & Record<string, string>

export const SHIFT_DEFAULTS = {
  earlyCheckInMinutes: 60,
  lateAfterMinutes: 15,
  graceMinutes: 0,
  checkInWindowMinutes: 120,
  checkOutCutoffMinutes: 120,
  halfDayThresholdMinutes: 0,
} as const

export const SHIFT_PRESETS = [
  { name: 'Day shift (09:00 – 18:00)', startTime: '09:00', endTime: '18:00', workingDays: [1, 2, 3, 4, 5] },
  { name: 'First half (00:00 – 12:00)', startTime: '00:00', endTime: '12:00', workingDays: [0, 1, 2, 3, 4, 5, 6] },
  { name: 'Second half (12:00 – 00:00)', startTime: '12:00', endTime: '00:00', workingDays: [0, 1, 2, 3, 4, 5, 6] },
  { name: 'Night shift (20:00 – 08:00)', startTime: '20:00', endTime: '08:00', workingDays: [1, 2, 3, 4, 5] },
] as const

export type ShiftTemplate = {
  key: string
  shiftId: string
  shiftName: string
  source: 'employee' | 'team' | 'default'
  startTime: string
  endTime: string
  startMin: number
  endMin: number
  durationMinutes: number
  crossesMidnight: boolean
  checkInStartMin: number
  checkInEndMin: number
  lateAfterMin: number
  graceMinutes: number
  checkOutStartMin: number
  checkOutEndMin: number
  halfDayThresholdMinutes: number
  workingDays: number[]
}

export type ShiftOccurrence = {
  attendanceDate: string
  shiftStartsAt: Date
  shiftEndsAt: Date
  checkInOpensAt: Date
  checkInClosesAt: Date
  lateAfterAt: Date
  checkOutOpensAt: Date
  checkOutClosesAt: Date
}

type DefaultScheduleSettings = {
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
}

type ScheduleEmployee = { shiftId?: string }
type ScheduleDepartment = { shiftId?: string }

function toInt(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback
}

export function shiftDurationMinutes(startTime: string, endTime: string) {
  const start = clockToMinutes(startTime)
  const end = clockToMinutes(endTime)
  if (start === null || end === null || start === end) return null
  return end > start ? end - start : 1440 - start + end
}

export function shiftCrossesMidnight(startTime: string, endTime: string) {
  const start = clockToMinutes(startTime)
  const end = clockToMinutes(endTime)
  if (start === null || end === null) return false
  return end <= start
}

export function formatShiftRange(startTime: string, endTime: string) {
  return `${startTime} – ${endTime}${shiftCrossesMidnight(startTime, endTime) ? ' (+1 day)' : ''}`
}

export function describeShiftWindow(shift: Pick<ShiftRow, 'startTime' | 'endTime' | 'earlyCheckInMinutes' | 'checkInWindowMinutes' | 'checkOutCutoffMinutes'>) {
  const start = clockToMinutes(shift.startTime)
  const end = clockToMinutes(shift.endTime)
  if (start === null || end === null) return ''
  const endAbs = end > start ? end : end + 1440
  const early = toInt(shift.earlyCheckInMinutes, SHIFT_DEFAULTS.earlyCheckInMinutes)
  const checkInWindow = toInt(shift.checkInWindowMinutes, SHIFT_DEFAULTS.checkInWindowMinutes)
  const cutoff = toInt(shift.checkOutCutoffMinutes, SHIFT_DEFAULTS.checkOutCutoffMinutes)
  return `Check-in ${clockLabel(start - early)} – ${clockLabel(start + checkInWindow)} · Check-out ${clockLabel(endAbs - 60)} – ${clockLabel(endAbs + cutoff)}`
}

export function clockLabel(absMinutes: number) {
  const wrapped = ((Math.round(absMinutes) % 1440) + 1440) % 1440
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`
}

export type NormalizedShift = {
  name: string
  startTime: string
  endTime: string
  workingDays: string
  earlyCheckInMinutes: string
  lateAfterMinutes: string
  graceMinutes: string
  checkInWindowMinutes: string
  checkOutCutoffMinutes: string
  halfDayThresholdMinutes: string
  status: string
}

const SHIFT_FIELDS = new Set([
  'name', 'startTime', 'endTime', 'workingDays', 'earlyCheckInMinutes', 'lateAfterMinutes', 'graceMinutes',
  'checkInWindowMinutes', 'checkOutCutoffMinutes', 'halfDayThresholdMinutes', 'status',
])

export function normalizeShiftInput(input: Record<string, unknown>, current?: Partial<ShiftRow>): { value?: NormalizedShift; error?: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Enter valid shift details.' }
  if (Object.keys(input).some((key) => !SHIFT_FIELDS.has(key))) return { error: 'The request contains unsupported fields.' }
  if (current === undefined && Object.keys(input).length === 0) return { error: 'Enter valid shift details.' }

  const pick = (key: keyof NormalizedShift) => (key in input ? input[key] : current?.[key])

  const rawName = pick('name')
  const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : ''
  if (name.length < 2 || name.length > 60) return { error: 'Enter a shift name between 2 and 60 characters.' }

  const startTime = typeof pick('startTime') === 'string' ? String(pick('startTime')).trim() : ''
  const endTime = typeof pick('endTime') === 'string' ? String(pick('endTime')).trim() : ''
  if (clockToMinutes(startTime) === null || clockToMinutes(endTime) === null) return { error: 'Enter shift start and end in 24-hour HH:MM format.' }
  if (startTime === endTime) return { error: 'Shift start and end must differ. For 24-hour coverage, create two 12-hour shifts.' }
  const duration = shiftDurationMinutes(startTime, endTime) ?? 0
  if (duration < 30) return { error: 'A shift must be at least 30 minutes long.' }

  const rawDays = pick('workingDays')
  const days = Array.isArray(rawDays) ? rawDays.map(Number) : parseWorkingDays(String(rawDays ?? ''))
  if (!days.length || days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return { error: 'Select at least one working day for the shift.' }

  const numeric = (key: keyof typeof SHIFT_DEFAULTS, min: number, max: number, label: string): { value?: number; error?: string } => {
    const raw = pick(key)
    if (raw === undefined || raw === null || raw === '') return { value: SHIFT_DEFAULTS[key] }
    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) return { error: `${label} must be a whole number between ${min} and ${max}.` }
    return { value: parsed }
  }

  const early = numeric('earlyCheckInMinutes', 0, 240, 'Early check-in window')
  if (early.error) return { error: early.error }
  const late = numeric('lateAfterMinutes', 0, 480, 'Late threshold')
  if (late.error) return { error: late.error }
  const grace = numeric('graceMinutes', 0, 180, 'Grace period')
  if (grace.error) return { error: grace.error }
  const window = numeric('checkInWindowMinutes', 30, 720, 'Check-in window')
  if (window.error) return { error: window.error }
  const cutoff = numeric('checkOutCutoffMinutes', 0, 720, 'Check-out cutoff')
  if (cutoff.error) return { error: cutoff.error }
  const halfDay = numeric('halfDayThresholdMinutes', 0, 720, 'Half-day threshold')
  if (halfDay.error) return { error: halfDay.error }
  if ((late.value ?? 0) > (window.value ?? 0)) return { error: 'The late threshold cannot be longer than the check-in window.' }

  const rawStatus = pick('status') ?? 'active'
  const status = String(rawStatus)
  if (!['active', 'inactive'].includes(status)) return { error: 'Status must be active or inactive.' }

  return {
    value: {
      name,
      startTime,
      endTime,
      workingDays: Array.from(new Set(days)).sort((a, b) => a - b).join(','),
      earlyCheckInMinutes: String(early.value),
      lateAfterMinutes: String(late.value),
      graceMinutes: String(grace.value),
      checkInWindowMinutes: String(window.value),
      checkOutCutoffMinutes: String(cutoff.value),
      halfDayThresholdMinutes: String(halfDay.value),
      status,
    },
  }
}

export function templateFromShift(shift: ShiftRow, source: ShiftTemplate['source'] = 'employee'): ShiftTemplate {
  const startMin = clockToMinutes(shift.startTime) ?? 0
  const rawEnd = clockToMinutes(shift.endTime) ?? 0
  const crossesMidnight = rawEnd <= startMin
  const endMin = crossesMidnight ? rawEnd + 1440 : rawEnd
  const durationMinutes = Math.max(30, endMin - startMin)
  const early = toInt(shift.earlyCheckInMinutes, SHIFT_DEFAULTS.earlyCheckInMinutes)
  const lateAfter = toInt(shift.lateAfterMinutes, SHIFT_DEFAULTS.lateAfterMinutes)
  const grace = toInt(shift.graceMinutes, SHIFT_DEFAULTS.graceMinutes)
  const checkInWindow = Math.max(30, toInt(shift.checkInWindowMinutes, SHIFT_DEFAULTS.checkInWindowMinutes))
  const cutoff = Math.max(0, toInt(shift.checkOutCutoffMinutes, SHIFT_DEFAULTS.checkOutCutoffMinutes))
  const configuredHalfDay = Math.max(0, toInt(shift.halfDayThresholdMinutes, SHIFT_DEFAULTS.halfDayThresholdMinutes))
  return {
    key: shift.id,
    shiftId: shift.id,
    shiftName: shift.name,
    source,
    startTime: shift.startTime,
    endTime: shift.endTime,
    startMin,
    endMin,
    durationMinutes,
    crossesMidnight,
    checkInStartMin: startMin - early,
    checkInEndMin: startMin + checkInWindow,
    lateAfterMin: startMin + lateAfter,
    graceMinutes: grace,
    checkOutStartMin: Math.max(startMin, endMin - 60),
    checkOutEndMin: endMin + cutoff,
    halfDayThresholdMinutes: configuredHalfDay > 0 ? configuredHalfDay : Math.floor(durationMinutes / 2),
    workingDays: parseWorkingDays(shift.workingDays),
  }
}

export function templateFromSettings(settings: DefaultScheduleSettings): ShiftTemplate {
  const startMin = clockToMinutes(settings.officeStart) ?? 540
  const rawEnd = clockToMinutes(settings.officeEnd) ?? 1080
  const endMin = rawEnd > startMin ? rawEnd : rawEnd + 1440
  const durationMinutes = Math.max(30, endMin - startMin)
  return {
    key: 'default',
    shiftId: '',
    shiftName: 'Organization default',
    source: 'default',
    startTime: settings.officeStart,
    endTime: settings.officeEnd,
    startMin,
    endMin,
    durationMinutes,
    crossesMidnight: rawEnd <= startMin,
    checkInStartMin: clockToMinutes(settings.checkInStart) ?? startMin,
    checkInEndMin: clockToMinutes(settings.checkInEnd) ?? startMin,
    lateAfterMin: clockToMinutes(settings.lateAfter) ?? startMin,
    graceMinutes: Math.max(0, settings.graceMinutes),
    checkOutStartMin: clockToMinutes(settings.checkOutStart) ?? endMin,
    checkOutEndMin: clockToMinutes(settings.checkOutEnd) ?? endMin,
    halfDayThresholdMinutes: Math.max(0, settings.halfDayThresholdMinutes),
    workingDays: settings.workingDays,
  }
}

export function effectiveTemplate(
  employee: ScheduleEmployee | null | undefined,
  department: ScheduleDepartment | null | undefined,
  shifts: ShiftRow[],
  settings: DefaultScheduleSettings,
): ShiftTemplate {
  const findShift = (id: string | undefined) => {
    if (!id) return undefined
    const match = shifts.find((shift) => shift.id === id)
    if (!match) return undefined
    return match.status.toLowerCase() === 'inactive' ? undefined : match
  }
  const own = findShift(employee?.shiftId)
  if (own) return templateFromShift(own, 'employee')
  const team = findShift(department?.shiftId)
  if (team) return templateFromShift(team, 'team')
  return templateFromSettings(settings)
}

export function resolveZonedAbsMinutes(dateKey: string, absMinutes: number, timeZone: string): Date | null {
  if (!isValidDateKey(dateKey) || !isValidTimeZone(timeZone)) return null
  const dayOffset = Math.floor(absMinutes / 1440)
  const minutes = ((Math.round(absMinutes) % 1440) + 1440) % 1440
  return zonedWallTimeToUtcDate(addDays(dateKey, dayOffset), minutes, timeZone)
}

export function occurrenceFor(template: ShiftTemplate, attendanceDate: string, timeZone: string): ShiftOccurrence {
  const at = (minutes: number) => resolveZonedAbsMinutes(attendanceDate, minutes, timeZone) ?? new Date(`${attendanceDate}T00:00:00.000Z`)
  return {
    attendanceDate,
    shiftStartsAt: at(template.startMin),
    shiftEndsAt: at(template.endMin),
    checkInOpensAt: at(template.checkInStartMin),
    checkInClosesAt: at(template.checkInEndMin),
    lateAfterAt: at(template.lateAfterMin),
    checkOutOpensAt: at(template.checkOutStartMin),
    checkOutClosesAt: at(template.checkOutEndMin),
  }
}

export function wallMinutesToAbs(wallMinutes: number, anchorAbs: number) {
  const wrapped = ((wallMinutes % 1440) + 1440) % 1440
  let best = wrapped
  let bestDistance = Math.abs(wrapped - anchorAbs)
  for (const offset of [-1440, 1440, -2880, 2880]) {
    const candidate = wrapped + offset
    const distance = Math.abs(candidate - anchorAbs)
    if (distance < bestDistance) { best = candidate; bestDistance = distance }
  }
  return best
}

type AttendanceLike = { date: string; checkInAt: string; checkOutAt: string; shiftId?: string }

export type AttendanceDayResolution<T extends AttendanceLike> = {
  attendanceDate: string
  template: ShiftTemplate
  occurrence: ShiftOccurrence
  record?: T
  isWorkingDay: boolean
  isHoliday: boolean
  holidayName: string
  onLeave: boolean
  openRecord: T | null
}

export function resolveAttendanceDay<T extends AttendanceLike>(params: {
  now: Date
  timeZone: string
  template: ShiftTemplate
  records: T[]
  holidays: Array<{ date: string; name?: string }>
  leaves: Array<{ startDate: string; endDate: string }>
}): AttendanceDayResolution<T> {
  const { now, timeZone, template, records, holidays, leaves } = params
  const today = dateKeyInZone(now, timeZone)
  const candidateDates = [addDays(today, -2), addDays(today, -1), today]
  const occurrenceByDate = new Map(candidateDates.map((date) => [date, occurrenceFor(template, date, timeZone)]))

  const openRecords = records
    .filter((record) => record.checkInAt && !record.checkOutAt && occurrenceByDate.has(record.date))
    .filter((record) => (occurrenceByDate.get(record.date)?.checkOutClosesAt.getTime() ?? 0) >= now.getTime())
    .sort((a, b) => b.date.localeCompare(a.date))
  const openRecord = openRecords[0] ?? null

  let attendanceDate = today
  if (openRecord) {
    attendanceDate = openRecord.date
  } else {
    for (const date of [...candidateDates].reverse()) {
      const occurrence = occurrenceByDate.get(date)!
      if (now >= occurrence.checkInOpensAt && now <= occurrence.checkOutClosesAt) { attendanceDate = date; break }
    }
  }

  const occurrence = occurrenceByDate.get(attendanceDate) ?? occurrenceFor(template, attendanceDate, timeZone)
  const record = records.find((entry) => entry.date === attendanceDate && entry.checkInAt)
    ?? records.find((entry) => entry.date === attendanceDate)
  const holiday = holidays.find((entry) => entry.date === attendanceDate)
  const isWorkingDay = template.workingDays.includes(dayOfWeek(attendanceDate))
  const onLeave = leaves.some((leave) => leave.startDate <= attendanceDate && attendanceDate <= leave.endDate)

  return {
    attendanceDate,
    template,
    occurrence,
    record,
    isWorkingDay,
    isHoliday: Boolean(holiday),
    holidayName: holiday?.name ?? '',
    onLeave,
    openRecord,
  }
}

export function checkInTargetOccurrence(template: ShiftTemplate, now: Date, timeZone: string): { attendanceDate: string; occurrence: ShiftOccurrence } {
  const today = dateKeyInZone(now, timeZone)
  const candidates = [addDays(today, -1), today].map((date) => ({ attendanceDate: date, occurrence: occurrenceFor(template, date, timeZone) }))
  const inside = candidates.filter(({ occurrence }) => now >= occurrence.checkInOpensAt && now <= occurrence.checkInClosesAt)
  if (inside.length) {
    inside.sort((a, b) => b.occurrence.checkInOpensAt.getTime() - a.occurrence.checkInOpensAt.getTime())
    return inside[0]
  }
  return { attendanceDate: today, occurrence: occurrenceFor(template, today, timeZone) }
}

'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDownToLine, ArrowUpFromLine, CircleAlert, LoaderCircle, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { clockToMinutes, dateTimeInZone, localTimeInZone } from '@/lib/attendance'

type AttendanceState = { checkInAt: string; checkOutAt: string }
type Schedule = {
  timezone: string
  checkInStart: string
  checkInEnd: string
  checkOutStart: string
  checkOutEnd: string
  isWorkingDay: boolean
  isHoliday: boolean
  holidayName: string
  onLeave: boolean
  networkAllowed: boolean
  networkMessage: string
}

type ActionState = { available: boolean; label: string; tone: 'ready' | 'waiting' | 'closed' | 'done' | 'blocked' }

function computeStates(attendance: AttendanceState | undefined, schedule: Schedule, minutes: number) {
  const baseBlocked = !schedule.networkAllowed
  const dayBlocked = schedule.isHoliday || !schedule.isWorkingDay || schedule.onLeave
  const checkInStart = clockToMinutes(schedule.checkInStart) ?? 0
  const checkInEnd = clockToMinutes(schedule.checkInEnd) ?? 0
  const checkOutStart = clockToMinutes(schedule.checkOutStart) ?? 0
  const checkOutEnd = clockToMinutes(schedule.checkOutEnd) ?? 0

  let checkIn: ActionState
  if (attendance?.checkInAt) checkIn = { available: false, label: `Checked in at ${localTimeInZone(attendance.checkInAt, schedule.timezone)}`, tone: 'done' }
  else if (baseBlocked) checkIn = { available: false, label: 'Office network required', tone: 'blocked' }
  else if (schedule.isHoliday) checkIn = { available: false, label: schedule.holidayName ? `Holiday: ${schedule.holidayName}` : 'Organization holiday', tone: 'blocked' }
  else if (!schedule.isWorkingDay) checkIn = { available: false, label: 'Non-working day', tone: 'blocked' }
  else if (schedule.onLeave) checkIn = { available: false, label: 'You are on approved leave today', tone: 'blocked' }
  else if (minutes < checkInStart) checkIn = { available: false, label: `Opens at ${schedule.checkInStart}`, tone: 'waiting' }
  else if (minutes > checkInEnd) checkIn = { available: false, label: `Closed at ${schedule.checkInEnd}`, tone: 'closed' }
  else checkIn = { available: true, label: `Open until ${schedule.checkInEnd}`, tone: 'ready' }

  let checkOut: ActionState
  if (!attendance?.checkInAt) checkOut = { available: false, label: 'Check in first', tone: 'waiting' }
  else if (attendance.checkOutAt) checkOut = { available: false, label: `Checked out at ${localTimeInZone(attendance.checkOutAt, schedule.timezone)}`, tone: 'done' }
  else if (baseBlocked) checkOut = { available: false, label: 'Office network required', tone: 'blocked' }
  else if (schedule.isHoliday || !schedule.isWorkingDay || schedule.onLeave) checkOut = { available: false, label: 'Attendance is closed today', tone: 'blocked' }
  else if (minutes < checkOutStart) checkOut = { available: false, label: `Opens at ${schedule.checkOutStart}`, tone: 'waiting' }
  else if (minutes > checkOutEnd) checkOut = { available: false, label: `Closed at ${schedule.checkOutEnd}`, tone: 'closed' }
  else checkOut = { available: true, label: `Open until ${schedule.checkOutEnd}`, tone: 'ready' }

  return { checkIn, checkOut }
}

export default function EmployeeAttendanceActions({ attendance, schedule }: { attendance?: AttendanceState; schedule: Schedule }) {
  const router = useRouter()
  const [busy, setBusy] = useState<'check-in' | 'check-out' | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [minutes, setMinutes] = useState<number | null>(null)

  useEffect(() => {
    const tick = () => {
      try { setMinutes(dateTimeInZone(new Date(), schedule.timezone).minutes) } catch { setMinutes(null) }
    }
    tick()
    const timer = setInterval(tick, 15000)
    return () => clearInterval(timer)
  }, [schedule.timezone])

  const states = minutes === null ? null : computeStates(attendance, schedule, minutes)
  const heading = attendance?.checkOutAt ? 'Your day is complete' : attendance?.checkInAt ? 'You are checked in' : schedule.onLeave ? 'You are on leave today' : schedule.isHoliday ? 'Enjoy the holiday' : 'Ready to start your day?'
  const subtitle = attendance?.checkOutAt ? 'Both attendance times are saved on the server.' : attendance?.checkInAt ? 'Check out when your shift is complete.' : !schedule.networkAllowed ? schedule.networkMessage : 'Your attendance time is recorded by the server, never by this device clock.'

  async function record(action: 'check-in' | 'check-out') {
    if (busy) return
    setBusy(action)
    setMessage('')
    setError(false)
    try {
      const response = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const result = await response.json() as { error?: string }
      if (!response.ok) {
        setMessage(result.error || 'Attendance could not be recorded.')
        setError(true)
        return
      }
      setMessage(action === 'check-in' ? 'Check-in recorded successfully.' : 'Check-out recorded successfully.')
      router.refresh()
    } catch {
      setMessage('Connection unavailable. The attendance action was not confirmed or saved.')
      setError(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="employee-attendance-actions" aria-label="Attendance check-in and check-out">
      <div className="attendance-action-copy">
        <p className="eyebrow">TODAY&apos;S ATTENDANCE</p>
        <h2>{heading}</h2>
        <p>{subtitle}</p>
        {states && (
          <div className="action-state-row">
            <span className={`action-state tone-${states.checkIn.tone}`}>Check-in: {states.checkIn.label}</span>
            <span className={`action-state tone-${states.checkOut.tone}`}>Check-out: {states.checkOut.label}</span>
          </div>
        )}
        {!schedule.networkAllowed && <p className="action-network-warning"><ShieldAlert aria-hidden="true" /> {schedule.networkMessage}</p>}
      </div>
      <div className="attendance-action-buttons">
        <Button onClick={() => void record('check-in')} disabled={!states?.checkIn.available || Boolean(busy)} aria-label="Check in for today">
          {busy === 'check-in' ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ArrowDownToLine aria-hidden="true" />} {attendance?.checkInAt ? 'Checked in' : 'Check in'}
        </Button>
        <Button variant="outline" onClick={() => void record('check-out')} disabled={!states?.checkOut.available || Boolean(busy)} aria-label="Check out for today">
          {busy === 'check-out' ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ArrowUpFromLine aria-hidden="true" />} {attendance?.checkOutAt ? 'Checked out' : 'Check out'}
        </Button>
      </div>
      {message && <p className={`attendance-action-message ${error ? 'attendance-action-error' : ''}`} role={error ? 'alert' : 'status'}>{error && <CircleAlert aria-hidden="true" />} {message}</p>}
    </section>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDownToLine, ArrowUpFromLine, CircleAlert, LoaderCircle, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { localTimeInZone } from '@/lib/attendance'

type AttendanceState = { checkInAt: string; checkOutAt: string }
type Schedule = {
  timezone: string
  shiftName: string
  shiftRange: string
  attendanceDate: string
  attendanceDateLabel: string
  checkInOpensAt: string
  checkInClosesAt: string
  checkOutOpensAt: string
  checkOutClosesAt: string
  lateAfterAt: string
  graceMinutes: number
  isWorkingDay: boolean
  isHoliday: boolean
  holidayName: string
  onLeave: boolean
  networkAllowed: boolean
  networkMessage: string
}

type ActionState = { available: boolean; label: string; tone: 'ready' | 'waiting' | 'closed' | 'done' | 'blocked' }

function computeStates(attendance: AttendanceState | undefined, schedule: Schedule, now: number) {
  const baseBlocked = !schedule.networkAllowed
  const timeAt = (iso: string) => localTimeInZone(iso, schedule.timezone)
  const checkInStart = Date.parse(schedule.checkInOpensAt)
  const checkInEnd = Date.parse(schedule.checkInClosesAt)
  const checkOutStart = Date.parse(schedule.checkOutOpensAt)
  const checkOutEnd = Date.parse(schedule.checkOutClosesAt)

  let checkIn: ActionState
  if (attendance?.checkInAt) checkIn = { available: false, label: `Checked in at ${timeAt(attendance.checkInAt)}`, tone: 'done' }
  else if (baseBlocked) checkIn = { available: false, label: 'Office network required', tone: 'blocked' }
  else if (schedule.isHoliday) checkIn = { available: false, label: schedule.holidayName ? `Holiday: ${schedule.holidayName}` : 'Organization holiday', tone: 'blocked' }
  else if (!schedule.isWorkingDay) checkIn = { available: false, label: `${schedule.shiftName} is not scheduled today`, tone: 'blocked' }
  else if (schedule.onLeave) checkIn = { available: false, label: 'You are on approved leave today', tone: 'blocked' }
  else if (now < checkInStart) checkIn = { available: false, label: `Opens at ${timeAt(schedule.checkInOpensAt)}`, tone: 'waiting' }
  else if (now > checkInEnd) checkIn = { available: false, label: `Closed at ${timeAt(schedule.checkInClosesAt)}`, tone: 'closed' }
  else checkIn = { available: true, label: `Open until ${timeAt(schedule.checkInClosesAt)}`, tone: 'ready' }

  let checkOut: ActionState
  if (!attendance?.checkInAt) checkOut = { available: false, label: 'Check in first', tone: 'waiting' }
  else if (attendance.checkOutAt) checkOut = { available: false, label: `Checked out at ${timeAt(attendance.checkOutAt)}`, tone: 'done' }
  else if (baseBlocked) checkOut = { available: false, label: 'Office network required', tone: 'blocked' }
  else if (now < checkOutStart) checkOut = { available: false, label: `Opens at ${timeAt(schedule.checkOutOpensAt)}`, tone: 'waiting' }
  else if (now > checkOutEnd) checkOut = { available: false, label: `Closed at ${timeAt(schedule.checkOutClosesAt)}`, tone: 'closed' }
  else checkOut = { available: true, label: `Open until ${timeAt(schedule.checkOutClosesAt)}`, tone: 'ready' }

  return { checkIn, checkOut }
}

export default function EmployeeAttendanceActions({ attendance, schedule }: { attendance?: AttendanceState; schedule: Schedule }) {
  const router = useRouter()
  const [busy, setBusy] = useState<'check-in' | 'check-out' | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 15000)
    return () => clearInterval(timer)
  }, [])

  const states = now === null ? null : computeStates(attendance, schedule, now)
  const heading = attendance?.checkOutAt ? 'Your day is complete' : attendance?.checkInAt ? 'You are checked in' : schedule.onLeave ? 'You are on leave today' : schedule.isHoliday ? 'Enjoy the holiday' : 'Ready to start your day?'
  const subtitle = attendance?.checkOutAt ? 'Both attendance times are saved on the server.' : attendance?.checkInAt ? 'Check out when your shift is complete.' : !schedule.networkAllowed ? schedule.networkMessage : `Attendance day ${schedule.attendanceDateLabel}. Your attendance time is recorded by the server, never by this device clock.`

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
      const result = await response.json() as { error?: string; attendanceDate?: string }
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
        <p className="action-shift-line"><span className="shift-range">{schedule.shiftName} · {schedule.shiftRange}</span> <span className="row-note">Attendance day: {schedule.attendanceDateLabel}</span></p>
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

'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDownToLine, ArrowUpFromLine, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

type AttendanceState = { checkInAt: string; checkOutAt: string }

export default function EmployeeAttendanceActions({ attendance }: { attendance?: AttendanceState }) {
  const router = useRouter()
  const [busy, setBusy] = useState<'check-in' | 'check-out' | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const canCheckIn = !attendance?.checkInAt
  const canCheckOut = Boolean(attendance?.checkInAt && !attendance.checkOutAt)

  async function record(action: 'check-in' | 'check-out') {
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
      setMessage('Connection unavailable. The attendance action was not confirmed.')
      setError(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="employee-attendance-actions" aria-label="Attendance check-in and check-out">
      <div className="attendance-action-copy"><p className="eyebrow">TODAY&apos;S ATTENDANCE</p><h2>{attendance?.checkOutAt ? 'Your day is complete' : attendance?.checkInAt ? 'You are checked in' : 'Ready to start your day?'}</h2><p>{attendance?.checkOutAt ? 'Both attendance times are saved.' : attendance?.checkInAt ? 'Check out when your shift is complete.' : 'Your check-in time is recorded by the server.'}</p></div>
      <div className="attendance-action-buttons">
        <Button onClick={() => record('check-in')} disabled={!canCheckIn || Boolean(busy)} aria-label="Check in for today">
          {busy === 'check-in' ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ArrowDownToLine aria-hidden="true" />} {attendance?.checkInAt ? 'Checked in' : 'Check in'}
        </Button>
        <Button variant="outline" onClick={() => record('check-out')} disabled={!canCheckOut || Boolean(busy)} aria-label="Check out for today">
          {busy === 'check-out' ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ArrowUpFromLine aria-hidden="true" />} {attendance?.checkOutAt ? 'Checked out' : 'Check out'}
        </Button>
      </div>
      {message && <p className={`attendance-action-message ${error ? 'attendance-action-error' : ''}`} role={error ? 'alert' : 'status'}>{message}</p>}
    </section>
  )
}

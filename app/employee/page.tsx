import { redirect } from 'next/navigation'
import { CalendarDays, Clock3, Fingerprint, LogOut, ShieldCheck } from 'lucide-react'
import { getServerSession } from '@/lib/auth/session'
import { getActiveSpreadsheetId, listRecords, type SheetRecord } from '@/lib/sheets/repositories'
import { signOutEmployee } from '@/app/employee/actions'
import LeavePanel from '@/components/attendance/leave-panel'
import EmployeeAttendanceActions from '@/components/attendance/employee-attendance-actions'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'My attendance — Daymark' }

type AttendanceRow = SheetRecord & { employeeId: string; date: string; checkInAt: string; checkOutAt: string; status: string; totalWorkingMinutes: string }
type LeaveRow = SheetRecord & { employeeId: string; status: string }
type SettingsRow = SheetRecord & { key: string; value: string }

function dateInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function formatTime(value: string, timeZone: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date)
}

export default async function EmployeePage() {
  const user = await getServerSession()
  if (!user) redirect('/login')
  if (user.role === 'admin') redirect('/')
  let timeZone = 'Asia/Karachi'
  let todayRows: AttendanceRow[] = []
  let history: AttendanceRow[] = []
  let pendingLeaves = 0
  let dataAvailable = true
  try {
    const spreadsheetId = await getActiveSpreadsheetId()
    const [attendance, leaves, settings] = await Promise.all([
      listRecords<AttendanceRow>(spreadsheetId, 'Attendance'),
      listRecords<LeaveRow>(spreadsheetId, 'Leaves'),
      listRecords<SettingsRow>(spreadsheetId, 'Settings'),
    ])
    const configuredZone = settings.find((item) => item.key === 'timezone')?.value
    if (configuredZone) {
      try { timeZone = new Intl.DateTimeFormat(undefined, { timeZone: configuredZone }).resolvedOptions().timeZone } catch { timeZone = 'Asia/Karachi' }
    }
    const today = dateInZone(new Date(), timeZone)
    history = attendance.filter((row) => row.employeeId === user.employeeId).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20)
    todayRows = history.filter((row) => row.date === today)
    pendingLeaves = leaves.filter((row) => row.employeeId === user.employeeId && row.status.toLowerCase() === 'pending').length
  } catch {
    dataAvailable = false
  }
  const todayRecord = todayRows[0]
  const todayLabel = new Intl.DateTimeFormat('en', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())

  return (
    <div className="employee-portal">
      <header className="employee-topbar">
        <a className="login-brand employee-brand" href="/employee"><span className="login-mark"><i /><i /><i /><i /></span><span>daymark<span>.</span></span></a>
        <div className="employee-account"><span className="employee-account-avatar">{user.fullName.slice(0, 1).toUpperCase()}</span><span className="employee-account-copy"><strong>{user.fullName}</strong><small>{user.employeeId}</small></span><form action={signOutEmployee}><button type="submit" aria-label="Sign out"><LogOut aria-hidden="true" /></button></form></div>
      </header>
      <main className="employee-content">
        <div className="employee-welcome"><div><p className="eyebrow">{todayLabel.toUpperCase()}</p><h1>Good to see you, {user.fullName.split(' ')[0]}<span className="heading-period">.</span></h1><p className="page-subtitle">Your attendance and time-off overview.</p></div><span className="timezone-chip"><Clock3 aria-hidden="true" /> {timeZone}</span></div>
        {!dataAvailable && <div className="employee-data-warning" role="status">Attendance data could not be loaded. Your account is still signed in; try refreshing in a moment.</div>}
        <EmployeeAttendanceActions attendance={todayRecord ? { checkInAt: todayRecord.checkInAt, checkOutAt: todayRecord.checkOutAt } : undefined} />
        <section className="employee-summary" aria-label="Today&apos;s attendance summary">
          <article className="employee-summary-card"><span>Today&apos;s status</span><strong>{todayRecord?.status || 'No record'}</strong><small>{todayRecord ? 'Attendance recorded' : 'No check-in recorded for today'}</small></article>
          <article className="employee-summary-card"><span>Check-in</span><strong>{todayRecord ? formatTime(todayRecord.checkInAt, timeZone) : '—'}</strong><small>Recorded in organization time</small></article>
          <article className="employee-summary-card"><span>Check-out</span><strong>{todayRecord ? formatTime(todayRecord.checkOutAt, timeZone) : '—'}</strong><small>{todayRecord?.checkOutAt ? `${Math.round(Number(todayRecord.totalWorkingMinutes) / 60)} hours worked` : 'Not checked out'}</small></article>
          <article className="employee-summary-card"><span>Pending leave</span><strong>{dataAvailable ? pendingLeaves : '—'}</strong><small>Requests awaiting review</small></article>
        </section>
        <section className="employee-history-panel" aria-labelledby="employee-history-title">
          <div className="employee-history-heading"><div><h2 id="employee-history-title">Recent attendance</h2><p>Your latest attendance records</p></div><CalendarDays aria-hidden="true" /></div>
          {!dataAvailable ? <p className="employee-history-empty">Records are temporarily unavailable.</p> : history.length === 0 ? <div className="employee-history-empty"><Fingerprint aria-hidden="true" /><strong>No attendance history yet</strong><span>Your records will appear here after attendance is recorded.</span></div> : <div className="employee-history-table-wrap"><table className="employee-history-table"><caption className="sr-only">Your recent attendance history</caption><thead><tr><th scope="col">Date</th><th scope="col">Check-in</th><th scope="col">Check-out</th><th scope="col">Status</th><th scope="col">Hours</th></tr></thead><tbody>{history.map((row) => <tr key={row.id}><td>{new Intl.DateTimeFormat('en', { timeZone, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${row.date}T12:00:00`))}</td><td>{formatTime(row.checkInAt, timeZone)}</td><td>{formatTime(row.checkOutAt, timeZone)}</td><td>{row.status || '—'}</td><td>{row.totalWorkingMinutes ? `${(Number(row.totalWorkingMinutes) / 60).toFixed(1)} h` : '—'}</td></tr>)}</tbody></table></div>}
        </section>
        <div className="employee-leave-section"><LeavePanel role="employee" /></div>
        <footer className="employee-portal-footer"><ShieldCheck aria-hidden="true" /> Your account only displays your own records.</footer>
      </main>
    </div>
  )
}

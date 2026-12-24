import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { Bell, CalendarCheck, CalendarDays, Fingerprint, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react'
import { getServerSession } from '@/lib/auth/session'
import { checkEmployeeNetwork } from '@/lib/ip'
import { DEFAULT_SETTINGS } from '@/lib/settings'
import { getOperationalStore } from '@/lib/storage/repositories'
import {
  buildDailyRows, buildDayContext, loadWorkforce, resolveDayStatus, summarizeRows, type Workforce,
} from '@/lib/workforce'
import {
  clockToMinutes, dateKeyInZone, dateTimeInZone, dayOfWeek, formatDateLabel, formatMinutesLabel, localTimeInZone,
} from '@/lib/attendance'
import { signOutEmployee } from '@/app/employee/actions'
import EmployeeAttendanceActions from '@/components/attendance/employee-attendance-actions'
import LeavePanel from '@/components/attendance/leave-panel'
import EmployeeClock from '@/components/employee/employee-clock'
import EmployeeExport from '@/components/employee/employee-export'
import EmployeeReminders from '@/components/employee/employee-reminders'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'My attendance — Daymark' }

const STATUS_CLASS: Record<string, string> = {
  Present: 'status-present', Late: 'status-late', 'Half Day': 'status-half', Absent: 'status-absent', 'On Leave': 'status-leave', Holiday: 'status-holiday', Weekend: 'status-weekend',
}

function PortalHeader({ fullName, employeeId }: { fullName: string; employeeId: string }) {
  return (
    <header className="employee-topbar">
      <a className="login-brand employee-brand" href="/employee"><span className="login-mark"><i /><i /><i /><i /></span><span>daymark<span>.</span></span></a>
      <div className="employee-account">
        <span className="employee-account-avatar">{fullName.slice(0, 1).toUpperCase()}</span>
        <span className="employee-account-copy"><strong>{fullName}</strong><small>{employeeId}</small></span>
        <form action={signOutEmployee}><button type="submit" aria-label="Sign out"><LogOut aria-hidden="true" /></button></form>
      </div>
    </header>
  )
}

function BlockedPortal({ fullName, employeeId, ip, message }: { fullName: string; employeeId: string; ip: string; message: string }) {
  return (
    <div className="employee-portal">
      <PortalHeader fullName={fullName} employeeId={employeeId} />
      <main className="employee-content">
        <section className="blocked-card" role="alert">
          <div className="blocked-icon"><ShieldAlert aria-hidden="true" /></div>
          <p className="eyebrow">NETWORK RESTRICTED</p>
          <h1>Attendance is not available from this network</h1>
          <p>{message}</p>
          <p className="blocked-detail">Detected public address: <code>{ip}</code>. VPNs, mobile hotspots, and changing ISP addresses can change this address. Ask an administrator if you believe this is a mistake.</p>
          <a className="button-link is-secondary" href="/employee">Try again</a>
        </section>
        <footer className="employee-portal-footer"><ShieldCheck aria-hidden="true" /> Your account data is not shown while access is restricted.</footer>
      </main>
    </div>
  )
}

export default async function EmployeePage() {
  const user = await getServerSession()
  if (!user) redirect('/login')
  if (user.role === 'admin') redirect('/')
  const network = await checkEmployeeNetwork(await headers())
  if (!network.allowed) return <BlockedPortal fullName={user.fullName} employeeId={user.employeeId} ip={network.ip} message={network.message} />

  let dataAvailable = true
  let workforce: Workforce | null = null
  try {
    const store = await getOperationalStore()
    workforce = await loadWorkforce(store)
  } catch {
    dataAvailable = false
  }

  const settings = workforce?.settings ?? DEFAULT_SETTINGS
  const timeZone = settings.timezone
  const now = new Date()
  const today = dateKeyInZone(now, timeZone)
  const monthStart = `${today.slice(0, 8)}01`
  const employee = workforce?.employees.find((record) => record.employeeId === user.employeeId) ?? null
  const departmentName = workforce?.departments.find((department) => department.id === employee?.departmentId)?.name ?? ''
  const context = workforce ? buildDayContext(workforce) : null
  const resolvedToday = context ? resolveDayStatus(context, user.employeeId, today) : null
  const todayRecord = resolvedToday?.record
  const todayStatus = resolvedToday?.status ?? 'No record'
  const holidayToday = workforce?.holidays.find((holiday) => holiday.date === today)
  const isWorkingDay = settings.workingDays.includes(dayOfWeek(today))
  const isHoliday = todayStatus === 'Holiday'
  const onLeave = todayStatus === 'On Leave'
  const monthRows = workforce && context
    ? buildDailyRows(workforce, context, monthStart, today, { employeeIds: new Set([user.employeeId]), includeDerived: true }).sort((a, b) => b.date.localeCompare(a.date))
    : []
  const summary = summarizeRows(monthRows, settings, monthStart, today, context?.holidayDates ?? new Set<string>())
  const visibleRows = monthRows.filter((row) => row.status !== 'Weekend' || row.recordId).slice(0, 31)
  const myLeaves = workforce?.leaves.filter((leave) => leave.employeeId === user.employeeId) ?? []
  const pendingLeaves = myLeaves.filter((leave) => leave.status.toLowerCase() === 'pending').length
  const recentDecisions = myLeaves
    .filter((leave) => ['approved', 'rejected'].includes(leave.status.toLowerCase()) && leave.reviewedAt && Date.now() - new Date(leave.reviewedAt).getTime() < 21 * 86_400_000)
    .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? ''))
    .slice(0, 3)
  const nowMinutes = dateTimeInZone(now, timeZone).minutes

  const notifications: string[] = []
  if (dataAvailable && settings.notificationsEnabled) {
    if (settings.attendanceReminders && isWorkingDay && !isHoliday && !onLeave) {
      const checkInStart = clockToMinutes(settings.checkInStart) ?? 0
      const checkInEnd = clockToMinutes(settings.checkInEnd) ?? 0
      const checkOutStart = clockToMinutes(settings.checkOutStart) ?? 0
      const checkOutEnd = clockToMinutes(settings.checkOutEnd) ?? 0
      if (!todayRecord?.checkInAt) {
        if (nowMinutes < checkInStart) notifications.push(`Check-in opens at ${settings.checkInStart} (${timeZone}).`)
        else if (nowMinutes <= checkInEnd) notifications.push(`Check-in is open until ${settings.checkInEnd}.`)
        else notifications.push(`Check-in closed at ${settings.checkInEnd} and no check-in was saved today.`)
      } else if (!todayRecord.checkOutAt) {
        if (nowMinutes < checkOutStart) notifications.push(`Remember to check out between ${settings.checkOutStart} and ${settings.checkOutEnd}.`)
        else if (nowMinutes <= checkOutEnd) notifications.push(`Check-out is open until ${settings.checkOutEnd}.`)
        else notifications.push(`Check-out closed at ${settings.checkOutEnd}. Ask an administrator to correct your record.`)
      }
    }
    if (settings.leaveUpdates) {
      for (const leave of recentDecisions) {
        notifications.push(`Your ${leave.type.toLowerCase()} leave request was ${leave.status.toLowerCase()}${leave.status.toLowerCase() === 'rejected' && leave.rejectionReason ? `: ${leave.rejectionReason}` : ''}.`)
      }
    }
    if (pendingLeaves > 0) notifications.push(`${pendingLeaves} leave request${pendingLeaves === 1 ? '' : 's'} awaiting review.`)
  }

  const schedule = {
    timezone: timeZone,
    checkInStart: settings.checkInStart,
    checkInEnd: settings.checkInEnd,
    checkOutStart: settings.checkOutStart,
    checkOutEnd: settings.checkOutEnd,
    isWorkingDay,
    isHoliday,
    holidayName: holidayToday?.name ?? '',
    onLeave,
    networkAllowed: true,
    networkMessage: '',
  }

  const todayLabel = new Intl.DateTimeFormat('en', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(now)
  const monthLabel = new Intl.DateTimeFormat('en', { timeZone, month: 'long', year: 'numeric' }).format(now)
  const firstName = user.fullName.split(' ')[0]
  const friendlyStatus = todayRecord?.status || (todayStatus === 'Absent' ? 'Not checked in yet' : todayStatus === 'Weekend' ? 'Non-working day' : todayStatus === 'Holiday' ? 'Holiday' : todayStatus)

  return (
    <div className="employee-portal">
      <PortalHeader fullName={user.fullName} employeeId={user.employeeId} />
      <main className="employee-content">
        <div className="employee-welcome">
          <div>
            <p className="eyebrow">{todayLabel.toUpperCase()}</p>
            <h1>Good to see you, {firstName}<span className="heading-period">.</span></h1>
            <p className="page-subtitle">{user.fullName} · {user.employeeId}{departmentName ? ` · ${departmentName}` : ''}{employee?.designation ? ` · ${employee.designation}` : ''}</p>
          </div>
          <EmployeeClock timeZone={timeZone} />
        </div>

        <nav className="employee-tabs" aria-label="Employee portal sections">
          <a href="#today">Today</a>
          <a href="#history">This month</a>
          <a href="#leaves">Time off</a>
          <a href="#profile">Profile & export</a>
        </nav>

        {!dataAvailable && <div className="employee-data-warning" role="status">Attendance data could not be loaded. Your account is still signed in; refresh in a moment. Actions are not confirmed until the server saves them.</div>}

        <section id="today" className="employee-section" aria-label="Today">
          {notifications.length > 0 && (
            <section className="employee-notifications" aria-label="Updates and reminders">
              <div className="employee-notifications-head"><Bell aria-hidden="true" /><strong>Updates & reminders</strong></div>
              <ul>{notifications.map((note) => <li key={note}>{note}</li>)}</ul>
              {settings.notificationsEnabled && settings.attendanceReminders && <EmployeeReminders enabled />}
            </section>
          )}

          <EmployeeAttendanceActions attendance={todayRecord ? { checkInAt: todayRecord.checkInAt, checkOutAt: todayRecord.checkOutAt } : undefined} schedule={schedule} />

          <section className="employee-summary" aria-label="Today's attendance summary">
            <article className="employee-summary-card"><span>Today&apos;s status</span><strong>{friendlyStatus}</strong><small>{todayRecord ? 'Recorded on the server' : isHoliday ? holidayToday?.name || 'Organization holiday' : onLeave ? 'Approved leave' : !isWorkingDay ? 'Not a working day' : 'No check-in recorded yet'}</small></article>
            <article className="employee-summary-card"><span>Check-in</span><strong>{todayRecord ? localTimeInZone(todayRecord.checkInAt, timeZone) : '—'}</strong><small>Organization time ({timeZone})</small></article>
            <article className="employee-summary-card"><span>Check-out</span><strong>{todayRecord ? localTimeInZone(todayRecord.checkOutAt, timeZone) : '—'}</strong><small>{todayRecord?.checkOutAt ? `${formatMinutesLabel(Number(todayRecord.totalWorkingMinutes) || 0)} worked` : 'Not checked out'}</small></article>
            <article className="employee-summary-card"><span>Pending leave</span><strong>{dataAvailable ? pendingLeaves : '—'}</strong><small>Requests awaiting review</small></article>
          </section>
        </section>

        <section id="history" className="employee-section" aria-labelledby="employee-history-title">
          <div className="employee-history-panel">
            <div className="employee-history-heading">
              <div><h2 id="employee-history-title">Monthly attendance · {monthLabel}</h2><p>Calculated from stored attendance and approved leave. Weekends and holidays are not absences.</p></div>
              <CalendarDays aria-hidden="true" />
            </div>
            <div className="stat-grid pad">
              <article className="stat-card"><span>Working days</span><strong>{summary.totalWorkingDays}</strong></article>
              <article className="stat-card"><span>Present</span><strong>{summary.presentDays}</strong></article>
              <article className="stat-card"><span>Absent</span><strong>{summary.absentDays}</strong></article>
              <article className="stat-card"><span>Late</span><strong>{summary.lateDays}</strong></article>
              <article className="stat-card"><span>Half day</span><strong>{summary.halfDays}</strong></article>
              <article className="stat-card"><span>On leave</span><strong>{summary.leaveDays}</strong></article>
              <article className="stat-card"><span>Hours worked</span><strong>{formatMinutesLabel(summary.totalWorkingMinutes)}</strong></article>
            </div>
            {!dataAvailable ? <p className="employee-history-empty">Records are temporarily unavailable.</p> : visibleRows.length === 0 ? (
              <div className="employee-history-empty"><Fingerprint aria-hidden="true" /><strong>No attendance history yet</strong><span>Your records will appear here after attendance is recorded.</span></div>
            ) : (
              <div className="employee-history-table-wrap">
                <table className="employee-history-table">
                  <caption className="sr-only">Attendance for {monthLabel}</caption>
                  <thead><tr><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Check-in</th><th scope="col">Check-out</th><th scope="col">Hours</th><th scope="col">Note</th></tr></thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <tr key={`${row.employeeId}-${row.date}`}>
                        <td>{formatDateLabel(row.date, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                        <td><span className={`status-pill ${STATUS_CLASS[row.status] ?? 'status-weekend'}`}>{row.status}</span></td>
                        <td>{localTimeInZone(row.checkInAt, timeZone, '—')}</td>
                        <td>{localTimeInZone(row.checkOutAt, timeZone, '—')}</td>
                        <td>{row.totalWorkingMinutes ? formatMinutesLabel(row.totalWorkingMinutes) : '—'}</td>
                        <td>{row.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <section id="leaves" className="employee-section">
          <LeavePanel role="employee" />
        </section>

        <section id="profile" className="employee-section" aria-labelledby="employee-profile-title">
          <div className="employee-history-panel">
            <div className="employee-history-heading">
              <div><h2 id="employee-profile-title">Profile & export</h2><p>Your account details are managed by an administrator.</p></div>
              <CalendarCheck aria-hidden="true" />
            </div>
            <div className="employee-profile-body">
              <dl className="profile-grid">
                <div><dt>Full name</dt><dd>{employee?.fullName ?? user.fullName}</dd></div>
                <div><dt>Employee ID</dt><dd>{employee?.employeeId ?? user.employeeId}</dd></div>
                <div><dt>Email</dt><dd>{employee?.email ?? user.email}</dd></div>
                <div><dt>Phone</dt><dd>{employee?.phone || '—'}</dd></div>
                <div><dt>Department</dt><dd>{departmentName || 'Unassigned'}</dd></div>
                <div><dt>Designation</dt><dd>{employee?.designation || '—'}</dd></div>
                <div><dt>Joining date</dt><dd>{employee?.joiningDate ? formatDateLabel(employee.joiningDate) : '—'}</dd></div>
                <div><dt>Account status</dt><dd><span className={`employee-status ${(employee?.status ?? 'active').toLowerCase()}`}>{employee?.status ?? 'active'}</span></dd></div>
              </dl>
              <div className="employee-export-block">
                <h3>Export my attendance history</h3>
                <EmployeeExport defaultFrom={monthStart} defaultTo={today} />
              </div>
            </div>
          </div>
        </section>

        <footer className="employee-portal-footer"><ShieldCheck aria-hidden="true" /> Your account only displays your own records. Attendance times are generated by the server.</footer>
      </main>
    </div>
  )
}

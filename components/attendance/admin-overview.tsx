'use client'

import { useState } from 'react'
import useSWR from 'swr'
import {
  Activity, ArrowRight, CalendarDays, Clock3, Fingerprint, LayoutDashboard, Plus, Users, UserRoundCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/client'
import { formatDateLabel, formatMinutesLabel, localTimeInZone } from '@/lib/attendance'

type TodayRow = { employeeId: string; fullName: string; designation: string; departmentId: string; departmentName: string; status: string; checkInAt: string; checkOutAt: string; totalWorkingMinutes: number; lateMinutes: number; shiftName?: string }
type WeeklyStat = { date: string; label: string; present: number; late: number; absent: number; onLeave: number }
type DepartmentGroup = { departmentId: string; name: string; total: number; present: number; late: number; onLeave: number; absent: number }
type OverviewData = {
  date: string
  isToday: boolean
  organizationName: string
  counts: { totalEmployees: number; inactiveEmployees: number; presentToday: number; absentToday: number; lateToday: number; onLeaveToday: number; halfDayToday: number; holidaysToday: number; totalDepartments: number; pendingLeaves: number }
  todayRows: TodayRow[]
  weeklyStats: WeeklyStat[]
  departmentAttendance: DepartmentGroup[]
  recentActivity: Array<{ id: string; employeeId: string; employeeName: string; date: string; action: string; at: string; status: string }>
  recentLeaves: Array<{ id: string; employeeId: string; employeeName: string; type: string; startDate: string; endDate: string; status: string; reason: string; createdAt: string }>
  upcomingHolidays: Array<{ id: string; name: string; date: string }>
  schedule: { timezone: string; officeStart: string; officeEnd: string; checkInStart: string; checkInEnd: string; checkOutStart: string; checkOutEnd: string; lateAfter: string; graceMinutes: number; halfDayThresholdMinutes: number; workingDays: number[]; isWorkingDay: boolean; isHoliday: boolean; holidayName: string; shiftCount?: number }
}

export type AdminSection = 'Overview' | 'Employees' | 'Departments' | 'Teams & shifts' | 'Attendance' | 'Leave requests' | 'Calendar' | 'Reports' | 'Database' | 'Audit logs' | 'Settings'

const STATUS_CLASS: Record<string, string> = {
  Present: 'status-present', Late: 'status-late', 'Half Day': 'status-half', Absent: 'status-absent', 'On Leave': 'status-leave', Holiday: 'status-holiday', Weekend: 'status-weekend',
}

function statusClass(status: string) {
  return STATUS_CLASS[status] ?? 'status-weekend'
}

function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

function MetricCard({ title, value, foot, icon: Icon, tone }: { title: string; value: string | number; foot: string; icon: typeof Users; tone: string }) {
  return (
    <article className="metric-card">
      <div className="metric-top"><span>{title}</span><span className={`metric-icon metric-${tone}`}><Icon aria-hidden="true" /></span></div>
      <div className="metric-value">{value}</div>
      <div className="metric-foot">{foot}</div>
    </article>
  )
}

export default function AdminOverview({ onNavigate }: { onNavigate: (section: AdminSection) => void }) {
  const [date, setDate] = useState('')
  const key = date ? `/api/admin/overview?date=${date}` : '/api/admin/overview'
  const { data, error, isLoading, mutate } = useSWR<OverviewData>(key, (url: string) => apiFetch<OverviewData>(url), { revalidateOnFocus: true })

  if (isLoading && !data) {
    return (
      <section className="overview-panel" aria-busy="true">
        <div className="page-heading"><div><p className="eyebrow">TODAY</p><h1>Loading overview<span className="heading-period">.</span></h1><p className="page-subtitle">Reading live attendance data from your workspace.</p></div></div>
        <p className="employee-state" role="status">Loading dashboard data…</p>
      </section>
    )
  }
  if (error && !data) {
    return (
      <section className="overview-panel">
        <div className="page-heading"><div><p className="eyebrow">OVERVIEW</p><h1>Dashboard<span className="heading-period">.</span></h1></div></div>
        <p className="notice notice-error" role="alert">{error.message}</p>
      </section>
    )
  }
  if (!data) return null

  const { counts, schedule, weeklyStats } = data
  const maxPresent = Math.max(1, ...weeklyStats.map((day) => day.present))
  const presentRate = counts.totalEmployees ? Math.round((counts.presentToday / counts.totalEmployees) * 100) : 0
  const headingDate = data.isToday ? new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date()) : formatDateLabel(data.date, { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <section className="overview-panel" aria-labelledby="overview-title">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{headingDate.toUpperCase()}</p>
          <h1 id="overview-title">{greeting()}<span className="heading-period">.</span></h1>
          <p className="page-subtitle">Here is the attendance picture for {data.isToday ? 'today' : formatDateLabel(data.date)}.</p>
        </div>
        <div className="heading-actions">
          <label className="date-filter"><span className="sr-only">Overview date</span><input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setDate(event.target.value)} /></label>
          {date && <Button variant="ghost" size="sm" onClick={() => { setDate(''); void mutate() }}>Today</Button>}
          <Button variant="outline" onClick={() => onNavigate('Employees')}><Plus data-icon="inline-start" /> Add employee</Button>
        </div>
      </div>

      {schedule.isHoliday && (
        <p className="notice notice-info"><CalendarDays aria-hidden="true" /> {data.isToday ? 'Today' : formatDateLabel(data.date)} is an organization holiday{schedule.holidayName ? `: ${schedule.holidayName}` : ''}. Staff are not expected to check in.</p>
      )}
      {!schedule.isWorkingDay && !schedule.isHoliday && (
        <p className="notice notice-info"><CalendarDays aria-hidden="true" /> This date is a non-working day in the configured calendar.</p>
      )}

      <div className="metric-grid is-six" aria-label="Attendance summary">
        <MetricCard title="Team members" value={counts.totalEmployees} foot={counts.inactiveEmployees ? `${counts.inactiveEmployees} inactive` : 'Active employee accounts'} icon={Users} tone="blue" />
        <MetricCard title="Present" value={counts.presentToday} foot={`${presentRate}% of active team`} icon={UserRoundCheck} tone="sage" />
        <MetricCard title="Absent" value={counts.absentToday} foot="No check-in or approved leave" icon={Activity} tone="plain" />
        <MetricCard title="Late arrivals" value={counts.lateToday} foot={`After ${schedule.lateAfter} + ${schedule.graceMinutes}m grace`} icon={Clock3} tone="plain" />
        <MetricCard title="On leave" value={counts.onLeaveToday} foot="Approved requests today" icon={CalendarDays} tone="blue" />
        <MetricCard title="Departments" value={counts.totalDepartments} foot={counts.halfDayToday ? `${counts.halfDayToday} half day` : 'Active departments'} icon={LayoutDashboard} tone="plain" />
      </div>

      <div className="dashboard-grid">
        <section className="surface attendance-surface">
          <div className="surface-header">
            <div><h2>Today&apos;s attendance</h2><p>{formatDateLabel(data.date)} · {data.todayRows.length} active team member{data.todayRows.length === 1 ? '' : 's'}</p></div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('Attendance')}>View all <ArrowRight data-icon="inline-end" /></Button>
          </div>
          {data.todayRows.length === 0 ? (
            <div className="employee-state"><Fingerprint aria-hidden="true" /><strong>No active employees yet</strong><span>Add employees to start tracking daily attendance.</span><Button variant="outline" size="sm" onClick={() => onNavigate('Employees')}>Add employees</Button></div>
          ) : (
            <div className="employee-table-wrap flat">
              <table className="employee-table">
                <caption className="sr-only">Attendance status for {formatDateLabel(data.date)}</caption>
                <thead><tr><th scope="col">Employee</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Check-in</th><th scope="col">Check-out</th><th scope="col">Hours</th></tr></thead>
                <tbody>
                  {data.todayRows.map((row) => (
                    <tr key={row.employeeId}>
                      <td><span className="employee-name">{row.fullName}</span><span className="employee-email">{row.employeeId}{row.designation ? ` · ${row.designation}` : ''}</span>{row.shiftName && row.shiftName !== 'Organization default' ? <span className="row-note">{row.shiftName}</span> : null}</td>
                      <td>{row.departmentName}</td>
                      <td><span className={`status-pill ${statusClass(row.status)}`}>{row.status}</span></td>
                      <td>{localTimeInZone(row.checkInAt, schedule.timezone, '—')}</td>
                      <td>{localTimeInZone(row.checkOutAt, schedule.timezone, '—')}</td>
                      <td>{row.totalWorkingMinutes ? formatMinutesLabel(row.totalWorkingMinutes) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="surface schedule-surface">
          <div className="surface-header"><div><h2>Schedule & holidays</h2><p>Office hours and attendance window</p></div><Button variant="ghost" size="sm" onClick={() => onNavigate('Settings')}>Configure</Button></div>
          <div className="schedule-detail">
            <dl>
              <div><dt>Office hours</dt><dd>{schedule.officeStart} – {schedule.officeEnd}</dd></div>
              <div><dt>Check-in window</dt><dd>{schedule.checkInStart} – {schedule.checkInEnd}</dd></div>
              <div><dt>Check-out window</dt><dd>{schedule.checkOutStart} – {schedule.checkOutEnd}</dd></div>
              <div><dt>Late after</dt><dd>{schedule.lateAfter} + {schedule.graceMinutes}m grace</dd></div>
              <div><dt>Half-day below</dt><dd>{schedule.halfDayThresholdMinutes ? formatMinutesLabel(schedule.halfDayThresholdMinutes) : 'Disabled'}</dd></div>
              <div><dt>Timezone</dt><dd>{schedule.timezone}</dd></div>
              <div><dt>Team shifts</dt><dd>{schedule.shiftCount ? `${schedule.shiftCount} configured` : 'Office default only'}</dd></div>
              <div><dt>Attendance day</dt><dd>Shift start date</dd></div>
            </dl>
            <button className="text-button" onClick={() => onNavigate('Teams & shifts')}>Manage teams &amp; shifts <ArrowRight aria-hidden="true" /></button>
            <div className="upcoming-holidays">
              <span className="eyebrow">UPCOMING HOLIDAYS</span>
              {data.upcomingHolidays.length === 0 ? <p>No upcoming holidays scheduled.</p> : (
                <ul>{data.upcomingHolidays.map((holiday) => <li key={holiday.id}><strong>{holiday.name}</strong><span>{formatDateLabel(holiday.date)}</span></li>)}</ul>
              )}
              <button className="text-button" onClick={() => onNavigate('Calendar')}>Manage calendar <ArrowRight aria-hidden="true" /></button>
            </div>
          </div>
        </section>
      </div>

      <div className="dashboard-grid">
        <section className="surface">
          <div className="surface-header"><div><h2>Last 7 days</h2><p>Present vs late arrivals across active employees</p></div><span className="chart-legend"><i className="legend-present" /> Present <i className="legend-late" /> Late</span></div>
          <div className="week-chart" role="img" aria-label="Daily attendance for the last seven days">
            {weeklyStats.map((day) => (
              <div className="week-column" key={day.date} title={`${day.label}: ${day.present} present, ${day.late} late, ${day.absent} absent, ${day.onLeave} on leave`}>
                <span className="week-value">{day.present}</span>
                <div className="week-track">
                  <div className="week-bar" style={{ height: `${Math.max(day.present ? 8 : 2, Math.round((day.present / maxPresent) * 100))}%` }}>
                    {day.late > 0 && <div className="week-bar-late" style={{ height: `${Math.min(100, Math.round((day.late / Math.max(1, day.present)) * 100))}%` }} />}
                  </div>
                </div>
                <span className="week-label">{day.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="surface">
          <div className="surface-header"><div><h2>Department attendance</h2><p>Present today by department</p></div></div>
          <div className="department-bars">
            {data.departmentAttendance.length === 0 ? <p className="employee-state">No departments configured yet.</p> : data.departmentAttendance.map((group) => (
              <div className="department-bar-row" key={group.departmentId || 'unassigned'}>
                <div className="department-bar-copy"><strong>{group.name}</strong><span>{group.present} of {group.total} present{group.onLeave ? ` · ${group.onLeave} on leave` : ''}</span></div>
                <div className="department-bar-track"><div className="department-bar-fill" style={{ width: `${group.total ? Math.round((group.present / group.total) * 100) : 0}%` }} /></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="bottom-grid">
        <section className="surface recent-surface">
          <div className="surface-header"><div><h2>Recent activity</h2><p>The latest check-ins and check-outs</p></div><Activity className="command-icon" aria-hidden="true" /></div>
          {data.recentActivity.length === 0 ? <div className="recent-empty"><div className="recent-empty-mark"><Activity aria-hidden="true" /></div><span>Attendance activity will appear here.</span></div> : (
            <ul className="activity-list">
              {data.recentActivity.map((item) => (
                <li key={item.id}>
                  <span className="activity-dot" aria-hidden="true" />
                  <div><strong>{item.employeeName}</strong><small>{item.action} · {formatDateLabel(item.date)} at {localTimeInZone(item.at, schedule.timezone, '—')}</small></div>
                  <span className={`status-pill ${statusClass(item.status)}`}>{item.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="surface quick-surface">
          <div className="surface-header"><div><h2>Recent leave requests</h2><p>Latest time-off updates</p></div><Button variant="ghost" size="sm" onClick={() => onNavigate('Leave requests')}>Review</Button></div>
          {data.recentLeaves.length === 0 ? <div className="recent-empty"><div className="recent-empty-mark"><CalendarDays aria-hidden="true" /></div><span>No leave requests yet.</span></div> : (
            <ul className="leave-mini-list">
              {data.recentLeaves.map((leave) => (
                <li key={leave.id}>
                  <div><strong>{leave.employeeName}</strong><small>{leave.type} · {formatDateLabel(leave.startDate)} – {formatDateLabel(leave.endDate)}</small></div>
                  <span className={`status-pill leave-${leave.status.toLowerCase()}`}>{leave.status}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="quick-actions">
            <button className="quick-action" onClick={() => onNavigate('Leave requests')}><span className="quick-icon"><CalendarDays aria-hidden="true" /></span><span className="quick-copy"><strong>Leave requests</strong><small>{counts.pendingLeaves} pending review</small></span><ArrowRight className="quick-arrow" aria-hidden="true" /></button>
            <button className="quick-action" onClick={() => onNavigate('Teams & shifts')}><span className="quick-icon"><Clock3 aria-hidden="true" /></span><span className="quick-copy"><strong>Teams &amp; shifts</strong><small>Set team timings, 12-hour and night shifts</small></span><ArrowRight className="quick-arrow" aria-hidden="true" /></button>
            <button className="quick-action" onClick={() => onNavigate('Reports')}><span className="quick-icon"><Activity aria-hidden="true" /></span><span className="quick-copy"><strong>Create a report</strong><small>Attendance insights and exports</small></span><ArrowRight className="quick-arrow" aria-hidden="true" /></button>
          </div>
        </section>
      </div>
    </section>
  )
}

'use client'

import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { CircleAlert, Download, FileBarChart2, FileJson, FileSpreadsheet, FileText, Filter } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/client'
import { formatDateLabel, formatMinutesLabel, localTimeInZone } from '@/lib/attendance'

type Summary = { totalWorkingDays: number; presentDays: number; absentDays: number; lateDays: number; halfDays: number; leaveDays: number; holidayDays: number; totalWorkingMinutes: number; totalLateMinutes: number; totalOvertimeMinutes: number }
type Row = {
  id: string; date: string; employeeId: string; employeeName: string; departmentId: string; departmentName: string
  checkInAt: string; checkOutAt: string; status: string; totalWorkingMinutes: number; lateMinutes: number; note: string
  overtimeMinutes?: number; shiftName?: string
}
type Report = {
  type: string; typeLabel: string; from: string; to: string; timezone: string; organizationName: string; generatedAt: string
  summary: Summary; rows: Row[]; totalRows: number
  employees: Array<{ employeeId: string; fullName: string; departmentId: string }>
  departments: Array<{ id: string; name: string }>
}
type ReportResponse = { report: Report; types: Array<{ value: string; label: string }> }
type Filters = { type: string; from: string; to: string; employeeId: string; departmentId: string; status: string; q: string }

const REPORT_TYPES = [
  { value: 'daily', label: 'Daily attendance' },
  { value: 'weekly', label: 'Weekly attendance' },
  { value: 'monthly', label: 'Monthly attendance' },
  { value: 'employee', label: 'Employee attendance' },
  { value: 'department', label: 'Department attendance' },
  { value: 'late', label: 'Late arrivals' },
  { value: 'absence', label: 'Absences' },
  { value: 'leave', label: 'Leaves' },
  { value: 'working-hours', label: 'Working hours' },
]
const STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Holiday', 'Weekend']
const STATUS_CLASS: Record<string, string> = {
  Present: 'status-present', Late: 'status-late', 'Half Day': 'status-half', Absent: 'status-absent', 'On Leave': 'status-leave', Holiday: 'status-holiday', Weekend: 'status-weekend',
}
const DISPLAY_LIMIT = 200

function buildQuery(filters: Filters, extra: Record<string, string> = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries({ ...filters, ...extra })) {
    if (value) query.set(key, value)
  }
  return query.toString()
}

export default function ReportsPanel() {
  const initial: Filters = { type: 'monthly', from: '', to: '', employeeId: '', departmentId: '', status: '', q: '' }
  const [draft, setDraft] = useState<Filters>(initial)
  const [applied, setApplied] = useState<Filters>(initial)
  const query = buildQuery(applied)
  const { data, error, isLoading } = useSWR<ReportResponse>(`/api/reports?${query}`, (url: string) => apiFetch<ReportResponse>(url), { revalidateOnFocus: true })
  const report = data?.report

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setApplied({ ...draft, q: draft.q.trim() })
  }

  function changeType(type: string) {
    const next = { ...draft, type, from: '', to: '', status: '' }
    setDraft(next)
    setApplied({ ...next, q: next.q.trim() })
  }

  function exportUrl(format: 'csv' | 'xlsx' | 'pdf') {
    return `/api/reports/export?${buildQuery(applied, { format })}`
  }

  const rows = report?.rows.slice(0, DISPLAY_LIMIT) ?? []

  return (
    <section className="reports-panel" aria-labelledby="reports-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / REPORTS</p><h1 id="reports-title">Reports & analytics<span className="heading-period">.</span></h1><p className="page-subtitle">Every report is calculated from stored attendance records and approved leaves.</p></div>
        <div className="button-row">
          <a className="button-link is-secondary" href={exportUrl('csv')}><FileJson aria-hidden="true" /> CSV</a>
          <a className="button-link is-secondary" href={exportUrl('xlsx')}><FileSpreadsheet aria-hidden="true" /> Excel</a>
          <a className="button-link is-secondary" href={exportUrl('pdf')}><FileText aria-hidden="true" /> PDF</a>
        </div>
      </div>

      <form className="toolbar" onSubmit={applyFilters}>
        <div className="toolbar-field"><label htmlFor="report-type">Report</label><select id="report-type" value={draft.type} onChange={(event) => changeType(event.target.value)}>{(data?.types ?? REPORT_TYPES).map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></div>
        <div className="toolbar-field"><label htmlFor="report-from">From</label><input id="report-from" type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></div>
        <div className="toolbar-field"><label htmlFor="report-to">To</label><input id="report-to" type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></div>
        <div className="toolbar-field"><label htmlFor="report-employee">Employee</label><select id="report-employee" value={draft.employeeId} onChange={(event) => setDraft({ ...draft, employeeId: event.target.value })}><option value="">All employees</option>{(report?.employees ?? []).map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.fullName} ({employee.employeeId})</option>)}</select></div>
        <div className="toolbar-field"><label htmlFor="report-department">Department</label><select id="report-department" value={draft.departmentId} onChange={(event) => setDraft({ ...draft, departmentId: event.target.value })}><option value="">All departments</option>{(report?.departments ?? []).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}<option value="unassigned">Unassigned</option></select></div>
        <div className="toolbar-field"><label htmlFor="report-status">Status</label><select id="report-status" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="">Default for report</option>{STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
        <div className="toolbar-field is-grow"><label htmlFor="report-search">Search</label><input id="report-search" type="search" value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} placeholder="Name, employee ID…" /></div>
        <div className="button-row toolbar-actions"><Button type="submit" variant="outline" size="sm"><Filter data-icon="inline-start" /> Run report</Button></div>
      </form>

      {error && !data && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{error.message}</p>}

      {isLoading && !report && <p className="employee-state" role="status">Building report…</p>}

      {report && (
        <>
          <div className="report-meta">
            <div><span className="eyebrow">{report.typeLabel.toUpperCase()}</span><strong>{formatDateLabel(report.from, { month: 'long', day: 'numeric', year: 'numeric' })} – {formatDateLabel(report.to, { month: 'long', day: 'numeric', year: 'numeric' })}</strong></div>
            <span className="timezone-chip">{report.timezone}</span>
          </div>
          <div className="stat-grid" aria-label="Report summary">
            <article className="stat-card"><span>Working days</span><strong>{report.summary.totalWorkingDays}</strong></article>
            <article className="stat-card"><span>Present days</span><strong>{report.summary.presentDays}</strong></article>
            <article className="stat-card"><span>Absent days</span><strong>{report.summary.absentDays}</strong></article>
            <article className="stat-card"><span>Late days</span><strong>{report.summary.lateDays}</strong></article>
            <article className="stat-card"><span>Half days</span><strong>{report.summary.halfDays}</strong></article>
            <article className="stat-card"><span>Leave days</span><strong>{report.summary.leaveDays}</strong></article>
            <article className="stat-card"><span>Hours worked</span><strong>{formatMinutesLabel(report.summary.totalWorkingMinutes)}</strong></article>
            <article className="stat-card"><span>Overtime</span><strong>{formatMinutesLabel(report.summary.totalOvertimeMinutes ?? 0)}</strong></article>
          </div>

          <div className="employee-table-wrap" aria-busy={isLoading}>
            {rows.length === 0 ? (
              <div className="employee-state"><FileBarChart2 aria-hidden="true" /><strong>No rows for this report</strong><span>Try a wider date range or clear a filter.</span></div>
            ) : (
              <table className="employee-table">
                <caption className="sr-only">{report.typeLabel} report rows</caption>
                <thead><tr><th scope="col">Date</th><th scope="col">Employee</th><th scope="col">Department</th><th scope="col">Shift</th><th scope="col">Status</th><th scope="col">Check-in</th><th scope="col">Check-out</th><th scope="col">Hours</th><th scope="col">Late</th><th scope="col">Overtime</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${row.employeeId}-${row.date}-${row.id}`}>
                      <td className="nowrap">{formatDateLabel(row.date, { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                      <td><span className="employee-name">{row.employeeName}</span><span className="employee-email">{row.employeeId}</span></td>
                      <td>{row.departmentName}</td>
                      <td>{row.shiftName || '—'}</td>
                      <td><span className={`status-pill ${STATUS_CLASS[row.status] ?? 'status-weekend'}`}>{row.status}</span></td>
                      <td>{localTimeInZone(row.checkInAt, report.timezone, '—')}</td>
                      <td>{localTimeInZone(row.checkOutAt, report.timezone, '—')}</td>
                      <td>{row.totalWorkingMinutes ? formatMinutesLabel(row.totalWorkingMinutes) : '—'}</td>
                      <td>{row.lateMinutes ? `${row.lateMinutes} min` : '—'}</td>
                      <td>{row.overtimeMinutes ? formatMinutesLabel(row.overtimeMinutes) : '—'}</td>
                      <td>{row.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {(report.totalRows > rows.length || isLoading) && <p className="helper-copy"><Download aria-hidden="true" /> Showing {rows.length} of {report.totalRows} rows. Exports always include all rows that match the active filters.</p>}
        </>
      )}
    </section>
  )
}

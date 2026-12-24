'use client'

import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { CalendarClock, CircleAlert, Filter, History, Plus, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'
import { formatDateLabel, formatMinutesLabel, localTimeInZone, localTimeMinutesInZone, minutesToClock } from '@/lib/attendance'

type Row = {
  id: string; date: string; employeeId: string; employeeName: string; departmentId: string; departmentName: string
  checkInAt: string; checkOutAt: string; status: string; totalWorkingMinutes: number; lateMinutes: number
  overtimeMinutes?: number; shiftName?: string
  recordId: string; source: 'record' | 'derived'; note: string
}
type MetaEmployee = { employeeId: string; fullName: string; departmentId: string; designation: string; status: string }
type AttendanceResponse = {
  rows: Row[]
  totalRows: number
  from: string
  to: string
  summary: { totalRecords: number; present: number; late: number; halfDay: number; absent: number; onLeave: number; holiday: number; totalWorkingMinutes: number; totalOvertimeMinutes?: number }
  corrections: Array<{ id: string; action: string; timestamp: string; summary: string; userId: string }>
  meta: { timezone: string; lateAfter: string; graceMinutes: number; halfDayThresholdMinutes: number; employees: MetaEmployee[]; departments: Array<{ id: string; name: string; status: string }>; statuses: string[] }
}
type FilterDraft = { from: string; to: string; employeeId: string; departmentId: string; status: string; q: string }
type AddDraft = { employeeId: string; date: string; status: string; checkInTime: string; checkOutTime: string; reason: string }
type CorrectionDraft = { row: Row; status: string; checkInTime: string; checkOutTime: string; reason: string }

const STATUS_CLASS: Record<string, string> = {
  Present: 'status-present', Late: 'status-late', 'Half Day': 'status-half', Absent: 'status-absent', 'On Leave': 'status-leave', Holiday: 'status-holiday', Weekend: 'status-weekend',
}
const MANUAL_STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave']

function statusClass(status: string) {
  return STATUS_CLASS[status] ?? 'status-weekend'
}

function todayInZone(timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

export default function AdminAttendance() {
  const [draft, setDraft] = useState<FilterDraft>({ from: '', to: '', employeeId: '', departmentId: '', status: '', q: '' })
  const [applied, setApplied] = useState<FilterDraft>({ from: '', to: '', employeeId: '', departmentId: '', status: '', q: '' })
  const query = new URLSearchParams({ includeAudit: '1' })
  for (const [key, value] of Object.entries(applied)) {
    if (value) query.set(key, value)
  }
  const key = `/api/admin/attendance?${query.toString()}`
  const { data, error, isLoading, mutate } = useSWR<AttendanceResponse>(key, (url: string) => apiFetch<AttendanceResponse>(url), { revalidateOnFocus: true })

  const [showAdd, setShowAdd] = useState(false)
  const [addDraft, setAddDraft] = useState<AddDraft>({ employeeId: '', date: '', status: 'Present', checkInTime: '', checkOutTime: '', reason: '' })
  const [correcting, setCorrecting] = useState<CorrectionDraft | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  const tz = data?.meta.timezone ?? 'Asia/Karachi'

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setApplied({ ...draft, q: draft.q.trim() })
  }

  function resetFilters() {
    const empty: FilterDraft = { from: '', to: '', employeeId: '', departmentId: '', status: '', q: '' }
    setDraft(empty)
    setApplied(empty)
  }

  function openAddRow(row?: Row) {
    setCorrecting(null)
    setFailure('')
    setMessage('')
    setAddDraft({ employeeId: row?.employeeId ?? '', date: row?.date ?? todayInZone(tz), status: 'Present', checkInTime: '', checkOutTime: '', reason: '' })
    setShowAdd(true)
  }

  function startCorrection(row: Row) {
    setShowAdd(false)
    setFailure('')
    setMessage('')
    const inMinutes = localTimeMinutesInZone(row.checkInAt, tz)
    const outMinutes = localTimeMinutesInZone(row.checkOutAt, tz)
    setCorrecting({
      row,
      status: row.status,
      checkInTime: inMinutes === null ? '' : minutesToClock(inMinutes),
      checkOutTime: outMinutes === null ? '' : minutesToClock(outMinutes),
      reason: '',
    })
  }

  async function submitAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>('/api/admin/attendance', { method: 'POST', body: JSON.stringify(addDraft) })
      await mutate()
      setShowAdd(false)
      setMessage(result.auditRecorded === false ? 'Attendance record added; correction audit logging needs review.' : 'Manual attendance record added.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'The attendance record could not be added.'))
    } finally {
      setPending(false)
    }
  }

  async function submitCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !correcting) return
    setPending(true)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/admin/attendance/${encodeURIComponent(correcting.row.recordId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: correcting.status, checkInTime: correcting.checkInTime, checkOutTime: correcting.checkOutTime, reason: correcting.reason }),
      })
      await mutate()
      setMessage(result.auditRecorded === false ? 'Correction saved; audit logging needs review.' : 'Attendance corrected. The original values were written to the audit log.')
      setCorrecting(null)
    } catch (cause) {
      setFailure(errorMessage(cause, 'The attendance record could not be corrected.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="admin-attendance" aria-labelledby="attendance-admin-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / ATTENDANCE</p><h1 id="attendance-admin-title">Attendance records<span className="heading-period">.</span></h1><p className="page-subtitle">Review daily attendance, add missing records, and correct mistakes with a full audit trail.</p></div>
        <div className="heading-actions">
          <Button variant="outline" onClick={() => openAddRow()}><Plus data-icon="inline-start" /> Add record</Button>
        </div>
      </div>

      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      <form className="toolbar" onSubmit={applyFilters}>
        <div className="toolbar-field"><label htmlFor="att-from">From</label><input id="att-from" type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></div>
        <div className="toolbar-field"><label htmlFor="att-to">To</label><input id="att-to" type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></div>
        <div className="toolbar-field"><label htmlFor="att-employee">Employee</label><select id="att-employee" value={draft.employeeId} onChange={(event) => setDraft({ ...draft, employeeId: event.target.value })}><option value="">All employees</option>{(data?.meta.employees ?? []).map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.fullName} ({employee.employeeId})</option>)}</select></div>
        <div className="toolbar-field"><label htmlFor="att-department">Department</label><select id="att-department" value={draft.departmentId} onChange={(event) => setDraft({ ...draft, departmentId: event.target.value })}><option value="">All departments</option>{(data?.meta.departments ?? []).map((department) => <option key={department.id} value={department.id}>{department.name}{department.status !== 'active' ? ' (inactive)' : ''}</option>)}<option value="unassigned">Unassigned</option></select></div>
        <div className="toolbar-field"><label htmlFor="att-status">Status</label><select id="att-status" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="">All statuses</option>{(data?.meta.statuses ?? []).map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
        <div className="toolbar-field is-grow"><label htmlFor="att-search">Search</label><input id="att-search" type="search" value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} placeholder="Name, employee ID, department…" /></div>
        <div className="button-row toolbar-actions">
          <Button type="submit" variant="outline" size="sm"><Filter data-icon="inline-start" /> Apply</Button>
          <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>Reset</Button>
        </div>
      </form>

      {showAdd && (
        <form className="surface settings-form" onSubmit={submitAdd}>
          <div className="surface-header"><div><h2>Add a missing attendance record</h2><p>Server timestamps use {tz} and the employee&apos;s assigned shift. Check-out times after midnight are saved on the next day for the same attendance date. A reason is required for the audit log.</p></div><Button type="button" variant="ghost" size="icon" aria-label="Close add record form" onClick={() => setShowAdd(false)}><X /></Button></div>
          <div className="form-grid">
            <div className="employee-field"><label htmlFor="add-employee">Employee</label><select id="add-employee" value={addDraft.employeeId} onChange={(event) => setAddDraft({ ...addDraft, employeeId: event.target.value })} required disabled={pending}><option value="">Choose an employee</option>{(data?.meta.employees ?? []).filter((employee) => employee.status.toLowerCase() === 'active').map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.fullName} ({employee.employeeId})</option>)}</select></div>
            <div className="employee-field"><label htmlFor="add-date">Date</label><input id="add-date" type="date" value={addDraft.date} max={todayInZone(tz)} onChange={(event) => setAddDraft({ ...addDraft, date: event.target.value })} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="add-status">Status</label><select id="add-status" value={addDraft.status} onChange={(event) => setAddDraft({ ...addDraft, status: event.target.value })} disabled={pending}>{MANUAL_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
            <div className="employee-field"><label htmlFor="add-in">Check-in <span>({tz})</span></label><input id="add-in" type="time" value={addDraft.checkInTime} onChange={(event) => setAddDraft({ ...addDraft, checkInTime: event.target.value })} required={addDraft.status !== 'Absent' && addDraft.status !== 'On Leave'} disabled={pending || addDraft.status === 'Absent' || addDraft.status === 'On Leave'} /></div>
            <div className="employee-field"><label htmlFor="add-out">Check-out <span>(optional)</span></label><input id="add-out" type="time" value={addDraft.checkOutTime} onChange={(event) => setAddDraft({ ...addDraft, checkOutTime: event.target.value })} disabled={pending || addDraft.status === 'Absent' || addDraft.status === 'On Leave'} /></div>
            <div className="employee-field employee-field-wide"><label htmlFor="add-reason">Reason for manual entry</label><input id="add-reason" value={addDraft.reason} onChange={(event) => setAddDraft({ ...addDraft, reason: event.target.value })} minLength={3} maxLength={500} required placeholder="e.g. Biometric device outage on 12 May" disabled={pending} /></div>
          </div>
          <div className="form-footer"><p>Existing records are never overwritten. If a record already exists, correct it instead.</p><Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save record'}</Button></div>
        </form>
      )}

      {correcting && (
        <form className="surface settings-form correction-card" onSubmit={submitCorrection}>
          <div className="surface-header"><div><h2>Correct record · {correcting.row.employeeName}</h2><p>{formatDateLabel(correcting.row.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · Original values are kept in the audit log.</p></div><Button type="button" variant="ghost" size="icon" aria-label="Close correction form" onClick={() => setCorrecting(null)}><X /></Button></div>
          <div className="form-grid">
            <div className="employee-field"><label htmlFor="corr-status">Status</label><select id="corr-status" value={correcting.status} onChange={(event) => setCorrecting({ ...correcting, status: event.target.value })} disabled={pending}>{MANUAL_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
            <div className="employee-field"><label htmlFor="corr-in">Check-in <span>({tz})</span></label><input id="corr-in" type="time" value={correcting.checkInTime} onChange={(event) => setCorrecting({ ...correcting, checkInTime: event.target.value })} required={correcting.status !== 'Absent' && correcting.status !== 'On Leave'} disabled={pending || correcting.status === 'Absent' || correcting.status === 'On Leave'} /></div>
            <div className="employee-field"><label htmlFor="corr-out">Check-out <span>(optional)</span></label><input id="corr-out" type="time" value={correcting.checkOutTime} onChange={(event) => setCorrecting({ ...correcting, checkOutTime: event.target.value })} disabled={pending || correcting.status === 'Absent' || correcting.status === 'On Leave'} /></div>
            <div className="employee-field employee-field-wide"><label htmlFor="corr-reason">Reason for correction</label><input id="corr-reason" value={correcting.reason} onChange={(event) => setCorrecting({ ...correcting, reason: event.target.value })} minLength={3} maxLength={500} required placeholder="e.g. Employee forgot to check out" disabled={pending} /></div>
          </div>
          <div className="form-footer"><div className="original-preview"><span>Original</span><strong>{correcting.row.status}</strong><code>{localTimeInZone(correcting.row.checkInAt, tz, '—')} → {localTimeInZone(correcting.row.checkOutAt, tz, '—')}</code></div><Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save correction'}</Button></div>
        </form>
      )}

      {data && (
        <div className="summary-chips" aria-label="Attendance summary for the selected range">
          <span><strong>{data.summary.totalRecords}</strong> records</span>
          <span><strong>{data.summary.present}</strong> present</span>
          <span><strong>{data.summary.late}</strong> late</span>
          <span><strong>{data.summary.halfDay}</strong> half day</span>
          <span><strong>{data.summary.absent}</strong> absent</span>
          <span><strong>{data.summary.onLeave}</strong> on leave</span>
          <span><strong>{formatMinutesLabel(data.summary.totalWorkingMinutes)}</strong> worked</span>
          <span><strong>{formatMinutesLabel(data.summary.totalOvertimeMinutes ?? 0)}</strong> overtime</span>
          <span className="summary-range">{formatDateLabel(data.from)} – {formatDateLabel(data.to)}</span>
        </div>
      )}

      <div className="employee-table-wrap" aria-busy={isLoading}>
        {isLoading && !data ? <p className="employee-state" role="status"><RefreshCw className="spin" aria-hidden="true" /> Loading attendance records…</p> : error && !data ? <p className="employee-state employee-error" role="alert">{error.message}</p> : !data?.rows.length ? (
          <div className="employee-state"><CalendarClock aria-hidden="true" /><strong>No attendance rows match</strong><span>Adjust the filters or add a missing record.</span></div>
        ) : (
          <table className="employee-table">
            <caption className="sr-only">Attendance records</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Employee</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Check-in</th><th scope="col">Check-out</th><th scope="col">Hours</th><th scope="col">Late</th><th scope="col">Overtime</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={`${row.employeeId}-${row.date}`}>
                  <td className="nowrap">{formatDateLabel(row.date, { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                  <td><span className="employee-name">{row.employeeName}</span><span className="employee-email">{row.employeeId}</span>{row.shiftName && row.shiftName !== 'Organization default' ? <span className="row-note">{row.shiftName}</span> : null}</td>
                  <td>{row.departmentName}</td>
                  <td><span className={`status-pill ${statusClass(row.status)}`}>{row.status}</span>{row.note && <span className="row-note">{row.note}</span>}</td>
                  <td>{localTimeInZone(row.checkInAt, tz, '—')}</td>
                  <td>{localTimeInZone(row.checkOutAt, tz, '—')}</td>
                  <td>{row.totalWorkingMinutes ? formatMinutesLabel(row.totalWorkingMinutes) : '—'}</td>
                  <td>{row.lateMinutes ? `${row.lateMinutes} min` : '—'}</td>
                  <td>{row.overtimeMinutes ? formatMinutesLabel(row.overtimeMinutes) : '—'}</td>
                  <td>
                    {row.recordId ? (
                      <button className="employee-status-action" type="button" onClick={() => startCorrection(row)}>Correct</button>
                    ) : row.source === 'derived' && row.status === 'Absent' ? (
                      <button className="employee-status-action" type="button" onClick={() => openAddRow(row)}>Add</button>
                    ) : (
                      <span className="row-note">Derived</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data && data.totalRows > data.rows.length && <p className="helper-copy">Showing {data.rows.length} of {data.totalRows} rows. Narrow the date range or filters to see the rest.</p>}

      {data && data.corrections.length > 0 && (
        <details className="employee-create">
          <summary><History aria-hidden="true" /> Correction & manual entry history ({data.corrections.length})</summary>
          <ul className="audit-mini">
            {data.corrections.map((entry) => (
              <li key={entry.id}><div><strong>{entry.action}</strong><span>{new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.timestamp))}</span></div><p>{entry.summary}</p></li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

'use client'

import { FormEvent, useMemo, useState } from 'react'
import useSWR from 'swr'
import { CircleAlert, Pencil, Search, ShieldCheck, UserPlus, UserRound, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'
import { formatDateLabel, formatMinutesLabel, localTimeInZone } from '@/lib/attendance'

type Employee = {
  id: string
  employeeId: string
  fullName: string
  email: string
  phone: string
  departmentId: string
  departmentName?: string
  shiftId?: string
  shiftName?: string
  designation: string
  joiningDate: string
  role: string
  status: string
  createdAt: string
}
type EmployeeResponse = { employees: Employee[]; error?: string }
type Department = { id: string; name: string; status: string; shiftId?: string; shiftName?: string }
type DepartmentsResponse = { departments: Department[] }
type Shift = { id: string; name: string; startTime: string; endTime: string; status: string }
type ShiftsResponse = { shifts: Shift[] }
type AttendanceRecord = { id: string; date: string; checkInAt: string; checkOutAt: string; status: string; totalWorkingMinutes: string; lateMinutes: string; overtimeMinutes?: string }
type LeaveRecord = { id: string; type: string; startDate: string; endDate: string; status: string }
type EmployeeDetail = { employee: Employee; shifts: Shift[]; schedule: { source: string; name: string; startTime: string; endTime: string }; attendance: AttendanceRecord[]; leaves: LeaveRecord[]; timezone: string }
type EditDraft = { fullName: string; email: string; phone: string; departmentId: string; designation: string; joiningDate: string; password: string; shiftId: string }

function fetcher<T>(url: string) { return apiFetch<T>(url) }

export default function EmployeeManager() {
  const { data, error, isLoading, mutate } = useSWR<EmployeeResponse>('/api/employees', fetcher<EmployeeResponse>, { revalidateOnFocus: true })
  const { data: departmentData } = useSWR<DepartmentsResponse>('/api/departments', fetcher<DepartmentsResponse>, { revalidateOnFocus: false })
  const { data: shiftData } = useSWR<ShiftsResponse>('/api/shifts', fetcher<ShiftsResponse>, { revalidateOnFocus: false })
  const departments = departmentData?.departments ?? []
  const activeDepartments = departments.filter((department) => department.status.toLowerCase() === 'active')
  const shifts = shiftData?.shifts ?? []
  const activeShifts = shifts.filter((shift) => shift.status.toLowerCase() === 'active')
  const employees = data?.employees ?? []

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [departmentFilter, setDepartmentFilter] = useState('all')
  const [pending, setPending] = useState(false)
  const [updatingId, setUpdatingId] = useState('')
  const [message, setMessage] = useState('')
  const [formError, setFormError] = useState('')
  const [failure, setFailure] = useState('')
  const [editing, setEditing] = useState<Employee | null>(null)
  const [editDraft, setEditDraft] = useState<EditDraft>({ fullName: '', email: '', phone: '', departmentId: '', designation: '', joiningDate: '', password: '', shiftId: '' })
  const [viewingId, setViewingId] = useState('')
  const { data: detail, isLoading: detailLoading, error: detailError, mutate: mutateDetail } = useSWR<EmployeeDetail>(viewingId ? `/api/employees/${viewingId}` : null, fetcher<EmployeeDetail>, { revalidateOnFocus: false })

  const visibleEmployees = useMemo(() => {
    const query = search.trim().toLowerCase()
    return employees.filter((employee) => {
      if (statusFilter !== 'all' && employee.status.toLowerCase() !== statusFilter) return false
      if (departmentFilter !== 'all' && (departmentFilter === 'unassigned' ? employee.departmentId !== '' : employee.departmentId !== departmentFilter)) return false
      if (!query) return true
      return [employee.fullName, employee.email, employee.employeeId, employee.designation, employee.departmentName ?? ''].some((value) => value?.toLowerCase().includes(query))
    })
  }, [employees, search, statusFilter, departmentFilter])

  async function updateEmployeeStatus(employee: Employee) {
    const nextStatus = employee.status.toLowerCase() === 'active' ? 'inactive' : 'active'
    if (nextStatus === 'inactive' && !window.confirm(`Deactivate ${employee.fullName}? Their existing sessions will stop working, but attendance history is preserved.`)) return
    setUpdatingId(employee.id)
    setFormError('')
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/employees/${encodeURIComponent(employee.id)}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) })
      await mutate()
      setMessage(result.auditRecorded === false ? 'Status changed, but the audit log could not be written.' : `${employee.fullName} was ${nextStatus === 'active' ? 'reactivated' : 'deactivated'}.`)
    } catch (cause) {
      setFailure(errorMessage(cause, 'Employee status could not be updated.'))
    } finally {
      setUpdatingId('')
    }
  }

  async function createEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setFormError('')
    setMessage('')
    setFailure('')
    const formElement = event.currentTarget
    const payload = Object.fromEntries(new FormData(formElement).entries())
    try {
      const result = await apiFetch<{ employee: Employee; auditRecorded?: boolean }>('/api/employees', { method: 'POST', body: JSON.stringify(payload) })
      formElement.reset()
      await mutate()
      setMessage(result.auditRecorded === false ? 'Employee added. The audit log could not be written; ask an administrator to review the data source connection.' : `${result.employee.fullName} was added with ID ${result.employee.employeeId}.`)
    } catch (cause) {
      setFormError(errorMessage(cause, 'Employee could not be created.'))
    } finally {
      setPending(false)
    }
  }

  function startEdit(employee: Employee) {
    setEditing(employee)
    setEditDraft({ fullName: employee.fullName, email: employee.email, phone: employee.phone, departmentId: employee.departmentId, designation: employee.designation, joiningDate: employee.joiningDate, password: '', shiftId: employee.shiftId ?? '' })
    setFormError('')
    setMessage('')
    setFailure('')
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || updatingId) return
    setUpdatingId(editing.id)
    setFormError('')
    setMessage('')
    setFailure('')
    const payload: Record<string, string> = {
      fullName: editDraft.fullName, email: editDraft.email, phone: editDraft.phone, departmentId: editDraft.departmentId,
      designation: editDraft.designation, joiningDate: editDraft.joiningDate, shiftId: editDraft.shiftId,
    }
    if (editDraft.password) payload.password = editDraft.password
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/employees/${encodeURIComponent(editing.id)}`, { method: 'PATCH', body: JSON.stringify(payload) })
      await mutate()
      if (viewingId === editing.id) await mutateDetail()
      setMessage(result.auditRecorded === false ? 'Employee updated; audit logging needs review.' : editDraft.password ? `${editing.fullName} was updated and their password was reset.` : `${editing.fullName} was updated.`)
      setEditing(null)
    } catch (cause) {
      setFormError(errorMessage(cause, 'Employee could not be updated.'))
    } finally {
      setUpdatingId('')
    }
  }

  function resetCreateFormError() {
    setFormError('')
    setFailure('')
  }

  return (
    <section className="employee-manager" aria-labelledby="employees-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / WORKSPACE</p><h1 id="employees-title">Employees<span className="heading-period">.</span></h1><p className="page-subtitle">Manage employee access, departments, and profile details.</p></div>
        <div className="employee-count"><Users aria-hidden="true" /><span>{employees.length} {employees.length === 1 ? 'employee' : 'employees'}</span></div>
      </div>

      <details className="employee-create" onToggle={() => resetCreateFormError()}>
        <summary><UserPlus aria-hidden="true" /> Add employee</summary>
        <form onSubmit={createEmployee} className="employee-form">
          <div className="employee-form-grid">
            <div className="employee-field"><label htmlFor="employee-name">Full name</label><input id="employee-name" name="fullName" autoComplete="name" maxLength={100} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-email">Work email</label><input id="employee-email" name="email" type="email" autoComplete="email" maxLength={254} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-phone">Phone <span>(optional)</span></label><input id="employee-phone" name="phone" type="tel" autoComplete="tel" maxLength={32} disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-designation">Designation <span>(optional)</span></label><input id="employee-designation" name="designation" maxLength={100} disabled={pending} /></div>
            <div className="employee-field">
              <label htmlFor="employee-department">Department <span>(optional)</span></label>
              <select id="employee-department" name="departmentId" disabled={pending}>
                <option value="">No department</option>
                {activeDepartments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
              </select>
            </div>
            <div className="employee-field">
              <label htmlFor="employee-shift">Shift / timing <span>(optional)</span></label>
              <select id="employee-shift" name="shiftId" disabled={pending}>
                <option value="">Use team default</option>
                {activeShifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name} ({shift.startTime}–{shift.endTime})</option>)}
              </select>
            </div>
            <div className="employee-field"><label htmlFor="employee-joining-date">Joining date</label><input id="employee-joining-date" name="joiningDate" type="date" required disabled={pending} /></div>
            <div className="employee-field employee-field-wide"><label htmlFor="employee-password">Initial password <span>(12 characters minimum)</span></label><input id="employee-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required disabled={pending} /></div>
          </div>
          {formError && !editing && <p className="employee-error" role="alert">{formError}</p>}
          <div className="employee-form-actions"><p>New accounts start with employee access. Share the password securely.</p><Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save employee'}</Button></div>
        </form>
      </details>

      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      <div className="toolbar">
        <label className="employee-search"><Search aria-hidden="true" /><span className="sr-only">Search employees</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name, email, ID…" /></label>
        <div className="toolbar-field"><label htmlFor="employee-status-filter">Status</label><select id="employee-status-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
        <div className="toolbar-field"><label htmlFor="employee-dept-filter">Department</label><select id="employee-dept-filter" value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}><option value="all">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}<option value="unassigned">Unassigned</option></select></div>
        <span className="employee-result-count">{visibleEmployees.length} shown</span>
      </div>

      {editing && (
        <form className="surface settings-form" onSubmit={saveEdit}>
          <div className="surface-header"><div><h2>Edit {editing.fullName}</h2><p>{editing.employeeId} · Leave the password field blank to keep the current password.</p></div><Button type="button" variant="ghost" size="icon" aria-label="Close edit form" onClick={() => setEditing(null)}><X /></Button></div>
          <div className="form-grid">
            <div className="employee-field"><label htmlFor="edit-name">Full name</label><input id="edit-name" value={editDraft.fullName} onChange={(event) => setEditDraft({ ...editDraft, fullName: event.target.value })} maxLength={100} required disabled={updatingId === editing.id} /></div>
            <div className="employee-field"><label htmlFor="edit-email">Work email</label><input id="edit-email" type="email" value={editDraft.email} onChange={(event) => setEditDraft({ ...editDraft, email: event.target.value })} maxLength={254} required disabled={updatingId === editing.id} /></div>
            <div className="employee-field"><label htmlFor="edit-phone">Phone</label><input id="edit-phone" type="tel" value={editDraft.phone} onChange={(event) => setEditDraft({ ...editDraft, phone: event.target.value })} maxLength={32} disabled={updatingId === editing.id} /></div>
            <div className="employee-field"><label htmlFor="edit-designation">Designation</label><input id="edit-designation" value={editDraft.designation} onChange={(event) => setEditDraft({ ...editDraft, designation: event.target.value })} maxLength={100} disabled={updatingId === editing.id} /></div>
            <div className="employee-field">
              <label htmlFor="edit-department">Department</label>
              <select id="edit-department" value={editDraft.departmentId} onChange={(event) => setEditDraft({ ...editDraft, departmentId: event.target.value })} disabled={updatingId === editing.id}>
                <option value="">No department</option>
                {departments.filter((department) => department.status.toLowerCase() === 'active' || department.id === editDraft.departmentId).map((department) => <option key={department.id} value={department.id}>{department.name}{department.status !== 'active' ? ' (inactive)' : ''}</option>)}
              </select>
            </div>
            <div className="employee-field">
              <label htmlFor="edit-shift">Shift / timing</label>
              <select id="edit-shift" value={editDraft.shiftId} onChange={(event) => setEditDraft({ ...editDraft, shiftId: event.target.value })} disabled={updatingId === editing.id}>
                <option value="">Use team default</option>
                {shifts.filter((shift) => shift.status.toLowerCase() === 'active' || shift.id === editDraft.shiftId).map((shift) => <option key={shift.id} value={shift.id}>{shift.name} ({shift.startTime}–{shift.endTime}){shift.status !== 'active' ? ' (inactive)' : ''}</option>)}
              </select>
              <small>Overrides the team timing for this employee only.</small>
            </div>
            <div className="employee-field"><label htmlFor="edit-joining">Joining date</label><input id="edit-joining" type="date" value={editDraft.joiningDate} onChange={(event) => setEditDraft({ ...editDraft, joiningDate: event.target.value })} required disabled={updatingId === editing.id} /></div>
            <div className="employee-field employee-field-wide"><label htmlFor="edit-password">Reset password <span>(optional, 12+ characters)</span></label><input id="edit-password" type="password" autoComplete="new-password" value={editDraft.password} onChange={(event) => setEditDraft({ ...editDraft, password: event.target.value })} minLength={12} maxLength={1024} disabled={updatingId === editing.id} /></div>
          </div>
          {formError && <p className="employee-error" role="alert">{formError}</p>}
          <div className="form-footer"><p>Existing attendance and leave history is never removed by profile changes.</p><Button type="submit" disabled={updatingId === editing.id}>{updatingId === editing.id ? 'Saving…' : 'Save changes'}</Button></div>
        </form>
      )}

      <div className="employee-table-wrap" aria-busy={isLoading}>
        {isLoading && !data ? <p className="employee-state" role="status">Loading employee records…</p> : error && !data ? <p className="employee-state employee-error" role="alert">{error.message}</p> : visibleEmployees.length === 0 ? (
          <div className="employee-state"><Users aria-hidden="true" /><strong>{employees.length ? 'No matching employees' : 'No employees yet'}</strong><span>{employees.length ? 'Try a different search or filter.' : 'Add an employee to begin managing your team.'}</span></div>
        ) : (
          <table className="employee-table">
            <caption className="sr-only">Employee directory</caption>
            <thead><tr><th scope="col">Employee</th><th scope="col">Employee ID</th><th scope="col">Department</th><th scope="col">Shift</th><th scope="col">Designation</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {visibleEmployees.map((employee) => (
                <tr key={employee.id}>
                  <td><span className="employee-name">{employee.fullName}</span><span className="employee-email">{employee.email}</span></td>
                  <td><span className="employee-id">{employee.employeeId}</span></td>
                  <td>{employee.departmentName || '—'}</td>
                  <td>{employee.shiftName ? <span className="shift-badge">{employee.shiftName}</span> : <span className="row-note">Team default</span>}</td>
                  <td>{employee.designation || '—'}</td>
                  <td><span className={`employee-status ${employee.status.toLowerCase()}`}>{employee.status}</span></td>
                  <td>
                    <div className="row-actions">
                      <button className="employee-status-action" type="button" onClick={() => setViewingId(viewingId === employee.id ? '' : employee.id)}><UserRound aria-hidden="true" /> {viewingId === employee.id ? 'Hide' : 'View'}</button>
                      <button className="employee-status-action" type="button" onClick={() => startEdit(employee)}><Pencil aria-hidden="true" /> Edit</button>
                      <button className="employee-status-action" type="button" disabled={updatingId === employee.id} onClick={() => void updateEmployeeStatus(employee)}>{updatingId === employee.id ? 'Saving…' : employee.status.toLowerCase() === 'active' ? 'Deactivate' : 'Reactivate'}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {viewingId && (
        <section className="surface employee-detail" aria-live="polite">
          <div className="surface-header"><div><h2>{detail?.employee.fullName ?? 'Employee profile'}</h2><p>Profile and attendance history</p></div><Button type="button" variant="ghost" size="icon" aria-label="Close employee profile" onClick={() => setViewingId('')}><X /></Button></div>
          {detailLoading && !detail ? <p className="employee-state" role="status">Loading profile…</p> : detailError && !detail ? <p className="employee-state employee-error" role="alert">{detailError.message}</p> : detail ? (
            <div className="employee-detail-body">
              <dl className="profile-grid">
                <div><dt>Employee ID</dt><dd>{detail.employee.employeeId}</dd></div>
                <div><dt>Email</dt><dd>{detail.employee.email}</dd></div>
                <div><dt>Phone</dt><dd>{detail.employee.phone || '—'}</dd></div>
                <div><dt>Department</dt><dd>{detail.employee.departmentName || 'Unassigned'}</dd></div>
                <div><dt>Shift / timing</dt><dd>{detail.schedule.name} ({detail.schedule.startTime}–{detail.schedule.endTime}) · {detail.schedule.source === 'employee' ? 'own shift' : detail.schedule.source === 'team' ? 'team default' : 'office default'}</dd></div>
                <div><dt>Designation</dt><dd>{detail.employee.designation || '—'}</dd></div>
                <div><dt>Joined</dt><dd>{detail.employee.joiningDate ? formatDateLabel(detail.employee.joiningDate) : '—'}</dd></div>
                <div><dt>Status</dt><dd><span className={`employee-status ${detail.employee.status.toLowerCase()}`}>{detail.employee.status}</span></dd></div>
                <div><dt>Leave requests</dt><dd>{detail.leaves.length}</dd></div>
              </dl>
              <h3>Attendance history <span>({detail.attendance.length} records)</span></h3>
              {detail.attendance.length === 0 ? <p className="employee-state">No attendance records yet.</p> : (
                <div className="employee-table-wrap flat">
                  <table className="employee-table">
                    <caption className="sr-only">Attendance history for {detail.employee.fullName}</caption>
                    <thead><tr><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Check-in</th><th scope="col">Check-out</th><th scope="col">Hours</th><th scope="col">Overtime</th></tr></thead>
                    <tbody>
                      {detail.attendance.slice(0, 20).map((record) => (
                        <tr key={record.id}>
                          <td>{formatDateLabel(record.date)}</td>
                          <td>{record.status || '—'}</td>
                          <td>{localTimeInZone(record.checkInAt, detail.timezone, '—')}</td>
                          <td>{localTimeInZone(record.checkOutAt, detail.timezone, '—')}</td>
                          <td>{record.totalWorkingMinutes ? formatMinutesLabel(Number(record.totalWorkingMinutes)) : '—'}</td>
                          <td>{Number(record.overtimeMinutes) > 0 ? formatMinutesLabel(Number(record.overtimeMinutes)) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}
    </section>
  )
}

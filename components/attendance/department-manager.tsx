'use client'

import { FormEvent, useMemo, useState } from 'react'
import useSWR from 'swr'
import { Building2, CircleAlert, Pencil, Plus, Search, ShieldCheck, UserPlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'

type Department = { id: string; name: string; description: string; status: string; createdAt: string; updatedAt: string; employeeCount: number; activeEmployeeCount: number; shiftId?: string; shiftName?: string }
type DepartmentsResponse = { departments: Department[]; error?: string }
type Shift = { id: string; name: string; startTime: string; endTime: string; status: string }
type ShiftsResponse = { shifts: Shift[] }

export default function DepartmentManager() {
  const { data, error, isLoading, mutate } = useSWR<DepartmentsResponse>('/api/departments', (url: string) => apiFetch<DepartmentsResponse>(url), { revalidateOnFocus: true })
  const { data: shiftData } = useSWR<ShiftsResponse>('/api/shifts', (url: string) => apiFetch<ShiftsResponse>(url), { revalidateOnFocus: false })
  const activeShifts = (shiftData?.shifts ?? []).filter((shift) => shift.status.toLowerCase() === 'active')
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [updatingId, setUpdatingId] = useState('')
  const [editingId, setEditingId] = useState('')
  const [editDraft, setEditDraft] = useState({ name: '', description: '', shiftId: '' })
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const departments = data?.departments ?? []
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return departments
    return departments.filter((department) => [department.name, department.description].some((value) => value.toLowerCase().includes(query)))
  }, [departments, search])

  async function createDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const formElement = event.currentTarget
    setPending(true)
    setMessage('')
    setFailure('')
    const payload = Object.fromEntries(new FormData(formElement).entries())
    try {
      const result = await apiFetch<{ department: Department; auditRecorded?: boolean }>('/api/departments', { method: 'POST', body: JSON.stringify(payload) })
      formElement.reset()
      await mutate()
      setMessage(result.auditRecorded === false ? `Department added, but the audit log could not be written.` : `"${result.department.name}" was added.`)
    } catch (cause) {
      setFailure(errorMessage(cause, 'Department could not be created.'))
    } finally {
      setPending(false)
    }
  }

  function startEdit(department: Department) {
    setEditingId(department.id)
    setEditDraft({ name: department.name, description: department.description, shiftId: department.shiftId ?? '' })
    setMessage('')
    setFailure('')
  }

  async function saveEdit(department: Department) {
    if (updatingId) return
    setUpdatingId(department.id)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/departments/${encodeURIComponent(department.id)}`, { method: 'PATCH', body: JSON.stringify(editDraft) })
      await mutate()
      setEditingId('')
      setMessage(result.auditRecorded === false ? 'Department updated; audit logging needs review.' : 'Department updated.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Department could not be updated.'))
    } finally {
      setUpdatingId('')
    }
  }

  async function toggleStatus(department: Department) {
    const nextStatus = department.status.toLowerCase() === 'active' ? 'inactive' : 'active'
    if (nextStatus === 'inactive' && !window.confirm(`Deactivate ${department.name}? It stays on record for historical attendance and can be reactivated later.`)) return
    setUpdatingId(department.id)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/departments/${encodeURIComponent(department.id)}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) })
      await mutate()
      setMessage(result.auditRecorded === false ? 'Status updated; audit logging needs review.' : `${department.name} was ${nextStatus === 'active' ? 'reactivated' : 'deactivated'}.`)
    } catch (cause) {
      setFailure(errorMessage(cause, 'Department status could not be updated.'))
    } finally {
      setUpdatingId('')
    }
  }

  return (
    <section className="employee-manager" aria-labelledby="departments-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / WORKSPACE</p><h1 id="departments-title">Departments<span className="heading-period">.</span></h1><p className="page-subtitle">Group employees into departments for attendance reporting.</p></div>
        <div className="employee-count"><Building2 aria-hidden="true" /><span>{departments.length} {departments.length === 1 ? 'department' : 'departments'}</span></div>
      </div>

      <details className="employee-create">
        <summary><Plus aria-hidden="true" /> Add department</summary>
        <form onSubmit={createDepartment} className="employee-form">
          <div className="employee-form-grid">
            <div className="employee-field"><label htmlFor="dept-name">Department name</label><input id="dept-name" name="name" maxLength={80} minLength={2} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="dept-description">Description <span>(optional)</span></label><input id="dept-description" name="description" maxLength={300} disabled={pending} /></div>
            <div className="employee-field">
              <label htmlFor="dept-shift">Default team shift <span>(optional)</span></label>
              <select id="dept-shift" name="shiftId" disabled={pending}>
                <option value="">Organization office timing</option>
                {activeShifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.name} ({shift.startTime}–{shift.endTime})</option>)}
              </select>
              <small>Applies to everyone in this team unless an employee has their own shift. Manage shifts in Teams &amp; shifts.</small>
            </div>
          </div>
          {failure && pending === false && editingId === '' && <p className="employee-error" role="alert">{failure}</p>}
          <div className="employee-form-actions"><p>Department names must be unique.</p><Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save department'}</Button></div>
        </form>
      </details>

      {message && <p className="employee-success" role="status">{message}</p>}
      {failure && !pending && editingId === '' && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      <div className="employee-table-toolbar">
        <label className="employee-search"><Search aria-hidden="true" /><span className="sr-only">Search departments</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search departments…" /></label>
        <span className="employee-result-count">{visible.length} shown</span>
      </div>

      <div className="employee-table-wrap" aria-busy={isLoading}>
        {isLoading && !data ? <p className="employee-state" role="status">Loading departments…</p> : error && !data ? <p className="employee-state employee-error" role="alert">{error.message}</p> : visible.length === 0 ? (
          <div className="employee-state"><Building2 aria-hidden="true" /><strong>{departments.length ? 'No matching departments' : 'No departments yet'}</strong><span>{departments.length ? 'Try a different search.' : 'Add a department so employees can be assigned and reported by team.'}</span></div>
        ) : (
          <table className="employee-table">
            <caption className="sr-only">Departments</caption>
            <thead><tr><th scope="col">Department</th><th scope="col">Description</th><th scope="col">Team shift</th><th scope="col">Employees</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {visible.map((department) => (
                editingId === department.id ? (
                  <tr key={department.id} className="edit-row">
                    <td colSpan={6}>
                      <div className="inline-edit">
                        <div className="employee-field"><label htmlFor={`edit-dept-name-${department.id}`}>Name</label><input id={`edit-dept-name-${department.id}`} value={editDraft.name} onChange={(event) => setEditDraft({ ...editDraft, name: event.target.value })} maxLength={80} disabled={updatingId === department.id} /></div>
                        <div className="employee-field"><label htmlFor={`edit-dept-desc-${department.id}`}>Description</label><input id={`edit-dept-desc-${department.id}`} value={editDraft.description} onChange={(event) => setEditDraft({ ...editDraft, description: event.target.value })} maxLength={300} disabled={updatingId === department.id} /></div>
                        <div className="employee-field">
                          <label htmlFor={`edit-dept-shift-${department.id}`}>Default team shift</label>
                          <select id={`edit-dept-shift-${department.id}`} value={editDraft.shiftId} onChange={(event) => setEditDraft({ ...editDraft, shiftId: event.target.value })} disabled={updatingId === department.id}>
                            <option value="">Organization office timing</option>
                            {activeShifts.filter((shift) => shift.status.toLowerCase() === 'active' || shift.id === editDraft.shiftId).map((shift) => <option key={shift.id} value={shift.id}>{shift.name} ({shift.startTime}–{shift.endTime})</option>)}
                          </select>
                        </div>
                        <div className="button-row">
                          <Button type="button" size="sm" onClick={() => void saveEdit(department)} disabled={updatingId === department.id}>{updatingId === department.id ? 'Saving…' : 'Save'}</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => setEditingId('')} disabled={updatingId === department.id}><X data-icon="inline-start" /> Cancel</Button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={department.id}>
                    <td><span className="employee-name">{department.name}</span></td>
                    <td>{department.description || '—'}</td>
                    <td>{department.shiftName ? <span className="shift-badge">{department.shiftName}</span> : <span className="row-note">Office timing</span>}</td>
                    <td>{department.activeEmployeeCount} active{department.employeeCount !== department.activeEmployeeCount ? ` · ${department.employeeCount - department.activeEmployeeCount} inactive` : ''}</td>
                    <td><span className={`employee-status ${department.status.toLowerCase() === 'active' ? 'active' : ''}`}>{department.status}</span></td>
                    <td>
                      <div className="row-actions">
                        <button className="employee-status-action" type="button" onClick={() => startEdit(department)} disabled={updatingId === department.id}><Pencil aria-hidden="true" /> Edit</button>
                        <button className="employee-status-action" type="button" onClick={() => void toggleStatus(department)} disabled={updatingId === department.id}>{department.status.toLowerCase() === 'active' ? 'Deactivate' : 'Reactivate'}</button>
                      </div>
                    </td>
                  </tr>
                )
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="helper-copy"><ShieldCheck aria-hidden="true" /> Departments referenced by employees or attendance records are never deleted; deactivate them instead.</p>
    </section>
  )
}

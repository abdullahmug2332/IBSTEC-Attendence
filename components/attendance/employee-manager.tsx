'use client'

import { FormEvent, useMemo, useState } from 'react'
import useSWR from 'swr'
import { Search, UserPlus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Employee = {
  id: string
  employeeId: string
  fullName: string
  email: string
  phone: string
  departmentId: string
  designation: string
  joiningDate: string
  role: string
  status: string
  createdAt: string
}
type EmployeeResponse = { employees: Employee[]; error?: string }

async function fetcher(url: string): Promise<EmployeeResponse> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
  const result = await response.json() as EmployeeResponse
  if (!response.ok) throw new Error(result.error ?? 'Employee records could not be loaded.')
  return result
}

export default function EmployeeManager() {
  const { data, error, isLoading, mutate } = useSWR<EmployeeResponse>('/api/employees', fetcher, { revalidateOnFocus: true })
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState(false)
  const [updatingId, setUpdatingId] = useState('')
  const [message, setMessage] = useState('')
  const [formError, setFormError] = useState('')
  const employees = data?.employees ?? []
  const visibleEmployees = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return employees
    return employees.filter((employee) => [employee.fullName, employee.email, employee.employeeId, employee.designation].some((value) => value?.toLowerCase().includes(query)))
  }, [employees, search])

  async function updateEmployeeStatus(employee: Employee) {
    const nextStatus = employee.status.toLowerCase() === 'active' ? 'inactive' : 'active'
    if (nextStatus === 'inactive' && !window.confirm(`Deactivate ${employee.fullName}? Their existing sessions will stop working, but attendance history will be preserved.`)) return
    setUpdatingId(employee.id)
    setFormError('')
    setMessage('')
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(employee.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      const result = await response.json() as { error?: string; auditRecorded?: boolean }
      if (!response.ok) throw new Error(result.error ?? 'Employee status could not be updated.')
      await mutate()
      setMessage(result.auditRecorded === false ? 'Status changed, but the audit log could not be written.' : `${employee.fullName} was ${nextStatus === 'active' ? 'reactivated' : 'deactivated'}.`)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Employee status could not be updated.')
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
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const payload = Object.fromEntries(form.entries())
    try {
      const response = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await response.json() as { employee?: Employee; auditRecorded?: boolean; error?: string }
      if (!response.ok || !result.employee) throw new Error(result.error ?? 'Employee could not be created.')
      await mutate({ employees: [...employees, result.employee].sort((a, b) => a.fullName.localeCompare(b.fullName)) }, { revalidate: false })
      event.currentTarget.reset()
      setMessage(result.auditRecorded === false ? 'Employee added. The audit log could not be written; ask an administrator to review the data source connection.' : `${result.employee.fullName} was added.`)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Employee could not be created.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="employee-manager" aria-labelledby="employees-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / WORKSPACE</p><h1 id="employees-title">Employees<span className="heading-period">.</span></h1><p className="page-subtitle">Manage employee access and organization details.</p></div>
        <div className="employee-count"><Users aria-hidden="true" /><span>{employees.length} {employees.length === 1 ? 'employee' : 'employees'}</span></div>
      </div>
      <details className="employee-create">
        <summary><UserPlus aria-hidden="true" /> Add employee</summary>
        <form onSubmit={createEmployee} className="employee-form">
          <div className="employee-form-grid">
            <div className="employee-field"><label htmlFor="employee-name">Full name</label><input id="employee-name" name="fullName" autoComplete="name" maxLength={100} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-email">Work email</label><input id="employee-email" name="email" type="email" autoComplete="email" maxLength={254} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-phone">Phone <span>(optional)</span></label><input id="employee-phone" name="phone" type="tel" autoComplete="tel" maxLength={32} disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-designation">Designation <span>(optional)</span></label><input id="employee-designation" name="designation" maxLength={100} disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-department">Department ID <span>(optional)</span></label><input id="employee-department" name="departmentId" maxLength={100} disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="employee-joining-date">Joining date</label><input id="employee-joining-date" name="joiningDate" type="date" required disabled={pending} /></div>
            <div className="employee-field employee-field-wide"><label htmlFor="employee-password">Initial password <span>(12 characters minimum)</span></label><input id="employee-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required disabled={pending} /></div>
          </div>
          {formError && <p className="employee-error" role="alert">{formError}</p>}
          <div className="employee-form-actions"><p>New accounts start with employee access.</p><Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save employee'}</Button></div>
        </form>
      </details>
      {message && <p className="employee-success" role="status">{message}</p>}
      <div className="employee-table-toolbar"><label className="employee-search"><Search aria-hidden="true" /><span className="sr-only">Search employees</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name, email, ID…" /></label><span className="employee-result-count">{visibleEmployees.length} shown</span></div>
      <div className="employee-table-wrap" aria-busy={isLoading}>
        {isLoading ? <p className="employee-state" role="status">Loading employee records…</p> : error ? <p className="employee-state employee-error" role="alert">{error.message}</p> : visibleEmployees.length === 0 ? <div className="employee-state"><Users aria-hidden="true" /><strong>{employees.length ? 'No matching employees' : 'No employees yet'}</strong><span>{employees.length ? 'Try a different search.' : 'Add an employee to begin managing your team.'}</span></div> : (
          <table className="employee-table">
            <caption className="sr-only">Employee directory</caption>
            <thead><tr><th scope="col">Employee</th><th scope="col">Employee ID</th><th scope="col">Department</th><th scope="col">Designation</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{visibleEmployees.map((employee) => <tr key={employee.id}><td><span className="employee-name">{employee.fullName}</span><span className="employee-email">{employee.email}</span></td><td><span className="employee-id">{employee.employeeId}</span></td><td>{employee.departmentId || '—'}</td><td>{employee.designation || '—'}</td><td><span className={`employee-status ${employee.status.toLowerCase()}`}>{employee.status}</span></td><td><button className="employee-status-action" type="button" disabled={updatingId === employee.id} onClick={() => updateEmployeeStatus(employee)}>{updatingId === employee.id ? 'Saving…' : employee.status.toLowerCase() === 'active' ? 'Deactivate' : 'Reactivate'}</button></td></tr>)}</tbody>
          </table>
        )}
      </div>
    </section>
  )
}

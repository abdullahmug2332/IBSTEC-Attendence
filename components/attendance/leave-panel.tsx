'use client'

import { FormEvent, useMemo, useState } from 'react'
import useSWR from 'swr'
import { CalendarDays, Check, CircleAlert, ClipboardList, Search, ShieldCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'
import { formatDateLabel } from '@/lib/attendance'

type Leave = {
  id: string; employeeId: string; employeeName?: string; departmentId?: string; departmentName?: string
  type: string; startDate: string; endDate: string; reason: string; status: string; rejectionReason: string; createdAt: string
}
type LeaveResponse = { leaves: Leave[]; error?: string }
type LeavePanelProps = { role: 'admin' | 'employee' }
const LEAVE_TYPES = ['Casual', 'Sick', 'Annual', 'Unpaid', 'Other']

function fetcher(url: string) { return apiFetch<LeaveResponse>(url) }

function leaveDays(leave: Leave) {
  const start = new Date(`${leave.startDate}T00:00:00Z`).getTime()
  const end = new Date(`${leave.endDate}T00:00:00Z`).getTime()
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0
  return Math.round((end - start) / 86_400_000) + 1
}

export default function LeavePanel({ role }: LeavePanelProps) {
  const { data, error, isLoading, mutate } = useSWR<LeaveResponse>('/api/leaves', fetcher, { revalidateOnFocus: true })
  const [pending, setPending] = useState(false)
  const [reviewingId, setReviewingId] = useState('')
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [departmentFilter, setDepartmentFilter] = useState('all')
  const [search, setSearch] = useState('')
  const leaves = data?.leaves ?? []
  const pendingCount = leaves.filter((leave) => leave.status.toLowerCase() === 'pending').length
  const departmentOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const leave of leaves) if (leave.departmentId) map.set(leave.departmentId, leave.departmentName ?? 'Department')
    return Array.from(map.entries())
  }, [leaves])
  const visibleLeaves = useMemo(() => {
    const query = search.trim().toLowerCase()
    return leaves.filter((leave) => {
      if (statusFilter !== 'all' && leave.status.toLowerCase() !== statusFilter) return false
      if (role === 'admin' && departmentFilter !== 'all') {
        if (departmentFilter === 'unassigned' ? Boolean(leave.departmentId) : leave.departmentId !== departmentFilter) return false
      }
      if (query && ![leave.employeeName, leave.employeeId, leave.type, leave.reason].some((value) => String(value ?? '').toLowerCase().includes(query))) return false
      return true
    })
  }, [leaves, statusFilter, departmentFilter, search, role])

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    if (pending) return
    setPending(true)
    setFailure('')
    setMessage('')
    const payload = Object.fromEntries(new FormData(formElement).entries())
    try {
      const result = await apiFetch<{ leave?: Leave; auditRecorded?: boolean }>('/api/leaves', { method: 'POST', body: JSON.stringify(payload) })
      if (!result.leave) throw new Error('Leave request could not be submitted.')
      formElement.reset()
      await mutate()
      setMessage(result.auditRecorded === false ? 'Request submitted; audit logging needs administrator review.' : 'Your leave request was submitted.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Leave request could not be submitted.'))
    } finally {
      setPending(false)
    }
  }

  async function reviewLeave(leave: Leave, status: 'approved' | 'rejected') {
    const reason = rejectionReasons[leave.id]?.trim() ?? ''
    if (status === 'rejected' && reason.length < 3) {
      setFailure('Enter a rejection reason before declining the request.')
      return
    }
    setReviewingId(leave.id)
    setFailure('')
    setMessage('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/leaves/${encodeURIComponent(leave.id)}`, { method: 'PATCH', body: JSON.stringify({ status, rejectionReason: reason }) })
      await mutate()
      setRejectionReasons((current) => ({ ...current, [leave.id]: '' }))
      setMessage(result.auditRecorded === false ? 'Decision saved; audit logging needs administrator review.' : `Request ${status}.`)
    } catch (cause) {
      setFailure(errorMessage(cause, 'Request could not be reviewed.'))
    } finally {
      setReviewingId('')
    }
  }

  async function cancelLeave(leave: Leave) {
    if (!window.confirm(`Cancel your ${leave.type.toLowerCase()} leave request for ${formatDateLabel(leave.startDate)} – ${formatDateLabel(leave.endDate)}?`)) return
    setReviewingId(leave.id)
    setFailure('')
    setMessage('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/leaves/${encodeURIComponent(leave.id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) })
      await mutate()
      setMessage(result.auditRecorded === false ? 'Request cancelled; audit logging needs review.' : 'Your pending leave request was cancelled.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Request could not be cancelled.'))
    } finally {
      setReviewingId('')
    }
  }

  return (
    <section className="leave-panel" aria-labelledby="leave-title">
      <header className="leave-panel-heading">
        <div><p className="eyebrow">DAYMARK / TIME OFF</p><h1 id="leave-title">{role === 'admin' ? 'Leave requests' : 'My leave'}<span className="heading-period">.</span></h1><p className="page-subtitle">{role === 'admin' ? 'Review and record your team’s time-off requests.' : 'Request time off and follow its review status.'}</p></div>
        <span className="leave-count">{pendingCount} pending</span>
      </header>

      {role === 'employee' && (
        <details className="employee-create leave-create">
          <summary><CalendarDays aria-hidden="true" /> Request time off</summary>
          <form onSubmit={submitLeave} className="leave-form employee-form">
            <div className="employee-form-grid">
              <div className="employee-field"><label htmlFor="leave-type">Leave type</label><select id="leave-type" name="type" required disabled={pending}><option value="">Choose a type</option>{LEAVE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></div>
              <div className="employee-field"><label htmlFor="leave-start">Start date</label><input id="leave-start" name="startDate" type="date" required disabled={pending} /></div>
              <div className="employee-field"><label htmlFor="leave-end">End date</label><input id="leave-end" name="endDate" type="date" required disabled={pending} /></div>
              <div className="employee-field employee-field-wide"><label htmlFor="leave-reason">Reason</label><textarea id="leave-reason" name="reason" minLength={3} maxLength={1000} rows={3} required disabled={pending} /></div>
            </div>
            {failure && role === 'employee' && <p className="employee-error" role="alert">{failure}</p>}
            <div className="employee-form-actions"><p>Requests that overlap a pending or approved leave are blocked. Approved leave is never counted as an absence.</p><Button type="submit" disabled={pending}>{pending ? 'Submitting…' : 'Submit request'}</Button></div>
          </form>
        </details>
      )}

      {role === 'admin' && (
        <div className="toolbar">
          <label className="employee-search"><Search aria-hidden="true" /><span className="sr-only">Search leave requests</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search employee, type, reason…" /></label>
          <div className="toolbar-field"><label htmlFor="leave-status-filter">Status</label><select id="leave-status-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option></select></div>
          <div className="toolbar-field"><label htmlFor="leave-dept-filter">Department</label><select id="leave-dept-filter" value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}><option value="all">All departments</option>{departmentOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}<option value="unassigned">Unassigned</option></select></div>
          <span className="employee-result-count">{visibleLeaves.length} shown</span>
        </div>
      )}

      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && role === 'admin' && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      <div className="leave-list" aria-busy={isLoading}>
        {isLoading && !data ? <p className="employee-state" role="status">Loading leave requests…</p> : error && !data ? <p className="employee-state employee-error" role="alert">{error.message}</p> : visibleLeaves.length === 0 ? (
          <div className="employee-state"><ClipboardList aria-hidden="true" /><strong>{leaves.length ? 'No requests match these filters' : role === 'admin' ? 'No leave requests yet' : 'No leave history yet'}</strong><span>{leaves.length ? 'Try a different status, department, or search.' : role === 'admin' ? 'New requests will appear here for review.' : 'Your submitted requests will appear here.'}</span></div>
        ) : visibleLeaves.map((leave) => (
          <article className="leave-item" key={leave.id}>
            <div className="leave-item-top">
              <div><span className="leave-type">{leave.type}</span><span className={`leave-status ${leave.status.toLowerCase()}`}>{leave.status}</span></div>
              <span className="leave-dates">{formatDateLabel(leave.startDate)} — {formatDateLabel(leave.endDate)} · {leaveDays(leave)} day{leaveDays(leave) === 1 ? '' : 's'}</span>
            </div>
            {role === 'admin' && <p className="leave-employee">{leave.employeeName ?? leave.employeeId} · {leave.employeeId}{leave.departmentName ? ` · ${leave.departmentName}` : ''}</p>}
            <p className="leave-reason">{leave.reason}</p>
            {leave.status.toLowerCase() === 'rejected' && leave.rejectionReason && <p className="leave-rejection"><strong>Reason for decline:</strong> {leave.rejectionReason}</p>}
            {role === 'admin' && leave.status.toLowerCase() === 'pending' && (
              <div className="leave-actions">
                <label className="sr-only" htmlFor={`rejection-${leave.id}`}>Reason if declining {leave.employeeName ?? 'this request'}</label>
                <input id={`rejection-${leave.id}`} value={rejectionReasons[leave.id] ?? ''} onChange={(event) => setRejectionReasons((current) => ({ ...current, [leave.id]: event.target.value }))} placeholder="Reason required to decline" maxLength={500} disabled={reviewingId === leave.id} />
                <Button size="sm" variant="outline" disabled={reviewingId === leave.id} onClick={() => void reviewLeave(leave, 'rejected')}><X data-icon="inline-start" /> Decline</Button>
                <Button size="sm" disabled={reviewingId === leave.id} onClick={() => void reviewLeave(leave, 'approved')}><Check data-icon="inline-start" /> Approve</Button>
              </div>
            )}
            {role === 'employee' && leave.status.toLowerCase() === 'pending' && (
              <div className="leave-actions is-owner">
                <Button size="sm" variant="outline" disabled={reviewingId === leave.id} onClick={() => void cancelLeave(leave)}>{reviewingId === leave.id ? 'Cancelling…' : 'Cancel request'}</Button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  )
}

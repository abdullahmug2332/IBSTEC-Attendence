'use client'

import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { CalendarDays, Check, ClipboardList, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Leave = { id: string; employeeId: string; employeeName?: string; type: string; startDate: string; endDate: string; reason: string; status: string; rejectionReason: string; createdAt: string }
type LeaveResponse = { leaves: Leave[]; error?: string }
type LeavePanelProps = { role: 'admin' | 'employee' }

async function fetcher(url: string): Promise<LeaveResponse> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
  const result = await response.json() as LeaveResponse
  if (!response.ok) throw new Error(result.error ?? 'Leave requests could not be loaded.')
  return result
}

export default function LeavePanel({ role }: LeavePanelProps) {
  const { data, error, isLoading, mutate } = useSWR<LeaveResponse>('/api/leaves', fetcher, { revalidateOnFocus: true })
  const [pending, setPending] = useState(false)
  const [rejecting, setRejecting] = useState('')
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const leaves = data?.leaves ?? []
  const pendingCount = leaves.filter((leave) => leave.status.toLowerCase() === 'pending').length

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    if (pending) return
    setPending(true)
    setFailure('')
    setMessage('')
    const payload = Object.fromEntries(new FormData(formElement).entries())
    try {
      const response = await fetch('/api/leaves', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      const result = await response.json() as { leave?: Leave; auditRecorded?: boolean; error?: string }
      if (!response.ok || !result.leave) throw new Error(result.error ?? 'Leave request could not be submitted.')
      formElement.reset()
      await mutate({ leaves: [result.leave, ...leaves] }, { revalidate: false })
      setMessage(result.auditRecorded === false ? 'Request submitted; audit logging needs administrator review.' : 'Your leave request was submitted.')
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : 'Leave request could not be submitted.')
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
    setRejecting(leave.id)
    setFailure('')
    setMessage('')
    try {
      const response = await fetch(`/api/leaves/${encodeURIComponent(leave.id)}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status, rejectionReason: reason }),
      })
      const result = await response.json() as { error?: string; auditRecorded?: boolean }
      if (!response.ok) throw new Error(result.error ?? 'Request could not be reviewed.')
      await mutate()
      setMessage(result.auditRecorded === false ? 'Decision saved; audit logging needs administrator review.' : `Request ${status}.`)
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : 'Request could not be reviewed.')
    } finally {
      setRejecting('')
    }
  }

  return (
    <section className="leave-panel" aria-labelledby="leave-title">
      <header className="leave-panel-heading"><div><p className="eyebrow">DAYMARK / TIME OFF</p><h1 id="leave-title">{role === 'admin' ? 'Leave requests' : 'My leave'}<span className="heading-period">.</span></h1><p className="page-subtitle">{role === 'admin' ? 'Review and record your team’s time-off requests.' : 'Request time off and follow its review status.'}</p></div>{role === 'admin' && <span className="leave-count">{pendingCount} pending</span>}</header>
      {role === 'employee' && <details className="employee-create leave-create"><summary><CalendarDays aria-hidden="true" /> Request time off</summary><form onSubmit={submitLeave} className="leave-form"><div className="leave-form-grid"><div className="employee-field"><label htmlFor="leave-type">Leave type</label><select id="leave-type" name="type" required disabled={pending}><option value="">Choose a type</option><option value="Annual">Annual</option><option value="Sick">Sick</option><option value="Unpaid">Unpaid</option><option value="Other">Other</option></select></div><div className="employee-field"><label htmlFor="leave-start">Start date</label><input id="leave-start" name="startDate" type="date" required disabled={pending} /></div><div className="employee-field"><label htmlFor="leave-end">End date</label><input id="leave-end" name="endDate" type="date" required disabled={pending} /></div><div className="employee-field leave-reason-field"><label htmlFor="leave-reason">Reason</label><textarea id="leave-reason" name="reason" minLength={3} maxLength={1000} required disabled={pending} /></div></div>{failure && <p className="employee-error" role="alert">{failure}</p>}<div className="employee-form-actions"><p>Requests that overlap an existing pending or approved leave are blocked.</p><Button type="submit" disabled={pending}>{pending ? 'Submitting…' : 'Submit request'}</Button></div></form></details>}
      {message && <p className="employee-success" role="status">{message}</p>}
      {failure && role === 'admin' && <p className="employee-error" role="alert">{failure}</p>}
      <div className="leave-list" aria-busy={isLoading}>
        {isLoading ? <p className="employee-state" role="status">Loading leave requests…</p> : error ? <p className="employee-state employee-error" role="alert">{error.message}</p> : leaves.length === 0 ? <div className="employee-state"><ClipboardList aria-hidden="true" /><strong>{role === 'admin' ? 'No leave requests yet' : 'No leave history yet'}</strong><span>{role === 'admin' ? 'New requests will appear here for review.' : 'Your submitted requests will appear here.'}</span></div> : leaves.map((leave) => (
          <article className="leave-item" key={leave.id}>
            <div className="leave-item-top"><div><span className="leave-type">{leave.type}</span><span className={`leave-status ${leave.status.toLowerCase()}`}>{leave.status}</span></div><span className="leave-dates">{leave.startDate} — {leave.endDate}</span></div>
            {role === 'admin' && <p className="leave-employee">{leave.employeeName ?? leave.employeeId} · {leave.employeeId}</p>}
            <p className="leave-reason">{leave.reason}</p>
            {leave.status.toLowerCase() === 'rejected' && leave.rejectionReason && <p className="leave-rejection"><strong>Reason for decline:</strong> {leave.rejectionReason}</p>}
            {role === 'admin' && leave.status.toLowerCase() === 'pending' && <div className="leave-actions"><label className="sr-only" htmlFor={`rejection-${leave.id}`}>Reason if declining {leave.employeeName ?? 'this request'}</label><input id={`rejection-${leave.id}`} value={rejectionReasons[leave.id] ?? ''} onChange={(event) => setRejectionReasons((current) => ({ ...current, [leave.id]: event.target.value }))} placeholder="Reason required to decline" maxLength={500} disabled={rejecting === leave.id} /><Button size="sm" variant="outline" disabled={rejecting === leave.id} onClick={() => void reviewLeave(leave, 'rejected')}><X data-icon="inline-start" /> Decline</Button><Button size="sm" disabled={rejecting === leave.id} onClick={() => void reviewLeave(leave, 'approved')}><Check data-icon="inline-start" /> Approve</Button></div>}
          </article>
        ))}
      </div>
    </section>
  )
}

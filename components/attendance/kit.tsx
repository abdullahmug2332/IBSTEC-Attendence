'use client'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Row, Settings } from '@/lib/calc'

export type Data = {
  me: Row; settings: Settings; today: string; time: string; month: string
  users: Row[]; attendance: Row[]; leaves: Row[]; holidays: Row[]
}
export class ApiError extends Error { constructor(message: string, public status: number, public code = '') { super(message) } }
export async function api<T = any>(path: string, method = 'GET', body?: object): Promise<T> {
  const res = await fetch(`/api/${path}`, { method, cache: 'no-store', ...(method === 'GET' ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }) })
    .catch(() => { throw new ApiError('No connection to the server. Check your internet.', 0) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(json.error ?? 'Something went wrong.', res.status, json.code)
  return json
}
export const formValues = (e: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter)) as Record<string, string>
export const niceDate = (d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  d ? new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`)) : '—'

export function Field({ label, hint, children, ...p }: { label: string; hint?: string; children?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label className="field"><span>{label}</span>{children ?? <input {...p} />}{hint && <small>{hint}</small>}</label>
}
/** A form that shows its own error and blocks double submits. */
export function Form({ submit, label, onSubmit, children, extra, className = '' }: { submit?: string; label?: string; onSubmit: (v: Record<string, string>) => Promise<unknown>; children: ReactNode; extra?: ReactNode; className?: string }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  return (
    <form className={`form ${className}`} aria-label={label} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError('')
      try { await onSubmit(formValues(e)) } catch (x) { setError((x as Error).message) } finally { setBusy(false) }
    }}>
      {children}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">{extra}<Button type="submit" disabled={busy}>{busy ? 'Please wait…' : submit ?? 'Save'}</Button></div>
    </form>
  )
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal() }, [])
  return (
    <dialog ref={ref} className="modal" aria-label={title} onClose={onClose}>
      <div className="modal-head"><h2>{title}</h2><Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button></div>
      {children}
    </dialog>
  )
}
const LABEL: Record<string, string> = { present: 'Present', late: 'Late', 'half-day': 'Half day', absent: 'Absent', leave: 'On leave', holiday: 'Holiday', off: 'Day off', pending: 'Not in yet', approved: 'Approved', rejected: 'Rejected', waiting: 'Pending' }
export const Badge = ({ s }: { s: string }) => (s ? <span className={`badge badge-${s}`}>{LABEL[s] ?? s}</span> : <span className="muted">—</span>)
export function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
  return (
    <div className="table-wrap surface"><table><thead><tr>{head.map((h, i) => <th key={i}>{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
      <tbody>{children.length ? children : <tr><td colSpan={head.length} className="table-empty">{empty}</td></tr>}</tbody></table></div>
  )
}
export function Heading({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub: string; children?: ReactNode }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}<span className="heading-period">.</span></h1><p className="page-subtitle">{sub}</p></div><div className="heading-actions">{children}</div></div>
}

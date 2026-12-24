'use client'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Eye, EyeOff, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Row, Settings } from '@/lib/calc'

export type Data = {
  me: Row; settings: Settings; today: string; now: string; time: string; month: string; seenAt: string; pushKey: string
  users: Row[]; attendance: Row[]; leaves: Row[]; holidays: Row[]; shifts: Row[]; teams: Row[]; corrections: Row[]; announcements: Row[]; notifications: Row[]
}
export type ViewProps = { data: Data; admin: boolean; act: (fn: () => Promise<any>, done?: string) => Promise<void>; setMonth: (m: string) => Promise<void>; go: (s: string) => void; open: (id: string) => void }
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
/** Password box with an eye button to show or hide the text. */
export function PasswordField({ label, hint, ...p }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false)
  return <Field label={label} hint={hint}><span className="pw"><input {...p} aria-label={label} type={show ? 'text' : 'password'} /><button type="button" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>{show ? <EyeOff /> : <Eye />}</button></span></Field>
}
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function DayPicker({ value }: { value: string }) {
  const [days, setDays] = useState(value.split(',').filter(Boolean))
  return <fieldset className="days"><legend>Working days</legend><input type="hidden" name="workingDays" value={days.join(',')} />{DAYS.map((d, i) => { const v = String(i), on = days.includes(v); return <label key={d} className={on ? 'day-on' : ''}><input type="checkbox" checked={on} onChange={() => setDays(on ? days.filter((x) => x !== v) : [...days, v])} />{d}</label> })}</fieldset>
}
export const when = (iso: string, timeZone: string) => (iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(new Date(iso)).replace(/\b[ap]m\b/, (x) => x.toUpperCase()) : '')
export function download(name: string, content: string, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
/** Builds a CSV. A leading quote stops Excel from running a name or note as a formula. */
export const csv = (rows: (string | number)[][]) => '\ufeff' + rows.map((r) => r.map((v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`).join(',')).join('\r\n')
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

/** A name that opens the employee page. It is a real link, so it can also open in a new tab. */
export const Person = ({ id, name, open }: { id: string; name: string; open: (id: string) => void }) => (
  <a className="person-link" href={`/employees/${id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(id) }}>{name}</a>
)

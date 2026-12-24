'use client'
import { useEffect, useState } from 'react'
import { Bell, Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Row } from '@/lib/calc'
import { Badge, DAYS, DayPicker, Field, Form, Heading, Modal, Table, api, niceDate, when, type ViewProps } from './kit'

export function CorrectionForm({ data, day, act, onClose }: ViewProps & { day: string; onClose: () => void }) {
  const [d, setD] = useState(day), r = data.attendance.find((a) => a.userId === data.me.id && a.date === d)
  return <Modal title="Request a correction" onClose={onClose}><Form submit="Send request" onSubmit={async (v) => { await api('corrections', 'POST', v); onClose(); await act(async () => {}, 'Request sent') }}>
    <Field label="Date" name="date" type="date" max={data.today} value={d} onChange={(e) => setD(e.target.value)} required />
    <div className="field-grid" key={d}><Field label="Correct check-in" name="checkIn" type="time" defaultValue={r?.checkIn} required /><Field label="Correct check-out" name="checkOut" type="time" defaultValue={r?.checkOut} /></div>
    <Field label="Reason"><textarea name="reason" rows={3} maxLength={500} placeholder="I forgot to check out" required /></Field></Form></Modal>
}
export function Corrections(p: ViewProps) {
  const { data, admin, act } = p, [open, setOpen] = useState(false)
  const set = (c: Row, status: string) => act(() => api(`corrections/${c.id}`, 'PATCH', { status }), `Request ${status}`)
  return (
    <>
      <Heading eyebrow="REQUESTS" title="Corrections" sub={admin ? 'Approve a request to update the attendance record.' : 'Forgot to check in or out? Ask your admin to fix it.'}><Button onClick={() => setOpen(true)}><Plus /> Request correction</Button></Heading>
      <Table head={['Employee', 'Date', 'Now', 'Requested', 'Reason', 'Status', '']} empty="No correction requests yet.">{[...data.corrections].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending')).map((c) => {
        const now = data.attendance.find((a) => a.userId === c.userId && a.date === c.date)
        return <tr key={c.id}><td><strong>{c.employee}</strong></td><td>{niceDate(c.date)}</td><td>{now ? `${now.checkIn} to ${now.checkOut || '—'}` : '—'}</td><td>{c.checkIn} to {c.checkOut || '—'}</td><td className="cell-wrap">{c.reason}</td><td><Badge s={c.status === 'pending' ? 'waiting' : c.status} />{c.decidedBy && <small>by {c.decidedBy}</small>}</td>
          <td className="cell-actions">{admin && c.status === 'pending' && <><Button variant="outline" size="sm" onClick={() => set(c, 'approved')}><Check /> Approve</Button><Button variant="ghost" size="sm" onClick={() => set(c, 'rejected')}><X /> Reject</Button></>}
            {(admin || c.status === 'pending') && <Button variant="ghost" size="icon" aria-label="Delete request" onClick={() => confirm('Delete this request?') && act(() => api(`corrections/${c.id}`, 'DELETE'), 'Request deleted')}><Trash2 /></Button>}</td></tr>
      })}</Table>
      {open && <CorrectionForm {...p} day={data.today} onClose={() => setOpen(false)} />}
    </>
  )
}
export function Shifts({ data, act }: ViewProps) {
  const [edit, setEdit] = useState<Row | null>(null), s = data.settings
  return (
    <>
      <Heading eyebrow="TIMINGS" title="Shifts" sub="Create working hours, then choose a shift for each employee."><Button onClick={() => setEdit({})}><Plus /> Add shift</Button></Heading>
      <Table head={['Shift', 'Hours', 'Working days', 'Grace', 'Employees', '']} empty="">{[
        <tr key="office"><td><strong>Office hours</strong><small>Default. Change it in Settings.</small></td><td>{s.officeStart} to {s.officeEnd}</td><td>{s.workingDays.split(',').map((d) => DAYS[+d]).join(', ')}</td><td>{s.graceMinutes} min</td><td>{data.users.filter((u) => u.active === 'yes' && !u.shiftId).length}</td><td /></tr>,
        ...data.shifts.map((x) => <tr key={x.id}><td><strong>{x.name}</strong></td><td>{x.start} to {x.end}</td><td>{x.workingDays.split(',').map((d) => DAYS[+d]).join(', ')}</td><td>{x.graceMinutes} min</td><td>{data.users.filter((u) => u.active === 'yes' && u.shiftId === x.id).length}</td>
          <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit ${x.name}`} onClick={() => setEdit(x)}><Pencil /></Button><Button variant="ghost" size="icon" aria-label={`Delete ${x.name}`} onClick={() => confirm(`Delete the shift "${x.name}"?`) && act(() => api(`shifts/${x.id}`, 'DELETE'), 'Shift deleted')}><Trash2 /></Button></td></tr>)]}</Table>
      {edit && <Modal title={edit.id ? 'Edit shift' : 'Add shift'} onClose={() => setEdit(null)}><Form onSubmit={async (v) => { await api(edit.id ? `shifts/${edit.id}` : 'shifts', edit.id ? 'PATCH' : 'POST', v); setEdit(null); await act(async () => {}, 'Shift saved') }}>
        <Field label="Shift name" name="name" defaultValue={edit.name} placeholder="Night shift" required />
        <div className="field-grid"><Field label="Start" name="start" type="time" defaultValue={edit.start ?? '21:00'} required /><Field label="End" name="end" type="time" defaultValue={edit.end ?? '06:00'} hint="Can be after midnight." required />
          <Field label="Grace minutes" name="graceMinutes" type="number" min={0} max={240} defaultValue={edit.graceMinutes ?? s.graceMinutes} required /><Field label="Half-day hours" name="halfDayHours" type="number" min={0} max={12} step="0.5" defaultValue={edit.halfDayHours ?? s.halfDayHours} required /></div>
        <DayPicker value={edit.workingDays ?? s.workingDays} /></Form></Modal>}
    </>
  )
}
export function Announcements({ data, admin, act }: ViewProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Heading eyebrow="NEWS" title="Announcements" sub={admin ? 'Every active employee gets an alert.' : 'News from your company.'}>{admin && <Button onClick={() => setOpen(true)}><Plus /> New announcement</Button>}</Heading>
      <div className="stack narrow">{data.announcements.map((a) => <article className="surface post" key={a.id}><div className="post-head"><h2>{a.title}</h2>{admin && <Button variant="ghost" size="icon" aria-label={`Delete ${a.title}`} onClick={() => confirm('Delete this announcement?') && act(() => api(`announcements/${a.id}`, 'DELETE'), 'Announcement deleted')}><Trash2 /></Button>}</div><p>{a.body}</p><small className="muted">{a.createdBy}, {when(a.createdAt, data.settings.timezone)}</small></article>)}
        {!data.announcements.length && <p className="surface table-empty">No announcements yet.</p>}</div>
      {open && <Modal title="New announcement" onClose={() => setOpen(false)}><Form submit="Post" onSubmit={async (v) => { await api('announcements', 'POST', v); setOpen(false); await act(async () => {}, 'Announcement posted') }}>
        <Field label="Title" name="title" maxLength={120} required /><Field label="Message"><textarea name="body" rows={5} maxLength={2000} required /></Field></Form></Modal>}
    </>
  )
}
export function AuditLog({ data }: ViewProps) {
  const [rows, setRows] = useState<Row[] | null>(null), [err, setErr] = useState('')
  useEffect(() => { api<Row[]>('audit').then(setRows).catch((e) => setErr(e.message)) }, [data.now])
  return <><Heading eyebrow="SECURITY" title="Activity log" sub="Who changed what. The latest 300 entries." />{err && <p className="form-error">{err}</p>}
    <Table head={['Time', 'Admin', 'Action']} empty={rows ? 'Nothing logged yet.' : 'Loading…'}>{(rows ?? []).map((r) => <tr key={r.id}><td>{when(r.createdAt, data.settings.timezone)}</td><td>{r.actor}</td><td className="cell-wrap" style={{ maxWidth: 640 }}>{r.action}</td></tr>)}</Table></>
}
export function Alerts({ data, act, go }: ViewProps) {
  const [open, setOpen] = useState(false), [perm, setPerm] = useState('')
  const [line, setLine] = useState('')
  const fresh = data.notifications.filter((n) => n.createdAt > data.seenAt).length
  useEffect(() => { setPerm('Notification' in window ? Notification.permission : 'none') }, [])
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [open])
  return (
    <div className="panel-wrap" onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false) }}>
      <Button variant="ghost" size="icon" className="bell" aria-label={`Notifications, ${fresh} new`} aria-expanded={open} onClick={() => { setOpen(!open); if (!open) { setLine(data.seenAt); if (fresh) act(() => api('seen', 'POST')) } }}><Bell />{fresh > 0 && <i>{fresh > 9 ? '9+' : fresh}</i>}</Button>
      {open && <div className="alerts" role="region" aria-label="Notifications"><header>Notifications{perm === 'default' && <Button size="xs" variant="outline" onClick={() => Notification.requestPermission().then(setPerm)}>Turn on pop-ups</Button>}</header>
        {data.notifications.map((n) => <button key={n.id} className={n.createdAt > line ? 'new' : ''} onClick={() => { setOpen(false); go(n.page) }}><strong>{n.title}</strong><span>{n.body}</span><small>{when(n.createdAt, data.settings.timezone)}</small></button>)}
        {!data.notifications.length && <p className="muted">No notifications yet.</p>}</div>}
    </div>
  )
}

'use client'
import { useEffect, useState } from 'react'
import { Bell, Check, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { range12, time12, type Row } from '@/lib/calc'
import { canPush, connectPush } from './device'
import { Audience, TimeField } from './fields'
import { Badge, Field, Form, Heading, Modal, Table, api, niceDate, when, type ViewProps } from './kit'

export function CorrectionForm({ data, day, act, onClose }: ViewProps & { day: string; onClose: () => void }) {
  const [d, setD] = useState(day), r = data.attendance.find((a) => a.userId === data.me.id && a.date === d)
  return <Modal title="Request a correction" onClose={onClose}><Form submit="Send request" onSubmit={async (v) => { await api('corrections', 'POST', v); onClose(); await act(async () => {}, 'Request sent') }}>
    <Field label="Date" name="date" type="date" max={data.today} value={d} onChange={(e) => setD(e.target.value)} required />
    <div className="field-grid" key={d}><TimeField label="Correct check-in" name="checkIn" defaultValue={r?.checkIn} required /><TimeField label="Correct check-out" name="checkOut" defaultValue={r?.checkOut} /></div>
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
        return <tr key={c.id}><td><strong>{c.employee}</strong></td><td>{niceDate(c.date)}</td><td>{now ? (now.checkOut ? range12(now.checkIn, now.checkOut) : `${time12(now.checkIn)} to —`) : '—'}</td><td>{time12(c.checkIn)} to {time12(c.checkOut) || '—'}</td><td className="cell-wrap">{c.reason}</td><td><Badge s={c.status === 'pending' ? 'waiting' : c.status} />{c.decidedBy && <small>by {c.decidedBy}</small>}</td>
          <td className="cell-actions">{admin && c.status === 'pending' && <><Button variant="outline" size="sm" onClick={() => set(c, 'approved')}><Check /> Approve</Button><Button variant="ghost" size="sm" onClick={() => set(c, 'rejected')}><X /> Reject</Button></>}
            {(admin || c.status === 'pending') && <Button variant="ghost" size="icon" aria-label="Delete request" onClick={() => confirm('Delete this request?') && act(() => api(`corrections/${c.id}`, 'DELETE'), 'Request deleted')}><Trash2 /></Button>}</td></tr>
      })}</Table>
      {open && <CorrectionForm {...p} day={data.today} onClose={() => setOpen(false)} />}
    </>
  )
}
export function Announcements({ data, admin, act }: ViewProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Heading eyebrow="NEWS" title="Announcements" sub={admin ? 'Send news to everyone or to one team. They get an alert.' : 'News from your company.'}>{admin && <Button onClick={() => setOpen(true)}><Plus /> New announcement</Button>}</Heading>
      <div className="stack narrow">{data.announcements.map((a) => <article className="surface post" key={a.id}><div className="post-head"><h2>{a.title}</h2>{admin && <Button variant="ghost" size="icon" aria-label={`Delete ${a.title}`} onClick={() => confirm('Delete this announcement?') && act(() => api(`announcements/${a.id}`, 'DELETE'), 'Announcement deleted')}><Trash2 /></Button>}</div><p>{a.body}</p><small className="muted">{admin && `For ${a.teamId ? data.teams.find((t) => t.id === a.teamId)?.name ?? 'a team' : 'everyone'} · `}{a.createdBy}, {when(a.createdAt, data.settings.timezone)}</small></article>)}
        {!data.announcements.length && <p className="surface table-empty">No announcements yet.</p>}</div>
      {open && <Modal title="New announcement" onClose={() => setOpen(false)}><Form submit="Post" onSubmit={async (v) => { await api('announcements', 'POST', v); setOpen(false); await act(async () => {}, 'Announcement posted') }}>
        <Audience teams={data.teams} /><Field label="Title" name="title" maxLength={120} required /><Field label="Message"><textarea name="body" rows={5} maxLength={2000} required /></Field></Form></Modal>}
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
      {open && <div className="alerts" role="region" aria-label="Notifications"><header>Notifications{perm === 'default' && <Button size="xs" variant="outline" onClick={() => Notification.requestPermission().then((r) => { setPerm(r); if (r === 'granted') act(() => connectPush(data.pushKey), 'Alerts are on for this device') })}>Turn on alerts</Button>}</header>
        {perm === 'denied' && <p className="muted">Alerts are blocked. Allow notifications for this site in your browser settings.</p>}{perm === 'granted' && !canPush() && <p className="muted">This browser shows alerts only while the app is open.</p>}
        {data.notifications.map((n) => <button key={n.id} className={n.createdAt > line ? 'new' : ''} onClick={() => { setOpen(false); go(n.page) }}><strong>{n.title}</strong><span>{n.body}</span><small>{when(n.createdAt, data.settings.timezone)}</small></button>)}
        {!data.notifications.length && <p className="muted">No notifications yet.</p>}</div>}
    </div>
  )
}

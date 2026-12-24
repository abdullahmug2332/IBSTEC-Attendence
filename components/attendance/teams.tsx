'use client'
import { useState } from 'react'
import { Clock3, Moon, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { hours, parseBreaks, range12, span, type Row } from '@/lib/calc'
import { RuleFields, TimeField } from './fields'
import { DAYS, Field, Form, Heading, Modal, api, type ViewProps } from './kit'

const dayText = (v: string) => { const d = v.split(','); return d.length === 7 ? 'Every day' : d.map((x) => DAYS[+x]).join(', ') }
const breakText = (v: string) => parseBreaks(v).map((b) => `${b.name} ${range12(b.start, b.end)}`).join(' · ') || 'No breaks'
const clockAdd = (t: string, h: number) => { const m = (Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }

export function Teams({ data, act }: ViewProps) {
  const s = data.settings, office: Row = { start: s.officeStart, end: s.officeEnd, graceMinutes: s.graceMinutes, halfDayHours: s.halfDayHours, workingDays: s.workingDays, breaks: s.breaks }
  const [team, setTeam] = useState<Row | null>(null), [shift, setShift] = useState<Row | null>(null), [cover, setCover] = useState<Row | null>(null), [people, setPeople] = useState<Row | null>(null)
  const staff = data.users.filter((u) => u.active === 'yes')
  const save = (path: string, id: string | undefined, close: () => void, done: string) => async (v: Record<string, string>) => { await api(id ? `${path}/${id}` : path, id ? 'PATCH' : 'POST', v); close(); await act(async () => {}, done) }
  const shiftRow = (x: Row) => <li key={x.id}><span><strong>{x.name}</strong><small>{range12(x.start, x.end)} ({hours(span(x.start, x.end))}) · {dayText(x.workingDays)} · {x.graceMinutes} min grace</small><small>{breakText(x.breaks)}</small><small>{staff.filter((u) => u.shiftId === x.id).map((u) => u.name).join(', ') || 'Nobody assigned'}</small></span>
    <span className="row-actions"><Button variant="ghost" size="icon" aria-label={`Edit ${x.name}`} onClick={() => setShift(x)}><Pencil /></Button><Button variant="ghost" size="icon" aria-label={`Delete ${x.name}`} onClick={() => confirm(`Delete the shift "${x.name}"?`) && act(() => api(`shifts/${x.id}`, 'DELETE'), 'Shift deleted')}><Trash2 /></Button></span></li>
  const shared = data.shifts.filter((x) => !x.teamId)
  return (
    <>
      <Heading eyebrow="ORGANIZATION" title="Teams" sub="Each team has its own hours, breaks, shifts, holidays and announcements."><Button onClick={() => setTeam({ ...office })}><Plus /> Add team</Button></Heading>
      <div className="stack">
        {data.teams.map((t) => { const list = data.shifts.filter((x) => x.teamId === t.id), members = staff.filter((u) => u.teamId === t.id), idle = list.length ? members.filter((u) => !u.shiftId) : []
          return <section className="surface" key={t.id} aria-label={t.name}><div className="surface-header"><div><h2>{t.name}</h2><p>{members.length} active member{members.length === 1 ? '' : 's'} · {range12(t.start, t.end)} · {dayText(t.workingDays)} · {t.graceMinutes} min grace{t.place === 'anywhere' && ' · Can check in from anywhere'}</p><p>{breakText(t.breaks)}</p></div>
            <span className="row-actions"><Button variant="outline" size="sm" onClick={() => setPeople(t)}>Members</Button><Button variant="ghost" size="icon" aria-label={`Edit team ${t.name}`} onClick={() => setTeam(t)}><Pencil /></Button><Button variant="ghost" size="icon" aria-label={`Delete team ${t.name}`} onClick={() => confirm(`Delete the team "${t.name}" with its shifts, holidays and announcements?`) && act(() => api(`teams/${t.id}`, 'DELETE'), 'Team deleted')}><Trash2 /></Button></span></div>
            <ul className="list">{list.map(shiftRow)}{!list.length && <li className="muted">No shifts. Everyone works the team hours.</li>}</ul>
            {idle.length > 0 && <p className="remind" style={{ margin: '0 16px 12px' }}>No shift yet, so team hours are used: {idle.map((u) => u.name).join(', ')}</p>}
            <div className="card-foot"><Button size="sm" variant="outline" onClick={() => setShift({ ...t, id: '', name: '', teamId: t.id })}><Plus /> Add shift</Button><Button size="sm" variant="outline" onClick={() => setCover(t)}><Moon /> Set up 24-hour cover</Button></div></section> })}
        {!data.teams.length && <p className="surface table-empty">No teams yet. Until you add one, everyone follows the office hours in Settings.</p>}
        <section className="surface"><div className="surface-header"><div><h2>Office hours</h2><p>For people without a team or shift: {range12(office.start, office.end)} · {dayText(office.workingDays)}</p><p>{breakText(office.breaks)}. Change it in Settings.</p></div><Clock3 className="muted" /></div>
          {shared.length > 0 && <ul className="list">{shared.map(shiftRow)}</ul>}<div className="card-foot"><Button size="sm" variant="outline" onClick={() => setShift({ ...office, name: '', teamId: '' })}><Plus /> Add shift for any team</Button></div></section>
      </div>
      {team && <Modal title={team.id ? 'Edit team' : 'Add team'} onClose={() => setTeam(null)}><Form onSubmit={save('teams', team.id, () => setTeam(null), 'Team saved')}>
        <Field label="Team name" name="name" defaultValue={team.name} maxLength={60} placeholder="Customer support" required /><RuleFields from={team} />
        <Field label="Where can this team check in?"><select name="place" defaultValue={team.place}><option value="">Follow the check-in rules in Settings</option><option value="anywhere">Anywhere (remote team)</option></select></Field>
        <div className="field-grid three"><Field label="Annual leave" name="quotaAnnual" type="number" min={0} max={366} defaultValue={team.quotaAnnual} placeholder={s.quotaAnnual} /><Field label="Sick leave" name="quotaSick" type="number" min={0} max={366} defaultValue={team.quotaSick} placeholder={s.quotaSick} /><Field label="Casual leave" name="quotaCasual" type="number" min={0} max={366} defaultValue={team.quotaCasual} placeholder={s.quotaCasual} /></div><p className="muted small" style={{ margin: 0 }}>Leave these empty to use the company allowance.</p></Form></Modal>}
      {shift && <Modal title={shift.id ? 'Edit shift' : 'Add shift'} onClose={() => setShift(null)}><Form onSubmit={save('shifts', shift.id, () => setShift(null), 'Shift saved')}>
        <input type="hidden" name="teamId" value={shift.teamId} /><Field label="Shift name" name="name" defaultValue={shift.name} maxLength={60} placeholder="Night shift" required /><RuleFields from={shift} /></Form></Modal>}
      {cover && <Modal title={`24-hour cover: ${cover.name}`} onClose={() => setCover(null)}><Form submit="Create shifts" onSubmit={async (v) => {
        const n = Number(v.count), names = n === 2 ? ['Day shift', 'Night shift'] : ['Morning shift', 'Evening shift', 'Night shift'], length = 24 / n
        for (let i = 0; i < n; i++) { const start = clockAdd(v.first, i * length); await api('shifts', 'POST', { name: names[i], start, end: clockAdd(start, length), workingDays: '0,1,2,3,4,5,6', graceMinutes: cover.graceMinutes, halfDayHours: cover.halfDayHours, breaks: '[]', teamId: cover.id }) }
        setCover(null); await act(async () => {}, 'Shifts created. Now assign the members.') }}>
        <Field label="Shifts in one day"><select name="count"><option value="2">2 shifts of 12 hours</option><option value="3">3 shifts of 8 hours</option></select></Field><TimeField label="First shift starts" name="first" defaultValue="08:00" required />
        <p className="note">The shifts run every day. Give each person their own days off under Employees. Then add breaks by editing each shift.</p></Form></Modal>}
      {people && <Modal title={`Members: ${people.name}`} onClose={() => setPeople(null)}><Members team={people} data={data} act={act} /></Modal>}
    </>
  )
}
function Members({ team, data, act }: Pick<ViewProps, 'data' | 'act'> & { team: Row }) {
  const [busy, setBusy] = useState(false), options = data.shifts.filter((x) => !x.teamId || x.teamId === team.id)
  const move = async (u: Row, teamId: string, shiftId: string) => { setBusy(true); await act(() => api(`users/${u.id}`, 'PATCH', { ...u, teamId, shiftId }), `${u.name} updated`); setBusy(false) }
  return <ul className="list" style={{ padding: 0 }}>{data.users.filter((u) => u.active === 'yes').sort((a, b) => Number(b.teamId === team.id) - Number(a.teamId === team.id)).map((u) => { const here = u.teamId === team.id, other = data.teams.find((t) => t.id === u.teamId)
    return <li key={u.id}><label className="check"><input type="checkbox" checked={here} disabled={busy} onChange={() => move(u, here ? '' : team.id, '')} /><span><strong>{u.name}</strong>{!here && other && <small>Now in {other.name}</small>}</span></label>
      {here && options.length > 0 && <select className="filter" style={{ margin: 0 }} aria-label={`Shift of ${u.name}`} value={u.shiftId} disabled={busy} onChange={(e) => move(u, team.id, e.target.value)}><option value="">Team hours</option>{options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</li> })}</ul>
}

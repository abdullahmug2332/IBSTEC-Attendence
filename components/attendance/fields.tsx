'use client'
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { parseBreaks, type Break, type Row } from '@/lib/calc'
import { DayPicker, Field } from './kit'

const two = (n: number) => String(n).padStart(2, '0')
/** Time picker that always shows AM and PM, whatever the language of the browser is. The form value is 24-hour text. */
export function TimeField({ label, name, defaultValue = '', required, hint, onChange }: { label: string; name?: string; defaultValue?: string; required?: boolean; hint?: string; onChange?: (v: string) => void }) {
  const [v, setV] = useState(defaultValue)
  const h24 = v ? Number(v.slice(0, 2)) : -1, hour = h24 < 0 ? '' : String(h24 % 12 || 12), minute = v ? v.slice(3, 5) : '00', half = h24 >= 12 ? 'PM' : 'AM'
  const set = (h: string, m: string, p: string) => { const t = h ? `${two((Number(h) % 12) + (p === 'PM' ? 12 : 0))}:${m}` : ''; setV(t); onChange?.(t) }
  return (
    <div className="field" role="group" aria-label={label}><span>{label}</span><div className="time-field">
      <select aria-label={`${label}, hour`} value={hour} required={required} onChange={(e) => set(e.target.value, minute, half)}><option value="">--</option>{Array.from({ length: 12 }, (_, i) => <option key={i}>{i + 1}</option>)}</select>
      <select aria-label={`${label}, minute`} value={minute} disabled={!hour} onChange={(e) => set(hour, e.target.value, half)}>{Array.from({ length: 60 }, (_, i) => <option key={i}>{two(i)}</option>)}</select>
      <select aria-label={`${label}, AM or PM`} value={half} disabled={!hour} onChange={(e) => set(hour, minute, e.target.value)}><option>AM</option><option>PM</option></select></div>
      {name && <input type="hidden" name={name} value={v} />}{hint && <small>{hint}</small>}</div>
  )
}
/** Any number of breaks. They start and end by the clock; employees only see them. */
export function BreakEditor({ value }: { value?: string }) {
  const [list, setList] = useState(() => parseBreaks(value).map((b, i) => ({ ...b, k: i })))
  const [next, setNext] = useState(list.length)
  const put = (k: number, p: Partial<Break>) => setList((l) => l.map((b) => (b.k === k ? { ...b, ...p } : b)))
  return (
    <fieldset className="breaks"><legend>Break times</legend>
      <input type="hidden" name="breaks" value={JSON.stringify(list.map(({ k: _k, ...b }) => b))} />
      {!list.length && <p className="muted" style={{ margin: 0 }}>No breaks. Add one or more.</p>}
      {list.map((b, i) => <div className="break-row" key={b.k}>
        <Field label={`Break ${i + 1} name`} value={b.name} maxLength={40} required onChange={(e) => put(b.k, { name: e.target.value })} />
        <TimeField label="Starts" defaultValue={b.start} required onChange={(start) => put(b.k, { start })} /><TimeField label="Ends" defaultValue={b.end} required onChange={(end) => put(b.k, { end })} />
        <label className="check"><input type="checkbox" checked={Boolean(b.paid)} onChange={(e) => put(b.k, { paid: e.target.checked })} /> Paid (counts as work)</label>
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${b.name || 'break'}`} onClick={() => setList(list.filter((x) => x.k !== b.k))}><Trash2 /></Button></div>)}
      <div><Button type="button" size="sm" variant="outline" disabled={list.length >= 12} onClick={() => { setList([...list, { k: next, name: list.length ? 'Tea break' : 'Lunch', start: '', end: '' }]); setNext(next + 1) }}><Plus /> Add break</Button></div>
    </fieldset>
  )
}
export function RuleFields({ from }: { from: Row }) {
  return <><div className="field-grid"><TimeField label="Start" name="start" defaultValue={from.start} required /><TimeField label="End" name="end" defaultValue={from.end} hint="Can be after midnight." required />
    <Field label="Grace minutes" name="graceMinutes" type="number" min={0} max={240} defaultValue={from.graceMinutes} hint="Later than this counts as late." required /><Field label="Half-day hours" name="halfDayHours" type="number" min={0} max={12} step="0.5" defaultValue={from.halfDayHours} hint="Less work than this is a half day." required /></div>
    <DayPicker value={from.workingDays} /><BreakEditor value={from.breaks} /></>
}
export function Audience({ teams, label = 'For' }: { teams: Row[]; label?: string }) {
  return <Field label={label}><select name="teamId"><option value="">Everyone</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
}
export function TeamFilter({ teams, value, onChange, all = 'All teams' }: { teams: Row[]; value: string; onChange: (v: string) => void; all?: string }) {
  return teams.length ? <select className="filter" aria-label="Team" value={value} onChange={(e) => onChange(e.target.value)}><option value="">{all}</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}{all === 'All teams' && <option value="none">No team</option>}</select> : null
}
export const inTeam = (u: Row, f: string) => !f || (f === 'none' ? !u.teamId : u.teamId === f)

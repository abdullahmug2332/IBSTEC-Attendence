'use client'
import { useEffect, useState } from 'react'
import { Download, MapPin, Monitor, Moon, RotateCcw, Sun, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError, DayPicker, Field, Form, Heading, Modal, PasswordField, api, download, type ViewProps } from './kit'
import { BreakEditor, TimeField } from './fields'
import { StorageFields, storageBody, type StorageInfo } from './storage-form'
import { applyCompany, myTheme, previewAccent, setMyTheme, type Theme } from './theme'

const COLORS = [['Teal', '#276b72'], ['Blue', '#2459c4'], ['Indigo', '#4b3fb5'], ['Purple', '#7b3aa8'], ['Pink', '#b02a68'], ['Red', '#b3322c'], ['Orange', '#b4530f'], ['Green', '#2c7a43'], ['Slate', '#475569']]
const THEMES = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'Same as device', Monitor]] as const
const TABS = ['Office rules', 'Appearance', 'Check-in rules', 'Leave allowance', 'Data storage', 'Backup and reset']

export function ThemeModal({ onClose }: { onClose: () => void }) {
  const [t, setT] = useState<Theme | ''>(myTheme())
  const pick = (v: Theme | '') => { setT(v); setMyTheme(v) }
  return <Modal title="Appearance on this device" onClose={onClose}><div className="choice-row" role="radiogroup" aria-label="Theme">{THEMES.map(([id, name, Icon]) => <label key={id} className={`choice ${t === id ? 'choice-on' : ''}`}><input type="radio" name="t" checked={t === id} onChange={() => pick(id)} /><Icon /><strong>{name}</strong></label>)}</div>
    <div className="form-actions" style={{ marginTop: 14 }}><Button variant="ghost" onClick={() => pick('')} disabled={!t}>Use company default</Button><Button onClick={onClose}>Done</Button></div></Modal>
}
async function smallLogo(file: File) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('This picture cannot be read. Use a PNG or JPG file.') })
  const k = Math.min(1, 128 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  const png = c.toDataURL('image/png')
  return png.length < 45000 ? png : c.toDataURL('image/jpeg', 0.8)
}

export function SettingsView(p: ViewProps) {
  const [tab, setTab] = useState(TABS[0])
  return <><Heading eyebrow="CONFIGURATION" title="Settings" sub="Rules, colors, storage and data." />
    <div className="tabs" role="tablist">{TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'tab-on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
    <div className="narrow" role="tabpanel" aria-label={tab}>
      {tab === TABS[0] && <Office {...p} />}{tab === TABS[1] && <Appearance {...p} />}{tab === TABS[2] && <CheckRules {...p} />}{tab === TABS[3] && <Quotas {...p} />}{tab === TABS[4] && <Storage {...p} />}{tab === TABS[5] && <DataTools {...p} />}
    </div></>
}
const saver = (act: ViewProps['act']) => async (v: object) => { await api('settings', 'POST', v); await act(async () => {}, 'Settings saved') }

function Office({ data, act }: ViewProps) {
  const s = data.settings
  return <section className="surface"><div className="surface-header"><div><h2>Office rules</h2><p>Used for people without a team or shift. Past records keep their status.</p></div></div><Form onSubmit={saver(act)}>
    <div className="field-grid"><Field label="Company name" name="companyName" defaultValue={s.companyName} required /><Field label="Time zone" name="timezone" defaultValue={s.timezone} required />
      <TimeField label="Office start" name="officeStart" defaultValue={s.officeStart} required /><TimeField label="Office end" name="officeEnd" defaultValue={s.officeEnd} required />
      <Field label="Grace minutes" name="graceMinutes" type="number" min={0} max={240} defaultValue={s.graceMinutes} hint="Later than this counts as late." required /><Field label="Half-day hours" name="halfDayHours" type="number" min={0} max={12} step="0.5" defaultValue={s.halfDayHours} hint="Less work than this counts as a half day." required /></div>
    <DayPicker value={s.workingDays} /><BreakEditor value={s.breaks} />
    <Field label="Alert admins when team breaks start and end"><select name="notifyBreaks" defaultValue={s.notifyBreaks}><option value="yes">Yes</option><option value="no">No</option></select></Field>
    <Field label="Alert admins at every check-in and check-out"><select name="notifyCheckins" defaultValue={s.notifyCheckins}><option value="yes">Yes</option><option value="no">No</option></select></Field></Form></section>
}
function Appearance({ data, act }: ViewProps) {
  const s = data.settings, [accent, setAccent] = useState(s.accent), [theme, setTheme] = useState(s.defaultTheme), [logo, setLogo] = useState(s.logo), [err, setErr] = useState('')
  useEffect(() => () => applyCompany(s.accent, s.defaultTheme), [s.accent, s.defaultTheme]) // drop an unsaved preview
  const pick = (c: string) => { setAccent(c); previewAccent(c) }
  return <section className="surface"><div className="surface-header"><div><h2>Appearance</h2><p>For the whole company. Each person can still choose light or dark for their own device.</p></div></div><Form onSubmit={() => saver(act)({ accent, defaultTheme: theme, logo })}>
    <div className="field"><span>Main color</span><div className="swatches">{COLORS.map(([n, c]) => <button type="button" key={c} aria-label={n} title={n} aria-pressed={accent === c} className={accent === c ? 'swatch-on' : ''} style={{ background: c }} onClick={() => pick(c)} />)}<label className="field"><input type="color" aria-label="Custom color" title="Custom color" value={accent} onChange={(e) => pick(e.target.value)} /></label></div></div>
    <div className="field"><span>Default theme</span><div className="choice-row" role="radiogroup" aria-label="Default theme">{THEMES.map(([id, name, Icon]) => <label key={id} className={`choice ${theme === id ? 'choice-on' : ''}`}><input type="radio" name="theme" checked={theme === id} onChange={() => setTheme(id)} /><Icon /><strong>{name}</strong></label>)}</div></div>
    <Field label="Company logo" hint={err || 'PNG or JPG. It is made smaller automatically.'}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) smallLogo(f).then((l) => { setLogo(l); setErr('') }, (x) => setErr(x.message)) }} /></Field>
    {logo && <div className="check"><img className="brand-logo" src={logo} alt="Logo preview" /><Button type="button" size="sm" variant="ghost" onClick={() => setLogo('')}>Remove logo</Button></div>}</Form></section>
}
function CheckRules({ data, act }: ViewProps) {
  const s = data.settings, [ip, setIp] = useState(''), [list, setList] = useState(s.ipAllow), [pos, setPos] = useState({ lat: s.geoLat, lng: s.geoLng }), [msg, setMsg] = useState('')
  useEffect(() => { api('ip').then((r) => setIp(r.ip)).catch(() => {}) }, [])
  return <section className="surface"><div className="surface-header"><div><h2>Where employees can check in</h2><p>Applies to everyone, admins included, except teams set to check in from anywhere.</p></div></div><Form onSubmit={saver(act)}>
    <Field label="Only from the office internet (IP address)"><select name="ipEnabled" defaultValue={s.ipEnabled}><option value="no">Off</option><option value="yes">On</option></select></Field>
    <Field label="Allowed IP addresses" hint={`Separate with commas. A range such as 203.0.113.0/24 also works. Your address now: ${ip || 'unknown'}`} name="ipAllow" value={list} onChange={(e) => setList(e.target.value)} />
    {ip && !list.includes(ip) && <div><Button type="button" size="sm" variant="outline" onClick={() => setList(list ? `${list}, ${ip}` : ip)}>Add my address</Button></div>}
    <Field label="Only near the office (location)" hint="The browser asks each person for permission. Needs HTTPS. A skilled user can fake a location, so use it together with the IP rule."><select name="geoEnabled" defaultValue={s.geoEnabled}><option value="no">Off</option><option value="yes">On</option></select></Field>
    <div className="field-grid"><Field label="Office latitude" name="geoLat" inputMode="decimal" value={pos.lat} onChange={(e) => setPos({ ...pos, lat: e.target.value })} /><Field label="Office longitude" name="geoLng" inputMode="decimal" value={pos.lng} onChange={(e) => setPos({ ...pos, lng: e.target.value })} /><Field label="Allowed distance (meters)" name="geoRadius" type="number" min={20} max={10000} defaultValue={s.geoRadius} required /></div>
    <div><Button type="button" size="sm" variant="outline" onClick={() => { setMsg('Finding your location…'); navigator.geolocation?.getCurrentPosition((g) => { setPos({ lat: g.coords.latitude.toFixed(6), lng: g.coords.longitude.toFixed(6) }); setMsg(`Found, accurate to about ${Math.round(g.coords.accuracy)} m.`) }, () => setMsg('Location is blocked in this browser.')) }}><MapPin /> Use my current location</Button> <span className="muted small">{msg}</span></div></Form></section>
}
function Quotas({ data, act }: ViewProps) {
  const s = data.settings
  return <section className="surface"><div className="surface-header"><div><h2>Leave allowance</h2><p>Paid days for each person in a calendar year. 0 means no limit is shown.</p></div></div><Form onSubmit={saver(act)}><div className="field-grid"><Field label="Annual leave" name="quotaAnnual" type="number" min={0} max={366} defaultValue={s.quotaAnnual} required /><Field label="Sick leave" name="quotaSick" type="number" min={0} max={366} defaultValue={s.quotaSick} required /><Field label="Casual leave" name="quotaCasual" type="number" min={0} max={366} defaultValue={s.quotaCasual} required /></div></Form></section>
}
function Storage({ act }: ViewProps) {
  const [info, setInfo] = useState<(StorageInfo & { canWrite: boolean }) | null>(null), [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const load = () => api('storage').then(setInfo).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const send = async (v: Record<string, unknown>) => {
    setMsg('')
    const test = v.test === '1', body = { ...storageBody(v), test }
    let r
    try { r = await api('storage', 'POST', body) } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'existing' || !confirm(`${e.message}\n\nUse that data?`)) throw e
      r = await api('storage', 'POST', { ...body, useExisting: true })
    }
    setMsg(r.message)
    if (!test) { await load(); await act(async () => {}) }
  }
  return <section className="surface"><div className="surface-header"><div><h2>Data storage</h2><p>Your data is copied when you move to an empty storage.</p></div></div>{err && <p className="form-error">{err}</p>}
    {info && !info.canWrite && <p className="note pad">In use: <strong>{info.provider === 'sheets' ? 'Google Sheets' : 'MySQL'}</strong>. On Vercel, change it with environment variables and redeploy. Data is not copied automatically there.</p>}
    {info?.canWrite && <Form key={JSON.stringify(info)} submit="Save and use" onSubmit={send} extra={<Button type="submit" variant="outline" name="test" value="1">Test connection</Button>}><StorageFields info={info} /></Form>}{msg && <p className="note pad" role="status">{msg}</p>}</section>
}
function DataTools({ data, act }: ViewProps) {
  const [open, setOpen] = useState(false), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(''); try { await fn() } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) } }
  const backup = () => run(async () => { download(`attendance-backup-${data.today}.json`, JSON.stringify(await api('backup', 'POST'), null, 2), 'application/json'); setMsg('Backup downloaded. Keep it private: it contains employee data and encrypted passwords.') })
  return <div className="stack">
    <section className="surface pad"><h2 className="form-title" style={{ margin: 0 }}>Backup and restore</h2><p className="muted">Save all records in one JSON file, or bring back records from an earlier file. Restore only adds missing records.</p>
      <div className="check-actions"><Button variant="outline" disabled={busy} onClick={backup}><Download /> Download backup</Button>
        <label className="field"><span>Restore from a backup file</span><input type="file" accept=".json,application/json" disabled={busy} onChange={(e) => { const el = e.currentTarget, f = el.files?.[0]; if (!f) return; run(async () => { let j; try { j = JSON.parse(await f.text()) } catch { throw new Error('This file is not valid JSON.') } finally { el.value = '' } const r = await api('restore', 'POST', j); await act(async () => {}); setMsg(r.message) }) }} /></label></div>
      {msg && <p className="note" role="status">{msg}</p>}</section>
    <section className="surface pad danger"><h2 className="form-title" style={{ margin: 0 }}>Reset database</h2><p>Deletes all employees, attendance, leave, corrections, holidays, teams, shifts, announcements, alerts and logs. <strong>Your storage stays connected and your own admin account stays.</strong> Use it to start fresh after testing.</p>
      <Button variant="destructive" onClick={() => setOpen(true)}><RotateCcw /> Reset database</Button></section>
    {open && <Modal title="Reset database" onClose={() => setOpen(false)}><Form submit="Delete all records" onSubmit={async (v) => { const r = await api('reset', 'POST', v); setOpen(false); await act(async () => {}); setMsg(r.message) }} extra={<Button type="button" variant="outline" onClick={backup}><Upload /> Backup first</Button>}>
      <p className="form-error">This cannot be undone without a backup file.</p>
      <Field label="Type RESET to confirm" name="confirm" autoComplete="off" pattern="RESET" title="Type RESET in capital letters" required /><PasswordField label="Your password" name="password" autoComplete="current-password" required />
      <label className="check"><input type="checkbox" name="settings" /> Also reset settings (company name, hours, colors)</label></Form></Modal>}
  </div>
}

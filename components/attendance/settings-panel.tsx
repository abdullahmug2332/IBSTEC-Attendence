'use client'

import { FormEvent, useEffect, useState } from 'react'
import useSWR from 'swr'
import { Bell, Building2, CalendarClock, CircleAlert, Clock3, Globe2, Network, Plus, Save, Server, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'
import { WEEKDAY_LABELS } from '@/lib/attendance'
import StorageSettings from './storage-settings'

type OperationalSettings = {
  organizationName: string
  organizationEmail: string
  organizationPhone: string
  organizationAddress: string
  timezone: string
  officeStart: string
  officeEnd: string
  checkInStart: string
  checkInEnd: string
  checkOutStart: string
  checkOutEnd: string
  lateAfter: string
  graceMinutes: number
  halfDayThresholdMinutes: number
  workingDays: number[]
  notificationsEnabled: boolean
  attendanceReminders: boolean
  leaveUpdates: boolean
}
type SecuritySettings = { sessionHours: number; loginMaxAttempts: number; loginWindowMinutes: number }
type SettingsResponse = { settings: OperationalSettings; security: SecuritySettings; timeZoneOptions: string[]; changed?: string[]; auditRecorded?: boolean; error?: string }

type SectionKey = 'organization' | 'timing' | 'attendance' | 'notifications' | 'network' | 'security' | 'storage'
const SECTIONS: { key: SectionKey; label: string; icon: typeof Building2 }[] = [
  { key: 'organization', label: 'Organization', icon: Building2 },
  { key: 'timing', label: 'Office timing', icon: Clock3 },
  { key: 'attendance', label: 'Attendance rules', icon: CalendarClock },
  { key: 'notifications', label: 'Notifications', icon: Bell },
  { key: 'network', label: 'Network & IP', icon: Network },
  { key: 'security', label: 'Security', icon: ShieldCheck },
  { key: 'storage', label: 'Storage', icon: Server },
]

function settingsFetcher(url: string) { return apiFetch<SettingsResponse>(url) }

export default function SettingsPanel() {
  const { data, error, isLoading, mutate } = useSWR<SettingsResponse>('/api/admin/settings', settingsFetcher, { revalidateOnFocus: false })
  const [section, setSection] = useState<SectionKey>('organization')
  const [draft, setDraft] = useState<OperationalSettings | null>(null)
  const [security, setSecurity] = useState<SecuritySettings | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (!data) return
    setDraft(data.settings)
    setSecurity(data.security)
  }, [data])

  function update<K extends keyof OperationalSettings>(key: K, value: OperationalSettings[K]) {
    setDraft((current) => current ? { ...current, [key]: value } : current)
  }

  function switchSection(next: SectionKey) {
    if (pending) return
    setSection(next)
    setMessage('')
    setFailure('')
  }

  async function saveOperational(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || pending) return
    setPending(true)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<SettingsResponse>('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: draft }) })
      await mutate(result, { revalidate: false })
      setMessage(result.auditRecorded === false ? 'Settings saved, but the audit log could not be written.' : result.changed?.length ? 'Settings saved.' : 'No changes to save.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Settings could not be saved.'))
    } finally {
      setPending(false)
    }
  }

  async function saveSecurity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!security || pending) return
    setPending(true)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<SettingsResponse>('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ security }) })
      await mutate(result, { revalidate: false })
      setMessage(result.auditRecorded === false ? 'Security settings saved, but the audit log could not be written.' : result.changed?.length ? 'Security settings saved.' : 'No changes to save.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Security settings could not be saved.'))
    } finally {
      setPending(false)
    }
  }

  if (isLoading || !draft || !security) {
    return (
      <section className="settings-panel" aria-labelledby="settings-title">
        <header className="settings-heading"><p className="eyebrow">WORKSPACE CONFIGURATION</p><h1 id="settings-title">Settings<span className="heading-period">.</span></h1></header>
        {error ? <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{error.message}</p> : <p className="employee-state" role="status">Loading workspace settings…</p>}
      </section>
    )
  }

  const zoneOptions = data?.timeZoneOptions?.includes(draft.timezone) ? data.timeZoneOptions : [draft.timezone, ...(data?.timeZoneOptions ?? [])]

  return (
    <section className="settings-panel is-wide" aria-labelledby="settings-title">
      <header className="settings-heading">
        <p className="eyebrow">WORKSPACE CONFIGURATION</p>
        <h1 id="settings-title">Settings<span className="heading-period">.</span></h1>
        <p>Manage organization details, attendance rules, security, and data sources without touching source code.</p>
      </header>

      <div className="segmented-tabs" role="tablist" aria-label="Settings sections">
        {SECTIONS.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" role="tab" aria-selected={section === key} className={`segmented-tab ${section === key ? 'is-active' : ''}`} onClick={() => switchSection(key)}>
            <Icon aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && section !== 'storage' && section !== 'network' && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      {section === 'organization' && (
        <form className="settings-form surface" onSubmit={saveOperational}>
          <div className="surface-header"><div><h2>Organization profile</h2><p>Shown in exports, headers, and employee communications.</p></div></div>
          <div className="form-grid">
            <div className="employee-field"><label htmlFor="org-name">Organization name</label><input id="org-name" value={draft.organizationName} onChange={(event) => update('organizationName', event.target.value)} maxLength={100} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="org-email">Contact email <span>(optional)</span></label><input id="org-email" type="email" value={draft.organizationEmail} onChange={(event) => update('organizationEmail', event.target.value)} maxLength={120} disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="org-phone">Contact phone <span>(optional)</span></label><input id="org-phone" type="tel" value={draft.organizationPhone} onChange={(event) => update('organizationPhone', event.target.value)} maxLength={120} disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="org-timezone"><Globe2 aria-hidden="true" /> Timezone</label><select id="org-timezone" value={draft.timezone} onChange={(event) => update('timezone', event.target.value)} disabled={pending}>{zoneOptions.map((zone) => <option key={zone} value={zone}>{zone}</option>)}</select></div>
            <div className="employee-field employee-field-wide"><label htmlFor="org-address">Address <span>(optional)</span></label><textarea id="org-address" value={draft.organizationAddress} onChange={(event) => update('organizationAddress', event.target.value)} maxLength={300} rows={2} disabled={pending} /></div>
          </div>
          <div className="form-footer"><p>Changing the timezone shifts how attendance timestamps and daily windows are calculated.</p><Button type="submit" disabled={pending}><Save data-icon="inline-start" />{pending ? 'Saving…' : 'Save organization'}</Button></div>
        </form>
      )}

      {section === 'timing' && (
        <form className="settings-form surface" onSubmit={saveOperational}>
          <div className="surface-header"><div><h2>Office timing & attendance windows</h2><p>All times use the organization timezone ({draft.timezone}).</p></div></div>
          <div className="form-grid">
            <div className="employee-field"><label htmlFor="office-start">Office opens</label><input id="office-start" type="time" value={draft.officeStart} onChange={(event) => update('officeStart', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="office-end">Office closes</label><input id="office-end" type="time" value={draft.officeEnd} onChange={(event) => update('officeEnd', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="checkin-start">Check-in opens</label><input id="checkin-start" type="time" value={draft.checkInStart} onChange={(event) => update('checkInStart', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="checkin-end">Check-in deadline</label><input id="checkin-end" type="time" value={draft.checkInEnd} onChange={(event) => update('checkInEnd', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="checkout-start">Check-out opens</label><input id="checkout-start" type="time" value={draft.checkOutStart} onChange={(event) => update('checkOutStart', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="checkout-end">Check-out deadline</label><input id="checkout-end" type="time" value={draft.checkOutEnd} onChange={(event) => update('checkOutEnd', event.target.value)} required disabled={pending} /></div>
          </div>
          <div className="form-footer"><p>Availability refreshes automatically each working day from server time. Past records are never reset.</p><Button type="submit" disabled={pending}><Save data-icon="inline-start" />{pending ? 'Saving…' : 'Save timing'}</Button></div>
        </form>
      )}

      {section === 'attendance' && (
        <form className="settings-form surface" onSubmit={saveOperational}>
          <div className="surface-header"><div><h2>Attendance rules</h2><p>Control how late arrivals and half days are calculated from server timestamps.</p></div></div>
          <div className="form-grid">
            <div className="employee-field"><label htmlFor="late-after">Late arrival threshold</label><input id="late-after" type="time" value={draft.lateAfter} onChange={(event) => update('lateAfter', event.target.value)} required disabled={pending} /><small>Must fall inside the check-in window.</small></div>
            <div className="employee-field"><label htmlFor="grace">Grace period <span>(minutes)</span></label><input id="grace" type="number" min={0} max={180} value={draft.graceMinutes} onChange={(event) => update('graceMinutes', Number(event.target.value))} required disabled={pending} /><small>Late minutes start counting after the threshold plus this grace period.</small></div>
            <div className="employee-field"><label htmlFor="half-day">Half-day threshold <span>(minutes)</span></label><input id="half-day" type="number" min={0} max={720} value={draft.halfDayThresholdMinutes} onChange={(event) => update('halfDayThresholdMinutes', Number(event.target.value))} required disabled={pending} /><small>Worked minutes below this value mark the day as Half Day at check-out. Use 0 to disable.</small></div>
          </div>
          <div className="form-footer"><p>Statuses: Present, Late, Half Day, Absent, On Leave, Holiday, Weekend. Weekends and holidays are never counted as absences.</p><Button type="submit" disabled={pending}><Save data-icon="inline-start" />{pending ? 'Saving…' : 'Save rules'}</Button></div>
        </form>
      )}

      {section === 'notifications' && (
        <form className="settings-form surface" onSubmit={saveOperational}>
          <div className="surface-header"><div><h2>Notification preferences</h2><p>Choose which in-app reminders and updates employees and admins see.</p></div></div>
          <div className="toggle-list">
            <label className="toggle-row"><input type="checkbox" checked={draft.notificationsEnabled} onChange={(event) => update('notificationsEnabled', event.target.checked)} disabled={pending} /><span><strong>Enable notifications</strong><small>Master switch for in-app attendance and leave updates.</small></span></label>
            <label className="toggle-row"><input type="checkbox" checked={draft.attendanceReminders} onChange={(event) => update('attendanceReminders', event.target.checked)} disabled={pending} /><span><strong>Check-in and check-out reminders</strong><small>Show reminders during open attendance windows and allow browser notifications on the employee portal.</small></span></label>
            <label className="toggle-row"><input type="checkbox" checked={draft.leaveUpdates} onChange={(event) => update('leaveUpdates', event.target.checked)} disabled={pending} /><span><strong>Leave approval updates</strong><small>Notify employees when a leave request is approved or rejected.</small></span></label>
          </div>
          <div className="form-footer"><p>Browser notifications are opt-in on each device. No paid push service is used.</p><Button type="submit" disabled={pending}><Save data-icon="inline-start" />{pending ? 'Saving…' : 'Save notifications'}</Button></div>
        </form>
      )}

      {section === 'network' && <IpSettingsSection />}

      {section === 'security' && (
        <form className="settings-form surface" onSubmit={saveSecurity}>
          <div className="surface-header"><div><h2>Security & sessions</h2><p>Stored in the fixed control spreadsheet. Changes apply to new and existing sessions immediately.</p></div></div>
          <div className="form-grid">
            <div className="employee-field"><label htmlFor="session-hours">Session duration <span>(hours)</span></label><input id="session-hours" type="number" min={1} max={168} value={security.sessionHours} onChange={(event) => setSecurity({ ...security, sessionHours: Number(event.target.value) })} required disabled={pending} /><small>Existing sessions expire at their original time unless shortened.</small></div>
            <div className="employee-field"><label htmlFor="login-attempts">Login attempt limit</label><input id="login-attempts" type="number" min={3} max={50} value={security.loginMaxAttempts} onChange={(event) => setSecurity({ ...security, loginMaxAttempts: Number(event.target.value) })} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="login-window">Lockout window <span>(minutes)</span></label><input id="login-window" type="number" min={1} max={120} value={security.loginWindowMinutes} onChange={(event) => setSecurity({ ...security, loginWindowMinutes: Number(event.target.value) })} required disabled={pending} /></div>
          </div>
          <div className="form-footer"><p>Password resets are performed per employee from the Employees tab. Hashed passwords are never shown or exported.</p><Button type="submit" disabled={pending}><Save data-icon="inline-start" />{pending ? 'Saving…' : 'Save security'}</Button></div>
        </form>
      )}

      {section === 'storage' && <StorageSettings />}
    </section>
  )
}

type IpEntryDraft = { id?: string; ip: string; description: string; enabled: boolean }
type IpResponse = { enabled: boolean; entries: IpEntryDraft[]; currentIp: string; currentAllowed: boolean; trustedProxy: boolean; error?: string }

function IpSettingsSection() {
  const { data, error, isLoading, mutate } = useSWR<IpResponse>('/api/admin/ip', (url: string) => apiFetch<IpResponse>(url), { revalidateOnFocus: false })
  const [enabled, setEnabled] = useState(false)
  const [entries, setEntries] = useState<IpEntryDraft[]>([])
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (!data || ready) return
    setEnabled(data.enabled)
    setEntries(data.entries)
    setReady(true)
  }, [data, ready])

  function updateEntry(index: number, patch: Partial<IpEntryDraft>) {
    setEntries((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, ...patch } : entry))
  }

  async function save() {
    if (pending) return
    setPending(true)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<IpResponse>('/api/admin/ip', { method: 'PUT', body: JSON.stringify({ enabled, entries }) })
      await mutate({ ...result, error: undefined }, { revalidate: false })
      setEntries(result.entries)
      setEnabled(result.enabled)
      setMessage(result.currentAllowed ? 'IP restrictions saved. Your current connection is allowed.' : 'IP restrictions saved. Your current connection is not on the active allowlist, but administrators can still manage settings.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'IP restrictions could not be saved.'))
    } finally {
      setPending(false)
    }
  }

  if (isLoading && !data) return <p className="employee-state" role="status">Loading network settings…</p>
  if (error && !data) return <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{error.message}</p>

  return (
    <section className="settings-form surface" aria-labelledby="ip-title">
      <div className="surface-header"><div><h2 id="ip-title">Network & IP restrictions</h2><p>Allow employee attendance only from approved public networks.</p></div><span className={`status-pill ${enabled ? 'status-late' : 'status-present'}`}>{enabled ? 'Restrictions on' : 'Restrictions off'}</span></div>
      <div className="toggle-list">
        <label className="toggle-row"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} disabled={pending} /><span><strong>Require an approved network for employees</strong><small>Applies server-side to employee portal access, check-in, check-out, and leave submissions. Administrators are never blocked so settings stay recoverable.</small></span></label>
      </div>
      <div className="ip-current">
        <div><span className="eyebrow">CURRENT CONNECTION</span><strong>{data?.currentIp ?? '—'}</strong></div>
        <span className={`status-pill ${data?.currentAllowed ? 'status-present' : 'status-absent'}`}>{!data?.enabled ? 'Restrictions disabled' : data.currentAllowed ? 'Allowed' : 'Blocked'}</span>
        <p>{data?.trustedProxy ? 'Client address is read from the platform forwarded header.' : 'Forwarded headers are not trusted in this environment; set TRUST_PROXY=1 on self-hosted deployments behind a trusted proxy.'}</p>
      </div>
      <div className="ip-list">
        <div className="ip-list-head"><span>Allowed IP address</span><span>Description</span><span>Active</span><span className="sr-only">Remove</span></div>
        {entries.length === 0 && <p className="ip-empty">No approved networks yet. Add the organization public IP (IPv4, IPv6, or IPv4 CIDR).</p>}
        {entries.map((entry, index) => (
          <div className="ip-row" key={entry.id ?? `new-${index}`}>
            <input aria-label={`Allowed IP address ${index + 1}`} value={entry.ip} onChange={(event) => updateEntry(index, { ip: event.target.value })} placeholder="203.0.113.10" spellCheck={false} autoComplete="off" disabled={pending} />
            <input aria-label={`Description for address ${index + 1}`} value={entry.description} onChange={(event) => updateEntry(index, { description: event.target.value })} placeholder="Head office fibre" maxLength={80} disabled={pending} />
            <label className="ip-active"><input type="checkbox" checked={entry.enabled} onChange={(event) => updateEntry(index, { enabled: event.target.checked })} disabled={pending} /><span className="sr-only">Enable address {index + 1}</span></label>
            <button type="button" className="row-icon-button" aria-label={`Remove address ${index + 1}`} onClick={() => setEntries((current) => current.filter((_, entryIndex) => entryIndex !== index))} disabled={pending}><Trash2 aria-hidden="true" /></button>
          </div>
        ))}
      </div>
      <div className="ip-actions">
        <Button type="button" variant="outline" size="sm" onClick={() => setEntries((current) => [...current, { ip: '', description: '', enabled: true }])} disabled={pending}><Plus data-icon="inline-start" /> Add address</Button>
        <Button type="button" size="sm" onClick={() => void save()} disabled={pending}><Save data-icon="inline-start" />{pending ? 'Saving…' : 'Save network rules'}</Button>
      </div>
      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}
      <div className="settings-note"><Network aria-hidden="true" /><span>IP restriction identifies the public network address, not a physical location. VPNs, mobile hotspots, and changing ISP addresses can change the detected IP. If an office IP changes, employees are blocked until an administrator updates this list from an allowed connection, or sets <code>ipRestrictionsEnabled</code> to <code>false</code> in the control spreadsheet Control tab as a recovery step.</span></div>
    </section>
  )
}

export { WEEKDAY_LABELS }
export type { OperationalSettings as SettingsPayload }

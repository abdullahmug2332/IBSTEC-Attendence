'use client'

import { FormEvent, useMemo, useState } from 'react'
import useSWR from 'swr'
import { CircleAlert, Clock3, Moon, Pencil, Plus, ShieldCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'
import { WEEKDAY_LABELS } from '@/lib/attendance'
import { SHIFT_DEFAULTS, describeShiftWindow, formatShiftRange, shiftCrossesMidnight, type ShiftRow } from '@/lib/shifts'

type Shift = ShiftRow & { employeeCount: number; departmentCount: number }
type ShiftsResponse = { shifts: Shift[]; presets: Array<{ name: string; startTime: string; endTime: string; workingDays: number[] }>; error?: string }

type Draft = {
  name: string
  startTime: string
  endTime: string
  workingDays: number[]
  earlyCheckInMinutes: string
  lateAfterMinutes: string
  graceMinutes: string
  checkInWindowMinutes: string
  checkOutCutoffMinutes: string
  halfDayThresholdMinutes: string
}

const EMPTY_DRAFT: Draft = {
  name: '',
  startTime: '09:00',
  endTime: '18:00',
  workingDays: [1, 2, 3, 4, 5],
  earlyCheckInMinutes: String(SHIFT_DEFAULTS.earlyCheckInMinutes),
  lateAfterMinutes: String(SHIFT_DEFAULTS.lateAfterMinutes),
  graceMinutes: String(SHIFT_DEFAULTS.graceMinutes),
  checkInWindowMinutes: String(SHIFT_DEFAULTS.checkInWindowMinutes),
  checkOutCutoffMinutes: String(SHIFT_DEFAULTS.checkOutCutoffMinutes),
  halfDayThresholdMinutes: String(SHIFT_DEFAULTS.halfDayThresholdMinutes),
}

const DAY_SHORT = WEEKDAY_LABELS.map((label) => label.slice(0, 3))

export default function ShiftManager() {
  const { data, error, isLoading, mutate } = useSWR<ShiftsResponse>('/api/shifts', (url: string) => apiFetch<ShiftsResponse>(url), { revalidateOnFocus: true })
  const shifts = useMemo(() => data?.shifts ?? [], [data])
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState('')
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [pending, setPending] = useState(false)
  const [updatingId, setUpdatingId] = useState('')
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [formError, setFormError] = useState('')

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function toggleDay(day: number) {
    setDraft((current) => ({
      ...current,
      workingDays: current.workingDays.includes(day)
        ? current.workingDays.filter((item) => item !== day)
        : [...current.workingDays, day].sort((a, b) => a - b),
    }))
  }

  function openCreate() {
    setEditingId('')
    setDraft(EMPTY_DRAFT)
    setFormError('')
    setMessage('')
    setFailure('')
    setFormOpen(true)
  }

  function applyPreset(preset: { name: string; startTime: string; endTime: string; workingDays: number[] }) {
    setDraft((current) => ({ ...current, name: preset.name, startTime: preset.startTime, endTime: preset.endTime, workingDays: [...preset.workingDays] }))
  }

  function startEdit(shift: Shift) {
    setEditingId(shift.id)
    setDraft({
      name: shift.name,
      startTime: shift.startTime,
      endTime: shift.endTime,
      workingDays: shift.workingDays.split(',').map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
      earlyCheckInMinutes: shift.earlyCheckInMinutes || String(SHIFT_DEFAULTS.earlyCheckInMinutes),
      lateAfterMinutes: shift.lateAfterMinutes || String(SHIFT_DEFAULTS.lateAfterMinutes),
      graceMinutes: shift.graceMinutes || String(SHIFT_DEFAULTS.graceMinutes),
      checkInWindowMinutes: shift.checkInWindowMinutes || String(SHIFT_DEFAULTS.checkInWindowMinutes),
      checkOutCutoffMinutes: shift.checkOutCutoffMinutes || String(SHIFT_DEFAULTS.checkOutCutoffMinutes),
      halfDayThresholdMinutes: shift.halfDayThresholdMinutes || String(SHIFT_DEFAULTS.halfDayThresholdMinutes),
    })
    setFormError('')
    setMessage('')
    setFailure('')
    setFormOpen(true)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setFormError('')
    setMessage('')
    setFailure('')
    const payload = {
      ...draft,
      workingDays: draft.workingDays,
      earlyCheckInMinutes: Number(draft.earlyCheckInMinutes),
      lateAfterMinutes: Number(draft.lateAfterMinutes),
      graceMinutes: Number(draft.graceMinutes),
      checkInWindowMinutes: Number(draft.checkInWindowMinutes),
      checkOutCutoffMinutes: Number(draft.checkOutCutoffMinutes),
      halfDayThresholdMinutes: Number(draft.halfDayThresholdMinutes),
    }
    try {
      if (editingId) {
        const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/shifts/${encodeURIComponent(editingId)}`, { method: 'PATCH', body: JSON.stringify(payload) })
        await mutate()
        setMessage(result.auditRecorded === false ? 'Shift updated; audit logging needs review.' : `Shift "${draft.name}" was updated.`)
      } else {
        const result = await apiFetch<{ shift: Shift; auditRecorded?: boolean }>('/api/shifts', { method: 'POST', body: JSON.stringify(payload) })
        await mutate()
        setMessage(result.auditRecorded === false ? 'Shift created; audit logging needs review.' : `Shift "${result.shift.name}" was created. Assign it to a team or employee to start using it.`)
      }
      setEditingId('')
      setDraft(EMPTY_DRAFT)
      setFormOpen(false)
    } catch (cause) {
      setFormError(errorMessage(cause, 'Shift could not be saved.'))
    } finally {
      setPending(false)
    }
  }

  async function toggleStatus(shift: Shift) {
    const nextStatus = shift.status.toLowerCase() === 'active' ? 'inactive' : 'active'
    if (nextStatus === 'inactive' && !window.confirm(`Deactivate "${shift.name}"? Employees and teams on this shift fall back to the organization default timing until reassigned.`)) return
    setUpdatingId(shift.id)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/shifts/${encodeURIComponent(shift.id)}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) })
      await mutate()
      setMessage(result.auditRecorded === false ? 'Shift updated; audit logging needs review.' : `"${shift.name}" was ${nextStatus === 'active' ? 'reactivated' : 'deactivated'}.`)
    } catch (cause) {
      setFailure(errorMessage(cause, 'Shift status could not be updated.'))
    } finally {
      setUpdatingId('')
    }
  }

  const draftWindow = describeShiftWindow({
    startTime: draft.startTime,
    endTime: draft.endTime,
    earlyCheckInMinutes: draft.earlyCheckInMinutes,
    checkInWindowMinutes: draft.checkInWindowMinutes,
    checkOutCutoffMinutes: draft.checkOutCutoffMinutes,
  })
  const draftCrossesMidnight = shiftCrossesMidnight(draft.startTime, draft.endTime)

  return (
    <section className="employee-manager" aria-labelledby="shifts-title">
      <div className="page-heading section-view">
        <div>
          <p className="eyebrow">DAYMARK / WORKFORCE</p>
          <h1 id="shifts-title">Teams &amp; shift timings<span className="heading-period">.</span></h1>
          <p className="page-subtitle">Create shift timings, including 24-hour and overnight cover, then assign them to whole teams or individual employees.</p>
        </div>
        <div className="heading-actions"><Button onClick={openCreate}><Plus data-icon="inline-start" /> Add shift</Button></div>
      </div>

      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      {formOpen && (
        <form className="surface settings-form" onSubmit={submit}>
          <div className="surface-header">
            <div><h2>{editingId ? 'Edit shift timing' : 'New shift timing'}</h2><p>Check-in and check-out windows are calculated from the shift start and end, in the organization timezone.</p></div>
            <Button type="button" variant="ghost" size="icon" aria-label="Close shift form" onClick={() => { setFormOpen(false); setEditingId('') }}><X /></Button>
          </div>
          {!editingId && data?.presets?.length ? (
            <div className="shift-presets">
              {data.presets.map((preset) => (
                <button key={preset.name} type="button" className="shift-preset" onClick={() => applyPreset(preset)} disabled={pending}>{preset.name}</button>
              ))}
            </div>
          ) : null}
          <div className="shift-form-grid">
            <div className="employee-field employee-field-wide"><label htmlFor="shift-name">Shift name</label><input id="shift-name" value={draft.name} onChange={(event) => update('name', event.target.value)} maxLength={60} minLength={2} placeholder="e.g. Second half (12:00 – 00:00)" required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="shift-start">Shift starts</label><input id="shift-start" type="time" value={draft.startTime} onChange={(event) => update('startTime', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="shift-end">Shift ends</label><input id="shift-end" type="time" value={draft.endTime} onChange={(event) => update('endTime', event.target.value)} required disabled={pending} /><small>An end time earlier than the start time is treated as the next day.</small></div>
            <div className="employee-field"><label htmlFor="shift-early">Check-in opens before start <span>(min)</span></label><input id="shift-early" type="number" min={0} max={240} value={draft.earlyCheckInMinutes} onChange={(event) => update('earlyCheckInMinutes', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="shift-window">Check-in closes after start <span>(min)</span></label><input id="shift-window" type="number" min={30} max={720} value={draft.checkInWindowMinutes} onChange={(event) => update('checkInWindowMinutes', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="shift-late">Late after start <span>(min)</span></label><input id="shift-late" type="number" min={0} max={480} value={draft.lateAfterMinutes} onChange={(event) => update('lateAfterMinutes', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="shift-grace">Grace period <span>(min)</span></label><input id="shift-grace" type="number" min={0} max={180} value={draft.graceMinutes} onChange={(event) => update('graceMinutes', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field"><label htmlFor="shift-cutoff">Check-out closes after end <span>(min)</span></label><input id="shift-cutoff" type="number" min={0} max={720} value={draft.checkOutCutoffMinutes} onChange={(event) => update('checkOutCutoffMinutes', event.target.value)} required disabled={pending} /><small>Check-out opens 60 minutes before the shift ends.</small></div>
            <div className="employee-field"><label htmlFor="shift-half">Half-day threshold <span>(min, 0 = half the shift)</span></label><input id="shift-half" type="number" min={0} max={720} value={draft.halfDayThresholdMinutes} onChange={(event) => update('halfDayThresholdMinutes', event.target.value)} required disabled={pending} /></div>
            <div className="employee-field employee-field-wide">
              <fieldset className="check-grid">
                <legend>Working days for this shift</legend>
                {WEEKDAY_LABELS.map((label, index) => (
                  <label className="toggle-row" key={label}>
                    <input type="checkbox" checked={draft.workingDays.includes(index)} onChange={() => toggleDay(index)} disabled={pending} />
                    <span><strong>{label}</strong></span>
                  </label>
                ))}
              </fieldset>
            </div>
          </div>
          <p className="shift-window-note">
            {draftCrossesMidnight ? 'Overnight shift: ' : ''}{draft.startTime} – {draft.endTime} ({draftCrossesMidnight ? 'next day' : 'same day'}). {draftWindow}. Attendance is recorded against the date the shift starts, so a check-out after midnight still belongs to the previous attendance day.
          </p>
          {formError && <p className="employee-error" role="alert">{formError}</p>}
          <div className="form-footer">
            <p>Teams use their default shift; an employee&apos;s own shift overrides the team. Employees with no assignment use the office timing in Settings.</p>
            <div className="button-row">
              {editingId && <Button type="button" variant="outline" onClick={() => { setFormOpen(false); setEditingId('') }} disabled={pending}><X data-icon="inline-start" /> Cancel</Button>}
              <Button type="submit" disabled={pending}>{pending ? 'Saving…' : editingId ? 'Save shift' : 'Create shift'}</Button>
            </div>
          </div>
        </form>
      )}

      {isLoading && !data ? <p className="employee-state" role="status">Loading shifts…</p> : error && !data ? <p className="employee-state employee-error" role="alert">{error.message}</p> : shifts.length === 0 ? (
        <div className="empty-panel">
          <div className="empty-emblem"><Clock3 aria-hidden="true" /></div>
          <h3>No shifts yet</h3>
          <p>Add a shift for teams that work different hours, like 12:00 – 00:00 or a night shift. Until then everyone follows the office timing in Settings.</p>
        </div>
      ) : (
        <div className="shift-grid">
          {shifts.map((shift) => {
            const days = shift.workingDays.split(',').map(Number)
            const crossesMidnight = shiftCrossesMidnight(shift.startTime, shift.endTime)
            const inactive = shift.status.toLowerCase() !== 'active'
            return (
              <article className="shift-card" key={shift.id}>
                <div className="shift-card-head">
                  <div>
                    <h3>{shift.name}</h3>
                    <p>{crossesMidnight ? 'Overnight shift · attendance day starts on the shift start date' : 'Same-day shift'}</p>
                  </div>
                  <span className={`status-pill ${inactive ? 'status-weekend' : crossesMidnight ? 'status-late' : 'status-present'}`}>{inactive ? 'Inactive' : crossesMidnight ? 'Overnight' : 'Active'}</span>
                </div>
                <span className="shift-range"><Clock3 aria-hidden="true" /> {formatShiftRange(shift.startTime, shift.endTime)}</span>
                <div className="shift-meta">
                  {crossesMidnight && <span className="is-night"><Moon aria-hidden="true" /> Crosses midnight</span>}
                  <span>Check-in opens {shift.earlyCheckInMinutes} min early</span>
                  <span>Late after {shift.lateAfterMinutes} min</span>
                  {Number(shift.graceMinutes) > 0 && <span>Grace {shift.graceMinutes} min</span>}
                  <span>Half day under {shift.halfDayThresholdMinutes === '0' ? 'half the shift' : `${shift.halfDayThresholdMinutes} min`}</span>
                </div>
                <div className="shift-days" aria-label={`Working days: ${days.map((day) => WEEKDAY_LABELS[day]).join(', ')}`}>
                  {DAY_SHORT.map((label, index) => <span key={label} className={days.includes(index) ? 'is-on' : ''}>{label}</span>)}
                </div>
                <p className="helper-copy">Assigned to {shift.departmentCount} team{shift.departmentCount === 1 ? '' : 's'} and {shift.employeeCount} employee{shift.employeeCount === 1 ? '' : 's'} directly.</p>
                <div className="shift-card-actions">
                  <Button type="button" size="sm" variant="outline" onClick={() => startEdit(shift)} disabled={updatingId === shift.id}><Pencil data-icon="inline-start" /> Edit</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => void toggleStatus(shift)} disabled={updatingId === shift.id}>{updatingId === shift.id ? 'Saving…' : inactive ? 'Reactivate' : 'Deactivate'}</Button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <div className="surface">
        <div className="surface-header"><div><h2>How timings are applied</h2><p>Priority order for every employee, checked automatically on each attendance action.</p></div></div>
        <div className="shift-assignment">
          <div className="shift-assignment-row"><div><strong>1. Employee shift</strong><br /><span>Set on the employee profile in Employees → Edit.</span></div><span className="shift-badge">Highest priority</span></div>
          <div className="shift-assignment-row"><div><strong>2. Team default shift</strong><br /><span>Set per team in Departments → Edit.</span></div><span className="shift-badge">Team timing</span></div>
          <div className="shift-assignment-row"><div><strong>3. Organization office timing</strong><br /><span>Settings → Office timing. Used when nothing else is assigned.</span></div><span className="shift-badge">Fallback</span></div>
        </div>
      </div>
      <p className="helper-copy"><ShieldCheck aria-hidden="true" /> Existing attendance records are never recalculated when timings change. Overnight shifts use the shift start date as the attendance day, so day shifts, 12-hour halves, and night shifts can all run side by side.</p>
    </section>
  )
}

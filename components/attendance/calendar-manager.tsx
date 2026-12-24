'use client'

import { FormEvent, useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { CalendarDays, CalendarPlus, CircleAlert, Pencil, Save, ShieldCheck, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'
import { WEEKDAY_LABELS, dateKeyInZone, formatDateLabel } from '@/lib/attendance'

type Holiday = { id: string; name: string; date: string; createdAt: string; updatedAt: string }
type HolidaysResponse = { holidays: Holiday[]; error?: string }
type SettingsResponse = { settings: { workingDays: number[]; timezone: string }; error?: string }

export default function CalendarManager() {
  const holidaysSWR = useSWR<HolidaysResponse>('/api/holidays', (url: string) => apiFetch<HolidaysResponse>(url), { revalidateOnFocus: true })
  const settingsSWR = useSWR<SettingsResponse>('/api/admin/settings', (url: string) => apiFetch<SettingsResponse>(url), { revalidateOnFocus: false })
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])
  const [daysReady, setDaysReady] = useState(false)
  const [savingDays, setSavingDays] = useState(false)
  const [pending, setPending] = useState(false)
  const [updatingId, setUpdatingId] = useState('')
  const [editingId, setEditingId] = useState('')
  const [editDraft, setEditDraft] = useState({ name: '', date: '' })
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (!settingsSWR.data || daysReady) return
    setDays(settingsSWR.data.settings.workingDays)
    setDaysReady(true)
  }, [settingsSWR.data, daysReady])

  const timeZone = settingsSWR.data?.settings.timezone ?? 'Asia/Karachi'
  const today = dateKeyInZone(new Date(), timeZone)
  const holidays = holidaysSWR.data?.holidays ?? []
  const upcoming = useMemo(() => holidays.filter((holiday) => holiday.date >= today), [holidays, today])

  function toggleDay(day: number) {
    setDays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => a - b))
  }

  async function saveWorkingDays() {
    if (savingDays || !days.length) return
    setSavingDays(true)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean; settings: { workingDays: number[] } }>('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings: { workingDays: days } }) })
      await settingsSWR.mutate()
      setMessage(result.auditRecorded === false ? 'Working days saved; audit logging needs review.' : 'Working days saved. Attendance availability updates automatically each day.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Working days could not be saved.'))
    } finally {
      setSavingDays(false)
    }
  }

  async function addHoliday(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const formElement = event.currentTarget
    setPending(true)
    setMessage('')
    setFailure('')
    const payload = Object.fromEntries(new FormData(formElement).entries())
    try {
      const result = await apiFetch<{ holiday: Holiday; auditRecorded?: boolean }>('/api/holidays', { method: 'POST', body: JSON.stringify(payload) })
      formElement.reset()
      await holidaysSWR.mutate()
      setMessage(result.auditRecorded === false ? 'Holiday added; audit logging needs review.' : `"${result.holiday.name}" was added to the calendar.`)
    } catch (cause) {
      setFailure(errorMessage(cause, 'Holiday could not be added.'))
    } finally {
      setPending(false)
    }
  }

  function startEdit(holiday: Holiday) {
    setEditingId(holiday.id)
    setEditDraft({ name: holiday.name, date: holiday.date })
    setMessage('')
    setFailure('')
  }

  async function saveEdit(holiday: Holiday) {
    setUpdatingId(holiday.id)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ auditRecorded?: boolean }>(`/api/holidays/${encodeURIComponent(holiday.id)}`, { method: 'PATCH', body: JSON.stringify(editDraft) })
      await holidaysSWR.mutate()
      setEditingId('')
      setMessage(result.auditRecorded === false ? 'Holiday updated; audit logging needs review.' : 'Holiday updated.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Holiday could not be updated.'))
    } finally {
      setUpdatingId('')
    }
  }

  async function removeHoliday(holiday: Holiday) {
    if (!window.confirm(`Remove "${holiday.name}" from ${formatDateLabel(holiday.date)}? Past dates will be recalculated as normal working days.`)) return
    setUpdatingId(holiday.id)
    setMessage('')
    setFailure('')
    try {
      await apiFetch<{ auditRecorded?: boolean }>(`/api/holidays/${encodeURIComponent(holiday.id)}`, { method: 'DELETE' })
      await holidaysSWR.mutate()
      setMessage('Holiday removed.')
    } catch (cause) {
      setFailure(errorMessage(cause, 'Holiday could not be removed.'))
    } finally {
      setUpdatingId('')
    }
  }

  return (
    <section className="calendar-manager" aria-labelledby="calendar-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / CALENDAR</p><h1 id="calendar-title">Working days & holidays<span className="heading-period">.</span></h1><p className="page-subtitle">Weekends and holidays are never counted as absences. Calendar changes apply immediately.</p></div>
        <div className="employee-count"><CalendarDays aria-hidden="true" /><span>{upcoming.length} upcoming {upcoming.length === 1 ? 'holiday' : 'holidays'}</span></div>
      </div>

      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      <section className="surface">
        <div className="surface-header"><div><h2>Working days</h2><p>Select every day the organization normally works.</p></div><Button type="button" size="sm" onClick={() => void saveWorkingDays()} disabled={savingDays || !days.length}><Save data-icon="inline-start" />{savingDays ? 'Saving…' : 'Save working days'}</Button></div>
        <div className="weekday-toggle" role="group" aria-label="Working days">
          {WEEKDAY_LABELS.map((label, index) => {
            const active = days.includes(index)
            return (
              <label key={label} className={`weekday-chip ${active ? 'is-active' : ''}`}>
                <input type="checkbox" checked={active} onChange={() => toggleDay(index)} disabled={savingDays} />
                <span>{label}</span>
              </label>
            )
          })}
        </div>
        {!days.length && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />Select at least one working day.</p>}
        <p className="helper-copy pad">Attendance availability resets automatically every working day based on server date in <strong>{timeZone}</strong>. Yesterday&apos;s records are never deleted or reset.</p>
      </section>

      <section className="surface">
        <div className="surface-header"><div><h2>Holidays</h2><p>Holiday dates block check-in and are excluded from absences.</p></div></div>
        <form className="inline-create" onSubmit={addHoliday}>
          <div className="employee-field"><label htmlFor="holiday-name">Holiday name</label><input id="holiday-name" name="name" minLength={2} maxLength={80} required disabled={pending} placeholder="Eid holiday" /></div>
          <div className="employee-field"><label htmlFor="holiday-date">Date</label><input id="holiday-date" name="date" type="date" required disabled={pending} /></div>
          <Button type="submit" disabled={pending}><CalendarPlus data-icon="inline-start" />{pending ? 'Adding…' : 'Add holiday'}</Button>
        </form>
        <div className="employee-table-wrap flat" aria-busy={holidaysSWR.isLoading}>
          {holidaysSWR.isLoading && !holidaysSWR.data ? <p className="employee-state" role="status">Loading holidays…</p> : holidaysSWR.error && !holidaysSWR.data ? <p className="employee-state employee-error" role="alert">{holidaysSWR.error.message}</p> : holidays.length === 0 ? (
            <div className="employee-state"><CalendarDays aria-hidden="true" /><strong>No holidays configured</strong><span>Add public holidays and organization closures here.</span></div>
          ) : (
            <table className="employee-table">
              <caption className="sr-only">Organization holidays</caption>
              <thead><tr><th scope="col">Holiday</th><th scope="col">Date</th><th scope="col">Timing</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {holidays.map((holiday) => (
                  editingId === holiday.id ? (
                    <tr key={holiday.id} className="edit-row">
                      <td colSpan={4}>
                        <div className="inline-edit">
                          <div className="employee-field"><label htmlFor={`holiday-edit-name-${holiday.id}`}>Name</label><input id={`holiday-edit-name-${holiday.id}`} value={editDraft.name} onChange={(event) => setEditDraft({ ...editDraft, name: event.target.value })} maxLength={80} disabled={updatingId === holiday.id} /></div>
                          <div className="employee-field"><label htmlFor={`holiday-edit-date-${holiday.id}`}>Date</label><input id={`holiday-edit-date-${holiday.id}`} type="date" value={editDraft.date} onChange={(event) => setEditDraft({ ...editDraft, date: event.target.value })} disabled={updatingId === holiday.id} /></div>
                          <div className="button-row">
                            <Button type="button" size="sm" onClick={() => void saveEdit(holiday)} disabled={updatingId === holiday.id}>{updatingId === holiday.id ? 'Saving…' : 'Save'}</Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => setEditingId('')} disabled={updatingId === holiday.id}><X data-icon="inline-start" /> Cancel</Button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr key={holiday.id}>
                      <td><span className="employee-name">{holiday.name}</span></td>
                      <td>{formatDateLabel(holiday.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</td>
                      <td><span className={`status-pill ${holiday.date === today ? 'status-late' : holiday.date > today ? 'status-present' : 'status-weekend'}`}>{holiday.date === today ? 'Today' : holiday.date > today ? 'Upcoming' : 'Past'}</span></td>
                      <td>
                        <div className="row-actions">
                          <button className="employee-status-action" type="button" onClick={() => startEdit(holiday)} disabled={updatingId === holiday.id}><Pencil aria-hidden="true" /> Edit</button>
                          <button className="employee-status-action danger" type="button" onClick={() => void removeHoliday(holiday)} disabled={updatingId === holiday.id}><Trash2 aria-hidden="true" /> Remove</button>
                        </div>
                      </td>
                    </tr>
                  )
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </section>
  )
}

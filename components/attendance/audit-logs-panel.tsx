'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { CircleAlert, ListFilter, ScrollText, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/client'

type AuditLog = { id: string; userId: string; userRole: string; action: string; recordId: string; timestamp: string; summary: string }
type AuditResponse = { logs: AuditLog[]; total: number; page: number; pageSize: number; pages: number; actions: string[] }
type Filters = { q: string; action: string; page: number }

export default function AuditLogsPanel() {
  const [search, setSearch] = useState('')
  const [action, setAction] = useState('')
  const [filters, setFilters] = useState<Filters>({ q: '', action: '', page: 1 })
  const query = new URLSearchParams({ page: String(filters.page), pageSize: '25' })
  if (filters.q) query.set('q', filters.q)
  if (filters.action) query.set('action', filters.action)
  const { data, error, isLoading } = useSWR<AuditResponse>(`/api/audit-logs?${query.toString()}`, (url: string) => apiFetch<AuditResponse>(url), { revalidateOnFocus: true })

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFilters({ q: search.trim(), action, page: 1 })
  }

  function formatTimestamp(value: string) {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return '—'
    return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
  }

  return (
    <section className="audit-panel" aria-labelledby="audit-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / AUDIT</p><h1 id="audit-title">Audit logs<span className="heading-period">.</span></h1><p className="page-subtitle">A read-only history of sensitive changes. Employees cannot modify audit records.</p></div>
        <div className="employee-count"><ScrollText aria-hidden="true" /><span>{data?.total ?? 0} entries</span></div>
      </div>

      <form className="toolbar" onSubmit={applyFilters}>
        <label className="employee-search"><Search aria-hidden="true" /><span className="sr-only">Search audit logs</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search summary, record ID, role…" /></label>
        <div className="toolbar-field">
          <label htmlFor="audit-action">Action</label>
          <select id="audit-action" value={action} onChange={(event) => setAction(event.target.value)}>
            <option value="">All actions</option>
            {(data?.actions ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <Button type="submit" variant="outline" size="sm"><ListFilter data-icon="inline-start" /> Apply filters</Button>
      </form>

      <div className="employee-table-wrap" aria-busy={isLoading}>
        {isLoading && !data ? <p className="employee-state" role="status">Loading audit logs…</p> : error && !data ? <p className="employee-state employee-error" role="alert">{error.message}</p> : !data?.logs.length ? (
          <div className="employee-state"><ScrollText aria-hidden="true" /><strong>No audit entries found</strong><span>{filters.q || filters.action ? 'Try clearing the filters.' : 'Sensitive actions will be logged here as they happen.'}</span></div>
        ) : (
          <table className="employee-table audit-table">
            <caption className="sr-only">Audit log entries</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Action</th><th scope="col">Actor</th><th scope="col">Record</th><th scope="col">Summary</th></tr></thead>
            <tbody>
              {data.logs.map((log) => (
                <tr key={log.id}>
                  <td className="nowrap">{formatTimestamp(log.timestamp)}</td>
                  <td><code className="action-code">{log.action}</code></td>
                  <td><span className="employee-status">{log.userRole || 'system'}</span></td>
                  <td className="mono-cell">{log.recordId.slice(0, 12)}</td>
                  <td className="summary-cell">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && data.pages > 1 && (
        <div className="pagination">
          <Button type="button" variant="outline" size="sm" disabled={data.page <= 1} onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}>Previous</Button>
          <span>Page {data.page} of {data.pages}</span>
          <Button type="button" variant="outline" size="sm" disabled={data.page >= data.pages} onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}>Next</Button>
        </div>
      )}
      {error && data && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{error.message}</p>}
    </section>
  )
}

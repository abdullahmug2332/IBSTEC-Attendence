'use client'

import { FormEvent, useEffect, useState } from 'react'
import useSWR from 'swr'
import { CircleAlert, Database, RefreshCw, Server, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'

type StorageState = {
  backend: 'sheets' | 'mysql'
  sheetsConnected: boolean
  mysql: {
    host: string
    port: number
    portValid: boolean
    user: string
    database: string
    ssl: boolean
    hasPassword: boolean
    passwordReadable: boolean
  }
}
type StorageResponse = StorageState & { error?: string }
type ActionResponse = { ok?: boolean; message?: string; error?: string; state?: StorageState }
type PendingAction = '' | 'test' | 'switch-mysql' | 'switch-sheets'

async function fetcher(url: string): Promise<StorageResponse> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
  const result = await response.json() as StorageResponse
  if (!response.ok) throw new Error(result.error ?? 'Storage settings could not be loaded.')
  return result
}

export default function StorageSettings() {
  const { data, error, isLoading, mutate } = useSWR<StorageResponse>('/api/admin/storage', fetcher, { revalidateOnFocus: false })
  const [selectedBackend, setSelectedBackend] = useState<'sheets' | 'mysql'>('sheets')
  const [initialized, setInitialized] = useState(false)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('3306')
  const [user, setUser] = useState('')
  const [database, setDatabase] = useState('')
  const [password, setPassword] = useState('')
  const [ssl, setSsl] = useState(false)
  const [pending, setPending] = useState<PendingAction>('')
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (!data || initialized) return
    setSelectedBackend(data.backend)
    setHost(data.mysql.host)
    setPort(String(data.mysql.port))
    setUser(data.mysql.user)
    setDatabase(data.mysql.database)
    setSsl(data.mysql.ssl)
    setPassword('')
    setInitialized(true)
  }, [data, initialized])

  function chooseBackend(backend: 'sheets' | 'mysql') {
    if (pending) return
    setSelectedBackend(backend)
    setMessage('')
    setFailure('')
  }

  async function run(action: Exclude<PendingAction, ''>) {
    if (pending || !data) return
    if (action === 'switch-mysql' && !window.confirm('Switch the active data source to MySQL? Existing workspace records will be copied first, then MySQL becomes the live store.')) return
    if (action === 'switch-sheets' && !window.confirm('Switch the active data source back to Google Sheets? Current MySQL records will be copied to the connected spreadsheet first.')) return
    setPending(action)
    setMessage('')
    setFailure('')
    try {
      const payload = action === 'switch-sheets'
        ? { action }
        : { action, host, port, user, password, database, ssl }
      const response = await fetch('/api/admin/storage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      })
      const result = await response.json() as ActionResponse
      if (!response.ok || !result.ok) throw new Error(result.error ?? 'The storage action could not be completed.')
      if (result.state) {
        setInitialized(false)
        setPassword('')
        await mutate({ ...result.state, error: undefined }, { revalidate: false })
      }
      setMessage(result.message ?? 'Storage settings updated.')
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : 'The storage action could not be completed.')
    } finally {
      setPending('')
    }
  }

  function testConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run('test')
  }

  const busy = Boolean(pending)
  const loading = isLoading && !data

  return (
    <section className="storage-panel" aria-labelledby="storage-title">
      <div className="storage-panel-head">
        <div className="storage-title">
          <div className="storage-icon"><Database aria-hidden="true" /></div>
          <div><h3 id="storage-title">Operational data source</h3><p>Choose where employees, attendance, and leave records are stored.</p></div>
        </div>
        {data && <span className={`storage-active-badge ${data.backend === 'mysql' ? 'is-mysql' : ''}`}><i />{data.backend === 'mysql' ? 'MySQL active' : 'Google Sheets active'}</span>}
      </div>

      {loading ? <p className="storage-loading" role="status"><RefreshCw aria-hidden="true" /> Loading storage settings…</p> : error && !data ? <p className="storage-message is-error" role="alert"><CircleAlert aria-hidden="true" />{error.message}</p> : (
        <>
          <div className="storage-options" role="radiogroup" aria-label="Operational data source">
            <label className="storage-option">
              <input type="radio" name="storage-backend" value="sheets" checked={selectedBackend === 'sheets'} onChange={() => chooseBackend('sheets')} disabled={busy} />
              <span className="storage-option-copy"><strong>Google Sheets {data?.backend === 'sheets' && <em>Active</em>}</strong><span>The default. Uses the connected operational spreadsheet.</span></span>
            </label>
            <label className="storage-option">
              <input type="radio" name="storage-backend" value="mysql" checked={selectedBackend === 'mysql'} onChange={() => chooseBackend('mysql')} disabled={busy} />
              <span className="storage-option-copy"><strong>MySQL {data?.backend === 'mysql' && <em>Active</em>}</strong><span>Use your own MySQL database with the connection details below.</span></span>
            </label>
          </div>

          {selectedBackend === 'mysql' ? (
            <form className="storage-form" onSubmit={testConnection}>
              <div className="storage-field-grid">
                <div className="storage-field"><label htmlFor="mysql-host">Host</label><input id="mysql-host" value={host} onChange={(event) => setHost(event.target.value)} placeholder="db.example.com" autoComplete="off" spellCheck={false} required disabled={busy} /></div>
                <div className="storage-field"><label htmlFor="mysql-port">Port</label><input id="mysql-port" value={port} onChange={(event) => setPort(event.target.value)} type="number" inputMode="numeric" min={1} max={65535} autoComplete="off" required disabled={busy} /></div>
                <div className="storage-field"><label htmlFor="mysql-database">Database name</label><input id="mysql-database" value={database} onChange={(event) => setDatabase(event.target.value)} placeholder="daymark_attendance" autoComplete="off" spellCheck={false} required disabled={busy} /></div>
                <div className="storage-field"><label htmlFor="mysql-user">Username</label><input id="mysql-user" value={user} onChange={(event) => setUser(event.target.value)} autoComplete="off" spellCheck={false} required disabled={busy} /></div>
                <div className="storage-field is-wide">
                  <label htmlFor="mysql-password">Password</label>
                  <input id="mysql-password" value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="new-password" maxLength={1024} placeholder={data?.mysql.hasPassword ? (data.mysql.passwordReadable ? 'Saved password — leave blank to keep it' : 'Saved password could not be read — re-enter it') : 'MySQL password'} required={!data?.mysql.passwordReadable} disabled={busy} />
                  <small>{data?.mysql.hasPassword ? 'Stored encrypted on the server. It is never displayed again.' : 'Encrypted before it is saved. It is never returned to the browser.'}</small>
                </div>
                <div className="storage-field is-wide">
                  <label className="storage-check"><input type="checkbox" checked={ssl} onChange={(event) => setSsl(event.target.checked)} disabled={busy} /><span>Require TLS/SSL <small>(recommended for hosted databases)</small></span></label>
                </div>
              </div>
              {failure && <p className="storage-message is-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}
              {message && <p className="storage-message is-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
              <div className="storage-actions">
                <p className="storage-actions-copy">Tables are created automatically with a <code>daymark_</code> prefix. Existing records are copied before MySQL becomes active.</p>
                <div className="storage-action-buttons">
                  <Button type="submit" variant="outline" size="sm" disabled={busy || !data}>{pending === 'test' ? 'Testing…' : 'Test connection'}</Button>
                  <Button type="button" size="sm" disabled={busy || !data} onClick={() => void run('switch-mysql')}>{pending === 'switch-mysql' ? 'Switching…' : data?.backend === 'mysql' ? 'Update MySQL' : 'Switch to MySQL'}</Button>
                </div>
              </div>
            </form>
          ) : (
            <div className="storage-form">
              {failure && <p className="storage-message is-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}
              {message && <p className="storage-message is-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
              <div className="storage-actions">
                <p className="storage-actions-copy">{data?.backend === 'mysql' ? 'Copies the current MySQL records back to the connected spreadsheet before Google Sheets becomes active.' : 'Google Sheets is the default backend. No database setup is needed.'}</p>
                {data?.backend === 'mysql' && <div className="storage-action-buttons"><Button type="button" size="sm" disabled={busy || !data.sheetsConnected} onClick={() => void run('switch-sheets')}>{pending === 'switch-sheets' ? 'Switching…' : 'Switch to Google Sheets'}</Button></div>}
              </div>
              {data && !data.sheetsConnected && <p className="storage-message is-error" role="alert"><CircleAlert aria-hidden="true" />Connect the operational Google spreadsheet before switching back.</p>}
            </div>
          )}

          <div className="storage-note">
            <ShieldCheck aria-hidden="true" />
            <span>Google Sheets remains the control plane for sign-in sessions and this storage setting, so keep it connected. MySQL stores workspace records only. <Server aria-hidden="true" /> Credentials are encrypted at rest and never returned to this page.</span>
          </div>
        </>
      )}
    </section>
  )
}

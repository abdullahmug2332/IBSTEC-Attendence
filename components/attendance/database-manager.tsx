'use client'

import { FormEvent, useState } from 'react'
import useSWR from 'swr'
import {
  CircleAlert, CircleCheck, Database, Download, FileJson, FileSpreadsheet, RefreshCw, Save, Server, ShieldCheck, TriangleAlert, Upload,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch, errorMessage } from '@/lib/client'

type TabStatus = { title: string; required: boolean; present: boolean; structureOk: boolean | null; expected: string[]; actual: string[] }
type DatabaseResponse = {
  backend: 'sheets' | 'mysql'
  connected: boolean
  spreadsheet: { id: string; title: string; url: string; tabs: TabStatus[] } | null
  counts: Record<string, number>
  valid: boolean
  error?: string
}
type TestResult = { ok: boolean; spreadsheet: { id: string; title: string; tabs: TabStatus[] }; readyToUse: boolean }
type CategoryCount = { total: number; valid: number; invalid: number; duplicates: number }
type ImportPreview = { canImport: boolean; categories: string[]; counts: Record<string, CategoryCount>; issues: Array<{ category: string; index: number; id: string; reason: string }>; issueTotal: number; warnings: string[]; newEmployees: number }
type ImportResult = { ok: boolean; mode: 'merge' | 'replace'; imported: Record<string, number>; auditRecorded?: boolean; warnings?: string[]; error?: string }

const EXPORT_CATEGORIES = [
  { key: 'shifts', label: 'Shifts & timings' },
  { key: 'departments', label: 'Departments' },
  { key: 'employees', label: 'Employees' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'leaves', label: 'Leaves' },
  { key: 'holidays', label: 'Holidays' },
  { key: 'settings', label: 'Settings' },
] as const

function databaseFetcher(url: string) { return apiFetch<DatabaseResponse>(url) }

function tabLabel(tab: TabStatus) {
  if (!tab.present) return 'Missing tab'
  if (tab.structureOk === false) return 'Column mismatch'
  return 'Ready'
}

export default function DatabaseManager() {
  const { data, error, isLoading, mutate } = useSWR<DatabaseResponse>('/api/admin/database', databaseFetcher, { revalidateOnFocus: false })
  const [url, setUrl] = useState('')
  const [copyData, setCopyData] = useState(false)
  const [testing, setTesting] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [testResult, setTestResult] = useState<TestResult | null>(null)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  const [exportCategories, setExportCategories] = useState<string[]>(EXPORT_CATEGORIES.map((category) => category.key))
  const [importCategories, setImportCategories] = useState<string[]>(EXPORT_CATEGORIES.map((category) => category.key))
  const [fileName, setFileName] = useState('')
  const [importData, setImportData] = useState<unknown>(null)
  const [fileError, setFileError] = useState('')
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [confirmMerge, setConfirmMerge] = useState(false)
  const [confirmReplace, setConfirmReplace] = useState('')
  const [importing, setImporting] = useState(false)
  const [importMessage, setImportMessage] = useState('')
  const [importFailure, setImportFailure] = useState('')
  const [importResult, setImportResult] = useState<ImportResult | null>(null)

  function toggleCategory(list: string[], setList: (value: string[]) => void, key: string) {
    setList(list.includes(key) ? list.filter((item) => item !== key) : [...list, key])
  }

  function exportUrl() {
    const selected = exportCategories.length === EXPORT_CATEGORIES.length ? '' : `?categories=${encodeURIComponent(exportCategories.join(','))}`
    return `/api/admin/backup${selected}`
  }

  async function testConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (testing || switching) return
    setTesting(true)
    setTestResult(null)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<TestResult>('/api/admin/database', { method: 'POST', body: JSON.stringify({ action: 'test', url }) })
      setTestResult(result)
    } catch (cause) {
      setFailure(errorMessage(cause, 'The spreadsheet could not be reached.'))
    } finally {
      setTesting(false)
    }
  }

  async function switchSpreadsheet() {
    if (switching || testing) return
    const targetLabel = testResult?.spreadsheet.title ?? 'the entered spreadsheet'
    const prompt = copyData
      ? `Switch the active operational spreadsheet to ${targetLabel}? Existing workspace records will be copied into it first. Download a backup before a major change.`
      : `Switch the active operational spreadsheet to ${targetLabel}? Its existing tabs will be validated and the current spreadsheet will be left untouched. Download a backup first.`
    if (!window.confirm(prompt)) return
    setSwitching(true)
    setMessage('')
    setFailure('')
    try {
      const result = await apiFetch<{ message: string; auditRecorded?: boolean; state?: DatabaseResponse }>('/api/admin/database', { method: 'POST', body: JSON.stringify({ action: 'switch', url, copyData }) })
      if (result.state) await mutate({ ...result.state, error: undefined }, { revalidate: false })
      else await mutate()
      setMessage(result.auditRecorded === false ? `${result.message} The audit log could not be written.` : result.message)
      setUrl('')
      setTestResult(null)
      setCopyData(false)
    } catch (cause) {
      setFailure(errorMessage(cause, 'The active spreadsheet could not be changed.'))
    } finally {
      setSwitching(false)
    }
  }

  async function handleFile(file: File | undefined) {
    setFileError('')
    setPreview(null)
    setImportResult(null)
    setImportMessage('')
    setImportFailure('')
    setConfirmMerge(false)
    setConfirmReplace('')
    setFileName('')
    setImportData(null)
    if (!file) return
    if (file.size > 2_000_000) {
      setFileError('The backup file is larger than the 2 MB limit.')
      return
    }
    try {
      const text = await file.text()
      const parsed: unknown = JSON.parse(text)
      setImportData(parsed)
      setFileName(file.name)
    } catch {
      setFileError('The selected file is not valid JSON.')
    }
  }

  async function runPreview() {
    if (!importData || previewing || importing) return
    setPreviewing(true)
    setImportFailure('')
    setImportMessage('')
    setImportResult(null)
    try {
      const result = await apiFetch<{ preview: ImportPreview }>('/api/admin/backup', {
        method: 'POST',
        body: JSON.stringify({ mode: 'preview', importMode: importMode, categories: importCategories, data: importData }),
      })
      setPreview(result.preview)
    } catch (cause) {
      setPreview(null)
      setImportFailure(errorMessage(cause, 'The backup could not be validated.'))
    } finally {
      setPreviewing(false)
    }
  }

  async function runImport() {
    if (!importData || !preview?.canImport || importing) return
    if (importMode === 'merge' && !confirmMerge) return
    if (importMode === 'replace' && confirmReplace !== 'REPLACE') return
    setImporting(true)
    setImportFailure('')
    setImportMessage('')
    try {
      const result = await apiFetch<ImportResult>('/api/admin/backup', {
        method: 'POST',
        body: JSON.stringify({ mode: importMode, categories: importCategories, data: importData, confirm: importMode.toUpperCase() }),
      })
      setImportResult(result)
      setImportMessage(result.auditRecorded === false ? 'Import completed, but the audit log could not be written.' : `Import completed (${importMode}).`)
      await mutate()
    } catch (cause) {
      setImportFailure(errorMessage(cause, 'The backup could not be imported.'))
    } finally {
      setImporting(false)
    }
  }

  if (isLoading && !data) return <p className="employee-state" role="status">Loading database status…</p>
  if (error && !data) return <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{error.message}</p>
  const db = data

  return (
    <section className="database-manager" aria-labelledby="database-title">
      <div className="page-heading section-view">
        <div><p className="eyebrow">DAYMARK / DATABASE</p><h1 id="database-title">Database management<span className="heading-period">.</span></h1><p className="page-subtitle">Inspect the active Google Sheets workspace, switch spreadsheets, and export or restore JSON backups.</p></div>
        <span className={`storage-active-badge ${db?.backend === 'mysql' ? 'is-mysql' : ''}`}><i />{db?.backend === 'mysql' ? 'MySQL active' : 'Google Sheets active'}</span>
      </div>

      {message && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{message}</p>}
      {failure && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{failure}</p>}

      <section className="surface">
        <div className="surface-header">
          <div><h2>Active operational spreadsheet</h2><p>Required tabs are validated against the expected column structure.</p></div>
          {db?.connected && <span className={`status-pill ${db.valid ? 'status-present' : 'status-absent'}`}>{db.valid ? 'Structure valid' : 'Needs attention'}</span>}
        </div>
        {!db?.connected || !db.spreadsheet ? (
          <div className="employee-state"><Database aria-hidden="true" /><strong>No spreadsheet connected</strong><span>Run initial setup or switch to a valid Google Sheet below.</span></div>
        ) : (
          <div className="db-summary">
            <div className="db-identity">
              <div><span className="eyebrow">SPREADSHEET</span><strong>{db.spreadsheet.title}</strong></div>
              <a href={db.spreadsheet.url} target="_blank" rel="noreferrer">Open in Google Sheets</a>
              <code>{db.spreadsheet.id}</code>
            </div>
            <div className="count-chips">
              {Object.entries(db.counts).map(([table, count]) => <span key={table}><strong>{count}</strong>{table}</span>)}
            </div>
            <div className="tab-status-grid">
              {db.spreadsheet.tabs.map((tab) => (
                <div className={`tab-status ${tab.present && tab.structureOk !== false ? 'is-ok' : 'is-bad'}`} key={tab.title}>
                  {tab.present && tab.structureOk !== false ? <CircleCheck aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
                  <div><strong>{tab.title}</strong><small>{tabLabel(tab)}</small>{tab.structureOk === false && <small>Found: {tab.actual.join(', ') || 'empty'} · Expected: {tab.expected.join(', ')}</small>}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="surface">
        <div className="surface-header"><div><h2>Connect or change spreadsheet</h2><p>Use a Google Sheets URL shared with the service account. Existing records are never deleted.</p></div><Server aria-hidden="true" className="command-icon" /></div>
        <form className="settings-form" onSubmit={testConnection}>
          <div className="form-grid">
            <div className="employee-field employee-field-wide">
              <label htmlFor="db-url">Google Sheets URL</label>
              <input id="db-url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…/edit" required disabled={testing || switching} spellCheck={false} autoComplete="off" />
              <small>Required tabs: Employees, Departments, Attendance, Leaves, Holidays, Settings, AuditLogs. Missing tabs are created automatically on switch; existing data is left intact.</small>
            </div>
            <label className="toggle-row employee-field-wide"><input type="checkbox" checked={copyData} onChange={(event) => setCopyData(event.target.checked)} disabled={testing || switching} /><span><strong>Copy current workspace records into the target spreadsheet</strong><small>Recommended when moving to a new sheet. The target must contain your active administrator account; copying includes it.</small></span></label>
          </div>
          {testResult && (
            <div className="db-test-result" role="status">
              <strong><CircleCheck aria-hidden="true" /> Connected to {testResult.spreadsheet.title}</strong>
              <div className="db-test-tabs">
                {testResult.spreadsheet.tabs.map((tab) => <span key={tab.title} className={tab.present && tab.structureOk !== false ? 'is-ok' : 'is-bad'}>{tab.title}: {tabLabel(tab)}</span>)}
              </div>
              <small>{testResult.readyToUse ? 'All required tabs and columns are ready.' : 'Missing tabs will be created on switch. Column mismatches must be fixed in the spreadsheet first.'}</small>
            </div>
          )}
          <div className="form-footer">
            <p>Before switching, download a JSON backup from the section below. The current spreadsheet stays untouched.</p>
            <div className="button-row">
              <Button type="submit" variant="outline" disabled={testing || switching}>{testing ? <><RefreshCw className="spin" aria-hidden="true" /> Testing…</> : 'Test connection'}</Button>
              <Button type="button" disabled={testing || switching || !url} onClick={() => void switchSpreadsheet()}>{switching ? 'Switching…' : 'Switch active spreadsheet'}</Button>
            </div>
          </div>
        </form>
      </section>

      <div className="panel-grid-2">
        <section className="surface">
          <div className="surface-header"><div><h2>Export & templates</h2><p>Download operational data or starter templates.</p></div><Download aria-hidden="true" className="command-icon" /></div>
          <div className="db-export">
            <fieldset className="check-grid"><legend>Categories to export</legend>
              {EXPORT_CATEGORIES.map((category) => (
                <label key={category.key} className="toggle-row"><input type="checkbox" checked={exportCategories.includes(category.key)} onChange={() => toggleCategory(exportCategories, setExportCategories, category.key)} /><span><strong>{category.label}</strong></span></label>
              ))}
            </fieldset>
            <p className="helper-copy">Backups never contain passwords, password hashes, Google credentials, or storage credentials.</p>
            <div className="button-row">
              <a className={`button-link ${exportCategories.length === 0 ? 'is-disabled' : ''}`} href={exportCategories.length ? exportUrl() : undefined} aria-disabled={exportCategories.length === 0}><FileJson aria-hidden="true" /> Export JSON backup</a>
              <a className="button-link is-secondary" href="/api/admin/backup?template=json"><FileJson aria-hidden="true" /> JSON template</a>
              <a className="button-link is-secondary" href="/api/admin/backup?template=sheets"><FileSpreadsheet aria-hidden="true" /> Google Sheets template</a>
            </div>
          </div>
        </section>

        <section className="surface">
          <div className="surface-header"><div><h2>Import backup</h2><p>Upload JSON, validate it, preview every record, then confirm.</p></div><Upload aria-hidden="true" className="command-icon" /></div>
          <div className="db-import">
            <div className="employee-field">
              <label htmlFor="backup-file">JSON backup file</label>
              <input id="backup-file" type="file" accept="application/json,.json" onChange={(event) => void handleFile(event.target.files?.[0])} disabled={importing} />
              {fileName && <small>Selected: {fileName}</small>}
              {fileError && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{fileError}</p>}
            </div>
            <fieldset className="check-grid"><legend>Categories to import</legend>
              {EXPORT_CATEGORIES.map((category) => (
                <label key={category.key} className="toggle-row"><input type="checkbox" checked={importCategories.includes(category.key)} onChange={() => { toggleCategory(importCategories, setImportCategories, category.key); setPreview(null); setConfirmReplace(''); setConfirmMerge(false) }} disabled={importing} /><span><strong>{category.label}</strong></span></label>
              ))}
            </fieldset>
            <fieldset className="radio-row"><legend>Import mode</legend>
              <label><input type="radio" name="import-mode" checked={importMode === 'merge'} onChange={() => { setImportMode('merge'); setPreview(null); setConfirmReplace(''); setConfirmMerge(false) }} disabled={importing} /> <span><strong>Merge</strong> — add or update matching records, keep everything else</span></label>
              <label><input type="radio" name="import-mode" checked={importMode === 'replace'} onChange={() => { setImportMode('replace'); setPreview(null); setConfirmReplace(''); setConfirmMerge(false) }} disabled={importing} /> <span><strong>Replace</strong> — remove existing records in selected categories first</span></label>
            </fieldset>
            <div className="button-row">
              <Button type="button" variant="outline" size="sm" onClick={() => void runPreview()} disabled={!importData || previewing || importing || importCategories.length === 0}>{previewing ? 'Validating…' : 'Validate & preview'}</Button>
            </div>

            {preview && (
              <div className="import-preview" role="status">
                <div className="preview-counts">
                  {Object.entries(preview.counts).map(([category, count]) => (
                    <span key={category} className={count.invalid || count.duplicates ? 'has-issue' : ''}><strong>{category}</strong>{count.valid} valid{count.invalid ? ` · ${count.invalid} invalid` : ''}{count.duplicates ? ` · ${count.duplicates} duplicates` : ''} of {count.total}</span>
                  ))}
                </div>
                {preview.warnings.map((warning) => <p key={warning} className="notice notice-warning"><TriangleAlert aria-hidden="true" />{warning}</p>)}
                {preview.issueTotal > 0 && (
                  <div className="preview-issues">
                    <strong><CircleAlert aria-hidden="true" /> {preview.issueTotal} issue{preview.issueTotal === 1 ? '' : 's'} must be resolved</strong>
                    <ul>{preview.issues.map((issue, index) => <li key={`${issue.category}-${issue.index}-${index}`}><code>{issue.category}[{issue.index}]</code> {issue.id}: {issue.reason}</li>)}</ul>
                    {preview.issueTotal > preview.issues.length && <small>Showing the first {preview.issues.length} of {preview.issueTotal} issues.</small>}
                  </div>
                )}
                {preview.canImport && importMode === 'merge' && (
                  <label className="toggle-row"><input type="checkbox" checked={confirmMerge} onChange={(event) => setConfirmMerge(event.target.checked)} disabled={importing} /><span><strong>I confirmed this merge</strong><small>Matching records will be updated; unrelated records remain.</small></span></label>
                )}
                {preview.canImport && importMode === 'replace' && (
                  <div className="employee-field">
                    <label htmlFor="replace-confirm">Type REPLACE to confirm deleting existing records in the selected categories</label>
                    <input id="replace-confirm" value={confirmReplace} onChange={(event) => setConfirmReplace(event.target.value)} placeholder="REPLACE" autoComplete="off" disabled={importing} />
                  </div>
                )}
                <div className="button-row">
                  <Button type="button" size="sm" onClick={() => void runImport()} disabled={!preview.canImport || importing || (importMode === 'merge' ? !confirmMerge : confirmReplace !== 'REPLACE')}>{importing ? 'Importing…' : importMode === 'replace' ? 'Replace records' : 'Merge records'}</Button>
                </div>
              </div>
            )}

            {importMessage && <p className="notice notice-success" role="status"><ShieldCheck aria-hidden="true" />{importMessage}</p>}
            {importFailure && <p className="notice notice-error" role="alert"><CircleAlert aria-hidden="true" />{importFailure}</p>}
            {importResult && (
              <div className="import-result">
                {Object.entries(importResult.imported).map(([category, count]) => <span key={category}><strong>{count}</strong> {category}</span>)}
              </div>
            )}
            <div className="settings-note"><Save aria-hidden="true" /><span>In replace mode, imported employees keep their existing password when the account already exists; new accounts start without a password and must be given one from the Employees tab.</span></div>
          </div>
        </section>
      </div>
    </section>
  )
}

'use client'
import { useState } from 'react'
import { Database, FileJson, Sheet } from 'lucide-react'
import { Field, PasswordField } from './kit'

export type StorageInfo = { provider?: string; spreadsheetId?: string; clientEmail?: string; hasKey?: boolean; host?: string; port?: string; user?: string; database?: string; ssl?: boolean; hasPassword?: boolean }
const OPTIONS = [
  { id: 'sheets', name: 'Google Sheets', note: 'Default', icon: Sheet },
  { id: 'mysql', name: 'MySQL', note: 'Larger teams', icon: Database },
  { id: 'json', name: 'JSON file', note: 'One computer', icon: FileJson },
]
/** Form fields are read with storageBody() by the form around this. */
export function StorageFields({ info }: { info: StorageInfo }) {
  const [provider, setProvider] = useState(info.provider ?? 'sheets')
  const [key, setKey] = useState(''), [file, setFile] = useState('')
  return (
    <>
      <div className="choice-row" role="radiogroup" aria-label="Storage type">
        {OPTIONS.map(({ id, name, note, icon: Icon }) => (
          <label key={id} className={`choice ${provider === id ? 'choice-on' : ''}`}>
            <input type="radio" name="provider" value={id} checked={provider === id} onChange={() => setProvider(id)} />
            <Icon aria-hidden="true" /><strong>{name}</strong><small>{note}</small>
          </label>
        ))}
      </div>
      {provider === 'sheets' && <>
        <Field label="Spreadsheet link" name="spreadsheetId" defaultValue={info.spreadsheetId} placeholder="https://docs.google.com/spreadsheets/d/…" required />
        <Field label="Google service account key (.json file)" hint={file || (info.hasKey ? `Saved: ${info.clientEmail}. Choose a file only to replace it.` : 'The key is encrypted and saved on the server only.')}>
          <input type="file" accept=".json,application/json" required={!info.hasKey} onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) { setKey(''); setFile(''); return }
            const t = await f.text(); setKey(t)
            try { setFile(`Share your spreadsheet with ${JSON.parse(t).client_email} as Editor.`) } catch { setFile('This file is not valid JSON.') }
          }} />
        </Field>
        <input type="hidden" name="serviceAccount" value={key} />
      </>}
      {provider === 'mysql' && <div className="field-grid">
        <Field label="Host" name="host" defaultValue={info.host || 'localhost'} required />
        <Field label="Port" name="port" type="number" defaultValue={info.port || '3306'} required />
        <Field label="Username" name="user" defaultValue={info.user} autoComplete="off" required />
        <PasswordField label="Password" name="password" autoComplete="new-password" hint={info.hasPassword ? 'Leave empty to keep the saved password.' : undefined} />
        <Field label="Database name" name="database" defaultValue={info.database} required />
        <label className="check"><input type="checkbox" name="ssl" defaultChecked={info.ssl} /> Use a secure (SSL) connection</label>
      </div>}
      {provider === 'json' && <p className="note">Data is saved in <code>data/attendance.json</code> on the computer that runs this software. Make regular backups. This option does not work on Vercel.</p>}
    </>
  )
}
export const storageBody = (v: Record<string, unknown>) => ({ ...v, ssl: v.ssl === 'on' })

import 'server-only'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export class AppError extends Error {
  constructor(public status: number, message: string, public code = '') { super(message) }
}
export type Provider = 'sheets' | 'mysql' | 'json'
export type Config = {
  provider: Provider
  sheets: { spreadsheetId: string; clientEmail: string; privateKey: string }
  mysql: { host: string; port: number; user: string; password: string; database: string; ssl: boolean }
}

export const DATA_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), 'data')
/** Vercel has no permanent disk: there, settings come from environment variables only. */
export const canWrite = () => !process.env.VERCEL
const FILE = path.join(DATA_DIR, 'config.enc')
const SECRET_FILE = path.join(DATA_DIR, 'secret')

export function writePrivate(file: string, text: string) {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
  writeFileSync(`${file}.tmp`, text, { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

export function secret(): string {
  const env = process.env.AUTH_SECRET || process.env.BETTER_AUTH_SECRET
  if (env) {
    if (env.length < 32) throw new AppError(503, 'AUTH_SECRET must be at least 32 characters long.')
    return env
  }
  if (!canWrite()) throw new AppError(503, 'Set AUTH_SECRET in your hosting environment variables, then redeploy.')
  if (!existsSync(SECRET_FILE)) writePrivate(SECRET_FILE, randomBytes(32).toString('hex'))
  return readFileSync(SECRET_FILE, 'utf8').trim()
}
const key = () => createHash('sha256').update(`config:${secret()}`).digest()

/** Accepts a pasted value with quotes around it. */
const env = (name: string) => (process.env[name] ?? '').trim().replace(/^(["'])([\s\S]*)\1$/, '$2')
function envConfig(): Config {
  const e = process.env
  let account: { client_email?: string; private_key?: string } = {}
  if (env('GOOGLE_SERVICE_ACCOUNT_JSON')) {
    try { account = JSON.parse(env('GOOGLE_SERVICE_ACCOUNT_JSON')) } catch { throw new AppError(503, 'GOOGLE_SERVICE_ACCOUNT_JSON is not valid. Paste the complete content of the Google key file.') }
  }
  const sheet = env('GOOGLE_CONTROL_SPREADSHEET_ID')
  return {
    provider: (['sheets', 'mysql', 'json'].includes(e.STORAGE_PROVIDER ?? '') ? e.STORAGE_PROVIDER : 'sheets') as Provider,
    sheets: {
      spreadsheetId: sheet.match(/\/d\/([\w-]+)/)?.[1] ?? sheet, clientEmail: account.client_email || env('GOOGLE_SERVICE_ACCOUNT_EMAIL'),
      privateKey: (account.private_key || env('GOOGLE_PRIVATE_KEY')).replace(/\\n/g, '\n'),
    },
    mysql: {
      host: e.MYSQL_HOST ?? '', port: Number(e.MYSQL_PORT) || 3306, user: e.MYSQL_USER ?? '',
      password: e.MYSQL_PASSWORD ?? '', database: e.MYSQL_DATABASE ?? '', ssl: e.MYSQL_SSL === 'true',
    },
  }
}

export function readConfig(): Config {
  if (!canWrite() || !existsSync(FILE)) return envConfig()
  try {
    const b = Buffer.from(readFileSync(FILE, 'utf8'), 'base64')
    const d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12))
    d.setAuthTag(b.subarray(12, 28))
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'))
  } catch {
    throw new AppError(503, 'Saved storage settings cannot be read. AUTH_SECRET may have changed. Restore it, or delete data/config.enc and connect the storage again.')
  }
}
export function saveConfig(c: Config) {
  const iv = randomBytes(12)
  const e = createCipheriv('aes-256-gcm', key(), iv)
  const body = Buffer.concat([e.update(JSON.stringify(c), 'utf8'), e.final()])
  writePrivate(FILE, Buffer.concat([iv, e.getAuthTag(), body]).toString('base64'))
}
export function isConfigured(c: Config) {
  if (c.provider === 'json') return canWrite()
  if (c.provider === 'mysql') return Boolean(c.mysql.host && c.mysql.user && c.mysql.database)
  return Boolean(c.sheets.spreadsheetId && c.sheets.clientEmail && c.sheets.privateKey)
}

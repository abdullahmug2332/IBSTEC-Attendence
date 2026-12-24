import 'server-only'

import { isIP } from 'node:net'
import type { MysqlConnectionConfig } from './types'

const HOSTNAME_PATTERN = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*$/
const DATABASE_PATTERN = /^[A-Za-z0-9_$-]{1,64}$/

export class StorageInputError extends Error {}

export function parseMysqlConfigInput(input: Record<string, unknown>, existing: { password?: string | null; ssl?: boolean } = {}): MysqlConnectionConfig {
  const host = typeof input.host === 'string' ? input.host.trim() : ''
  if (!host || (isIP(host) === 0 && !HOSTNAME_PATTERN.test(host))) throw new StorageInputError('Enter a valid MySQL host name or IP address.')

  const portText = typeof input.port === 'number' ? String(input.port) : typeof input.port === 'string' ? input.port.trim() : ''
  if (!/^\d{1,5}$/.test(portText)) throw new StorageInputError('Enter a MySQL port between 1 and 65535.')
  const port = Number(portText)
  if (port < 1 || port > 65535) throw new StorageInputError('Enter a MySQL port between 1 and 65535.')

  const user = typeof input.user === 'string' ? input.user.trim() : ''
  if (!user || user.length > 128 || /[\u0000-\u001f\u007f]/.test(user)) throw new StorageInputError('Enter a valid MySQL username.')

  const database = typeof input.database === 'string' ? input.database.trim() : ''
  if (!DATABASE_PATTERN.test(database)) throw new StorageInputError('Enter a valid MySQL database name using letters, numbers, underscores, or dashes.')

  const enteredPassword = typeof input.password === 'string' ? input.password : ''
  const password = enteredPassword.length ? enteredPassword : existing.password ?? ''
  if (!password || password.includes('\u0000') || Buffer.byteLength(password, 'utf8') > 1024) throw new StorageInputError('Enter the MySQL password for this account.')

  let ssl = existing.ssl ?? false
  if ('ssl' in input) {
    if (typeof input.ssl !== 'boolean') throw new StorageInputError('Choose whether to use TLS for the MySQL connection.')
    ssl = input.ssl
  }

  return { host, port, user, password, database, ssl }
}

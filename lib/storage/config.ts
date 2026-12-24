import 'server-only'

import { getControlValues, setControlValues } from '@/lib/sheets/repositories'
import { decryptSecret, encryptSecret } from './secrets'
import type { MysqlConnectionConfig, StorageBackend } from './types'

const STORAGE_KEYS = [
  'operationalBackend',
  'mysqlHost',
  'mysqlPort',
  'mysqlUser',
  'mysqlDatabase',
  'mysqlSsl',
  'mysqlPasswordEncrypted',
] as const

export class StorageConfigurationError extends Error {}

export type StoredMysqlSettings = {
  host: string
  port: number
  portValid: boolean
  user: string
  database: string
  ssl: boolean
  password: string | null
  passwordStored: boolean
  passwordReadable: boolean
}

export type StorageSettings = {
  backend: StorageBackend
  mysql: StoredMysqlSettings
}

export async function readStorageSettings(): Promise<StorageSettings> {
  const values = await getControlValues(STORAGE_KEYS)
  const portText = values.mysqlPort?.trim() ?? ''
  const parsedPort = portText ? Number(portText) : 3306
  const portValid = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
  const encryptedPassword = values.mysqlPasswordEncrypted?.trim() ?? ''
  let password: string | null = null
  if (encryptedPassword) {
    try {
      const decrypted = decryptSecret(encryptedPassword)
      password = decrypted.length ? decrypted : null
    } catch {
      password = null
    }
  }
  return {
    backend: values.operationalBackend === 'mysql' ? 'mysql' : 'sheets',
    mysql: {
      host: values.mysqlHost?.trim() ?? '',
      port: portValid ? parsedPort : 3306,
      portValid,
      user: values.mysqlUser?.trim() ?? '',
      database: values.mysqlDatabase?.trim() ?? '',
      ssl: values.mysqlSsl === 'true',
      password,
      passwordStored: Boolean(encryptedPassword),
      passwordReadable: Boolean(password),
    },
  }
}

export function mysqlConnectionFromSettings(settings: StorageSettings): MysqlConnectionConfig {
  const mysql = settings.mysql
  if (!mysql.host || !mysql.user || !mysql.database || !mysql.portValid) {
    throw new StorageConfigurationError('MySQL connection details are incomplete. Add the host, port, username, and database in Settings.')
  }
  if (!mysql.password) {
    throw new StorageConfigurationError(mysql.passwordStored
      ? 'The saved MySQL password could not be read. Re-enter it in Settings to reconnect.'
      : 'Enter the MySQL password in Settings before using MySQL.')
  }
  return { host: mysql.host, port: mysql.port, user: mysql.user, password: mysql.password, database: mysql.database, ssl: mysql.ssl }
}

export async function saveMysqlCredentials(config: MysqlConnectionConfig) {
  await setControlValues({
    mysqlHost: config.host,
    mysqlPort: String(config.port),
    mysqlUser: config.user,
    mysqlDatabase: config.database,
    mysqlSsl: config.ssl ? 'true' : 'false',
    mysqlPasswordEncrypted: encryptSecret(config.password),
  })
}

export async function setActiveStorageBackend(backend: StorageBackend) {
  await setControlValues({ operationalBackend: backend })
}

import 'server-only'

import { createHash } from 'node:crypto'
import mysql from 'mysql2/promise'
import type { Connection, Pool } from 'mysql2/promise'
import type { MysqlConnectionConfig } from '@/lib/storage/types'

export class MysqlConnectionError extends Error {}

function connectionOptions(config: MysqlConnectionConfig) {
  return {
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    charset: 'utf8mb4',
    connectTimeout: 10_000,
    ssl: config.ssl ? { rejectUnauthorized: true } : undefined,
  }
}

const pools = new Map<string, Pool>()

function poolKey(config: MysqlConnectionConfig) {
  return createHash('sha256')
    .update(JSON.stringify([config.host, config.port, config.user, config.password, config.database, config.ssl]))
    .digest('hex')
}

export function getMysqlPool(config: MysqlConnectionConfig) {
  const key = poolKey(config)
  const existing = pools.get(key)
  if (existing) return existing
  const pool = mysql.createPool({
    ...connectionOptions(config),
    waitForConnections: true,
    connectionLimit: 4,
    idleTimeout: 60_000,
    enableKeepAlive: true,
  })
  pools.set(key, pool)
  return pool
}

export function mysqlErrorMessage(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code ?? '') : ''
  const raw = error instanceof Error ? error.message : ''
  if (code === 'ER_ACCESS_DENIED_ERROR') return 'MySQL rejected the username or password.'
  if (code === 'ER_BAD_DB_ERROR') return 'The selected MySQL database does not exist.'
  if (code === 'ER_DBACCESS_DENIED_ERROR' || code === 'ER_TABLEACCESS_DENIED_ERROR' || code === 'ER_SPECIFIC_ACCESS_DENIED_ERROR' || code === 'ER_CANT_CREATE_TABLE') {
    return 'This MySQL user does not have permission to create or update tables in the selected database.'
  }
  if (code === 'ECONNREFUSED') return 'MySQL refused the connection. Check the host, port, and database server.'
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'The MySQL host could not be resolved.'
  if (code === 'ETIMEDOUT' || code === 'EHOSTUNREACH') return 'The MySQL server did not respond in time.'
  if (code === 'ER_SECURE_TRANSPORT_REQUIRED' || code === 'HANDSHAKE_SSL_ERROR' || /ssl|tls|secure transport/i.test(raw)) {
    return 'The MySQL server requires a different TLS setting. Toggle TLS and try again.'
  }
  if (code === 'ER_NOT_SUPPORTED_AUTH_MODE') return 'The MySQL server uses an authentication method this driver does not support.'
  if (code === 'ER_TOO_MANY_USER_CONNECTIONS' || code === 'ER_CON_COUNT_ERROR') return 'The MySQL server has reached its connection limit.'
  if (code === 'ER_DATA_TOO_LONG') return 'A workspace record is too long for the MySQL columns. No records were switched.'
  return 'Could not connect to MySQL. Check the host, port, username, password, and database name.'
}

export async function testMysqlConnection(config: MysqlConnectionConfig) {
  let connection: Connection | undefined
  try {
    connection = await mysql.createConnection(connectionOptions(config))
    const [rows] = await connection.query('SELECT VERSION() AS version')
    const first = Array.isArray(rows) ? rows[0] as { version?: unknown } | undefined : undefined
    return { version: first?.version == null ? 'MySQL' : String(first.version) }
  } catch (error) {
    throw new MysqlConnectionError(mysqlErrorMessage(error))
  } finally {
    if (connection) {
      try { await connection.end() } catch { /* The connection is already closed. */ }
    }
  }
}

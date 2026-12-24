export type StorageBackend = 'sheets' | 'mysql'

export type MysqlConnectionConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
  ssl: boolean
}

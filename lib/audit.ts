import 'server-only'

import { randomUUID } from 'node:crypto'
import type { OperationalStore } from '@/lib/storage/repositories'

export type AuditActor = { id: string; role: string }

export async function recordAudit(
  store: OperationalStore,
  actor: AuditActor | { id: string; role: string; employeeId?: string },
  action: string,
  recordId: string,
  summary: string,
): Promise<boolean> {
  try {
    await store.append('AuditLogs', {
      id: randomUUID(),
      userId: actor.id,
      userRole: actor.role,
      action,
      recordId,
      timestamp: new Date().toISOString(),
      summary: summary.slice(0, 900),
    })
    return true
  } catch {
    return false
  }
}

import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { readOperationalSettings, updateOperationalSettings } from '@/lib/settings'
import { readSecuritySettings, updateSecuritySettings } from '@/lib/security-settings'
import { getOperationalStore } from '@/lib/storage/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function timeZoneOptions() {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['Asia/Karachi', 'UTC', 'Asia/Dubai', 'Asia/Kolkata', 'Europe/London', 'America/New_York', 'America/Los_Angeles']
  }
}

export async function GET() {
  try {
    await requireRole('admin')
    const store = await getOperationalStore()
    const [settings, security] = await Promise.all([readOperationalSettings(store), readSecuritySettings()])
    return json({ settings, security, timeZoneOptions: timeZoneOptions() })
  } catch (error) {
    return errorResponse(error, 'Settings could not be loaded.')
  }
}

export async function PUT(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid settings.', 24_576)
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['settings', 'security']) || Object.keys(input).length === 0) return json({ error: 'The update includes unsupported fields.' }, 400)
    const store = await getOperationalStore()
    const changed: string[] = []
    if ('settings' in input) {
      if (!input.settings || typeof input.settings !== 'object' || Array.isArray(input.settings)) return json({ error: 'Enter valid organization settings.' }, 400)
      const result = await updateOperationalSettings(store, input.settings as Record<string, unknown>)
      if (result.error) return json({ error: result.error }, 400)
      changed.push(...result.changed.map((key) => `settings.${key}`))
    }
    if ('security' in input) {
      if (!input.security || typeof input.security !== 'object' || Array.isArray(input.security)) return json({ error: 'Enter valid security settings.' }, 400)
      const result = await updateSecuritySettings(input.security as Record<string, unknown>)
      if (result.error) return json({ error: result.error }, 400)
      changed.push(...result.changed.map((key) => `security.${key}`))
    }
    const [settings, security] = await Promise.all([readOperationalSettings(store), readSecuritySettings()])
    let auditRecorded = true
    if (changed.length) {
      auditRecorded = await recordAudit(store, actor, 'settings.update', 'settings', `Updated configuration: ${changed.join(', ')}.`)
    }
    return json({ settings, security, changed, auditRecorded })
  } catch (error) {
    return errorResponse(error, 'Settings could not be saved. Check the data source and try again.')
  }
}

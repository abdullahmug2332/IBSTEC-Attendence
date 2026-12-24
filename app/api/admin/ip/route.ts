import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { isIpAllowed, readIpSettings, requestIpFromHeaders, saveIpSettings } from '@/lib/ip'
import { getOperationalStore } from '@/lib/storage/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function stateFrom(request: NextRequest, settings: Awaited<ReturnType<typeof readIpSettings>>) {
  const currentIp = requestIpFromHeaders(request.headers)
  return {
    enabled: settings.enabled,
    entries: settings.entries,
    currentIp,
    currentAllowed: isIpAllowed(currentIp, settings),
    trustedProxy: process.env.VERCEL === '1' || process.env.TRUST_PROXY === '1',
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireRole('admin')
    const settings = await readIpSettings()
    return json(stateFrom(request, settings))
  } catch (error) {
    return errorResponse(error, 'IP restriction settings could not be loaded.')
  }
}

export async function PUT(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid IP settings.', 16_384)
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['enabled', 'entries'])) return json({ error: 'The request contains unsupported fields.' }, 400)
    const rawEntries = Array.isArray(input.entries) ? input.entries : []
    const entries = rawEntries.map((entry) => {
      const value = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {}
      return {
        id: typeof value.id === 'string' ? value.id : undefined,
        ip: typeof value.ip === 'string' ? value.ip : '',
        description: typeof value.description === 'string' ? value.description : '',
        enabled: value.enabled !== false,
      }
    })
    const result = await saveIpSettings({ enabled: input.enabled === true, entries })
    if (result.error) return json({ error: result.error }, 400)
    const store = await getOperationalStore()
    const auditRecorded = await recordAudit(store, actor, 'ip.update', 'ip-settings', `IP restrictions ${result.settings.enabled ? 'enabled' : 'disabled'}; ${result.settings.entries.length} allowlist entr${result.settings.entries.length === 1 ? 'y' : 'ies'} configured.`)
    return json({ ...stateFrom(request, result.settings), auditRecorded })
  } catch (error) {
    return errorResponse(error, 'IP restriction settings could not be saved.')
  }
}

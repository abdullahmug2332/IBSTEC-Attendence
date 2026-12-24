import 'server-only'

import { cache } from 'react'
import { DEFAULT_BRAND_COLOR, DEFAULT_THEME, type PublicBranding } from './branding'
import { readOperationalSettings, type OperationalSettings } from './settings'
import type { OperationalStore } from './storage/repositories'

export const DEFAULT_BRANDING: PublicBranding = {
  organizationName: 'Daymark',
  organizationLogo: '',
  organizationTagline: 'Attendance workspace',
  organizationWebsite: '',
  organizationEmail: '',
  organizationPhone: '',
  organizationAddress: '',
  brandColor: DEFAULT_BRAND_COLOR,
  defaultTheme: DEFAULT_THEME,
  timezone: 'Asia/Karachi',
}

export function brandingFromSettings(settings: OperationalSettings): PublicBranding {
  return {
    organizationName: settings.organizationName,
    organizationLogo: settings.organizationLogo,
    organizationTagline: settings.organizationTagline,
    organizationWebsite: settings.organizationWebsite,
    organizationEmail: settings.organizationEmail,
    organizationPhone: settings.organizationPhone,
    organizationAddress: settings.organizationAddress,
    brandColor: settings.brandColor,
    defaultTheme: settings.defaultTheme,
    timezone: settings.timezone,
  }
}

async function loadBranding(store?: OperationalStore): Promise<PublicBranding> {
  try {
    const settings = await readOperationalSettings(store)
    return brandingFromSettings(settings)
  } catch {
    return DEFAULT_BRANDING
  }
}

export const readPublicBranding = cache((store?: OperationalStore) => loadBranding(store))

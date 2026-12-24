import type { MetadataRoute } from 'next'
import { DEFAULT_SETTINGS } from '@/lib/calc'
import { isConfigured, readConfig } from '@/lib/config'
import { getStore } from '@/lib/store'

export const dynamic = 'force-dynamic'

/** Describes the installed app. The name is the company name from Settings. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let name = ''
  try {
    if (isConfigured(readConfig())) name = (await (await getStore()).all('settings')).find((r) => r.id === 'companyName')?.value ?? ''
  } catch {} // the app can be installed even while the storage is not reachable
  const company = name && name !== DEFAULT_SETTINGS.companyName ? name : 'Attendance'
  return {
    id: '/', name: company === 'Attendance' ? company : `${company} Attendance`, short_name: company.slice(0, 20), description: 'Check in, leave, breaks and attendance records.',
    start_url: '/', scope: '/', display: 'standalone', orientation: 'any', background_color: '#f4f6f8', theme_color: '#276b72', categories: ['business', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [{ name: 'Attendance', url: '/?page=Attendance' }, { name: 'Leave requests', url: '/?page=Leave%20requests' }],
  }
}

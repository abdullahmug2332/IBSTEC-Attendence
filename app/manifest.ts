import type { MetadataRoute } from 'next'
import { readPublicBranding } from '@/lib/branding-server'

export const dynamic = 'force-dynamic'

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const branding = await readPublicBranding()
  const company = branding.organizationName && branding.organizationName !== 'My Organization' ? branding.organizationName : 'Daymark'
  const name = company.toLowerCase() === 'daymark' ? 'Daymark Attendance' : `${company} Attendance`
  const shortName = company.length > 14 ? `${company.slice(0, 13).trim()}…` : company
  return {
    id: '/',
    name,
    short_name: shortName,
    description: branding.organizationTagline || 'Attendance and people operations workspace for your organization.',
    lang: 'en',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#f4f6f8',
    theme_color: branding.brandColor,
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any' },
    ],
    shortcuts: [
      { name: 'My attendance', short_name: 'Attendance', url: '/employee', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'Sign in', short_name: 'Sign in', url: '/login', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
    ],
  }
}

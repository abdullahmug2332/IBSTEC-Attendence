import { Analytics } from '@vercel/analytics/next'
import { Geist, Geist_Mono } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import AppStatus from '@/components/pwa/app-status'
import { brandingStyleVars } from '@/lib/branding'
import { readPublicBranding } from '@/lib/branding-server'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist-sans' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })

const THEME_INIT_SCRIPT = `(function(){try{var e=document.documentElement;var s=null;try{s=window.localStorage.getItem('daymark-theme')}catch(_){}var t=s||e.getAttribute('data-default-theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);e.classList.toggle('dark',d);e.dataset.theme=t;e.style.colorScheme=d?'dark':'light'}catch(_){}})()`

export async function generateMetadata(): Promise<Metadata> {
  const branding = await readPublicBranding()
  const brandName = branding.organizationName || 'Daymark'
  const displayName = brandName.toLowerCase() === 'daymark' ? 'Daymark' : brandName
  const description = branding.organizationTagline
    ? `${branding.organizationTagline}. Secure attendance and people operations workspace.`
    : 'A secure attendance and people operations workspace for your organization.'
  return {
    title: { default: `${displayName} — Attendance workspace`, template: `%s — ${displayName}` },
    description,
    applicationName: `${displayName} Attendance`,
    manifest: '/manifest.webmanifest',
    appleWebApp: { capable: true, statusBarStyle: 'default', title: displayName },
    other: { 'apple-mobile-web-app-capable': 'yes' },
    icons: {
      icon: [
        { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
        { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
        { url: '/icon.svg', type: 'image/svg+xml' },
      ],
      apple: [{ url: '/apple-icon.png' }],
    },
  }
}

export async function generateViewport(): Promise<Viewport> {
  const branding = await readPublicBranding()
  return {
    colorScheme: 'light dark',
    themeColor: [
      { media: '(prefers-color-scheme: light)', color: branding.brandColor },
      { media: '(prefers-color-scheme: dark)', color: '#0e1417' },
    ],
    width: 'device-width',
    initialScale: 1,
    maximumScale: 5,
  }
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const branding = await readPublicBranding()
  const style = brandingStyleVars(branding.brandColor) as React.CSSProperties
  return (
    <html lang="en" className="bg-background" style={style} data-default-theme={branding.defaultTheme} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className={`${geist.variable} ${geistMono.variable} font-sans antialiased`}>
        <AppStatus />
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}

import { Analytics } from '@vercel/analytics/next'
import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Attendance',
  description: 'A secure attendance and people operations workspace for your organization.',
  applicationName: 'Daymark Attendance',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Daymark' },
  icons: {
    icon: [
      { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
      { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f4f6f8' }, { media: '(prefers-color-scheme: dark)', color: '#12181b' }],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
}

// Runs before the first paint, so a dark screen never flashes white.
const THEME = `try{var t=localStorage.theme||localStorage.companyTheme||'system',c=localStorage.accent,d=document.documentElement;if(t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))d.classList.add('dark');if(/^#[0-9a-f]{6}$/.test(c))d.style.setProperty('--brand-base',c);if(localStorage.accentInk)d.style.setProperty('--brand-ink',localStorage.accentInk==='dark'?'#10181b':'#ffffff')}catch(e){}`

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body className={`${GeistSans.variable} ${GeistMono.variable} font-sans antialiased`}>
        {children}
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  )
}

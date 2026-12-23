import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    sheetsConfigured: Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY && process.env.GOOGLE_CONTROL_SPREADSHEET_ID),
    sessionConfigured: Boolean(process.env.BETTER_AUTH_SECRET && Buffer.byteLength(process.env.BETTER_AUTH_SECRET, 'utf8') >= 32),
    bootstrapConfigured: Boolean(process.env.ATTENDANCE_SETUP_TOKEN),
  }, { headers: { 'cache-control': 'no-store, max-age=0' } })
}

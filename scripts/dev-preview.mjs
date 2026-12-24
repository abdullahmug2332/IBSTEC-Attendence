// Starts the local Google Sheets stand-in alongside Next.js for offline previews.
import { spawn } from 'node:child_process'

const SHEETS_PORT = 4010
const children = []

function run(command, args, extraEnv) {
  const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...extraEnv } })
  children.push(child)
  return child
}

function shutdown(code = 0) {
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM')
  }
  process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

async function sheetsAlreadyRunning() {
  try {
    const response = await fetch(`http://127.0.0.1:${SHEETS_PORT}/healthz`, { signal: AbortSignal.timeout(1000) })
    return response.ok
  } catch {
    return false
  }
}

if (!(await sheetsAlreadyRunning())) {
  const sheets = run(process.execPath, ['scripts/preview-sheets-server.mjs'])
  sheets.on('exit', (code) => {
    console.error(`[dev:preview] Preview Sheets server exited (${code ?? 'signal'})`)
    shutdown(code ?? 1)
  })
}

const next = run('pnpm', ['exec', 'next', 'dev'], {
  GOOGLE_OAUTH_TOKEN_URL: `http://127.0.0.1:${SHEETS_PORT}/token`,
  GOOGLE_SHEETS_API_BASE: `http://127.0.0.1:${SHEETS_PORT}/v4/spreadsheets`,
})
next.on('exit', (code) => shutdown(code ?? 0))

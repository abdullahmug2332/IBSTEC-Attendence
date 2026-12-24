// Local Google Sheets API stand-in used only for workspace previews when live
// Google Sheets credentials are unavailable. Data persists in .preview-data/.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const PORT = Number(process.env.PREVIEW_SHEETS_PORT || 4010)
const DATA_FILE = resolve(process.cwd(), '.preview-data', 'sheets.json')

/** @type {Map<string, { id: string, title: string, nextSheetId: number, sheets: Map<string, { sheetId: number, rows: string[][] }> }>} */
const spreadsheets = new Map()

function load() {
  if (!existsSync(DATA_FILE)) return
  try {
    const raw = JSON.parse(readFileSync(DATA_FILE, 'utf8'))
    for (const [id, ss] of Object.entries(raw)) {
      spreadsheets.set(id, {
        id,
        title: ss.title ?? `Preview ${id}`,
        nextSheetId: ss.nextSheetId ?? 100,
        sheets: new Map(Object.entries(ss.sheets ?? {})),
      })
    }
  } catch (error) {
    console.warn('[preview-sheets] could not read saved data:', error.message)
  }
}

function save() {
  const dump = {}
  for (const [id, ss] of spreadsheets) {
    dump[id] = { title: ss.title, nextSheetId: ss.nextSheetId, sheets: Object.fromEntries(ss.sheets) }
  }
  mkdirSync(dirname(DATA_FILE), { recursive: true })
  const tmp = `${DATA_FILE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(dump))
  renameSync(tmp, DATA_FILE)
}

function ensureSpreadsheet(id) {
  if (!spreadsheets.has(id)) {
    spreadsheets.set(id, { id, title: `Preview ${id}`, nextSheetId: 100, sheets: new Map() })
    save()
  }
  return spreadsheets.get(id)
}

function ensureSheet(ss, title) {
  if (!ss.sheets.has(title)) {
    ss.sheets.set(title, { sheetId: ss.nextSheetId++, rows: [] })
    save()
  }
  return ss.sheets.get(title)
}

function colIndex(letters) {
  let value = 0
  for (const ch of letters) value = value * 26 + (ch.charCodeAt(0) - 64)
  return value - 1
}

function parseRange(ref) {
  const bang = ref.lastIndexOf('!')
  const title = (bang >= 0 ? ref.slice(0, bang) : 'Sheet1').replace(/^'|'$/g, '')
  const body = bang >= 0 ? ref.slice(bang + 1) : ref
  const [startText, endText] = body.split(':')
  const parseCell = (text, isEnd) => {
    const m = /^([A-Z]+)(\d+)?$/.exec(text)
    if (!m) throw new Error(`Bad range cell: ${text}`)
    const col = colIndex(m[1])
    if (m[2]) return { col, row: Number(m[2]) - 1 }
    return { col, row: isEnd ? Infinity : 0 }
  }
  const start = parseCell(startText, false)
  const end = endText ? parseCell(endText, true) : { col: start.col, row: start.row }
  return { title, start, end }
}

function trimRow(row) {
  const copy = (row ?? []).map((cell) => (cell == null ? '' : String(cell)))
  while (copy.length && copy[copy.length - 1] === '') copy.pop()
  return copy
}

function getValues(sheet, start, end) {
  const rows = []
  const lastRow = end.row === Infinity ? sheet.rows.length - 1 : Math.min(sheet.rows.length - 1, end.row)
  for (let r = start.row; r <= lastRow; r += 1) {
    const raw = sheet.rows[r] ?? []
    const slice = []
    for (let c = start.col; c <= end.col; c += 1) slice.push(raw[c] == null ? '' : String(raw[c]))
    rows.push(trimRow(slice))
  }
  while (rows.length && rows[rows.length - 1].length === 0) rows.pop()
  return rows
}

function setValues(sheet, start, values) {
  values.forEach((row, offset) => {
    const rowIndex = start.row + offset
    while (sheet.rows.length <= rowIndex) sheet.rows.push([])
    row.forEach((value, cOffset) => {
      sheet.rows[rowIndex][start.col + cOffset] = value == null ? '' : String(value)
    })
  })
}

function appendValues(sheet, values) {
  let last = -1
  for (let r = 0; r < sheet.rows.length; r += 1) {
    if ((sheet.rows[r] ?? []).some((cell) => cell !== '' && cell != null)) last = r
  }
  const startRow = last + 1
  while (sheet.rows.length < startRow) sheet.rows.push([])
  values.forEach((row, offset) => {
    sheet.rows[startRow + offset] = row.map((cell) => (cell == null ? '' : String(cell)))
  })
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return {}
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const pathname = url.pathname
    if (req.method === 'GET' && (pathname === '/healthz' || pathname === '/')) {
      return json(res, 200, { ok: true, spreadsheets: spreadsheets.size, dataFile: DATA_FILE })
    }
    if (req.method === 'POST' && pathname === '/token') {
      await readBody(req)
      return json(res, 200, { access_token: 'preview-access-token', expires_in: 3600, token_type: 'Bearer' })
    }
    if (req.method === 'GET' && pathname === '/__dump') {
      const dump = {}
      for (const [id, ss] of spreadsheets) {
        dump[id] = { title: ss.title, sheets: Object.fromEntries([...ss.sheets].map(([title, sheet]) => [title, sheet.rows])) }
      }
      return json(res, 200, dump)
    }
    const prefix = '/v4/spreadsheets/'
    if (!pathname.startsWith(prefix)) return json(res, 404, { error: { message: 'Not found', code: 404 } })
    const parts = pathname.slice(prefix.length).split('/')
    let spreadsheetId = decodeURIComponent(parts[0])
    let isBatchUpdate = false
    if (spreadsheetId.endsWith(':batchUpdate')) {
      spreadsheetId = spreadsheetId.slice(0, -':batchUpdate'.length)
      isBatchUpdate = true
    }
    const ss = ensureSpreadsheet(spreadsheetId)
    const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req)

    if (isBatchUpdate && req.method === 'POST') {
      for (const request of body.requests ?? []) {
        if (request.addSheet) ensureSheet(ss, request.addSheet.properties.title)
        if (request.deleteDimension) {
          const { sheetId, startIndex, endIndex } = request.deleteDimension.range
          for (const sheet of ss.sheets.values()) {
            if (sheet.sheetId === sheetId) sheet.rows.splice(startIndex, endIndex - startIndex)
          }
        }
      }
      save()
      const sheets = [...ss.sheets].map(([title, sheet]) => ({ properties: { sheetId: sheet.sheetId, title } }))
      return json(res, 200, { spreadsheetId, properties: { title: ss.title }, sheets })
    }
    if (parts[1] === 'values:batchUpdate' && req.method === 'POST') {
      for (const entry of body.data ?? []) {
        const { title, start } = parseRange(entry.range)
        setValues(ensureSheet(ss, title), start, entry.values ?? [])
      }
      save()
      return json(res, 200, { spreadsheetId, totalUpdatedCells: 1 })
    }
    if (parts[1] === 'values' && parts[2]) {
      let encoded = parts.slice(2).join('/')
      let suffix = ''
      for (const candidate of [':append', ':clear']) {
        if (encoded.endsWith(candidate)) {
          suffix = candidate
          encoded = encoded.slice(0, -candidate.length)
        }
      }
      const rangeText = decodeURIComponent(encoded)
      const { title, start, end } = parseRange(rangeText)
      const sheet = ensureSheet(ss, title)
      if (suffix === ':append' && req.method === 'POST') {
        appendValues(sheet, body.values ?? [])
        save()
        return json(res, 200, { spreadsheetId, updates: { updatedRows: (body.values ?? []).length } })
      }
      if (suffix === ':clear' && req.method === 'POST') {
        if (start.col === 0 && end.col >= 25 && start.row === 0 && end.row === Infinity) sheet.rows.splice(0, sheet.rows.length)
        else {
          const lastRow = end.row === Infinity ? sheet.rows.length - 1 : Math.min(sheet.rows.length - 1, end.row)
          for (let r = start.row; r <= lastRow; r += 1) {
            for (let c = start.col; c <= Math.min(end.col, (sheet.rows[r]?.length ?? 1) - 1); c += 1) sheet.rows[r][c] = ''
          }
        }
        save()
        return json(res, 200, { clearedRange: rangeText })
      }
      if (req.method === 'GET') return json(res, 200, { range: rangeText, majorDimension: 'ROWS', values: getValues(sheet, start, end) })
      if (req.method === 'PUT') {
        setValues(sheet, start, body.values ?? [])
        save()
        return json(res, 200, { spreadsheetId, updatedCells: 1 })
      }
    }
    if (req.method === 'GET') {
      const sheets = [...ss.sheets].map(([title, sheet]) => ({ properties: { sheetId: sheet.sheetId, title } }))
      return json(res, 200, { spreadsheetId, properties: { title: ss.title }, sheets })
    }
    return json(res, 400, { error: { message: 'Unsupported preview request', code: 400 } })
  } catch (error) {
    console.error('[preview-sheets] error', error)
    return json(res, 400, { error: { message: String(error?.message ?? error), code: 400 } })
  }
})

load()
server.listen(PORT, '127.0.0.1', () => console.log(`[preview-sheets] listening on http://127.0.0.1:${PORT}`))

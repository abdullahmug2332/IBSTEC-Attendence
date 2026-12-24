import 'server-only'

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import type { AuthenticatedUser } from '@/lib/auth/session'
import { addDays, dateKeyInZone, diffDays, formatMinutesLabel, isValidDateKey, localTimeInZone, type AttendanceStatus } from '@/lib/attendance'
import { getOperationalStore, type OperationalStore } from '@/lib/storage/repositories'
import { buildDailyRows, buildDayContext, loadWorkforce, summarizeRows, type DailyRow, type ReportSummary } from '@/lib/workforce'
import { buildWorkbook } from './xlsx'

export const REPORT_TYPES = ['daily', 'weekly', 'monthly', 'employee', 'department', 'late', 'absence', 'leave', 'working-hours'] as const
export type ReportType = typeof REPORT_TYPES[number]
export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  daily: 'Daily attendance',
  weekly: 'Weekly attendance',
  monthly: 'Monthly attendance',
  employee: 'Employee attendance',
  department: 'Department attendance',
  late: 'Late arrivals',
  absence: 'Absences',
  leave: 'Leaves',
  'working-hours': 'Working hours',
}
const REPORT_STATUSES: AttendanceStatus[] = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Holiday']

export type ReportData = {
  type: ReportType
  typeLabel: string
  from: string
  to: string
  timezone: string
  organizationName: string
  generatedAt: string
  summary: ReportSummary
  rows: DailyRow[]
  totalRows: number
  filters: { employeeId: string; departmentId: string; statuses: AttendanceStatus[]; q: string }
  employees: Array<{ employeeId: string; fullName: string; departmentId: string }>
  departments: Array<{ id: string; name: string }>
}

export async function buildReport(user: AuthenticatedUser, searchParams: URLSearchParams, store?: OperationalStore): Promise<{ report?: ReportData; error?: string }> {
  const active = store ?? await getOperationalStore()
  const workforce = await loadWorkforce(active)
  const { settings } = workforce
  const today = dateKeyInZone(new Date(), settings.timezone)
  const rawType = searchParams.get('type') ?? 'daily'
  const type: ReportType = (REPORT_TYPES as readonly string[]).includes(rawType) ? rawType as ReportType : 'daily'
  const requestedFrom = searchParams.get('from') ?? ''
  const requestedTo = searchParams.get('to') ?? ''
  if ((requestedFrom && !isValidDateKey(requestedFrom)) || (requestedTo && !isValidDateKey(requestedTo))) return { error: 'Choose valid start and end dates.' }
  let from = requestedFrom
  let to = requestedTo
  if (!from || !to) {
    if (type === 'daily') { from = from || today; to = to || from }
    else if (type === 'weekly') { to = to || today; from = from || addDays(to, -6) }
    else if (type === 'monthly') { to = to || today; from = from || `${to.slice(0, 8)}01` }
    else { to = to || today; from = from || addDays(to, -29) }
  }
  if (from > to) return { error: 'The start date must be on or before the end date.' }
  if (diffDays(from, to) > 365) return { error: 'Choose a date range of 366 days or fewer.' }

  const isEmployee = user.role === 'employee'
  const employeeId = isEmployee ? user.employeeId : (searchParams.get('employeeId') ?? '').trim()
  const departmentId = isEmployee ? '' : (searchParams.get('departmentId') ?? '').trim()
  const q = isEmployee ? '' : (searchParams.get('q') ?? '').trim().toLowerCase()
  let statuses = (searchParams.get('status') ?? '').split(',').map((value) => value.trim()).filter((value): value is AttendanceStatus => (REPORT_STATUSES as string[]).includes(value))
  if (!statuses.length) {
    if (type === 'late') statuses = ['Late']
    else if (type === 'absence') statuses = ['Absent']
    else if (type === 'leave') statuses = ['On Leave']
  }

  const context = buildDayContext(workforce)
  let rows = buildDailyRows(workforce, context, from, to, { includeDerived: true, employeeIds: employeeId ? new Set([employeeId]) : undefined })
  rows = rows.filter((row) => {
    if (departmentId && (departmentId === 'unassigned' ? row.departmentId !== '' : row.departmentId !== departmentId)) return false
    if (statuses.length && !statuses.includes(row.status)) return false
    if (q && ![row.employeeName, row.employeeId, row.departmentName].some((value) => value.toLowerCase().includes(q))) return false
    if (!statuses.length && row.status === 'Holiday' && type === 'daily') return true
    return true
  })
  if (type === 'working-hours') rows = rows.filter((row) => row.totalWorkingMinutes > 0)
  const comparator: Record<ReportType, (a: DailyRow, b: DailyRow) => number> = {
    daily: (a, b) => b.date.localeCompare(a.date) || a.employeeName.localeCompare(b.employeeName),
    weekly: (a, b) => b.date.localeCompare(a.date) || a.employeeName.localeCompare(b.employeeName),
    monthly: (a, b) => a.employeeName.localeCompare(b.employeeName) || a.date.localeCompare(b.date),
    employee: (a, b) => a.employeeName.localeCompare(b.employeeName) || a.date.localeCompare(b.date),
    department: (a, b) => a.departmentName.localeCompare(b.departmentName) || a.employeeName.localeCompare(b.employeeName) || a.date.localeCompare(b.date),
    late: (a, b) => b.lateMinutes - a.lateMinutes || b.date.localeCompare(a.date),
    absence: (a, b) => a.employeeName.localeCompare(b.employeeName) || b.date.localeCompare(a.date),
    leave: (a, b) => a.employeeName.localeCompare(b.employeeName) || b.date.localeCompare(a.date),
    'working-hours': (a, b) => b.totalWorkingMinutes - a.totalWorkingMinutes,
  }
  rows.sort(comparator[type])

  const summary = summarizeRows(rows, settings, from, to, context.holidayDates, context)
  return {
    report: {
      type,
      typeLabel: REPORT_TYPE_LABELS[type],
      from,
      to,
      timezone: settings.timezone,
      organizationName: settings.organizationName,
      generatedAt: new Date().toISOString(),
      summary,
      rows: rows.slice(0, 5000),
      totalRows: rows.length,
      filters: { employeeId, departmentId, statuses, q },
      employees: workforce.employees.filter((employee) => employee.role === 'employee').map((employee) => ({ employeeId: employee.employeeId, fullName: employee.fullName, departmentId: employee.departmentId })),
      departments: workforce.departments.map((department) => ({ id: department.id, name: department.name })),
    },
  }
}

export type ExportFormat = 'csv' | 'xlsx' | 'pdf'

const EXPORT_HEADERS = ['Date', 'Employee ID', 'Employee', 'Department', 'Shift', 'Status', 'Check-in', 'Check-out', 'Working hours', 'Late minutes', 'Overtime minutes', 'Note'] as const

function exportRow(report: ReportData, row: DailyRow): Array<string | number> {
  return [
    row.date,
    row.employeeId,
    row.employeeName,
    row.departmentName,
    row.shiftName || '',
    row.status,
    localTimeInZone(row.checkInAt, report.timezone, ''),
    localTimeInZone(row.checkOutAt, report.timezone, ''),
    row.totalWorkingMinutes ? Number((row.totalWorkingMinutes / 60).toFixed(2)) : '',
    row.lateMinutes || '',
    row.overtimeMinutes || '',
    row.note || '',
  ]
}

function summaryLines(report: ReportData) {
  return [
    `Range: ${report.from} to ${report.to} (${report.timezone})`,
    `Summary: ${report.summary.totalWorkingDays} working days | ${report.summary.presentDays} present | ${report.summary.absentDays} absent | ${report.summary.lateDays} late | ${report.summary.halfDays} half day | ${report.summary.leaveDays} on leave | ${formatMinutesLabel(report.summary.totalWorkingMinutes)} worked | ${formatMinutesLabel(report.summary.totalOvertimeMinutes)} overtime`,
  ]
}

function csvCell(value: string | number) {
  const text = String(value ?? '')
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function buildCsv(report: ReportData) {
  const lines = [
    [report.organizationName, report.typeLabel].map(csvCell).join(','),
    summaryLines(report).map(csvCell).join(','),
    '',
    EXPORT_HEADERS.map(csvCell).join(','),
    ...report.rows.map((row) => exportRow(report, row).map(csvCell).join(',')),
  ]
  return `\uFEFF${lines.join('\r\n')}`
}

async function buildXlsx(report: ReportData) {
  const rows = report.rows.map((row) => exportRow(report, row))
  return buildWorkbook([
    { name: 'Attendance report', headers: EXPORT_HEADERS, rows },
    {
      name: 'Details',
      headers: ['Field', 'Value'],
      rows: [
        ['Organization', report.organizationName],
        ['Report', report.typeLabel],
        ['From', report.from],
        ['To', report.to],
        ['Timezone', report.timezone],
        ['Generated', report.generatedAt],
        ...summaryLines(report).map((line, index) => [`Summary ${index + 1}`, line.replace(/^Summary: /, '')]),
      ],
    },
  ])
}

function pdfSafe(value: string) {
  return value.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
}

async function buildPdf(report: ReportData) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  const width = 842
  const height = 595
  const margin = 36
  const columns = [
    { label: 'Date', width: 74 },
    { label: 'Employee ID', width: 82 },
    { label: 'Employee', width: 128 },
    { label: 'Department', width: 100 },
    { label: 'Shift', width: 84 },
    { label: 'Status', width: 58 },
    { label: 'In', width: 40 },
    { label: 'Out', width: 40 },
    { label: 'Hours', width: 40 },
    { label: 'OT', width: 26 },
    { label: 'Note', width: 78 },
  ]
  const tableColumns = columns
  const pickPdfColumns = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11]
  const tableRows = report.rows.map((row) => {
    const values = exportRow(report, row)
    return pickPdfColumns.map((index) => pdfSafe(String(values[index] ?? '')))
  })
  const perPage = 34
  const chunks: string[][][] = []
  for (let index = 0; index < tableRows.length; index += perPage) chunks.push(tableRows.slice(index, index + perPage))
  if (!chunks.length) chunks.push([])
  const dark = rgb(0.12, 0.16, 0.18)
  const muted = rgb(0.42, 0.49, 0.52)
  const teal = rgb(0.153, 0.42, 0.447)

  chunks.forEach((chunk, pageIndex) => {
    const page = document.addPage([width, height])
    page.drawText(pdfSafe(report.organizationName), { x: margin, y: height - 42, size: 16, font: bold, color: dark })
    page.drawText(pdfSafe(`${report.typeLabel} report`), { x: margin, y: height - 60, size: 11, font: bold, color: teal })
    page.drawText(pdfSafe(`Range ${report.from} to ${report.to} (${report.timezone}) | Generated ${report.generatedAt.slice(0, 16).replace('T', ' ')} UTC`), { x: margin, y: height - 74, size: 8, font, color: muted })
    page.drawText(pdfSafe(summaryLines(report)[1].replace(/^Summary: /, '')), { x: margin, y: height - 87, size: 8, font, color: dark })
    let y = height - 108
    let x = margin
    for (const column of tableColumns) {
      page.drawText(column.label, { x, y, size: 8, font: bold, color: dark })
      x += column.width
    }
    page.drawLine({ start: { x: margin, y: y - 5 }, end: { x: width - margin, y: y - 5 }, thickness: 0.6, color: rgb(0.82, 0.86, 0.88) })
    y -= 18
    for (const row of chunk) {
      x = margin
      row.forEach((value, columnIndex) => {
        const column = tableColumns[columnIndex]
        const text = value.length > 26 ? `${value.slice(0, 25)}...` : value
        page.drawText(text, { x, y, size: 7.5, font, color: dark })
        x += column.width
      })
      y -= 13.2
    }
    page.drawText(`Page ${pageIndex + 1} of ${chunks.length}`, { x: width - margin - 60, y: 22, size: 8, font, color: muted })
  })
  return Buffer.from(await document.save())
}

export async function exportReport(report: ReportData, format: ExportFormat) {
  const stamp = `${report.from}_to_${report.to}`
  if (format === 'csv') return { filename: `daymark-${report.type}-${stamp}.csv`, contentType: 'text/csv; charset=utf-8', body: Buffer.from(buildCsv(report), 'utf8') }
  if (format === 'xlsx') return { filename: `daymark-${report.type}-${stamp}.xlsx`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: await buildXlsx(report) }
  return { filename: `daymark-${report.type}-${stamp}.pdf`, contentType: 'application/pdf', body: await buildPdf(report) }
}

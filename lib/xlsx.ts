import 'server-only'

import ExcelJS from 'exceljs'

export type WorkbookSheet = {
  name: string
  headers: readonly string[]
  rows?: Array<Array<string | number>>
}

export async function buildWorkbook(sheets: WorkbookSheet[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Daymark Attendance'
  workbook.created = new Date()
  for (const sheetSpec of sheets) {
    const sheet = workbook.addWorksheet(sheetSpec.name.slice(0, 31))
    sheet.addRow([...sheetSpec.headers])
    const headerRow = sheet.getRow(1)
    headerRow.font = { bold: true }
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF2F3' } }
    for (const row of sheetSpec.rows ?? []) sheet.addRow(row)
    sheetSpec.headers.forEach((header, index) => {
      sheet.getColumn(index + 1).width = Math.max(14, Math.min(42, header.length + 6))
    })
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
  }
  const output = await workbook.xlsx.writeBuffer()
  return Buffer.from(output as ArrayBuffer)
}

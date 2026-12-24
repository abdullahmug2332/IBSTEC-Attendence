'use client'

import { useState } from 'react'
import { FileJson, FileSpreadsheet, FileText } from 'lucide-react'

export default function EmployeeExport({ defaultFrom, defaultTo }: { defaultFrom: string; defaultTo: string }) {
  const [from, setFrom] = useState(defaultFrom)
  const [to, setTo] = useState(defaultTo)

  function href(format: 'csv' | 'xlsx' | 'pdf') {
    const query = new URLSearchParams({ type: 'employee', format })
    if (from) query.set('from', from)
    if (to) query.set('to', to)
    return `/api/reports/export?${query.toString()}`
  }

  return (
    <div className="employee-export">
      <div className="employee-export-fields">
        <div className="employee-field"><label htmlFor="export-from">From</label><input id="export-from" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></div>
        <div className="employee-field"><label htmlFor="export-to">To</label><input id="export-to" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></div>
      </div>
      <div className="button-row">
        <a className="button-link is-secondary" href={href('csv')}><FileJson aria-hidden="true" /> CSV</a>
        <a className="button-link is-secondary" href={href('xlsx')}><FileSpreadsheet aria-hidden="true" /> Excel</a>
        <a className="button-link is-secondary" href={href('pdf')}><FileText aria-hidden="true" /> PDF</a>
      </div>
      <small>Exports only include your own attendance history for the selected range (up to 366 days).</small>
    </div>
  )
}

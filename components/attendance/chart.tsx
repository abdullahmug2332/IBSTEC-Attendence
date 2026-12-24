'use client'
import { useState } from 'react'

export type Series = { name: string; color: string; values: number[] }
/** The five day types always keep the same color. The order was checked for color-blind readers in both themes. */
export const DAY_COLORS = { onTime: 'var(--viz-1)', late: 'var(--viz-2)', leave: 'var(--viz-3)', half: 'var(--viz-4)', absent: 'var(--viz-5)' }

function niceMax(v: number) {
  if (v <= 4) return Math.max(1, Math.ceil(v))
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 4, 5, 10].map((k) => k * p).find((k) => k >= v)!
}
/** Column chart, stacked when there is more than one series. Hover, tap or use the arrow keys to read a column; the table holds the same numbers. */
export function Columns({ title, note, labels, names, series, format = String }: { title: string; note?: string; labels: string[]; names: string[]; series: Series[]; format?: (v: number) => string }) {
  const [at, setAt] = useState<number | null>(null)
  const totals = labels.map((_, i) => series.reduce((n, s) => n + s.values[i], 0)), max = niceMax(Math.max(...totals, 0)), every = Math.ceil(labels.length / 8)
  const ticks = max >= 2 && max % 2 === 0 ? [max, max / 2, 0] : [max, 0]
  return (
    <figure className="surface viz"><figcaption><h2>{title}</h2>{note && <p>{note}</p>}</figcaption>
      {series.length > 1 && <ul className="viz-legend">{series.map((s) => <li key={s.name}><i style={{ background: s.color }} />{s.name}</li>)}</ul>}
      <div className="viz-plot" tabIndex={0} role="group" aria-label={`${title}. Use the arrow keys to read each column.`} onMouseLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => { const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (step) { e.preventDefault(); setAt((v) => Math.min(labels.length - 1, Math.max(0, v === null ? 0 : v + step))) } if (e.key === 'Escape') setAt(null) }}>
        <div className="viz-axis" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ bottom: `${(t / max) * 100}%` }}>{format(t)}</span>)}</div>
        <div className="viz-area">{ticks.map((t) => <hr key={t} style={{ bottom: `${(t / max) * 100}%` }} />)}
          {labels.map((l, i) => <div key={i} className={`viz-slot ${at === i ? 'viz-at' : ''}`} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)}><div className="viz-bar">{series.map((s) => s.values[i] > 0 && <b key={s.name} style={{ height: `${(s.values[i] / max) * 100}%`, background: s.color }} />)}</div>{i % every === 0 && <span className="viz-label" aria-hidden="true">{l}</span>}</div>)}
          {at !== null && <div className="viz-tip" role="status" style={at < labels.length / 2 ? { left: `${((at + 1) / labels.length) * 100}%` } : { right: `${((labels.length - at) / labels.length) * 100}%` }}><strong>{names[at]}</strong>{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}<b>{format(s.values[at])}</b></span>)}</div>}</div>
      </div>
      <details><summary>Show as table</summary><div className="table-wrap"><table><thead><tr><th>Date</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead><tbody>{names.map((n, i) => <tr key={i}><td>{n}</td>{series.map((s) => <td key={s.name}>{format(s.values[i])}</td>)}</tr>)}</tbody></table></div></details>
    </figure>
  )
}

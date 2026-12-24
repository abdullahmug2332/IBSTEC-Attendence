'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, Search, UserRound } from 'lucide-react'
import type { Row } from '@/lib/calc'

/** Finds pages for everyone, and employees for admins. Ctrl+K or / opens it from anywhere. */
export function Finder({ pages, users, go, open, done, big }: { pages: string[]; users: Row[]; go: (p: string) => void; open: (id: string) => void; done?: () => void; big?: boolean }) {
  const [q, setQ] = useState(''), [show, setShow] = useState(false), [at, setAt] = useState(0), input = useRef<HTMLInputElement>(null), id = useId()
  useEffect(() => {
    if (big) { input.current?.focus(); return }
    const k = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.('input,textarea,select,dialog')
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); input.current?.focus() }
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [big])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean), has = (t: string) => words.every((w) => t.toLowerCase().includes(w))
  const hits = words.length ? [
    ...users.filter((u) => has(`${u.name} ${u.email} ${u.code} ${u.department} ${u.designation} ${u.phone}`)).slice(0, 7).map((u) => ({ key: u.id, title: u.name, sub: [u.code, u.designation || u.email].filter(Boolean).join(' · '), run: () => open(u.id), user: true })),
    ...pages.filter(has).map((p) => ({ key: p, title: p, sub: 'Page', run: () => go(p), user: false })),
  ] : []
  const pick = (i: number) => { const h = hits[i]; if (!h) return; setQ(''); setShow(false); input.current?.blur(); done?.(); h.run() }
  return (
    <div className={`finder ${big ? 'finder-big' : ''}`} role="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setShow(false) }}>
      <Search aria-hidden="true" />
      <input ref={input} type="search" role="combobox" aria-expanded={show && words.length > 0} aria-controls={id} aria-autocomplete="list" aria-activedescendant={hits[at] ? `${id}-${at}` : undefined} aria-label={users.length ? 'Search employees and pages' : 'Search pages'} placeholder={users.length ? 'Search people, pages' : 'Search pages'} value={q} autoComplete="off"
        onFocus={() => setShow(true)} onChange={(e) => { setQ(e.target.value); setAt(0); setShow(true) }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(hits.length - 1, at + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)) } else if (e.key === 'Enter') { e.preventDefault(); pick(at) } else if (e.key === 'Escape' && !big) { setQ(''); input.current?.blur() } }} />
      {show && words.length > 0 && <ul id={id} role="listbox" aria-label="Results">{hits.map((h, i) => <li key={h.key} id={`${id}-${i}`} role="option" aria-selected={i === at} className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)}>{h.user ? <UserRound /> : <ArrowRight />}<span><strong>{h.title}</strong><small>{h.sub}</small></span></li>)}{!hits.length && <li className="muted">Nothing found for “{q.trim()}”.</li>}</ul>}
    </div>
  )
}

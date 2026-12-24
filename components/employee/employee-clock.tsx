'use client'

import { useEffect, useState } from 'react'
import { Clock3 } from 'lucide-react'

export default function EmployeeClock({ timeZone }: { timeZone: string }) {
  const [now, setNow] = useState<string>('')

  useEffect(() => {
    const tick = () => {
      try {
        setNow(new Intl.DateTimeFormat('en', { timeZone, hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date()))
      } catch {
        setNow(new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date()))
      }
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [timeZone])

  return <span className="timezone-chip employee-clock"><Clock3 aria-hidden="true" /> {now || '—'} · {timeZone}</span>
}

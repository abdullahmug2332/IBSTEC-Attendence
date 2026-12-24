'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { WifiOff } from 'lucide-react'

export default function AppStatus() {
  const router = useRouter()
  const [offline, setOffline] = useState(false)
  const wasOffline = useRef(false)

  useEffect(() => {
    const update = () => {
      const isOffline = !navigator.onLine
      setOffline(isOffline)
      if (isOffline) wasOffline.current = true
      else if (wasOffline.current) {
        wasOffline.current = false
        router.refresh()
      }
    }
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    } else if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    }
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [router])

  if (!offline) return null
  return (
    <div className="offline-strip" role="status" aria-live="polite">
      <WifiOff aria-hidden="true" />
      <span>You are offline. Attendance cannot be recorded until the connection returns; previously loaded screens stay visible but no offline action is saved.</span>
    </div>
  )
}

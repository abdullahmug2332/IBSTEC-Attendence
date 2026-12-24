'use client'

import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { Button } from '@/components/ui/button'

type PermissionState = NotificationPermission | 'unsupported'

export default function EmployeeReminders({ enabled }: { enabled: boolean }) {
  const [permission, setPermission] = useState<PermissionState>('unsupported')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) { setPermission('unsupported'); return }
    setPermission(Notification.permission)
  }, [])

  if (!enabled) return <p className="reminder-note"><BellOff aria-hidden="true" /> Attendance reminders are turned off by your administrator.</p>
  if (permission === 'unsupported') return <p className="reminder-note"><BellOff aria-hidden="true" /> This browser does not support notifications. In-app reminders still appear here.</p>
  if (permission === 'granted') return <p className="reminder-note"><Bell aria-hidden="true" /> Browser reminders are enabled on this device.</p>
  if (permission === 'denied') return <p className="reminder-note"><BellOff aria-hidden="true" /> Browser notifications are blocked in your browser settings. In-app reminders still appear here.</p>

  async function request() {
    if (!('Notification' in window)) return
    const result = await Notification.requestPermission()
    setPermission(result)
    setMessage(result === 'granted' ? 'Browser reminders enabled.' : 'Browser reminders were not enabled. In-app reminders still appear.')
  }

  return (
    <div className="reminder-opt-in">
      <p className="reminder-note"><Bell aria-hidden="true" /> Get a browser reminder when check-in or check-out windows open.</p>
      <Button type="button" variant="outline" size="sm" onClick={() => void request()}>Enable browser reminders</Button>
      {message && <small role="status">{message}</small>}
    </div>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { Download, Share, SquarePlus, X } from 'lucide-react'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isStandalone() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export default function InstallApp({ className = '', label = 'Install app' }: { className?: string; label?: string }) {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  const [isIos, setIsIos] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [pending, setPending] = useState(false)
  const [appName, setAppName] = useState('the app')

  useEffect(() => {
    const title = document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content')?.trim()
    if (title) setAppName(title)
    setInstalled(isStandalone())
    const userAgent = navigator.userAgent
    const iosDevice = /iphone|ipad|ipod/i.test(userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    setIsIos(iosDevice && !/crios|fxios|edgios/i.test(userAgent))
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event as InstallPromptEvent)
    }
    const onInstalled = () => { setInstalled(true); setPromptEvent(null); setShowHelp(false) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  async function install() {
    if (pending) return
    if (promptEvent && !isIos) {
      setPending(true)
      try {
        await promptEvent.prompt()
        const choice = await promptEvent.userChoice
        if (choice.outcome === 'accepted') setInstalled(true)
        setPromptEvent(null)
      } catch { /* The browser dismissed the install prompt. */ }
      setPending(false)
      return
    }
    setShowHelp(true)
  }

  if (installed) return null
  if (!promptEvent && !isIos) return null

  return (
    <>
      <button type="button" className={`install-app-button ${className}`.trim()} onClick={() => void install()} aria-label="Install this app on your device" data-install-app>
        {isIos ? <Share aria-hidden="true" /> : <Download aria-hidden="true" />}
        <span>{label}</span>
      </button>
      {showHelp && (
        <div className="install-help-backdrop" role="presentation" onClick={() => setShowHelp(false)}>
          <section className="install-help-card" role="dialog" aria-modal="true" aria-labelledby="install-help-title" onClick={(event) => event.stopPropagation()}>
            <div className="install-help-head">
              <h2 id="install-help-title">Add {appName} to your home screen</h2>
              <button type="button" aria-label="Close install instructions" onClick={() => setShowHelp(false)}><X aria-hidden="true" /></button>
            </div>
            <ol>
              <li><Share aria-hidden="true" /><span>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</span></li>
              <li><SquarePlus aria-hidden="true" /><span>Scroll down and choose <strong>Add to Home Screen</strong>.</span></li>
              <li><Download aria-hidden="true" /><span>Tap <strong>Add</strong>. The app opens full screen and works like an installed mobile app.</span></li>
            </ol>
            <p>On Android, use your browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
            <button type="button" className="button-link" onClick={() => setShowHelp(false)}>Got it</button>
          </section>
        </div>
      )}
    </>
  )
}

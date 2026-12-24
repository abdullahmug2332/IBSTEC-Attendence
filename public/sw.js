// Makes the app installable, shows a page without internet and receives phone alerts.
// Attendance data and signed-in pages are never saved on the device.
const CACHE = 'attendance-v4'
const FILES = ['/offline.html', '/icon-192.png', '/icon-512.png', '/apple-icon.png', '/badge.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (event) => {
  const request = event.request, url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate') event.respondWith(fetch(request).catch(() => caches.match('/offline.html')))
  else if (FILES.includes(url.pathname)) event.respondWith(caches.match(request).then((hit) => hit || fetch(request)))
})
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data.json() } catch {}
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    if (list.some((client) => client.focused)) return // the open app already shows it
    return self.registration.showNotification(data.title || 'Attendance', { body: data.body || '', icon: '/icon-192.png', badge: '/badge.png', data: { page: data.page || 'Overview' } })
  }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const page = event.notification.data?.page || 'Overview'
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    if (!list[0]) return self.clients.openWindow(`/?page=${encodeURIComponent(page)}`)
    list[0].postMessage({ page })
    return list[0].focus()
  }))
})

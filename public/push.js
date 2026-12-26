// Loaded by the generated service worker. Shows reminders and opens the Investing page when one is tapped.
self.addEventListener('push', (event) => {
  const { title = 'BudTrack', body = '' } = event.data ? event.data.json() : {}
  event.waitUntil(self.registration.showNotification(title, { body, icon: '/pwa-192x192.png', badge: '/badge.png' }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async (windows) => {
      if (!windows.length) return self.clients.openWindow('/#invest')
      windows[0].postMessage('invest')
      return windows[0].focus()
    }),
  )
})

import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('/'), {
  denylist: [/^\/api\//],
}));

self.addEventListener('message', event => {
  if (event.data === 'journal-version') event.ports[0]?.postMessage('__JOURNAL_VERSION__');
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('push', event => {
  if (!event.data) return;
  const { title, body, tag, url } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, icon: '/journal-192.png', data: { url },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin === self.location.origin) event.waitUntil(self.clients.openWindow(url.href));
});

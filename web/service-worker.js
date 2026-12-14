self.addEventListener('message', event => {
  if (event.data === 'journal-version') event.ports[0]?.postMessage(CACHE.slice(-16));
});
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL.map(path => new Request(path, { cache:'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith('fittwin-journal-') && key !== CACHE) await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith((async () => {
      const fallback = () => caches.match('/', { cacheName:CACHE });
      try {
        const response = await fetch(request, { cache:'no-store' });
        if (response.status < 500) return response;
        return await fallback() || response;
      } catch (error) {
        const cached = await fallback();
        if (cached) return cached;
        throw error;
      }
    })());
  } else if (SHELL.includes(url.pathname) || url.pathname.startsWith('/ocr/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    })());
  }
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

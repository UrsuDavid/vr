const CACHE = 'atelier-vr-v3';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(['./manifest.webmanifest', './icon.svg'])).catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Always fetch latest HTML/assets from network (bypassing HTTP cache on navigations)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const req = event.request.mode === 'navigate' ? new Request(event.request, { cache: 'no-store' }) : event.request;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && event.request.url.startsWith(self.location.origin)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(event.request)),
  );
});

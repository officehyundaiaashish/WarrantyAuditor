const CACHE_NAME = 'audit-it-auto-cache';
const CORE_ASSETS = [
  './audit-it.html',
  './login.html',
  './manifest.json',
  './manifest.json?v=2',
  './icon-192.png',
  './icon-192.png?v=2',
  './icon-maskable-192.png?v=2',
  './icon-512.png',
  './icon-512.png?v=2',
  './icon-maskable-512.png?v=2'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        CORE_ASSETS.map((asset) =>
          fetch(asset, { cache: 'reload' })
            .then((res) => (res && res.ok ? cache.put(asset, res) : null))
            .catch(() => null)
        )
      )
    ).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Always revalidate HTML/JS/CSS/JSON with the server so updates arrive automatically
  const shouldRevalidate = req.mode === 'navigate' || /\.(html|js|css|json)$/i.test(url.pathname);
  const fetchReq = shouldRevalidate
    ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : req;

  event.respondWith(
    fetch(fetchReq)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        return cached || caches.match(req, { ignoreSearch: true });
      })
  );
});

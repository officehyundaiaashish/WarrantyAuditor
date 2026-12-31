const CACHE_NAME = 'audit-it-auto-cache';
const CORE_ASSETS = [
  './audit-it.html',
  './login.html',
  './manifest.json',
  './manifest.json?v=4',
  './icon-192.png',
  './icon-192.png?v=2',
  './icon-maskable-192.png?v=2',
  './icon-512.png',
  './icon-512.png?v=2',
  './icon-maskable-512.png?v=2',
  './assets/app-favicon.png',
  './assets/app-loader-logo.png',
  './assets/app-logo.png',
  './core/css/01-tokens.css',
  './core/css/02-base.css',
  './core/css/03-motion.css',
  './core/css/04-layout.css',
  './core/css/05-header-nav.css',
  './core/css/06-tables.css',
  './core/css/07-cards-stats.css',
  './core/css/08-screens.css',
  './core/css/09-forms.css',
  './core/css/10-buttons.css',
  './core/css/11-dialogs.css',
  './core/css/12-notifications.css',
  './core/css/13-density.css',
  './core/css/14-responsive.css',
  './core/css/15-mobile-table-fit.css',
  './core/css/16-pc-compact-screens.css',
  './core/css/17-side-tabs-panel.css',
  './core/js/00-firebase-init.js',
  './core/js/00b-batch-decoder-glue.js',
  './core/js/01-theme-ui.js',
  './core/js/02-dialogs.js',
  './core/js/03-security.js',
  './core/js/04-local-backup.js',
  './core/js/05-core-nav.js',
  './core/js/06-dashboard.js',
  './core/js/07-workspace.js',
  './core/js/08-archive-reports.js',
  './core/js/09-custom-codes.js',
  './core/js/10-encryption.js',
  './core/js/11-notifications.js',
  './core/js/12-gist-backup.js',
  './core/js/13-shortcuts.js',
  './core/js/14-month-picker.js',
  './core/js/15-charts.js',
  './core/js/16-firebase-drive.js',
  './core/js/17-rbac-router.js',
  './core/js/17b-auditor-profiles.js',
  './core/js/19-auth-menu.js',
  './core/js/20-shell-guards.js',
  './core/js/21-nav-history.js',
  './core/js/22-autofill-shield.js',
  './core/js/23-calendar-popover.js',
  './core/js/24-session-ops-ui.js'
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

/* Topspin service worker — offline-ready app shell.
 * Bump VERSION (and the ?v= query strings in index.html / game.js) on every
 * release so old caches are bypassed immediately, even for clients still
 * controlled by a previous worker.
 */
const VERSION = 'v3';
const CACHE = `topspin-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './css/style.css?v=3',
  './js/game.js?v=3',
  './js/audio.js?v=3',
  './js/physics.js?v=3',
  './js/rules.js?v=3',
  './manifest.webmanifest?v=3',
  './favicon.svg?v=3',
  './icons/icon-192.png?v=3',
  './icons/icon-512.png?v=3',
  './icons/apple-touch-icon.png?v=3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(ASSETS.map(async (url) => {
        // Bypass the HTTP cache so a fresh release never re-caches stale files.
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res);
      })))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put('./index.html', copy)));
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy)));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

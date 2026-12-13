// sw.js: AOM Progressive Web App Service Worker
// Caches the app shell, workers, icons, and WASM engines for full offline playback & generation
// once weights are stored in OPFS. Strictly bypasses /models/* and Range streams!

const CACHE_VERSION = 'aom-pwa-v9';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/library-db.js',
  '/opfs-cache.js',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/workers/download-worker.js',
  '/workers/lm-worker.js',
  '/workers/audio-worker.js',
  '/workers/lyric-worker.js',
  '/wasm/ace_lm.js',
  '/wasm/ace_lm.wasm',
  '/wasm/ace_audio.js',
  '/wasm/ace_audio.wasm',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) =>
        Promise.all(
          SHELL_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => {
              // Don't block install if a single optional asset is transiently unavailable
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('aom-pwa-') && k !== CACHE_VERSION)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // NEVER intercept cross-origin requests, Range requests, or /models/* streaming weights
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/models/')) return;
  if (req.headers.has('range')) return;

  // Navigation requests (e.g. /?source=pwa or /?view=library): network-first, fallback to cached shell
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put('/index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/index.html').then((r) => r || caches.match('/')))
    );
    return;
  }

  // Heavy WASM binaries & icons: cache-first, populate on miss
  if (url.pathname.startsWith('/wasm/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // App shell JS/CSS/manifest/workers: network-first with cache fallback so updates apply immediately
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

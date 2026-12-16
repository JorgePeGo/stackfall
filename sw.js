/* Service worker: lets the game run offline.
 *
 * Updates are all-or-nothing: a new build downloads every file into a fresh
 * cache and is only used if all the text files carry the same build marker.
 * If the host is still serving a mix of old and new files, the install fails
 * and the browser retries on the next launch, so the app never runs a mix.
 *
 * BUILD must change on every release (run: python tools/bump-build.py). */
const BUILD = 4;
const CACHE = 'stackfall-build-' + BUILD;
const MARKER = 'stackfall-build-' + BUILD;

const ASSETS = [
  './',
  './index.html',
  './style.css',
  './engine.js',
  './game.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];
// Files that must contain MARKER, proving they belong to this build.
const VERSIONED = ['./', './index.html', './style.css', './engine.js', './game.js'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const fetched = await Promise.all(ASSETS.map(async (url) => {
      const res = await fetch(url, { cache: 'reload' });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return [url, res];
    }));
    for (const [url, res] of fetched) {
      if (VERSIONED.includes(url) && !(await res.clone().text()).includes(MARKER)) {
        throw new Error(`${url} is not build ${BUILD} yet`);
      }
    }
    const cache = await caches.open(CACHE);
    await Promise.all(fetched.map(([url, res]) => cache.put(url, res)));
    await self.skipWaiting();
  })().catch(async (err) => {
    await caches.delete(CACHE);
    throw err;
  }));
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
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (req.mode === 'navigate') {
      const page = await cache.match('./');
      if (page) return page;
    }
    return fetch(req);
  })());
});

// Offline support. Saves the app's own files, nothing else: photos never pass
// through here. The page is network-first, so an update shows on the next load;
// hashed files come from the saved copy.
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];
const PREFIX = 'pandora-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async (url) => {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok || res.redirected) throw new Error('could not save ' + url);
      await cache.put(url, res);
    }));
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function page() {
  const saved = await caches.match('/', { cacheName: CACHE });
  try {
    const res = await fetch('/', { cache: 'no-cache', signal: saved ? AbortSignal.timeout(4000) : undefined });
    return res.ok && !res.redirected ? res : saved ?? res;
  } catch (err) {
    if (saved) return saved;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') {
    if (url.pathname === '/') e.respondWith(page());
    return;
  }
  if (!FILES.includes(url.pathname)) return;
  e.respondWith(caches.match(url.pathname, { cacheName: CACHE }).then((hit) => hit ?? fetch(e.request)));
});

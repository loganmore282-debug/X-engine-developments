/* Pip Pilot service worker. Version: __SW_VERSION__ (filled in at build time).
   - /assets/* (file names contain a content hash): cache first, kept across versions so an old open tab can still load its lazy pages.
   - the page itself (index.html, navigations): network first, saved copy when offline.
   - the few static files (icons, manifest): network first, saved copy when offline.
   - EVERYTHING ELSE passes straight through, untouched: the API (another address), the live stream, any POST. Nothing about a user is ever stored here. */
const VERSION = '__SW_VERSION__';
const SHELL = 'tb-shell-' + VERSION;
const ASSETS = 'tb-assets';
const STATIC = ['/badge-96.png', '/favicon.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/theme-init.js'];
const MAX_ASSETS = 150;

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/']).catch(() => {}))); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('tb-shell-') && k !== SHELL) await caches.delete(k);   // old shells go; hashed assets stay
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

async function trim(cache) { const keys = await cache.keys(); for (let i = 0; i < keys.length - MAX_ASSETS; i++) await cache.delete(keys[i]); }
async function assetFirst(req) {
  const cache = await caches.open(ASSETS); const hit = await cache.match(req); if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') { cache.put(req, res.clone()).then(() => trim(cache)).catch(() => {}); }
  return res;
}
async function networkFirst(req, key) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok && res.type === 'basic') cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(key); if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                    // the API and the live stream live on another address: never touched
  if (url.pathname.startsWith('/assets/')) { e.respondWith(assetFirst(req)); return; }
  if (req.mode === 'navigate') { e.respondWith(networkFirst(req, '/')); return; }
  if (STATIC.includes(url.pathname)) { e.respondWith(networkFirst(req, url.pathname)); }
});

/* Push notifications (backend/push.js): shown by the phone itself, also when the website is closed. A tap opens the right page in the tab that is already there. */
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { /* unreadable: the plain message below */ }
  e.waitUntil(self.registration.showNotification(String(d.title || 'Pip Pilot'), { body: String(d.body || ''), icon: '/icon-192.png', badge: '/badge-96.png', tag: d.id ? 'n-' + d.id : undefined, data: { url: String(d.url || '/') } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin); if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const tab = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
    if (tab) { tab.postMessage({ go: url.hash || '#/home' }); return tab.focus(); }
    return self.clients.openWindow(url.href);
  })());
});

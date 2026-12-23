// Bump this on every deploy that changes index.html/manifest.json/icons so
// installed devices pick up the new build instead of sitting on a cached
// shell indefinitely (the exact "stale build" failure mode space8/Voltra
// both hit repeatedly before this pattern was adopted).
const CACHE = 'matatu-shell-v29';
const SHELL = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    // Only this worker's own generations: the admin panel shares the host and keeps its own caches.
    caches.keys().then(keys => Promise.all(keys.filter(k => (k.indexOf('matatu-shell-') === 0 && k !== CACHE) || k === 'matatu-vendor-firebase-v1').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for navigations (always try to get the freshest app shell),
// falling back to cache when offline. Cache-first for the static shell
// assets ONLY. Every cross-origin request (every API call to the backend)
// goes straight to the network, every time, with NO caching whatsoever --
// those responses are per-user and must never be shared between
// sessions/devices on the same phone.
//
// ── THE INSTALLED APP'S NAME ──
//
// Owner: "let's not make tapduel to be default name, let's make it to be
// backend such that the set name abides every functions ... system visuals
// should be backend." The name Android prints under the installed icon, and
// the one in Chrome's "Install app" sheet, come from manifest.json's `name` --
// a static file the phone downloads, never a line of app code. Renaming the
// app in the admin panel therefore changed every screen and left that alone.
//
// A service worker is the one thing that can close that gap on a static host:
// it owns this origin's responses, so it can hand Chrome a manifest built
// from the live setting while keeping the file same-origin, which a
// cross-origin or data: manifest could not (scope and start_url resolve
// against the manifest's own origin, so either would break installing
// outright).
//
// Everything here is best-effort by design. Any failure -- offline, backend
// asleep, malformed JSON -- falls through to the manifest exactly as shipped,
// because a phone that cannot install the app is a far worse outcome than one
// that installs it under last week's name.
// Same host: the API answers under /api.
const API_ORIGIN = '/k7x2';
const BRAND_CACHE = 'matatu-brand-v1';
const BRAND_KEY = '/__brand-name';

async function rememberedBrandName() {
  try {
    const c = await caches.open(BRAND_CACHE);
    const hit = await c.match(BRAND_KEY);
    return hit ? (await hit.text()).trim() : '';
  } catch (_) { return ''; }
}
async function fetchBrandName() {
  try {
    const r = await fetch(API_ORIGIN + '/public/settings', { cache: 'no-store' });
    if (!r.ok) return '';
    const d = await r.json();
    const n = d && d.settings && typeof d.settings.brandName === 'string'
      ? d.settings.brandName.trim() : '';
    if (!n) return '';
    const c = await caches.open(BRAND_CACHE);
    await c.put(BRAND_KEY, new Response(n, { headers: { 'Content-Type': 'text/plain' } }));
    return n;
  } catch (_) { return ''; }
}
async function brandedManifest(request) {
  // Start from the real file, so every field except the name stays exactly as
  // shipped -- icons, colours, scope, display. Only the wording is rewritten.
  let base = null;
  try { base = await fetch(request, { cache: 'no-cache' }); } catch (_) {}
  if (!base || !base.ok) base = await caches.match('/manifest.json');
  if (!base) return fetch(request);
  let json;
  try { json = await base.clone().json(); } catch (_) { return base; }

  // Serve what is already known and refresh in the background: a manifest
  // fetch happens while Chrome is deciding whether to show an install prompt,
  // and blocking it on a cold backend is how that prompt never appears.
  let name = await rememberedBrandName();
  const refreshing = fetchBrandName();
  if (!name) name = await refreshing;
  else refreshing.catch(() => {});

  const shipped = typeof json.name === 'string' ? json.name : '';
  if (name && name !== shipped) {
    json.name = name;
    json.short_name = name;
    // The description carries the name inside a sentence. Substituting the
    // shipped name keeps one copy of that sentence -- restating it here would
    // be a second place to edit and a first place to drift.
    if (shipped && typeof json.description === 'string')
      json.description = json.description.split(shipped).join(name);
  }
  return new Response(JSON.stringify(json), {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' }
  });
}

self.addEventListener('fetch', e => {
  const reqUrl = new URL(e.request.url);
  // The API is same-origin now (/k7x2/...): per-user responses, never cached,
  // never handled here -- the request goes straight to the network. Same for
  // the admin panel's own area, which has its own worker.
  if (reqUrl.pathname.indexOf('/k7x2/') === 0) return;
  if (reqUrl.origin !== self.location.origin) {
    // Do NOT respondWith here. Returning without responding hands the request
    // back to the browser untouched, which is what respondWith(fetch(...))
    // was approximating anyway -- minus a service-worker round trip, and
    // minus the worker sitting in the middle of media streaming. The Home
    // banner video is served from Tap Duel backend with byte ranges; a worker
    // relaying 206 responses is a known source of stalled video, and there is
    // nothing to gain here since none of this is cached.
    return;
  }
  // Before the cache-first branch below: '/manifest.json' is in SHELL, so
  // without this it would always be served as the file that shipped.
  if (reqUrl.pathname === '/manifest.json') {
    e.respondWith(brandedManifest(e.request).catch(() => fetch(e.request)));
    return;
  }
  // The payment link /payment/<order number> is the app itself: this worker answers it with the app shell (fresh from the server, else the saved copy), so a reload works
  // even where the web server does not know that path. The app then signs in from its saved session and asks the server for the order.
  // Page addresses (/teams, /deposit ...) are the app itself too.
  if (e.request.mode === 'navigate' && (/^\/payment\/\d{8,14}\/?$/.test(reqUrl.pathname) || /^\/(reg|customer-service|deposit|payment|deposit-records|task-center|check-in|withdraw|bank-accounts|bind-bank-card|products|my-products|teams|team-records|mine|balance-records|withdrawal-records|change-password|redeem-gift|about-us|regulation|download)\/?$/.test(reqUrl.pathname))) {
    e.respondWith(
      fetch('/index.html', { cache: 'no-cache' }).then(r => r.ok ? r : Promise.reject(r)).catch(() => caches.match('/index.html').then(c => c || fetch(e.request)))
    );
    return;
  }
  if (e.request.mode === 'navigate') {
    // cache:'no-cache' forces revalidation against the server instead of
    // letting the browser/CDN hand back a stored copy of index.html.
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' })
        .catch(() => fetch(e.request).catch(() => caches.match('/index.html')))
    );
    return;
  }
  // The short sounds and the duel songs: kept for good (their own cache, not wiped with each new app version). The address carries ?v=N, so a replaced file is fetched again.
  if (reqUrl.pathname.indexOf('/sound/') === 0) {
    e.respondWith(caches.open('matatu-sound-v1').then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r && r.ok) c.put(e.request, r.clone()).catch(() => {}); return r; }))));
    return;
  }
  // The card faces never change: kept for good in their own cache (not wiped with each new app version).
  if (reqUrl.pathname.indexOf('/cards/') === 0) {
    e.respondWith(caches.open('matatu-cards-v1').then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r && r.ok) c.put(e.request, r.clone()).catch(() => {}); return r; }))));
    return;
  }
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request).then(resp => {
      // Only good answers are kept: a 404 or 5xx stored here would be served from the cache for ever (until the next cache version).
      if (resp && resp.ok) { const copy = resp.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {}); }
      return resp;
    }).catch(() => cached))
  );
});

// ---- notifications ----
// The VPS sends DATA-ONLY pushes (title and body in `data`), so this is the only place a notification is made: one event, one notification.
// If the app is open and in front the words are handed to it (a small message on screen) instead of a second alert on top of it.
self.addEventListener('push', e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (_) { try { p = { data: { body: e.data.text() } }; } catch (__) {} }
  const d = (p && (p.data || p.notification)) || p || {};
  const title = String(d.title || 'Tap Duel').slice(0, 80), body = String(d.body || '').slice(0, 200), url = String(d.url || '/');
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const front = wins.find(c => c.visibilityState === 'visible');
    if (front) { try { front.postMessage({ type: 'td-push', title, body, url }); } catch (_) {} return; }
    await self.registration.showNotification(title, { body, icon: '/icon-192.png', badge: '/icon-192.png', tag: String(d.tag || 'td'), data: { url }, timestamp: Date.now() });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of wins) { if ('focus' in c) { try { await c.focus(); c.postMessage({ type: 'td-go', url }); } catch (_) {} return; } }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});

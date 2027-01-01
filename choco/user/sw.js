// Bump this on every deploy that changes index.html/manifest.json/icons so
// installed devices pick up the new build instead of sitting on a cached
// shell indefinitely.
const CACHE = 'choco-shell-v34';
const SHELL = [ "/", "/index.html", "/manifest.json", "/icon-192.png", "/icon-512.png", "/fonts/inter-Bold.woff2", "/fonts/inter-ExtraBold.woff2", "/fonts/inter-Medium.woff2", "/fonts/inter-Regular.woff2", "/fonts/inter-SemiBold.woff2", "/art/empty-bell.svg", "/art/empty-box.webp", "/art/empty-receipt.svg", "/art/empty-team.webp", "/art/empty-ticket.svg", "/art/flag-ci.svg", "/art/flag-ug.svg", "/art/hero-1.webp", "/art/hero-2.webp", "/art/hero-3.webp", "/art/ic-bolt.webp", "/art/ic-checkin.webp", "/art/ic-crown-w.webp", "/art/ic-d-wallet.webp", "/art/ic-deposit.webp", "/art/ic-download.webp", "/art/ic-gift-red.webp", "/art/ic-gift.webp", "/art/ic-h-archive-w.webp", "/art/ic-h-bag.webp", "/art/ic-h-bell-w.webp", "/art/ic-h-bell.webp", "/art/ic-h-gear.webp", "/art/ic-h-gift.webp", "/art/ic-h-history.webp", "/art/ic-invite.webp", "/art/ic-l-help.webp", "/art/ic-l-logout.webp", "/art/ic-l-payout.webp", "/art/ic-l-settings.webp", "/art/ic-lucky.webp", "/art/ic-m-gear.webp", "/art/ic-m-gift.webp", "/art/ic-m-headset.webp", "/art/ic-n-home-on.webp", "/art/ic-n-home.webp", "/art/ic-n-profile-on.webp", "/art/ic-n-profile.webp", "/art/ic-n-rewards-on.webp", "/art/ic-n-rewards.webp", "/art/ic-n-shop-on.webp", "/art/ic-n-shop.webp", "/art/ic-p-bell.webp", "/art/ic-p-headset.webp", "/art/ic-pt-coin.webp", "/art/ic-q-gift.webp", "/art/ic-q-orders.webp", "/art/ic-q-team.webp", "/art/ic-q-transactions.webp", "/art/ic-q-vip.webp", "/art/ic-redeem.webp", "/art/ic-s-deposit.webp", "/art/ic-s-earnings.webp", "/art/ic-s-team.webp", "/art/ic-s-withdrawal.webp", "/art/ic-settings.webp", "/art/ic-shopping.webp", "/art/ic-t-users.webp", "/art/ic-team.webp", "/art/ic-v-calendar.webp", "/art/ic-v-crown-cream.webp", "/art/ic-v-crown-red.webp", "/art/ic-v-crown.webp", "/art/ic-v-trend.webp", "/art/ic-v-up.webp", "/art/ic-vip.webp", "/art/ic-w-clock.webp", "/art/ic-w-gift.webp", "/art/ic-w-people.webp", "/art/ic-w-rank1.webp", "/art/ic-w-rank2.webp", "/art/ic-w-rank3.webp", "/art/ic-w-ticket.webp", "/art/ic-w-tokens.webp", "/art/ic-withdraw.webp", "/art/logo-glyph-gold.svg", "/art/logo-lockup-light.svg", "/art/logo-lockup.svg", "/art/logo-mark.svg", "/art/logo-nav.svg", "/art/lucky-hero.svg", "/art/product-1.svg", "/art/product-10.svg", "/art/product-11.svg", "/art/product-12.svg", "/art/product-2.svg", "/art/product-3.svg", "/art/product-4.svg", "/art/product-5.svg", "/art/product-6.svg", "/art/product-7.svg", "/art/product-8.svg", "/art/product-9.svg", "/art/profile-banner.webp", "/art/promo-banner.webp", "/art/qr-sample.svg", "/art/salary-annual.webp", "/art/salary-monthly.webp", "/art/salary-page-annual.webp", "/art/salary-page-monthly.webp", "/art/salary-page-weekly.webp", "/art/salary-weekly.webp", "/art/spot-bar.svg", "/art/spot-calendar.svg", "/art/spot-gears.svg", "/art/spot-gift.webp", "/art/spot-pod.svg", "/art/spot-trophy.svg", "/art/spot-wallet.svg", "/art/swirl.svg", "/art/ugp-airtel.png", "/art/ugp-ck-r.png", "/art/ugp-ck-y.png", "/art/ugp-flag-s.png", "/art/ugp-flag.png", "/art/ugp-globe.png", "/art/ugp-loadlogo.png", "/art/ugp-mtn.png", "/art/ugp-shield.png", "/art/ugp-warn.png" ];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== BRAND_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for navigations (always try to get the freshest app shell),
// falling back to cache when offline. Cache-first for the static shell
// assets ONLY. Every cross-origin request (every API call to the backend)
// goes straight to the network, every time, with NO caching whatsoever --
// those responses are per-user and must never be shared between
// sessions/devices on the same phone.

// ── THE INSTALLED APP'S NAME ──
//
// Owner: "let's not make choco to be default name, let's make it to be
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
const API_ORIGIN = 'https://api.choco.example.com';
const BRAND_CACHE = 'choco-brand-v1';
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
// ── THE INSTALLED APP'S ICON ──
// The owner's uploaded logo replaces the built-in C in the installed app too: the page asks for /manifest.json?region=<ug|ci>&v=<logo version>, and the icon
// list here comes from the server (/public/brand-icons: made from that country's logo, else the shared one). With no uploaded logo the shipped icons stay.
// Same rules as the name above: remembered answer first, never block the manifest on a cold backend, any failure keeps the shipped icons.
async function brandIcons(region, wantV) {
  const key = '/__brand-icons?region=' + region;
  let known = null;
  try { const c = await caches.open(BRAND_CACHE); const hit = await c.match(key); known = hit ? await hit.json() : null; } catch (_) {}
  const refreshing = (async () => {
    try {
      const r = await fetch(API_ORIGIN + '/public/brand-icons?region=' + encodeURIComponent(region), { cache: 'no-store' });
      if (!r.ok) return null; const d = await r.json(); if (!d || d.status !== 'success') return null;
      const c = await caches.open(BRAND_CACHE); await c.put(key, new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } }));
      return d;
    } catch (_) { return null; }
  })();
  // the page already knows which logo version is current: a remembered answer for another version is old, so wait (briefly) for the new one
  if (known && (!wantV || String(known.version) === wantV)) { refreshing.catch(() => {}); return known; }
  const fresh = await Promise.race([refreshing, new Promise(res => setTimeout(() => res(null), 3000))]);
  return fresh || known;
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

  try {
    const q = new URL(request.url).searchParams, region = q.get('region') === 'ci' ? 'ci' : q.get('region') === 'ug' ? 'ug' : '';
    if (region) { const bi = await brandIcons(region, q.get('v') || ''); if (bi && bi.custom && Array.isArray(bi.icons) && bi.icons.length) json.icons = bi.icons; }
  } catch (_) {}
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
  if (reqUrl.origin !== self.location.origin) {
    // Do NOT respondWith here. Returning without responding hands the request
    // back to the browser untouched, which is what respondWith(fetch(...))
    // was approximating anyway -- minus a service-worker round trip, and
    // minus the worker sitting in the middle of media streaming. The Home
    // banner video is served from Choco backend with byte ranges; a worker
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
  if (e.request.mode === 'navigate') {
    // cache:'no-cache' forces revalidation against the server instead of
    // letting the browser/CDN hand back a stored copy of index.html.
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' })
        .catch(() => fetch(e.request).catch(() => caches.match('/index.html')))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request).then(resp => {
      const copy = resp.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return resp;
    }).catch(() => cached))
  );
});

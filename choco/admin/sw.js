// Bump this on every deploy that changes index.html/manifest.json/icons.
const CACHE = 'choco-admin-shell-v16';
const SHELL = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png'];
// The uploaded icon, served by Choco backend. manifest.json and index.html's
// <link rel="icon"> point here too; the local /icon-*.png above stay only as
// the offline shell copy. Before this, the admin panel read the PNG that
// shipped in the repo, so replacing the icon in Admin -> Brand changed the
// members' app and left the admin's own icon untouched forever.
const BRAND_ICON = 'https://api.choco.example.com/public/app-icon-192.png';

// The backend address, derived from BRAND_ICON so there is still exactly one place that moves when the backend does (see set-backend-url.js).
const API_ORIGIN = new URL(BRAND_ICON).origin;

// Web Push: the server sends each alert as a small JSON message straight to the browser's push service (see push.js on the server) and THIS is
// the only place a notification is created, whether the panel is open or not. Every alert is shown (a browser that gets a push and shows nothing
// withdraws the permission); an open panel is also told to refresh so the new request is already on screen.
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { try { d = { body: event.data.text() }; } catch (_2) {} }
  if (!d || typeof d !== 'object') d = {};
  // One notification per event: the same tag replaces rather than stacks, so a repeated delivery, or the result of an approval, takes the
  // place of the alert instead of piling up beside it.
  const tag = d.withdrawalId ? 'wd-' + d.withdrawalId : d.depositId ? 'dep-' + d.depositId : undefined;
  const options = {
    body: d.body || '',
    icon: BRAND_ICON,
    badge: BRAND_ICON,
    tag,
    timestamp: Date.now(),
    data: d,
  };
  // Present only on an OWNER device's copy of a new-withdrawal alert (see sendAdminPush). Staff devices never receive the flag, the id or the
  // secret, so they never see the button.
  if (d.quickApprove === '1' && d.withdrawalId && d.pushToken && d.secret) {
    options.actions = [{ action: 'approve', title: 'Approve' }];
    options.requireInteraction = true;
  }
  event.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'Choco Admin', options),
    tellPanels({ type: 'choco-admin-refresh' }).catch(() => {}),
  ]));
});
// The browser replaced the subscription on its own: tell any open panel, which registers the new one the next time it opens (resyncPushToken).
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(tellPanels({ type: 'choco-admin-resubscribe' }).catch(() => {}));
});

// Tells any open admin page to refresh or jump to a tab.
async function tellPanels(message) {
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  list.forEach(c => { try { c.postMessage(message); } catch (_) {} });
  return list;
}
async function openPanel(d) {
  const tab = d.type === 'withdrawal' ? 'withdrawals' : d.type === 'deposit' ? 'deposits' : '';
  const list = await tellPanels(tab ? { type: 'choco-admin-open', tab } : { type: 'choco-admin-refresh' });
  for (const c of list) {
    if ('focus' in c) return c.focus();
  }
  if (self.clients.openWindow) return self.clients.openWindow(tab ? '/?tab=' + tab : '/');
}
// One tap on "Approve": the admin panel does not have to be open. The
// withdrawal id and this device's own token/secret arrived inside the push.
async function approveFromNotification(d) {
  const result = (title, body) => self.registration.showNotification(title, {
    body, icon: BRAND_ICON, badge: BRAND_ICON, tag: 'wd-' + d.withdrawalId, data: { type: 'withdrawal' },
  });
  try {
    const resp = await fetch(API_ORIGIN + '/admin/withdraw/quick-approve', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ withdrawalId: d.withdrawalId, pushToken: d.pushToken, secret: d.secret }),
    });
    const json = await resp.json().catch(() => ({}));
    if (resp.ok && json.status === 'success') await result('Withdrawal approved', json.message || 'The payout has been sent.');
    else await result('Could not approve', json.message || 'Open the admin panel to check.');
  } catch (_) {
    await result('Could not approve', 'No connection. Open the admin panel to check.');
  }
  await tellPanels({ type: 'choco-admin-refresh' });
}
self.addEventListener('notificationclick', (e) => {
  const d = e.notification.data || {};
  e.notification.close();
  if (e.action === 'approve' && d.withdrawalId && d.pushToken && d.secret) {
    e.waitUntil(approveFromNotification(d));
    return;
  }
  e.waitUntil(openPanel(d));
});

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Every cross-origin request (every API call to the backend) goes straight
// to the network, always, with NO caching -- these responses carry admin
// data and must never be served from a shared cache to a different admin
// session on the same device.
self.addEventListener('fetch', e => {
  const reqUrl = new URL(e.request.url);
  if (reqUrl.origin !== self.location.origin) {
    e.respondWith(fetch(e.request));
    return;
  }
  if (e.request.mode === 'navigate') {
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

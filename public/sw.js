// pawaTips service worker: lets the site be installed as an app, and shows the push messages (news with a picture, won tickets).
// It caches nothing, so the site is always the latest version.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});   // a fetch handler is what lets browsers offer "Install app"; every request still goes to the network
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'pawaTips', body: e.data ? e.data.text() : '' }; }
  const title = String(d.title || 'pawaTips').slice(0, 120), o = { body: String(d.body || '').slice(0, 240), icon: '/icon-192.png', badge: '/favicon-48.png', tag: String(d.tag || 'pawatips').slice(0, 60), data: { url: typeof d.url === 'string' && d.url.charAt(0) === '/' ? d.url : '/' } };
  if (typeof d.image === 'string' && d.image.charAt(0) === '/') o.image = d.image;   // the article picture, from this site only
  if (d.kind === 'win') o.vibrate = [120, 60, 120];
  e.waitUntil(self.registration.showNotification(title, o));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if (c.url && c.url.indexOf(self.location.origin) === 0) return c.focus().then(w => (w && w.navigate ? w.navigate(url) : null)).catch(() => self.clients.openWindow(url)); }
    return self.clients.openWindow(url);
  }));
});

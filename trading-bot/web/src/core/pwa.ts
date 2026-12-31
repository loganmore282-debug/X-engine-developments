// Installable app + offline shell. The service worker (public/sw.js) is registered only in a production build, only on https or localhost,
// and not when the browser is driven by a test tool (navigator.webdriver), so the end-to-end tests never see a cached page.
// When a new version takes over, a small "Update available" message offers a reload (never an automatic one: the person may be mid-payment).
import { navigate } from './route';
import { showToast } from './toast';

export function registerServiceWorker(text: { update: string; reload: string }) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || navigator.webdriver) return;
  if (!(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
  const hadController = !!navigator.serviceWorker.controller;
  let announced = false;
  navigator.serviceWorker.addEventListener('message', (e) => { const go = e.data && e.data.go; if (typeof go === 'string' && /^#\/[\w/?=.%#+-]*$/.test(go)) navigate(go); });   // a tapped push notification
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || announced) return; announced = true;   // the very first install is not an "update"
    showToast({ id: 'update', text: text.update, ttl: 0, action: { label: text.reload, run: () => location.reload() } });
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => { reg.update().catch(() => {}); };
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      window.setInterval(check, 30 * 60 * 1000);
    }).catch(() => { /* no service worker: the site works the same, just without the offline shell */ });
  });
}

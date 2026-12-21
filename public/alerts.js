// Install banner, notification opt-in and the helpers the Help page uses (window.KTA). Needs a secure (https) address for the service worker, install and push.
(function () {
  'use strict';
  var win = window, nav = navigator, doc = document;
  var get = function (k) { try { return localStorage.getItem(k); } catch (_) { return null; } };
  var put = function (k, v) { try { localStorage.setItem(k, v); } catch (_) {} };
  var secure = !!win.isSecureContext, ua = nav.userAgent || '';
  var ios = /iphone|ipad|ipod/i.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  var iosSafari = ios && /safari/i.test(ua) && !/crios|fxios|edgios|opios/i.test(ua);
  var standalone = function () { return (win.matchMedia && matchMedia('(display-mode: standalone)').matches) || nav.standalone === true; };
  var canPush = secure && 'serviceWorker' in nav && 'PushManager' in win && 'Notification' in win;
  var deferred = null, justInstalled = false, subbed = false, listeners = [], DAY = 86400000;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function pushState() {
    if (ios && !standalone()) return 'needs-install';   // iPhones only allow notifications for the installed app
    if (!canPush) return 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';
    return Notification.permission === 'granted' && subbed ? 'on' : 'off';
  }
  function state() { return { installed: standalone(), canInstall: !!deferred, ios: ios, secure: secure, push: pushState() }; }
  function fire() { listeners.forEach(function (f) { try { f(state()); } catch (_) {} }); paint(); }

  function api(path, body) {
    return fetch('/api' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-device': get('kt_dev') || '' }, body: body ? JSON.stringify(body) : undefined }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); });
  }
  function keyBytes(b64) { var p = '='.repeat((4 - b64.length % 4) % 4), s = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  var regP = null;
  function reg() { if (!secure || !('serviceWorker' in nav)) return Promise.reject(new Error('no sw')); if (!regP) regP = nav.serviceWorker.register('/sw.js').then(function () { return nav.serviceWorker.ready; }); return regP; }

  // Is this phone subscribed right now? (Also quietly renews the server's copy once a day, and re-subscribes if the browser dropped it but still allows notifications.)
  function refresh() {
    if (!canPush) { subbed = false; fire(); return Promise.resolve(); }
    return reg().then(function (r) { return r.pushManager.getSubscription().then(function (s) {
      if (!s && Notification.permission === 'granted') return subscribe(r).then(function () { subbed = true; }, function () { subbed = false; });
      subbed = !!s; if (s && Date.now() - (Number(get('kt_push_at')) || 0) > DAY) { put('kt_push_at', String(Date.now())); api('/push/subscribe', { subscription: s.toJSON() }).catch(function () {}); }
    }); }).catch(function () { subbed = false; }).then(fire);
  }
  function subscribe(r) {
    return api('/push/key').then(function (k) { return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k.key) }); })
      .then(function (s) { put('kt_push_at', String(Date.now())); return api('/push/subscribe', { subscription: s.toJSON() }).then(function () { return s; }); });
  }
  // Must run from a tap. Resolves { ok } or { ok: false, why }.
  function enable() {
    if (!canPush) return Promise.resolve({ ok: false, why: pushState() });
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') return { ok: false, why: p === 'denied' ? 'blocked' : 'dismissed' };
      return reg().then(subscribe).then(function () { subbed = true; fire(); return { ok: true }; });
    }).catch(function (e) { fire(); return { ok: false, why: 'error', message: e && e.message }; });
  }
  function disable() {
    if (!canPush) return Promise.resolve();
    return reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (s) { if (!s) return; var ep = s.endpoint; return s.unsubscribe().then(function () { return api('/push/unsubscribe', { endpoint: ep }).catch(function () {}); }); }).catch(function () {}).then(function () { subbed = false; fire(); });
  }
  function install() {
    if (!deferred) return Promise.resolve('howto');
    var d = deferred; return Promise.resolve(d.prompt()).then(function () { return d.userChoice; }).then(function (c) { deferred = null; if (c && c.outcome === 'accepted') justInstalled = true; fire(); return c && c.outcome === 'accepted' ? 'accepted' : 'dismissed'; }).catch(function () { return 'howto'; });
  }
  // The one tap on Install: the browser's own box when it offers one, otherwise a short message (iPhones have no install box, so they are told once, on the tap).
  function say(m) { try { if (win.__ktToast) win.__ktToast(m); } catch (_) {} }
  function tapInstall() {
    if (state().installed) { say('pawaTips is already on this phone.'); return Promise.resolve('installed'); }
    return install().then(function (r) { if (r === 'howto') say(ios ? 'Tap Share, then Add to Home Screen.' : 'Your browser cannot install pawaTips here.'); return r; });
  }
  // The one tap on Notifications: on or off; a short message when it cannot.
  function tapPush() {
    var s = pushState();
    if (s === 'on') return disable().then(function () { return 'off'; });
    if (s === 'needs-install') { say('Add pawaTips to your Home Screen first.'); return Promise.resolve('no'); }
    if (s === 'unsupported') { say('Notifications are not available here.'); return Promise.resolve('no'); }
    if (s === 'blocked') { say('Notifications are blocked for this site.'); return Promise.resolve('no'); }
    return enable().then(function (o) { if (!o.ok && o.why === 'blocked') say('Notifications are blocked for this site.'); else if (!o.ok && o.why === 'error') say('Could not turn notifications on.'); return o.ok ? 'on' : 'no'; });
  }

  // ----- the banner above the page (like betPawa's install bar) -----
  var bar = null, shown = '';
  function wanted() {
    var st = state();
    if (!st.installed && !iosSafari && st.canInstall && Date.now() > (Number(get('kt_ib_x')) || 0)) return 'install';
    if (!st.installed && iosSafari && Date.now() > (Number(get('kt_ib_x')) || 0)) return 'ios';
    if (canPush && Notification.permission === 'default' && !subbed && Date.now() > (Number(get('kt_nb_x')) || 0) && (st.installed || (!st.canInstall && !justInstalled))) return 'notify';
    return '';
  }
  function paint() {
    if (!doc.body || !win.__ktAlertsReady) return;
    var w = wanted(); if (w === shown) return;
    if (bar) { var old = bar; bar = null; old.classList.remove('in'); doc.documentElement.classList.remove('ib'); setTimeout(function () { old.remove(); }, 320); }
    shown = w; if (!w) return;
    var t = w === 'notify' ? ['Turn on notifications', 'Get news, and know the moment your tips win.', 'Turn on'] : ['Install pawaTips', 'Get tips and win alerts on your phone.', 'Install'];
    var el = doc.createElement('div'); el.className = 'ibar'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', t[0]);
    el.innerHTML = '<img class="ibi" src="/icon-192.png" alt="" width="40" height="40"><div class="ibt"><b>' + esc(t[0]) + '</b><small>' + esc(t[1]) + '</small></div>' + (t[2] ? '<div class="ibb" role="button" tabindex="0">' + esc(t[2]) + '</div>' : '') + '<div class="ibx" role="button" tabindex="0" aria-label="Close"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></div>';
    doc.body.appendChild(el); bar = el; void el.offsetWidth; el.classList.add('in'); doc.documentElement.classList.add('ib');
    var act = function () { if (w === 'notify') enable().then(function (r) { if (!r.ok) put('kt_nb_x', String(Date.now() + 14 * DAY)); paint(); }); else tapInstall().then(function (r) { if (r === 'dismissed') { put('kt_ib_x', String(Date.now() + 7 * DAY)); paint(); } }); };
    var b = el.querySelector('.ibb'); if (b) { b.addEventListener('click', act); b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } }); }
    var x = el.querySelector('.ibx'), close = function () { put(w === 'notify' ? 'kt_nb_x' : 'kt_ib_x', String(Date.now() + (w === 'notify' ? 14 : 7) * DAY)); paint(); };
    x.addEventListener('click', close); x.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); close(); } });
  }

  win.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; fire(); });
  win.addEventListener('appinstalled', function () { deferred = null; justInstalled = true; fire(); });
  try { matchMedia('(display-mode: standalone)').addEventListener('change', fire); } catch (_) {}
  win.KTA = { state: state, enable: enable, disable: disable, install: install, tapInstall: tapInstall, tapPush: tapPush, refresh: refresh, on: function (f) { listeners.push(f); }, badge: function (n) { try { if (n > 0 && nav.setAppBadge) nav.setAppBadge(n); else if (nav.clearAppBadge) nav.clearAppBadge(); } catch (_) {} } };
  if (secure && 'serviceWorker' in nav) reg().catch(function () {});
  // wait for the start-up loader to finish before the banner slides in
  setTimeout(function () { win.__ktAlertsReady = true; refresh().then(paint); }, 2300);
})();

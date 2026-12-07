
/* ---------- profile photo + number fields ---------- */
var _photoBusy = false;
function pickPhoto() {
  if (_photoBusy) return; var f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*';
  f.onchange = function () {
    var file = f.files && f.files[0]; if (!file) return;
    if (!/^image\//.test(file.type)) { toast('Please choose a picture'); return; }
    var url = URL.createObjectURL(file), im = new Image();
    im.onerror = function () { URL.revokeObjectURL(url); toast('This picture cannot be opened'); };
    im.onload = function () {
      URL.revokeObjectURL(url);
      var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height, side = Math.min(w, h), N = 192, c = document.createElement('canvas'); c.width = c.height = N;
      var x = c.getContext('2d'); x.fillStyle = '#10205a'; x.fillRect(0, 0, N, N); x.drawImage(im, (w - side) / 2, (h - side) / 2, side, side, 0, 0, N, N);
      var q = 0.82, out = c.toDataURL('image/jpeg', q); while (out.length > 30000 && q > 0.35) { q -= 0.12; out = c.toDataURL('image/jpeg', q); }
      savePhoto(out);
    };
    im.src = url;
  };
  f.click();
}
async function savePhoto(data) {
  if (_photoBusy) return; _photoBusy = true;
  var r = await api('/profile/photo', { photo: data }); _photoBusy = false;
  if (!r.ok) { toast(msgOf(r, 'Could not save the picture.')); return; }
  if (S.acct) S.acct.photo = data; toast(data ? 'Photo saved' : 'Photo removed'); if (cur().name === 'account') draw();
}
/* a phone number field takes digits only: 9 digits (7XXXXXXXX) or 10 with the 0 in front; an amount field takes up to 9 digits */
document.addEventListener('input', function (e) {
  var i = e.target; if (!i || i.tagName !== 'INPUT' || !i.id) return;
  if (/_ph$/.test(i.id)) {
    var d = i.value.replace(/\D/g, ''); if (d.indexOf('256') === 0) d = d.slice(3);
    d = d.slice(0, d.charAt(0) === '0' ? 10 : 9); if (i.value !== d) i.value = d;
  } else if (/_amt$/.test(i.id)) {
    var a = i.value.replace(/\D/g, '').slice(0, 9); if (i.value !== a) i.value = a;
  }
});
function rkStuck() { var e = document.querySelector('.rk-stk'); if (e) e.classList.toggle('stuck', e.getBoundingClientRect().top <= 0.5); }
window.addEventListener('scroll', rkStuck, { passive: true });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && window._td && _td.rulesOpen) tdRules(false); });

/* ---------- actions ---------- */
function logout() { dialog({ title: 'Log out', text: 'Are you sure you want to log out?', ok: 'Log out', onOk: function () { Promise.race([npOff(), new Promise(function (r) { setTimeout(r, 900); })]).then(function () { window.fbSignOut(); }); } }); }
/* Logins end at 12:00 noon and 00:00 midnight, Kampala time (UTC+3): the server refuses an older login, and the screen says why */
function tdLastReset(now) { var H = 12 * 3600000, O = 3 * 3600000; return Math.floor(((now == null ? Date.now() : now) + O) / H) * H - O; }
function signedOut() {
  if (!(window.fbAuth && window.fbAuth.currentUser)) return;
  var msg = 'Your session has ended. Please log in again.';
  try { var st = JSON.parse(localStorage.getItem('tapduel_auth_session') || 'null'); if (st && Number(st.authTime) * 1000 < tdLastReset()) msg = 'Sessions end at 12:00 noon and 00:00 midnight. Please log in again.'; } catch (_) {}
  try { sessionStorage.setItem('td_notice', msg); } catch (_) {}
  window.fbSignOut();
}
var A = {
  back: back, tab: function (el) { tab(el.dataset.v); },
  go: function (el) { go(el.dataset.v); },
  copy: function (el) { if (el.dataset.v) copyText(el.dataset.v, el.dataset.m); },
  lkCopy: function () { copyText(shareNew(), 'Invitation link copied'); },
  share: function () { var u = shareNew(); if (navigator.share) { navigator.share({ title: brandNow(), text: 'Join me on ' + brandNow() + ' - tap faster, take the pot.', url: u }).catch(function () {}); } else copyText(u, 'Invitation link copied'); },
  svc: function () { var l = serviceLink(); if (!l) { toast('This link has not been set yet'); return; } window.open(l, '_blank', 'noopener'); },
  chn: function () { var l = channelLink(); if (!l) { toast('This link has not been set yet'); return; } window.open(l, '_blank', 'noopener'); },
  tdRules: function () { tdRules(true); },
  rkSize: function (el) { var k = S.rk = S.rk || { size: 100, batch: 0 }; k.size = +el.dataset.v; window.scrollTo(0, 0); loadRanks(0); },
  rkPrev: function () { var k = S.rk; if (k && k.d && k.d.batch > 0) { window.scrollTo(0, 0); loadRanks(k.d.batch - 1); } },
  rkNext: function () { var k = S.rk; if (k && k.d && k.d.batch < k.d.pages - 1) { window.scrollTo(0, 0); loadRanks(k.d.batch + 1); } },
  rkMe: function () { var k = S.rk; if (k && k.d && k.d.me) { window.scrollTo(0, 0); loadRanks(k.d.me.batch); } },
  boostBuy: function (el) {
    var lv = +el.dataset.v, c = (window._td && _td.cfg) || {}, row = (c.boosts || []).find(function (x) { return x.level === lv; }); if (!row) return;
    dialog({ title: 'Buy +' + lv + ' boost', text: 'Pay ' + money(row.price) + ' for a +' + lv + ' boost? Every tap counts ' + lv + ' for ' + (c.boostHours || 24) + ' hours.', ok: 'Buy', onOk: async function () {
      if (window._bsBusy) return; window._bsBusy = true;
      var r; try { r = await api('/boost/buy', { level: lv }); } finally { window._bsBusy = false; }
      if (!r.ok) { toast(msgOf(r, 'Could not buy the boost.')); if (r.j && r.j.code === 'FUNDS') setTimeout(function () { go('deposit'); }, 900); return; }
      toast('+' + lv + ' boost is on for ' + r.j.hours + ' hours'); await Promise.all([loadAccount(), loadDuelConfig(true)]); if (cur().name === 'boosts') draw();
    } });
  },
  photo: pickPhoto, photoDel: function () { savePhoto(''); },
  doLogin: doLogin, doReg: doReg, toLogin: function () { showAuth('log'); }, toReg: function () { showAuth('reg'); },
  dlgNo: function () { var o = S.dlg; closeDialog(); if (o && o.onNo) o.onNo(); }, dlgOk: function () { var o = S.dlg; closeDialog(); if (o && o.onOk) o.onOk(); },
  tlv: function (el) { S.tl = +el.dataset.v; draw(); if (!S.members[S.tl]) loadMembers(S.tl).then(function () { if (cur().name === 'teamRec') draw(); }); },
  chip: function (el) { var i = $('#dp_amt'); if (i) i.value = el.dataset.v; },
  net: function (el) { S.sel.net = el.dataset.v; document.querySelectorAll('.nets button').forEach(function (b) { b.classList.toggle('on', b === el); }); },
  wnet: function (el) { S.sel.wnet = el.dataset.v; document.querySelectorAll('.addacct .nets button').forEach(function (b) { b.classList.toggle('on', b === el); }); },
  addOpen: function () { S.sel.addOpen = true; draw(); },
  saveAcct: saveAcct, useBank: function (el) { S.sel.bank = el.dataset.v; S.sel.addOpen = false; draw(); },   // choosing a saved number folds the add-a-number form away
  addClose: function () { S.sel.addOpen = false; draw(); },
  delBank: function (el) { var id = el.dataset.v; dialog({ title: 'Remove number', text: 'Remove this mobile money number?', ok: 'Remove', onOk: async function () { var r = await api('/bank/delete', { id: id }); if (!r.ok) { toast(msgOf(r, 'Could not remove it.')); return; } await loadBanks(); if (S.sel.bank === id) S.sel.bank = ''; draw(); } }); },
  dpGo: dpGo, wdGo: wdGo, chpwGo: chpwGo, logout: logout,
  instNo: function () { instMark(); instHide(); },
  instAdd: function () {
    instMark(); instHide();
    if (_instEv) { var ev = _instEv; _instEv = null; try { ev.prompt(); if (ev.userChoice) ev.userChoice.then(function (c) { if (c && c.outcome === 'accepted') { try { localStorage.setItem('td_inst', String(Date.now() + 365 * 86400000)); } catch (_) {} } }); } catch (_) { instHelp(); } }
    else instHelp();
  },
  eye: function (el) { var box = el.parentNode, i = box && box.querySelector('input'); if (!i) return; var show = i.type === 'password'; i.type = show ? 'text' : 'password'; el.classList.toggle('on', show); el.setAttribute('aria-pressed', show ? 'true' : 'false'); el.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); try { i.focus(); var n = i.value.length; i.setSelectionRange(n, n); } catch (_) {} },
  wdOk: function () { S.wdp = null; S.stack = []; tab('home'); },
  wdRec: function () { S.wdp = null; S.stack = []; tab('account'); go('withdrawRec'); },
  payHome: function () { S.pay = null; tab('home'); }, payBack: function () { S.pay = null; back(); }
};
document.addEventListener('click', function (e) {
  var el = e.target.closest('[data-a]'); if (!el) return; var f = A[el.dataset.a]; if (f) { e.preventDefault(); e.stopPropagation(); f(el); }
});

/* ---------- while a dialog is open the page behind must not scroll ---------- */
function syncLock() { var on = !!document.querySelector('#dlg, .td-ov.show'); document.documentElement.classList.toggle('lock', on); }
new MutationObserver(syncLock).observe(document.body, { childList: true, attributes: true, subtree: true, attributeFilter: ['class'] });

/* ---------- live updates ---------- */
/* The server holds one connection open and says "g" (settings changed) or "u" (my balance, records, team changed) the moment the database changes.
   Then the app fetches the fresh data and repaints, so nothing waits for a timer. If the connection drops it reconnects at once. */
var _rt = { ctl: null, retry: 1000, timer: null, flushT: null, ag: false, au: false, busy: false, again: false, ok: 0 };
function rtSig() { try { return JSON.stringify([S.s, S.acct, S.tx, S.dr, S.wl, S.team, S.members, S.banks]); } catch (_) { return String(Math.random()); } }
function rtMsg(blk) {
  var line = blk.split('\n').filter(function (l) { return l.indexOf('data:') === 0; })[0]; if (!line) return;
  var j; try { j = JSON.parse(line.slice(5)); } catch (_) { return; }
  if (j.hello) { if (Date.now() - _rt.ok > 3000) { _rt.ag = true; _rt.au = true; } } else { if (j.g) _rt.ag = true; if (j.u) _rt.au = true; }
  if ((_rt.ag || _rt.au) && !_rt.flushT) _rt.flushT = setTimeout(function () { _rt.flushT = null; rtRefresh(); }, 10);
}
async function rtRefresh() {
  if (_rt.busy) { _rt.again = true; return; }
  _rt.busy = true; var g = _rt.ag, u = _rt.au; _rt.ag = _rt.au = false;
  try {
    var before = rtSig(), jobs = [];
    if (g) jobs.push(loadPublic());
    if (u && S.uid) {
      jobs.push(loadAccount());
      if (S.tx) jobs.push(loadTx()); if (S.dr) jobs.push(loadDr()); if (S.wl) jobs.push(loadWl()); if (S.team) jobs.push(loadTeam());
      Object.keys(S.members).forEach(function (l) { jobs.push(loadMembers(l)); });
    }
    await Promise.all(jobs); _rt.ok = Date.now();
    if (rtSig() !== before) rtPaint();
  } catch (_) {} finally { _rt.busy = false; if (_rt.again) { _rt.again = false; if (!_rt.flushT) _rt.flushT = setTimeout(function () { _rt.flushT = null; rtRefresh(); }, 10); } }
}
function rtPaint() {
  if (!S.uid) { if (S.auth) refreshAuth(); return; }
  if (!S.ready) return;
  if (busyInput()) { clearTimeout(_rt.paintT); _rt.paintT = setTimeout(rtPaint, 700); return; }   // never repaint under a member who is typing
  if (cur().name === 'pay') return;   // the payment page paints itself
  if (cur().name === 'home') { patchBal(); return; }   // the lobby on Home is repainted by the duel code, not by the page
  draw();
}
function rtOpen() {
  if (_rt.ctl || document.hidden) return;
  var ctl = new AbortController(); _rt.ctl = ctl;
  (async function () {
    var wait = false;
    try {
      var u = window.fbAuth && window.fbAuth.currentUser, tok = null;
      if (u) { try { tok = await u.getIdToken(); } catch (_) {} }
      var r = await fetch(API_BASE + '/events', { headers: tok ? { Authorization: 'Bearer ' + tok } : {}, cache: 'no-store', signal: ctl.signal });
      if (!r.ok || !r.body) throw new Error('no stream');
      _rt.retry = 1000;
      var rd = r.body.getReader(), dec = new TextDecoder(), buf = '';
      for (;;) { var x = await rd.read(); if (x.done) break; buf += dec.decode(x.value, { stream: true }); var i; while ((i = buf.indexOf('\n\n')) >= 0) { var blk = buf.slice(0, i); buf = buf.slice(i + 2); rtMsg(blk); } }
    } catch (_) { wait = true; }
    if (_rt.ctl === ctl) { _rt.ctl = null; clearTimeout(_rt.timer); _rt.timer = setTimeout(rtOpen, wait ? _rt.retry : 300); _rt.retry = Math.min(15000, _rt.retry * 2); }
  })();
}
function rtRestart() { try { if (_rt.ctl) { var c = _rt.ctl; _rt.ctl = null; c.abort(); } } catch (_) {} clearTimeout(_rt.timer); _rt.retry = 1000; rtOpen(); }
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { try { if (_rt.ctl) { var c = _rt.ctl; _rt.ctl = null; c.abort(); } } catch (_) {} clearTimeout(_rt.timer); }
  else { _rt.ok = 0; rtOpen(); }
});
window.addEventListener('online', function () { rtRestart(); });

/* opening an address such as /team (or reloading on it) lands on that page, with Back going to Home */
function applyRoute() {
  var p = location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase(), k = '';
  for (var n in ROUTES) if (ROUTES[n] === p) k = n;
  S.tab = 'home'; S.stack = [];
  if (k === 'ranks' || k === 'team' || k === 'account') S.tab = k;
  try { history.replaceState({ n: 0 }, '', urlFor(S.tab)); } catch (_) {}
  if (k && k !== S.tab) { S.stack = [{ name: k }]; try { history.pushState({ n: 1 }, '', urlFor(k)); } catch (_) {} }
  setTitle(cur().name);
}
/* ---------- start-up ---------- */
function hideLoader() { var l = document.getElementById('ld0'); if (l) l.remove(); }
var _pollT = null;
function startPoll() {
  clearInterval(_pollT);
  _pollT = setInterval(function () {
    if (document.hidden || !S.uid) return;
    loadAccount().then(function () { var n = cur().name; if (!busyInput() && (n === 'home')) patchBal(); else if (!busyInput() && (n === 'account')) draw(); });
    if (cur().name === 'team') loadTeam().then(function () { if (cur().name === 'team' && !busyInput()) draw(); });   // (safety net only: every change is already pushed to the phone the moment it happens, see realtime.js)
    if (cur().name === 'ranks' && S.rk && S.rk.d) loadRanks(S.rk.d.batch);
  }, 3000);
}
async function onAuth(user) {
  if (!user) { try { tdReset(); } catch (_) {} S.uid = ''; S.acct = null; S.welcomed = false; S.stack = []; S.tx = S.wl = S.team = S.dr = null; S.members = {}; S.banks = []; S.sel = {}; S.pay = null; S.wdp = null; S.tab = 'home'; S.ready = false;
    try { localStorage.removeItem('td_boot'); localStorage.removeItem('td_cfg'); } catch (_) {}
    var reg = /\/reg(\?|$)/.test(location.pathname + location.search) || new URLSearchParams(location.search).get('code'); app.innerHTML = ''; showAuth(reg ? 'reg' : 'log');
    rtRestart(); await loadPublic(); refreshAuth(); return; }
  if (_regBusy) return; if (S.uid === user.uid && S.ready && S.acct) return; S.uid = user.uid;
  var early = false;
  try { var b = JSON.parse(localStorage.getItem('td_boot') || 'null'); if (b && b.uid === user.uid && b.acct) { S.s = b.s || {}; S.acct = b.acct; try { tdCfgLoad(); } catch (_) {} S.ready = true; S.welcomed = false; early = true; applyRoute(); draw(true); hideLoader(); } } catch (_) {}
  var okAcct = false, boot = window._psBoot; window._psBoot = null;
  // sign-in / sign-up already brought the account, and the login page already loaded the settings: nothing more to wait for
  if (boot && boot.uid === user.uid && boot.account && boot.account.account) { S.acct = boot.account.account; okAcct = true; }
  await Promise.all([S.pubAt && Date.now() - S.pubAt < 120000 && Object.keys(S.s).length ? null : loadPublic(), okAcct ? null : loadAccount().then(function (o) { okAcct = o; })]);
  if (early && !okAcct && !S.acct) early = false;
  if (!S.acct) { var r = await api('/account'); if (r.s === 409) { await api('/register', { referralCode: new URLSearchParams(location.search).get('code') || '' }); await loadAccount(); } }
  if (!S.acct) { showAuth('log'); return; }
  loadBanks(); loadMsgs();
  try { localStorage.setItem('td_boot', JSON.stringify({ uid: user.uid, s: S.s, acct: S.acct })); } catch (_) {}
  S.ready = true; if (!early) { S.welcomed = false; applyRoute(); } if (early) draw(); else draw(true); hideLoader(); startPoll(); _rt.ok = Date.now(); rtRestart(); tdBoot(); npBoot();
}

/* ---------- notifications (push) ----------
   The member is asked once, in a small sheet of our own (nothing in the Account page): "Allow" opens the phone's own permission box, "Not now" asks again after 6 hours.
   When they allow, the phone's token is sent to the VPS, which sends the notifications (players in the arena, deposits, calls to play / deposit / withdraw, team rewards).
   If the phone's own box was refused ("Block") nothing more can be asked: the browser keeps that choice. */
var NP = { KEY: 'td_np_at', TOK: 'td_pt', EVERY: 6 * 3600000, busy: false, timer: 0 };
function npSupported() { return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window; }
function npDue() { try { var t = Number(localStorage.getItem(NP.KEY) || 0); return !t || Date.now() - t >= NP.EVERY; } catch (_) { return true; } }
function npMark() { try { localStorage.setItem(NP.KEY, String(Date.now())); } catch (_) {} }
function npScript(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function npRegister() {
  if (!npSupported() || Notification.permission !== 'granted' || !S.uid || NP.busy) return false;
  NP.busy = true;
  try {
    var c = await getj('/public/push-config'); if (!c || c.status !== 'success' || !c.enabled) return false;
    if (!window.firebase || !firebase.messaging) { await npScript('/vendor/firebase-app-compat.js'); await npScript('/vendor/firebase-messaging-compat.js'); }
    if (!firebase.apps.length) firebase.initializeApp(c.config);
    var reg = await navigator.serviceWorker.ready;
    var tok = await firebase.messaging().getToken({ vapidKey: c.vapidKey, serviceWorkerRegistration: reg });
    if (!tok) return false;
    try { localStorage.setItem(NP.TOK, tok); } catch (_) {}
    var r = await post('/push/register', { token: tok }); return !!(r && r.status === 'success');
  } catch (_) { return false; } finally { NP.busy = false; }
}
async function npOff() {
  var tok = ''; try { tok = localStorage.getItem(NP.TOK) || ''; localStorage.removeItem(NP.TOK); } catch (_) {}
  if (tok) { try { await post('/push/unregister', { token: tok }); } catch (_) {} }
}
function npHelp(blocked) {
  dialog({ title: blocked ? 'Notifications are blocked' : 'Allow notifications in your browser',
    text: (blocked ? 'This browser is blocking notifications for this app.' : 'Your browser did not show its permission box.') + ' Tap the lock or (i) icon next to the address, then Permissions, then Notifications, then Subscribe or Allow. If the app is on your Home Screen: touch and hold its icon, App info, Notifications, turn on. We switch them on here by ourselves as soon as you do.',
    ok: 'Got it', no: 'Later' });
}
function npAsk() {
  // never in the middle of something: only on a main tab, with nothing open and nobody typing (it is tried again every 5 minutes)
  if (!npSupported() || !S.uid || document.getElementById('inst') || !S.ready || !npDue() || document.hidden || S.dlg || S.stack.length || busyInput() || (window._td && _td.open)) return;
  var perm = Notification.permission; if (perm === 'granted') return;
  npMark();   // whatever the answer, the next question is 6 hours away
  if (perm === 'denied') { npHelp(true); return; }
  dialog({ title: 'Turn on notifications?', text: 'Get a ping when players are waiting, when your rewards arrive, and when your wallet is ready to play or withdraw.', ok: 'Allow', no: 'Not now',
    onOk: function () {
      var done = false, finish = function (p) {
        if (done) return; done = true;
        if (p === 'granted') npRegister().then(function (ok) { if (ok) toast('Notifications are on'); }); else npHelp(p === 'denied');
      };
      try { var pr = Notification.requestPermission(function (p) { finish(p); }); if (pr && pr.then) pr.then(finish, function () { finish('default'); }); } catch (_) { finish('default'); }
      // Chrome sometimes shows NO box (its quiet mode): the site then only gets a "Subscribe" button in its settings. Say how, instead of leaving the member waiting.
      setTimeout(function () { if (!done && Notification.permission !== 'granted') finish(Notification.permission); }, 8000);
    } });
}
// The member may switch notifications on in the browser's own settings (the "Subscribe" button): register this phone the moment that happens.
function npCatchUp() {
  if (!npSupported() || !S.uid || !S.ready || Notification.permission !== 'granted') return;
  var had = ''; try { had = localStorage.getItem(NP.TOK) || ''; } catch (_) {}
  if (!had) npRegister().then(function (ok) { if (ok) toast('Notifications are on'); });
}
function npOpen(q) { if (q === 'home' || q === 'ranks' || q === 'team' || q === 'account') tab(q); else go(q); }
function npBoot() {
  if (!npSupported()) return;
  if (Notification.permission === 'granted') setTimeout(npRegister, 2500);
  else setTimeout(npAsk, 6000);
  if (!NP.timer) {
    NP.timer = setInterval(function () { if (Notification.permission !== 'granted') npAsk(); }, 5 * 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) npCatchUp(); });
    try { navigator.permissions.query({ name: 'notifications' }).then(function (st) { st.onchange = npCatchUp; }); } catch (_) {}
  }
  try {
    var q = new URLSearchParams(location.search).get('go'); if (q && PAGES[q]) { history.replaceState(history.state, '', location.pathname); setTimeout(function () { npOpen(q); }, 400); }
  } catch (_) {}
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) {
  var m = e.data || {};
  if (m.type === 'td-push') toast((m.title ? m.title + ': ' : '') + (m.body || ''), { ms: 4200 });
  else if (m.type === 'td-go') { try { var q = new URL(m.url || '/', location.href).searchParams.get('go'); if (q && PAGES[q] && S.ready) npOpen(q); } catch (_) {} }
});
window.addEventListener('snow-auth', function (e) { onAuth(e.detail); });
if (window._tapduelAuthFired) onAuth(window.fbAuth && window.fbAuth.currentUser);
document.addEventListener('visibilitychange', function () { if (!document.hidden && S.uid) { loadAccount().then(function () { if (!busyInput() && cur().name === 'home') patchBal(); }); } });
if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); }); }


/* ---------- INSTALL THE APP: a bar at the bottom ("Add the Tap Duel app to your Home Screen for quick access"), with X and ADD ---------- */
var _instEv = null;
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); _instEv = e; setTimeout(instAsk, 800); });
window.addEventListener('appinstalled', function () { try { localStorage.setItem('td_inst', String(Date.now() + 365 * 86400000)); } catch (_) {} instHide(); _instEv = null; });
function instStandalone() { try { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; } catch (_) { return false; } }
function instDue() { try { var t = Number(localStorage.getItem('td_inst') || 0), n = Date.now(); return !t || (t <= n && n - t > 12 * 3600000); } catch (_) { return true; } }
function instMark() { try { localStorage.setItem('td_inst', String(Date.now())); } catch (_) {} }
function instHide() { var b = document.getElementById('inst'); if (!b) return; b.classList.remove('on'); setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 350); }
function instAsk() {
  if (document.getElementById('inst') || instStandalone() || document.hidden || S.dlg || busyInput() || (window._td && _td.open)) return;
  if (navigator.webdriver && !window.__instForce) return;   // test browsers
  if (!instDue()) return;
  var b = document.createElement('div'); b.id = 'inst';
  b.innerHTML = '<button class="x" data-a="instNo" aria-label="Close">' + ic('x') + '</button><img alt="" src="' + API_BASE + '/public/app-icon-192.png" onerror="this.style.display=\'none\'"><div class="tx">Add the ' + esc(brandNow()) + ' app to your Home Screen for quick access.</div><button class="add" data-a="instAdd">ADD</button>';
  document.body.appendChild(b); void b.offsetWidth; b.classList.add('on');
}
function instHelp() {
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  dialog({ title: 'Add to Home Screen', text: ios ? 'Tap the Share button at the bottom of Safari, then choose "Add to Home Screen".' : 'Open the browser menu (the three dots at the top), then choose "Install app" or "Add to Home screen".', ok: 'Got it', no: 'Close' });
}
setTimeout(function tick() { instAsk(); if (!document.getElementById('inst') && !instStandalone() && instDue()) setTimeout(tick, 30000); }, 4000);


/* ---------- SOUNDS: the coins on a win (the winnings count up while they pour), the 'order placed' blip on Find opponent ---------- */
var SND_V = 5;   // bump when a sound file is replaced (the phone keeps the files for good)
var SND = { ctx: null, buf: {}, loading: {} };
function sndOn() { try { return localStorage.getItem('td_snd') !== '0'; } catch (_) { return true; } }
function sndCtx() {
  if (SND.ctx) return SND.ctx;
  try { var C = window.AudioContext || window.webkitAudioContext; if (C) SND.ctx = new C(); } catch (_) {}
  return SND.ctx;
}
function sndLoad(name) {
  var c = sndCtx(); if (!c || SND.buf[name] || SND.loading[name]) return;
  SND.loading[name] = true;
  fetch('/sound/' + name + '.mp3?v=' + SND_V).then(function (r) { return r.ok ? r.arrayBuffer() : Promise.reject(); }).then(function (ab) {
    return new Promise(function (ok, no) { var p = c.decodeAudioData(ab, ok, no); if (p && p.then) p.then(ok, no); });
  }).then(function (b) { SND.buf[name] = b; }, function () {}).then(function () { SND.loading[name] = false; });
}
/* a phone only lets a page make noise after a touch: the first one wakes the speaker and fetches the two short sounds */
function sndUnlock() {
  var c = sndCtx(); if (!c) return;
  try { if (c.state === 'suspended') c.resume(); } catch (_) {}
  sndLoad('trade'); sndLoad('win'); sndLoad('sel'); sndLoad('dur');
}
['touchstart', 'pointerdown', 'click', 'keydown'].forEach(function (ev) { document.addEventListener(ev, sndUnlock, { passive: true }); });
function sndPlay(name, vol) {
  if (!sndOn()) return; var c = sndCtx(); if (!c) return;
  try { if (c.state === 'suspended') c.resume(); } catch (_) {}
  var b = SND.buf[name]; if (!b) { sndLoad(name); return; }
  try {
    var src = c.createBufferSource(), g = c.createGain(); src.buffer = b; g.gain.value = vol == null ? 0.9 : vol;
    src.connect(g); g.connect(c.destination); src.start(0);
  } catch (_) {}
}
setTimeout(function () { sndLoad('trade'); sndLoad('win'); sndLoad('sel'); sndLoad('dur'); }, 2500);   // fetched and decoded in advance, so the very first Find opponent already has its sound


/* ---------- THE DUEL MUSIC: starts the moment the two players are matched (the 4-second countdown is the song's build-up, the drop lands on GO) and ends with the round ---------- */
/* Both phones work out the same place in the song from the SERVER's clock, so they hear the same beat at the same time even if one of them was a moment late hearing about the match. */
var MUS = { src: null, gain: null, key: '', timer: 0 };
function musName(secs) { return Number(secs) > 45 ? 'm60' : 'm30'; }
function musWarm(secs) { try { if (sndOn()) sndLoad(musName(secs)); } catch (_) {} }
function musStop(quick) {
  clearTimeout(MUS.timer); MUS.timer = 0; MUS.key = '';
  var s = MUS.src, g = MUS.gain, c = SND.ctx; MUS.src = null; MUS.gain = null;
  if (!s || !c) return;
  try { var t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + (quick ? 0.25 : 0.5)); s.stop(t + (quick ? 0.3 : 0.55)); } catch (_) {}
}
/* goAt / endAt are on the same clock as clockNow(); the song's own drop sits exactly 4000 ms after its first sample */
function musStart(secs, goAt, endAt, clockNow) {
  if (!sndOn()) return; var c = sndCtx(); if (!c) return;
  var name = musName(secs), key = name + ':' + goAt;
  if (MUS.key === key) return; musStop(true); MUS.key = key;
  var tries = 0;
  (function go() {
    if (MUS.key !== key) return;
    var b = SND.buf[name];
    if (!b) { if (tries++ < 40) { sndLoad(name); MUS.timer = setTimeout(go, 250); } return; }   // still downloading: it joins in at the right place when it arrives
    var now = clockNow(), at = (now - (goAt - 4000)) / 1000, left = (endAt - now) / 1000;
    if (at >= b.duration - 0.3 || left < 0.3) return;
    try { if (c.state === 'suspended') c.resume(); } catch (_) {}
    try {
      var s = c.createBufferSource(), g = c.createGain(), t0 = c.currentTime;
      s.buffer = b; g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.8, t0 + (at < 0.1 ? 0.03 : 0.25));
      var fo = Math.max(0.05, left - 0.45); g.gain.setValueAtTime(0.8, t0 + fo); g.gain.linearRampToValueAtTime(0, t0 + left);   // whatever the round length, it fades out as the round ends
      s.connect(g); g.connect(c.destination); s.start(0, Math.max(0, at)); s.stop(t0 + left + 0.05);
      MUS.src = s; MUS.gain = g;
    } catch (_) {}
  })();
}

document.addEventListener('visibilitychange', function () {
  try {
    if (document.hidden) { musStop(true); return; }
    var p = window._td && _td.phase;
    if ((p === 'countdown' || p === 'live') && _td.goAt && _td.endAt) musStart((_td.view && _td.view.seconds) || _td.secs, _td.goAt, _td.endAt, tdClock);   // back from another app mid-round: the song rejoins at the right place
  } catch (_) {}
});

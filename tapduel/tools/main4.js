
/* ---------- actions ---------- */
function logout() { dialog({ title: 'Log out', text: 'Are you sure you want to log out?', ok: 'Log out', onOk: function () { window.fbSignOut(); } }); }
function signedOut() { if (window.fbAuth && window.fbAuth.currentUser) window.fbSignOut(); }
var A = {
  back: back, tab: function (el) { tab(el.dataset.v); },
  go: function (el) { go(el.dataset.v); },
  copy: function (el) { if (el.dataset.v) copyText(el.dataset.v, el.dataset.m); },
  share: function (el) { var u = el.dataset.v; if (navigator.share) { navigator.share({ title: brandNow(), text: 'Join me on ' + brandNow() + ' - tap faster, take the pot.', url: u }).catch(function () {}); } else copyText(u, 'Invitation link copied'); },
  svc: function () { var l = serviceLink(); if (!l) { toast('This link has not been set yet'); return; } window.open(l, '_blank', 'noopener'); },
  chn: function () { var l = channelLink(); if (!l) { toast('This link has not been set yet'); return; } window.open(l, '_blank', 'noopener'); },
  tdRules: function () { tdRules(true); },
  doLogin: doLogin, doReg: doReg, toLogin: function () { showAuth('log'); }, toReg: function () { showAuth('reg'); },
  dlgNo: function () { closeDialog(); }, dlgOk: function () { var o = S.dlg; closeDialog(); if (o && o.onOk) o.onOk(); },
  tlv: function (el) { S.tl = +el.dataset.v; draw(); if (!S.members[S.tl]) loadMembers(S.tl).then(function () { if (cur().name === 'teamRec') draw(); }); },
  chip: function (el) { var i = $('#dp_amt'); if (i) i.value = el.dataset.v; },
  net: function (el) { S.sel.net = el.dataset.v; document.querySelectorAll('.nets button').forEach(function (b) { b.classList.toggle('on', b === el); }); },
  wnet: function (el) { S.sel.wnet = el.dataset.v; document.querySelectorAll('.addacct .nets button').forEach(function (b) { b.classList.toggle('on', b === el); }); },
  addOpen: function () { S.sel.addOpen = true; draw(); },
  saveAcct: saveAcct, useBank: function (el) { S.sel.bank = el.dataset.v; draw(); },
  delBank: function (el) { var id = el.dataset.v; dialog({ title: 'Remove number', text: 'Remove this mobile money number?', ok: 'Remove', onOk: async function () { var r = await api('/bank/delete', { id: id }); if (!r.ok) { toast(msgOf(r, 'Could not remove it.')); return; } await loadBanks(); if (S.sel.bank === id) S.sel.bank = ''; draw(); } }); },
  dpGo: dpGo, wdGo: wdGo, chpwGo: chpwGo, logout: logout,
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
  if ((_rt.ag || _rt.au) && !_rt.flushT) _rt.flushT = setTimeout(function () { _rt.flushT = null; rtRefresh(); }, 40);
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
  } catch (_) {} finally { _rt.busy = false; if (_rt.again) { _rt.again = false; if (!_rt.flushT) _rt.flushT = setTimeout(function () { _rt.flushT = null; rtRefresh(); }, 40); } }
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
  if (k === 'team' || k === 'account') S.tab = k;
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
  }, 20000);
}
async function onAuth(user) {
  if (!user) { try { tdReset(); } catch (_) {} S.uid = ''; S.acct = null; S.welcomed = false; S.stack = []; S.tx = S.wl = S.team = S.dr = null; S.members = {}; S.banks = []; S.sel = {}; S.pay = null; S.ready = false;
    try { localStorage.removeItem('td_boot'); } catch (_) {}
    var reg = /\/reg(\?|$)/.test(location.pathname + location.search) || new URLSearchParams(location.search).get('code'); app.innerHTML = ''; showAuth(reg ? 'reg' : 'log');
    rtRestart(); await loadPublic(); refreshAuth(); return; }
  if (_regBusy) return; if (S.uid === user.uid && S.ready && S.acct) return; S.uid = user.uid;
  var early = false;
  try { var b = JSON.parse(localStorage.getItem('td_boot') || 'null'); if (b && b.uid === user.uid && b.acct) { S.s = b.s || {}; S.acct = b.acct; S.ready = true; S.welcomed = false; early = true; applyRoute(); draw(true); hideLoader(); } } catch (_) {}
  var okAcct = false, boot = window._psBoot; window._psBoot = null;
  // sign-in / sign-up already brought the account, and the login page already loaded the settings: nothing more to wait for
  if (boot && boot.uid === user.uid && boot.account && boot.account.account) { S.acct = boot.account.account; okAcct = true; }
  await Promise.all([S.pubAt && Date.now() - S.pubAt < 120000 && Object.keys(S.s).length ? null : loadPublic(), okAcct ? null : loadAccount().then(function (o) { okAcct = o; })]);
  if (early && !okAcct && !S.acct) early = false;
  if (!S.acct) { var r = await api('/account'); if (r.s === 409) { await api('/register', { referralCode: new URLSearchParams(location.search).get('code') || '' }); await loadAccount(); } }
  if (!S.acct) { showAuth('log'); return; }
  loadBanks(); loadMsgs();
  try { localStorage.setItem('td_boot', JSON.stringify({ uid: user.uid, s: S.s, acct: S.acct })); } catch (_) {}
  S.ready = true; if (!early) { S.welcomed = false; applyRoute(); } if (early) draw(); else draw(true); hideLoader(); startPoll(); _rt.ok = Date.now(); rtRestart(); tdBoot();
}
window.addEventListener('snow-auth', function (e) { onAuth(e.detail); });
if (window._tapduelAuthFired) onAuth(window.fbAuth && window.fbAuth.currentUser);
document.addEventListener('visibilitychange', function () { if (!document.hidden && S.uid) { loadAccount().then(function () { if (!busyInput() && cur().name === 'home') patchBal(); }); } });
if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); }); }

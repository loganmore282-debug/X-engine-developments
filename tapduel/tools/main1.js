'use strict';
/* TAP DUEL member app. One file, no framework: each screen is a function that returns HTML, a single click handler runs the data-a actions.
   Sizes are written in the stylesheet as "u" (one pixel of the 720 px wide design), so the whole app scales as one piece on every phone.
   The duel screens (lobby, finding, countdown, battle, result) are the real-time ones from PersonalCare, kept as they are (see the TAP DUEL block at the end). */
var IC = {
  home: '<path d="M3.5 11 12 3.8 20.5 11"/><path d="M5.8 9.6V20h4.4v-5.4h3.6V20h4.4V9.6"/>',
  team: '<circle cx="9" cy="8.4" r="3.3"/><path d="M2.8 20c.4-3.5 3-5.5 6.2-5.5s5.8 2 6.2 5.5"/><path d="M16.3 5.3a3.2 3.2 0 0 1 0 6.2"/><path d="M17.6 14.7c2.4.6 3.8 2.4 4.1 5.3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.2 20.5c.5-4 3.7-6.3 7.8-6.3s7.3 2.3 7.8 6.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  ranks: '<path d="M12 2.2 12.94 4.61 15.52 4.76 13.52 6.39 14.17 8.89 12 7.5 9.83 8.89 10.48 6.39 8.48 4.76 11.06 4.61Z"/><path d="M3 21V16H8V12H16V17H21V21Z"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.2-2h5.6L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.8" r="3.3"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  wallet: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a1 1 0 0 1 1 1v2"/><path d="M3 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-3"/><path d="M21 9.5h-5a2.5 2.5 0 0 0 0 5h5z"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4.4" height="6.4" rx="1.6"/><rect x="16.6" y="13" width="4.4" height="6.4" rx="1.6"/><path d="M19 19.4c0 1.4-1.6 2-4 2"/>',
  mega: '<path d="M3.5 10.5v3a1 1 0 0 0 1 1H7l7 4.2V5.3L7 9.5H4.5a1 1 0 0 0-1 1z"/><path d="M17.5 9.2a4 4 0 0 1 0 5.6"/><path d="M7.6 14.6l1 4.4h2.6l-.8-3.6"/>',
  chev: '<path d="M9 5l7 7-7 7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.4"/><path d="M15.5 8.5V6.4a2 2 0 0 0-2-2H6.4a2 2 0 0 0-2 2v7.1a2 2 0 0 0 2 2h2.1"/>',
  share: '<circle cx="6.5" cy="12" r="2.4"/><circle cx="17.5" cy="6" r="2.4"/><circle cx="17.5" cy="18" r="2.4"/><path d="M8.6 10.8l6.8-3.6M8.6 13.2l6.8 3.6"/>',
  bolt: '<path d="M13.4 2 5 13.2h5.4L9.3 22 19 9.6h-5.6L13.4 2Z"/>',
  list: '<path d="M8 6.5h12M8 12h12M8 17.5h12"/><circle cx="4.2" cy="6.5" r="1"/><circle cx="4.2" cy="12" r="1"/><circle cx="4.2" cy="17.5" r="1"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.6"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  logout: '<path d="M10 4.5H6.2a1.7 1.7 0 0 0-1.7 1.7v11.6a1.7 1.7 0 0 0 1.7 1.7H10"/><path d="M15 8l4 4-4 4M19 12H9.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6"/>',
  book: '<path d="M5 4.5h10.5a2.5 2.5 0 0 1 2.5 2.5v13H7.5A2.5 2.5 0 0 1 5 17.5z"/><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 1.9"/>',
  trophy: '<path d="M8 4.5h8v5a4 4 0 0 1-8 0z"/><path d="M8 6.5H4.8c0 3 1.4 4.6 3.4 4.8M16 6.5h3.2c0 3-1.4 4.6-3.4 4.8"/><path d="M12 13.5V17M8.5 20h7M10 17h4"/>',
  swords: '<path d="M5 5l9 9M19 5l-9 9"/><path d="M4 16.5l3.5 3.5M20 16.5L16.5 20"/><path d="M9.2 12.2l-2.4 2.4M14.8 12.2l2.4 2.4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  depo: '<rect x="3" y="3.5" width="18" height="4.2" rx="2.1"/><path d="M5.2 7.7 3.9 18.4a2 2 0 0 0 2 2.1h12.2a2 2 0 0 0 2-2.1L18.8 7.7"/><path d="M12 10.3v6.4M9.2 14l2.8 2.8 2.8-2.8"/>',
  wdraw: '<rect x="3" y="3.5" width="18" height="4.2" rx="2.1"/><path d="M5.2 7.7 3.9 18.4a2 2 0 0 0 2 2.1h12.2a2 2 0 0 0 2-2.1L18.8 7.7"/><path d="M12 16.7v-6.4M9.2 13l2.8-2.8 2.8 2.8"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3.1"/>',
  eyeoff: '<path d="M10.7 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 4M6.6 6.7C3.9 8.5 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 4.3-1"/><path d="M9.9 9.9a3.1 3.1 0 0 0 4.2 4.2"/><path d="M3.5 3.5l17 17"/>'
};
function ic(name, cls) { var d = IC[name]; if (!d) return ''; return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
var API_BASE = '/k7x2';
var CUR = 'UGX';
var S = { msgs: null, s: {}, acct: null, tx: null, wl: null, dr: null, team: null, members: {}, hist: null, tab: 'home', stack: [], sel: {}, ready: false, uid: '', welcomed: false, dlg: null };
var app = document.getElementById('app');
function $(s, r) { return (r || document).querySelector(s); }
function tdEl(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function fmt(n) { n = Number(n) || 0; return n.toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function numGroup(n) { return fmt(n); }
function money(n) { return CUR + ' ' + fmt(n); }
function U(n) { return 'calc(var(--u)*' + n + ')'; }
function fitSize(txt, base, room) { var t = String(txt), w = 0, i; for (i = 0; i < t.length; i++) { var c = t.charAt(i); w += /[0-9]/.test(c) ? 0.565 : (c === ',' || c === '.' || c === ' ') ? 0.27 : 0.62; } var sz = Math.min(base, Math.floor(room / w * 10) / 10); return sz >= base ? '' : 'font-size:calc(var(--u)*' + sz + ');'; }
function fitStyle(txt, base, room) { var s = fitSize(txt, base, room); return s ? ' style="' + s + '"' : ''; }
/* text typed in the admin panel may carry sizes: [s=40]words[/s] (size in design units, 12 to 90) and [b]bold[/b]; everything is escaped first, so nothing else can get in */
function rich(t) {
  var h = esc(t), n = 0, re = /\[s=(\d{2})\]([\s\S]*?)\[\/s\]/g;
  while (n++ < 6 && re.test(h)) { re.lastIndex = 0; h = h.replace(re, function (_, s, x) { s = Math.max(12, Math.min(90, +s)); return '<span style="font-size:calc(var(--u)*' + s + ');line-height:1.35">' + x + '</span>'; }); }
  n = 0; while (n++ < 6 && /\[b\]/.test(h)) h = h.replace(/\[b\]([\s\S]*?)\[\/b\]/g, '<b>$1</b>');
  return h;
}
function setting(k, d) { var v = S.s[k]; return v == null || v === '' ? d : v; }
function link(u) { u = String(u || '').trim(); if (!u) return ''; if (/^@/.test(u)) return 'https://t.me/' + u.slice(1); if (/^https?:\/\//i.test(u)) return u; if (/^(t\.me|wa\.me|chat\.whatsapp\.com|whatsapp\.com)\//i.test(u)) return 'https://' + u; return ''; }
function openLink(u) { u = link(u); if (!u) { toast('This link has not been set yet'); return; } window.open(u, '_blank', 'noopener'); }
/* the two links on Home: Service (a person to talk to) and Channel (news); each takes the first link the admin has filled in */
function serviceLink() { return link(setting('whatsappContact', '')) || link(setting('supportTelegram', '')) || link(setting('supportWhatsapp', '')); }
function channelLink() { return link(setting('whatsappGroup', '')) || link(setting('telegramChannel', '')) || link(setting('telegramGroup', '')); }

/* ---------- toast, dialog ---------- */
var _tt = null;
function fadeIn() { var a = arguments; requestAnimationFrame(function () { requestAnimationFrame(function () { for (var i = 0; i < a.length; i++) if (a[i]) a[i].classList.add('show'); }); }); }
function fadeOut(a, b, instantly) {
  [a, b].forEach(function (x) {
    if (!x) return; x.removeAttribute('id');
    if (instantly === true) { x.remove(); return; }
    x.classList.remove('show'); x.classList.add('out'); setTimeout(function () { x.remove(); }, 420);
  });
}
function toast(msg, o) {
  o = o || {}; var old = $('.toast'); if (old) old.remove(); clearTimeout(_tt);
  var t = document.createElement('div'); t.className = 'toast'; t.textContent = String(msg); document.body.appendChild(t); fadeIn(t);
  _tt = setTimeout(function () { fadeOut(t); }, o.ms || 2200);
}
function authToast(msg, form) {
  var old = $('.toast.aut'); if (old) old.remove(); clearTimeout(_tt);
  var t = document.createElement('div'); t.className = 'toast aut'; t.textContent = msg; form.appendChild(t); fadeIn(t);
  _tt = setTimeout(function () { fadeOut(t); }, 2400);
}
function dialog(o) {
  closeDialog(true); var bg = document.createElement('div'); bg.className = 'bg fade'; bg.id = 'dlgBg';
  var d = document.createElement('div'); d.className = 'dlg fade'; d.id = 'dlg';
  d.innerHTML = '<h4>' + esc(o.title) + '</h4><p>' + esc(o.text) + '</p><div class="row"><button data-a="dlgNo">' + esc(o.no || 'Cancel') + '</button><button class="gold" data-a="dlgOk">' + esc(o.ok || 'OK') + '</button></div>';
  document.body.appendChild(bg); document.body.appendChild(d); S.dlg = o; fadeIn(bg, d);
}
function closeDialog(instantly) { fadeOut($('#dlg'), $('#dlgBg'), instantly); S.dlg = null; }

/* ---------- server calls ---------- */
async function api(path, body, opt) {
  opt = opt || {}; var u = window.fbAuth && window.fbAuth.currentUser, tok = null;
  if (u) { try { tok = await u.getIdToken(); } catch (_) {} }
  var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, opt.timeout || 20000);
  try {
    var r = await fetch(API_BASE + path, { method: body !== undefined ? 'POST' : 'GET', cache: 'no-store', signal: ctl.signal,
      headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}), body: body !== undefined ? JSON.stringify(body) : undefined });
    var j = {}; try { j = await r.json(); } catch (_) {}
    if (r.status === 401 && tok && !opt.keep) { signedOut(); }
    if (r.status === 403 && j && j.code === 'BANNED') { toast(j.message || 'Account suspended'); setTimeout(function () { if (window.fbSignOut) window.fbSignOut(); }, 1200); }
    return { ok: r.ok && j && j.status === 'success', s: r.status, j: j || {} };
  } catch (e) { return { ok: false, s: 0, j: { message: 'Network error. Please try again.' } }; } finally { clearTimeout(timer); }
}
function msgOf(r, d) { return (r && r.j && r.j.message) || d || 'Something went wrong. Please try again.'; }
/* the duel code reads answers as plain objects ({status:'success', ...}) */
async function post(path, body) { var r = await api(path, body === undefined ? {} : body); var j = r.j || {}; if (!j.status) j.status = r.ok ? 'success' : 'error'; if (!r.ok && j.status === 'success') j.status = 'error'; return j; }
async function getj(path) { var r = await api(path); var j = r.j || {}; if (!j.status) j.status = r.ok ? 'success' : 'error'; return j; }

/* ---------- data ---------- */
async function loadPublic() {
  var a = await api('/public/settings');
  if (a.ok) { S.s = a.j.settings || {}; S.pubAt = Date.now(); try { if (S.s.brandName) localStorage.setItem('td_brand', String(S.s.brandName)); } catch (_) {} }
  setTitle(S.uid ? cur().name : 'home');
}
async function loadAccount() { var r = await api('/account'); if (r.ok) { S.acct = r.j.account; S.acctAt = Date.now(); } return r.ok; }
async function loadTx() { var r = await api('/transactions'); if (r.ok) S.tx = r.j.transactions || []; }
async function loadWl() { var r = await api('/withdraw/list'); if (r.ok) S.wl = r.j.withdrawals || []; }
async function loadDr() { var r = await api('/deposit/records'); if (r.ok) S.dr = r.j.records || []; }
async function loadMsgs() { var r = await api('/messages'); if (r.ok) S.msgs = r.j.messages || []; }
async function loadTeam() { var r = await api('/team/stats'); if (r.ok) S.team = r.j; }
async function loadMembers(l) { var r = await api('/team/members?level=' + l); if (r.ok) S.members[l] = r.j.members || []; }
async function loadBanks() { var r = await api('/bank/list'); if (r.ok) S.banks = r.j.accounts || []; else if (!S.banks) S.banks = []; }
function bal() { return Number(S.acct && S.acct.walletBalance) || 0; }
function income() { return Number(S.acct && S.acct.totalEarned) || 0; }

/* ---------- router ---------- */
var PAGES = {};
function cur() { return S.stack.length ? S.stack[S.stack.length - 1] : { name: S.tab }; }
/* every page has its own address (shown in the browser bar): /team, /deposit ... The same list is in app-routes.js for the web server. */
var ROUTES = { messages: 'messages', ranks: 'ranks', team: 'team', account: 'account', deposit: 'deposit', withdraw: 'withdraw', depositRec: 'deposit-records', withdrawRec: 'withdrawal-records', balance: 'balance-records', duels: 'duel-history', teamRec: 'team-records', chpw: 'change-password', fees: 'fee-rates', boosts: 'boosts', cs: 'customer-service', about: 'about', rules: 'rules' };
function urlFor(name) { return name === 'home' || !ROUTES[name] ? '/' : '/' + ROUTES[name]; }
function brandNow() { var s = S.s && S.s.brandName; if (s) return String(s); try { return localStorage.getItem('td_brand') || 'Tap Duel'; } catch (_) { return 'Tap Duel'; } }
function setTitle(name) { try { document.title = name === 'home' || !ROUTES[name] ? brandNow() : brandNow() + ' - ' + ROUTES[name].replace(/-/g, ' '); } catch (_) {} }
try { var _b0 = localStorage.getItem('td_brand'); if (_b0) document.title = _b0; } catch (_) {}
function go(name, arg) { S.stack.push({ name: name, arg: arg }); try { history.pushState({ n: S.stack.length }, '', urlFor(name)); } catch (_) {} setTitle(name); draw(true); }
function back() { if (S.stack.length) { try { history.back(); } catch (_) { S.stack.pop(); draw(true); } } }
function tab(t) { S.stack = []; S.tab = t; try { history.replaceState({ n: 0 }, '', urlFor(t)); } catch (_) {} setTitle(t); draw(true); }
function backTo(name) {
  var i = -1; for (var k = S.stack.length - 1; k >= 0; k--) if (S.stack[k].name === name) { i = k; break; }
  if (i < 0) { back(); return; }
  var steps = S.stack.length - 1 - i; if (steps <= 0) return;
  S._popTo = i + 1; try { history.go(-steps); } catch (_) { S.stack.length = i + 1; S._popTo = null; draw(true); }
}
window.addEventListener('popstate', function () {
  if (typeof tdPop === 'function' && tdPop()) return;
  if (typeof dpPop === 'function' && dpPop()) return;
  closeDialog();
  if (S._popTo != null) { S.stack.length = S._popTo; S._popTo = null; } else if (S.stack.length) S.stack.pop();
  setTitle(cur().name); draw(true);
});
function draw(top) {
  if (!S.ready) return;
  var keep = {}; if (!top) app.querySelectorAll('input[id],textarea[id]').forEach(function (i) { keep[i.id] = i.value; });
  var c = cur(), p = PAGES[c.name]; if (c.name !== 'withdraw' && S.sel.addOpen) S.sel.addOpen = false;   // leaving the Withdraw page folds its add-a-number form away
  if (!p) { S.tab = 'home'; S.stack = []; p = PAGES.home; c = { name: 'home' }; }
  var sy = window.scrollY; app.innerHTML = p.html(c.arg); document.body.dataset.page = c.name;
  // the bottom bar lives outside the page, so it stays still while the page changes (it used to be rebuilt and faded with every page)
  var nv = app.querySelector('.nav'), nh = document.getElementById('tdnav');
  if (!nh) { nh = document.createElement('div'); nh.id = 'tdnav'; document.body.appendChild(nh); }
  if (nv) {
    var have = nh.querySelectorAll('.nav button'), want = nv.querySelectorAll('button');
    if (have.length && have.length === want.length) { for (var bi = 0; bi < want.length; bi++) have[bi].className = want[bi].className; }   // same bar, only the highlighted tab changes
    else nh.innerHTML = nv.outerHTML;
    nv.parentNode.removeChild(nv); nh.hidden = false;
  }
  else { nh.hidden = true; nh.innerHTML = ''; }
  Object.keys(keep).forEach(function (k) { var e = document.getElementById(k); if (e) e.value = keep[k]; });
  if (p.after) p.after(c.arg, !!top);
  window.scrollTo(0, top ? 0 : sy);
  // the whole page arrives once, as one piece: only when it is a different page than the one already on screen
  // (the first quick paint and the draw that follows it, or a refresh of the numbers, are the same page and do not replay it)
  var key; try { key = c.name + '|' + JSON.stringify(c.arg == null ? '' : c.arg); } catch (_) { key = c.name + '|' + Date.now(); }
  if (key !== _pageKey) { _pageKey = key; app.classList.remove('enter'); void app.offsetWidth; app.classList.add('enter'); clearTimeout(_enterT); _enterT = setTimeout(function () { app.classList.remove('enter'); }, 700); }
}
var _enterT = 0, _pageKey = '';
function busyInput() { var a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'); }

/* ---------- shared pieces ---------- */
function hdr(title, right) { return '<div class="hd"><button class="bk" data-a="back" aria-label="Back">' + ic('back') + '</button><div class="tt">' + esc(title) + '</div>' + (right || '') + '</div>'; }
function empty(msg) { return '<div class="nomore">' + esc(msg || 'No more data') + '</div>'; }
function nav() {
  var items = [['home', 'Home', 'home'], ['ranks', 'Ranks', 'ranks'], ['team', 'Team', 'team'], ['account', 'Account', 'user']];
  return '<div class="nav">' + items.map(function (i) { return '<button class="' + (S.tab === i[0] ? 'on' : '') + '" data-a="tab" data-v="' + i[0] + '"><span class="i">' + ic(i[2]) + '</span><span>' + i[1] + '</span></button>'; }).join('') + '</div>';
}
function copyText(t, msg) {
  function done() { toast(msg || 'Copied'); }
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(done, fallback); return; } } catch (_) {}
  fallback();
  function fallback() { var a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (_) { toast('Could not copy'); } a.remove(); }
}
function dateOf(t) { return (t.date || '') + ' ' + (t.time || ''); }
function mask(p) { return '******' + String(p || '').replace(/\D/g, '').slice(-4); }
/* Invitation links on endless random addresses (mt3c.yourdomain.com, once.yourdomain.com ...): a new 4-character first word on every open of the page and every Copy / Share.
   Every such address serves the same app (wildcard DNS + certificate: deploy/set-wildcard.sh). Without the domain set, or when the app is open on another address
   (the IP preview), the link keeps the address the app is open on, which always works. */
var SHARE_RESERVED = ['mail', 'smtp', 'imap', 'pop3', 'ftp1', 'cpan', 'whm1', 'host', 'test', 'demo'];
function shareRand(n) { try { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] % n; } catch (_) { return Math.floor(Math.random() * n); } }
function shareLabel() {
  var L = 'abcdefghijklmnopqrstuvwxyz', all = L + '0123456789', out = L.charAt(shareRand(L.length));
  for (var i = 1; i < 4; i++) out += all.charAt(shareRand(all.length));
  return SHARE_RESERVED.indexOf(out) >= 0 ? shareLabel() : out;
}
function shareOrigin() {
  var d = String((S.s || {}).shareDomain || '').toLowerCase(), h = location.hostname.toLowerCase();
  if (!d || location.protocol !== 'https:' || !(h === d || h.endsWith('.' + d))) return location.origin;
  return 'https://' + (S.shLabel || (S.shLabel = shareLabel())) + '.' + d;
}
function shareUrl(code) { return shareOrigin() + '/reg?code=' + encodeURIComponent(code || ''); }
function shareNew() { S.shLabel = shareLabel(); var u = shareUrl(String((S.acct || {}).referralCode || '').toLowerCase()), e = $('.lk'); if (e) e.textContent = u; return u; }

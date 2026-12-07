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

/* ---------- AUTH ---------- */
/* the show / hide eye inside every password field */
function eyeBtn() { return '<button type="button" class="eye" data-a="eye" aria-label="Show password" aria-pressed="false"><span class="e1">' + ic('eye') + '</span><span class="e2">' + ic('eyeoff') + '</span></button>'; }
var ph9 = function (s) { return String(s || '').replace(/\D/g, ''); };
var BOLT = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M36 6 14 36h14l-4 22 26-34H36L36 6Z" fill="#ffc21f" stroke="#7a3d00" stroke-width="1.6" stroke-linejoin="round"/></svg>';
function authForm(kind) {
  var reg = kind === 'reg', p = reg ? 'r' : 'l', code = new URLSearchParams(location.search).get('code') || '';
  var f = function (id, ph, type) { return '<div class="f"><input id="' + p + '_' + id + '" type="' + (type || 'text') + '" placeholder="' + ph + '" autocomplete="' + (type === 'password' ? (reg ? 'new-password' : 'current-password') : 'off') + '"' + (id === 'ic' && code ? ' value="' + esc(code) + '"' : '') + '>' + (type === 'password' ? eyeBtn() : '') + '</div>'; };
  var phone = '<div class="f ph"><div class="pre">+256</div><input id="' + p + '_ph" type="tel" inputmode="numeric" maxlength="10" placeholder="Phone number" autocomplete="tel"></div>';
  return '<div class="au ' + (reg ? 'reg' : 'log') + '" id="au_' + p + '"><div class="hero"><i class="g1"></i><i class="g2"></i><div class="mark">' + BOLT + '</div><div class="nm">' + esc(brandNow()) + '</div><div class="sb">' + (reg ? 'Create your account and start winning' : 'Tap faster. Take the pot.') + '</div></div>' +
    '<div class="form" id="aform_' + p + '"><div class="title">' + (reg ? 'Register' : 'Log in') + '</div>' +
    phone + f('pw', 'Enter password', 'password') + (reg ? f('pw2', 'Re-enter password', 'password') + f('ic', 'Enter invitation code' + (S.s.referralRequired === false ? ' (optional)' : '')) : '') +
    '<button class="go" data-a="' + (reg ? 'doReg' : 'doLogin') + '">' + (reg ? 'Register' : 'Log in') + '</button>' +
    '<a class="lnk" data-a="' + (reg ? 'toLogin' : 'toReg') + '">' + (reg ? 'Already have an account? Log in' : 'No account yet? Register') + '</a></div></div>';
}
function showAuth(kind) {
  _pageKey = '';   // the next page after signing in arrives with its entrance again
  var nh0 = document.getElementById('tdnav'); if (nh0) { nh0.hidden = true; nh0.innerHTML = ''; }
  S.ready = true; S.auth = kind === 'reg' ? 'reg' : 'log'; S.stack = []; document.body.dataset.page = S.auth;
  if (!$('#au_l')) { app.innerHTML = authForm('log') + authForm('reg'); }
  $('#au_l').classList.toggle('hide', S.auth !== 'log'); $('#au_r').classList.toggle('hide', S.auth !== 'reg');
  window.scrollTo(0, 0); hideLoader();
  if (lockInfo()) authLockTick();
}
/* ---------- the human check: an animated shield while the phone solves the little puzzle the server sent ---------- */
window.addEventListener('td-human', function (ev) {
  var d = ev.detail || {}, el = document.getElementById('hc');
  if (!d.on) { if (el) { el.classList.remove('show'); setTimeout(function () { var x = document.getElementById('hc'); if (x && !x.classList.contains('show')) x.remove(); }, 450); } return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'hc'; el.setAttribute('role', 'status');
    el.innerHTML = '<div class="hc-card"><div class="hc-shield"><i></i><i></i><i></i><svg viewBox="0 0 24 24"><path class="sh" d="M12 2.6 19.6 5.4v5.7c0 4.7-3.2 8.8-7.6 10.3-4.4-1.5-7.6-5.6-7.6-10.3V5.4L12 2.6z"/><path class="ck" d="M8.3 12.3l2.7 2.7 4.9-5.4"/></svg><b class="scan"></b></div><h4>Checking that you are a person</h4><p>One moment. This keeps bots out.</p><div class="hc-bar"><i></i></div></div>';
    document.body.appendChild(el); void el.offsetWidth;
  }
  el.classList.add('show');
  if (d.ok) { el.classList.add('ok'); el.querySelector('h4').textContent = 'You are verified'; el.querySelector('p').textContent = 'Welcome in.'; }
  else { el.classList.remove('ok'); el.querySelector('h4').textContent = 'Checking that you are a person'; el.querySelector('p').textContent = 'One moment. This keeps bots out.'; }
});
/* ---------- too many wrong passwords: the Log in button counts down the time left (it survives a reload) ---------- */
var _lockT = 0;
function lockInfo() { try { var o = JSON.parse(localStorage.getItem('td_lock') || 'null'); return o && o.until > Date.now() ? o : null; } catch (_) { return null; } }
function authLock(sec, scope, phone) {
  try { localStorage.setItem('td_lock', JSON.stringify({ until: Date.now() + sec * 1000, scope: scope || 'phone', phone: phone || '' })); } catch (_) {}
  authLockTick();
}
function authLockTick() {
  clearInterval(_lockT);
  var b = $('#au_l .go'), inp = $('#l_ph'); if (!b) return;
  var run = function () {
    var o = lockInfo(), typed = localPhone(inp ? inp.value : '');
    var mine = o && (o.scope === 'network' || !o.phone || localPhone(o.phone) === typed || !typed);
    if (!b.dataset.t) b.dataset.t = (b.textContent === 'Processing' ? 'Log in' : b.textContent);
    if (!o) { clearInterval(_lockT); try { localStorage.removeItem('td_lock'); } catch (_) {} b.disabled = false; b.classList.remove('locked'); b.textContent = b.dataset.t; return; }
    if (!mine) { b.disabled = false; b.classList.remove('locked'); b.textContent = b.dataset.t; return; }   // a different number is not locked
    var left = Math.ceil((o.until - Date.now()) / 1000);
    b.disabled = true; b.classList.add('locked'); b.textContent = 'Try again in ' + Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2);
  };
  run(); _lockT = setInterval(run, 1000);
}
function refreshAuth() { var ic = $('#r_ic'); if (ic && !ic.value) ic.placeholder = 'Enter invitation code' + (S.s.referralRequired === false ? ' (optional)' : ''); var n = document.querySelectorAll('.au .hero .nm'); n.forEach(function (x) { x.textContent = brandNow(); }); }
function phoneCheck(raw, form, id) {
  var d = ph9(raw);
  if (!d) { authToast('Please enter your phone number', form); return null; }
  if (d.indexOf('256') === 0) d = d.slice(3);
  if (d.charAt(0) === '0') d = d.slice(1);
  if (d.length !== 9 || d.charAt(0) !== '7') { authToast('Enter 9 digits like 7XXXXXXXX, or 10 digits with the 0 in front', form); return null; }
  var inp = $('#' + id); if (inp) inp.value = d;
  return d;
}
var _authBusy = false, _regBusy = false;
function busyBtn(sel, on) {
  var b = $(sel); if (!b) return;
  if (on) { b._was = b.innerHTML; b.textContent = 'Processing'; b.classList.add('ld'); }
  else { b.classList.remove('ld'); if (b._was != null) { if (b.textContent === 'Processing') b.innerHTML = b._was; b._was = null; } }   // the old label comes back, unless something (the lock countdown) has already written a new one
}
async function doLogin() {
  if (_authBusy) return; var form = $('#aform_l'), d = phoneCheck($('#l_ph').value, form, 'l_ph'); if (!d) return;
  var pw = $('#l_pw').value; if (!pw) { authToast('Please enter your password', form); return; }
  _authBusy = true; busyBtn('#au_l .go', true);
  try { await window.fbSignIn('+256' + d + '@tapduel.app', pw); }
  catch (e) { if (e && e.code === 'auth/too-many-requests' && e.retryAfterSec > 0) authLock(e.retryAfterSec, e.scope, d); authToast(e && e.code === 'auth/too-many-requests' ? (e.message && e.retryAfterSec ? e.message : 'Too many attempts. Try again later') : e && e.code === 'auth/network-request-failed' ? 'Network error. Please try again.' : 'Incorrect phone number or password', form); }
  finally { _authBusy = false; busyBtn('#au_l .go', false); }
}
async function doReg() {
  if (_authBusy) return; var form = $('#aform_r'), d = phoneCheck($('#r_ph').value, form, 'r_ph'); if (!d) return;
  var pw = $('#r_pw').value, pw2 = $('#r_pw2').value, ic2 = $('#r_ic').value.trim();
  if (!pw) { authToast('Please enter your password', form); return; }
  if (pw.length < 6) { authToast('Password must be at least 6 characters', form); return; }
  if (pw !== pw2) { authToast('Passwords do not match', form); return; }
  if (!ic2 && S.s.referralRequired !== false) { authToast('Invitation code is required', form); return; }
  _authBusy = true; _regBusy = true; busyBtn('#au_r .go', true);
  try {
    var made;
    try { made = await window.fbCreateUser('+256' + d + '@tapduel.app', pw, { referralCode: ic2, registerNow: true }); }   // signs up AND registers in one trip
    catch (e) { authToast(e && e.code === 'auth/email-already-in-use' ? 'Phone is already registered by other user, please confirm' : e && e.code === 'auth/weak-password' ? 'Password must be at least 6 characters' : e && e.code === 'auth/too-many-requests' ? 'Too many attempts. Try again later' : e && e.code === 'ps/bad-referral' ? 'That invitation code is not valid' : e && e.code === 'ps/referral-required' ? 'Invitation code is required' : e && e.code === 'auth/network-request-failed' ? 'Network error. Please try again.' : (e && e.message) || 'Registration failed. Please try again.', form); _regBusy = false; return; }
    if (!(made && made.registered)) {   // an older server only signs up: register the old way
      var r = await api('/register', { referralCode: ic2 });
      if (!r.ok) { authToast(msgOf(r, 'Registration failed. Please try again.'), form); await window.fbSignOut(); return; }
      window._psBoot = null;
    }
    _regBusy = false;
    S.uid = ''; await onAuth(window.fbAuth.currentUser);
  } finally { _authBusy = false; _regBusy = false; busyBtn('#au_r .go', false); }
}
PAGES.login = { html: function () { return authForm('log'); } };
PAGES.register = { html: function () { return authForm('reg'); } };

/* ---------- HOME: balance, Deposit and Withdraw, Service and Channel, then the duel lobby ---------- */
PAGES.home = {
  html: function () {
    var b = money(bal()), svc = serviceLink(), chn = channelLink();
    return '<div class="home"><div class="top"><div class="lg"><span class="lgi">' + BOLT + '</span><b>' + esc(brandNow()) + '</b></div><button class="rl" data-a="tdRules">' + ic('info') + '<span>Rules</span></button></div>' +
      '<div class="bc"><div class="bl">My balance</div><div class="ba"' + fitStyle(b, 66, 560) + '>' + b + '</div>' +
      '<div class="bb"><button class="dp" data-a="go" data-v="deposit">' + ic('depo') + '<span>Deposit</span></button><button class="wd" data-a="go" data-v="withdraw">' + ic('wdraw') + '<span>Withdraw</span></button></div></div>' +
      '<div class="two"><button class="tl' + (svc ? '' : ' off') + '" data-a="svc">' + ic('headset') + '<div><b>Service</b><span>Talk to our team</span></div></button><button class="tl' + (chn ? '' : ' off') + '" data-a="chn">' + ic('mega') + '<div><b>Channel</b><span>News and winners</span></div></button></div>' +
      '<div id="tdLobbyBox" class="lobbybox"></div><div class="pad"></div></div>' + nav();
  },
  after: function (a, top) {
    var box = tdEl('tdLobbyBox'); if (!box) return;
    if (_td.cfg) tdRenderLobby(box);
    loadDuelConfig(!!top).then(function () { var b2 = tdEl('tdLobbyBox'); if (b2 && cur().name === 'home' && _td.phase === 'lobby' && !busyInput()) tdRenderLobby(b2); });
  }
};
/* the balance on Home follows the wallet at once (a duel entry fee leaves it, earnings arrive) without repainting the page */
function patchBal() {
  var e = $('.home .ba'); if (!e) return;
  var nb = bal(), old = e.dataset.v === undefined ? NaN : Number(e.dataset.v), b = money(nb);
  e.dataset.v = nb;
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!isFinite(old) || old === nb || calm) { e.textContent = b; e.setAttribute('style', fitSize(b, 66, 560)); return; }
  // the wallet counts up (or down) to its new figure, and flashes green or red for a moment
  var t0 = Date.now(), dur = 650, up = nb > old; clearInterval(e._cnt);
  e.classList.remove('up', 'dn', 'pop'); void e.offsetWidth; e.classList.add('pop', up ? 'up' : 'dn');
  e._cnt = setInterval(function () {
    var k = Math.min(1, (Date.now() - t0) / dur), v = old + (nb - old) * (1 - Math.pow(1 - k, 3));
    var txt = money(k >= 1 ? nb : Math.round(v)); e.textContent = txt; e.setAttribute('style', fitSize(txt, 66, 560));
    if (k >= 1) { clearInterval(e._cnt); setTimeout(function () { e.classList.remove('up', 'dn', 'pop'); }, 500); }
  }, 30);
}

/* ---------- TEAM ---------- */
PAGES.team = {
  html: function () {
    var a = S.acct || {}, t = S.team || {}, code = String(a.referralCode || '').toLowerCase(), url = shareUrl(code), rt = t.commRates || { l1: setting('commL1', 20), l2: setting('commL2', 5), l3: setting('commL3', 1) }, tm = t.team || { l1: 0, l2: 0, l3: 0 }, lc = t.levelCommission || { l1: 0, l2: 0, l3: 0 };
    var lv = function (n) { var k = 'l' + n; return '<div class="lv"><div class="n">LV' + n + '</div><div class="c"><div><b>' + rt[k] + '%</b><span>Reward</span></div><div><b>' + (tm[k] || 0) + '</b><span>Players</span></div><div><b' + fitStyle(money(lc[k] || 0), 34, 170) + '>' + money(lc[k] || 0) + '</b><span>Earned</span></div></div></div>'; };
    var tot = money(t.teamCommission || 0);
    return '<div class="pg tm">' + '<div class="tm-h"><b>My Team</b><span>Invite players and earn from every duel they play</span></div>' +
      '<div class="inv"><div class="l1">Your invitation code</div><div class="cdrow"><div class="cd">' + esc(code || '------') + '</div><button class="mini" data-a="copy" data-v="' + esc(code) + '" data-m="Invitation code copied">' + ic('copy') + '<span>Copy</span></button></div>' +
      '<div class="l1">Your invitation link</div><div class="lkrow"><div class="lk">' + esc(url) + '</div><button class="mini" data-a="lkCopy">' + ic('copy') + '<span>Copy</span></button></div>' +
      '<button class="shr" data-a="share">' + ic('share') + '<span>Share with friends</span></button></div>' +
      '<div class="st-p"><div data-a="go" data-v="teamRec"><span>Total players</span><b>' + (t.totalTeam || 0) + '</b></div><div data-a="go" data-v="teamRec"><span>Total rewards</span><b' + fitStyle(tot, 44, 280) + '>' + tot + '</b></div></div>' +
      '<div class="tl-h"><b>TEAM LEVELS</b><span>Rewards from the house fee</span></div>' + lv(1) + lv(2) + lv(3) +
      '<div class="tm-n">When a player you invited finishes a duel, you receive ' + rt.l1 + '% of the house fee of that duel. Players invited by your players pay you ' + rt.l2 + '%, and the next level ' + rt.l3 + '%. Rewards are added to your balance straight away and can be withdrawn.</div><div class="pad"></div></div>' + nav();
  },
  after: function (a, top) { if (!top) return; S.shLabel = shareLabel(); loadTeam().then(function () { if (cur().name === 'team' && !busyInput()) draw(); }); }
};
function trDate(ms) { var d = new Date(Number(ms) || 0); if (!ms) return ''; var p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
function maskAcct(x) { var d = String(x.phoneRef || x.phoneMasked || '').replace(/\D/g, ''); return d.length >= 4 ? '******' + d.slice(-4) : (x.phoneMasked || ''); }
PAGES.teamRec = {
  html: function (lv) {
    lv = lv || S.tl || 1; S.tl = lv; var m = S.members[lv], rows = m ? m.map(function (x) { return '<div class="rrow"><div class="a"><b>' + esc(maskAcct(x)) + '</b><span>' + esc(trDate(Date.parse(x.createdAt) || 0)) + '</span></div><div class="m">' + money(x.deposited || 0) + '</div></div>'; }).join('') : '';
    return '<div class="pg">' + hdr('Team Records') + '<div class="tabs">' + [1, 2, 3].map(function (n) { return '<button class="' + (n === lv ? 'on' : '') + '" data-a="tlv" data-v="' + n + '">Level ' + n + '</button>'; }).join('') + '</div>' +
      '<div class="sm2"><div><span>Players</span><b>' + (m ? m.length : 0) + '</b></div></div>' + (m ? rows + empty() : '<div class="nomore"><i class="spk"></i></div>') + '</div>';
  },
  after: function (a, top) { if (!top) return; var lv = S.tl || 1; if (!S.members[lv]) loadMembers(lv).then(function () { if (cur().name === 'teamRec') draw(); }); }
};

/* ---------- RANKS ---------- */
var RK_MEDAL = {
  1: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="26" r="19" fill="#ffd54a" stroke="#a86a00" stroke-width="2"/><circle cx="24" cy="26" r="14.5" fill="#ffbd1f" stroke="#e09100" stroke-width="1.5"/><path d="M13 21l5 4.5L24 14l6 11.5 5-4.5-2 13H15z" fill="#fff6c8" stroke="#a86a00" stroke-width="1.8" stroke-linejoin="round"/><path d="M15.5 37h17" stroke="#a86a00" stroke-width="2.2" stroke-linecap="round"/></svg>',
  2: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M15 3l6 12M33 3l-6 12" stroke="#7b8aa3" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="29" r="16.5" fill="#dfe6f2" stroke="#6b7a90" stroke-width="2"/><circle cx="24" cy="29" r="12" fill="#b9c4d6" stroke="#8d9bb2" stroke-width="1.4"/><text x="24" y="35.5" text-anchor="middle" font-size="19" font-weight="800" fill="#44536b" font-family="Inter,Roboto,Arial,sans-serif">2</text></svg>',
  3: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M15 3l6 12M33 3l-6 12" stroke="#9a5a2c" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="29" r="16.5" fill="#f0a468" stroke="#8a4a1c" stroke-width="2"/><circle cx="24" cy="29" r="12" fill="#d8844a" stroke="#b0632f" stroke-width="1.4"/><text x="24" y="35.5" text-anchor="middle" font-size="19" font-weight="800" fill="#5e2e0d" font-family="Inter,Roboto,Arial,sans-serif">3</text></svg>'
};
function rkBadge(n, over) {
  if (RK_MEDAL[n]) return '<span class="rkb m' + n + '">' + RK_MEDAL[n] + '</span>';
  var t = over ? fmt(n) + '+' : fmt(n); return '<span class="rkb n' + (t.length > 5 ? ' s2' : t.length > 3 ? ' s1' : '') + '">' + esc(t) + '</span>';
}
function rkAvatar(r, own) {
  var src = own ? (S.acct || {}).photo : (r.av ? API_BASE + '/public/avatar/' + r.av + '?v=' + r.pv : '');
  return '<span class="rav">' + ic('user') + (src ? '<img alt="" loading="lazy" src="' + esc(src) + '" onerror="this.remove()">' : '') + '</span>';
}
async function loadRanks(batch) {
  var k = S.rk = S.rk || { size: 100, batch: 0, d: null }; k.busy = true;
  var r = await api('/ranks?size=' + k.size + '&batch=' + encodeURIComponent(batch == null ? k.batch : batch)); k.busy = false;
  var before = k.d ? JSON.stringify(k.d) : '';
  if (r.ok) { k.d = r.j; k.batch = r.j.batch; k.size = r.j.size; k.err = ''; } else k.err = msgOf(r, 'Could not load the ranks.');
  if (cur().name === 'ranks' && (!before || JSON.stringify(k.d) !== before || k.err)) { draw(); }
}
PAGES.ranks = {
  html: function () {
    var k = S.rk = S.rk || { size: 100, batch: 0, d: null }, d = k.d, me = d && d.me;
    var meBar = !d ? '' : me ? '<div class="rk-me">' + rkBadge(me.rank, me.over) + rkAvatar({}, true) + '<div class="rt"><b>Your rank</b><span>' + fmt(me.taps) + ' taps</span></div><div class="rw"><small>Won</small><b>' + money(me.won) + '</b></div><button data-a="rkMe" aria-label="Show my place">' + ic('ranks') + '</button></div>'
      : '<div class="rk-me none"><div class="rt"><b>Not ranked yet</b><span>Play a duel to enter the ranks</span></div></div>';
    var rows = d ? d.rows.map(function (r) {
      return '<div class="rk-row' + (r.me ? ' me' : '') + (r.rank <= 3 ? ' top t' + r.rank : '') + '">' + rkBadge(r.rank, false) + rkAvatar(r, r.me) + '<div class="rt"><b>' + esc(r.phone) + (r.me ? ' <i>You</i>' : '') + '</b><span>' + fmt(r.taps) + ' taps</span></div><div class="rw"><small>Won</small><b>' + money(r.won) + '</b></div></div>';
    }).join('') : '';
    var first = d ? d.batch * d.size + 1 : 0, last = d ? Math.min(d.total, (d.batch + 1) * d.size) : 0;
    var sizes = (d ? d.sizes : [100, 200, 500, 1000]).map(function (n) { return '<button class="' + (n === k.size ? 'on' : '') + '" data-a="rkSize" data-v="' + n + '">' + fmt(n) + '</button>'; }).join('');
    var pager = d && d.total ? '<div class="rk-pg"><button data-a="rkPrev"' + (d.batch <= 0 ? ' disabled' : '') + ' aria-label="Previous">' + ic('back') + '</button><div><b>' + fmt(first) + ' - ' + fmt(last) + '</b><span>of ' + fmt(d.total) + ' players' + (d.total >= d.max ? ' (top ' + fmt(d.max) + ')' : '') + '</span></div><button data-a="rkNext"' + (d.batch >= d.pages - 1 ? ' disabled' : '') + ' aria-label="Next">' + ic('chev') + '</button></div>' : '';
    var body = !d ? (k.err ? '<div class="nomore">' + esc(k.err) + '</div>' : '<div class="nomore"><i class="spk"></i></div>') : d.total ? rows : '<div class="nomore">No one is ranked yet. Win a duel to take rank 1.</div>';
    var ctl = d && !d.total ? '' : '<div class="rk-sz"><span>Show</span>' + sizes + '</div>' + pager;
    return '<div class="pg rk"><div class="rk-h"><b>Ranks</b><span>The best players, by what they won in duels</span></div>' + (meBar ? '<div class="rk-stk">' + meBar + '</div>' : '') + ctl +
      '<div class="rk-list">' + body + '</div>' + (d && d.total > 5 ? pager : '') + '<div class="pad"></div>' + nav() + '</div>';
  },
  after: function (a, top) { rkStuck(); if (!top) return; loadRanks(S.rk && S.rk.d && S.rk.d.me ? 'me' : 0); }
};

/* ---------- ACCOUNT ---------- */
PAGES.account = {
  html: function () {
    var a = S.acct || {}, p = String(a.phone || ''), disp = p.replace(/^\+(\d{3})(\d+)$/, '+$1 $2'), row = function (act, v, icon, label) { return '<button data-a="' + act + '" data-v="' + v + '"><span class="i">' + ic(icon) + '</span><span class="t">' + label + '</span><span class="c">' + ic('chev') + '</span></button>'; };
    var w = (S.hist && S.hist.won) || 0;
    return '<div class="mn"><div class="u"><button class="av" data-a="photo" aria-label="Change profile photo">' + (a.photo ? '<img alt="" src="' + esc(a.photo) + '">' : ic('user')) + '<i class="cam">' + ic('camera') + '</i></button><div class="pi"><div class="ph">' + esc(disp) + '</div><div class="id">ID ' + esc(a.publicId || '') + '</div>' + (a.photo ? '<button class="rmp" data-a="photoDel">Remove photo</button>' : '<button class="rmp" data-a="photo">Add a photo</button>') + '</div></div>' +
      '<div class="wl"><div><span>Balance</span><b' + fitStyle(money(bal()), 34, 280) + '>' + money(bal()) + '</b></div><div><span>Total earned</span><b' + fitStyle(money(income()), 34, 280) + '>' + money(income()) + '</b></div></div>' +
      '<div class="ab"><button class="dp" data-a="go" data-v="deposit">' + ic('depo') + '<span>Deposit</span></button><button class="wd" data-a="go" data-v="withdraw">' + ic('wdraw') + '<span>Withdraw</span></button></div>' +
      '<div class="menu"><h5>Boost</h5>' + row('go', 'boosts', 'bolt', 'Boosts' + (a.boost && a.boost.until && a.boost.until - (a.boost.now + (Date.now() - (S.acctAt || Date.now()))) > 0 ? ' <i class="dot"></i>' : '')) + '</div>' +
      '<div class="menu"><h5>Records</h5>' + row('go', 'duels', 'swords', 'Duel history') + row('go', 'balance', 'list', 'Balance records') + row('go', 'depositRec', 'down', 'Deposit records') + row('go', 'withdrawRec', 'up', 'Withdrawal records') + '</div>' +
      '<div class="menu"><h5>Help</h5>' + row('go', 'messages', 'mega', 'Messages' + (S.msgs && S.msgs.some(function (x) { return !x.read; }) ? ' <i class="dot"></i>' : '')) + row('go', 'cs', 'headset', 'Customer service') + row('go', 'about', 'info', 'About us') + row('go', 'rules', 'book', 'Rules') + row('go', 'chpw', 'lock', 'Change password') + '</div>' +
      '<button class="lo" data-a="logout">' + ic('logout') + '<span>Log out</span></button><div class="pad"></div></div>' + nav();
  },
  after: function (a, top) { if (top) loadAccount().then(function () { if (cur().name === 'account' && !busyInput()) draw(); }); }
};

/* ---------- RECORDS ---------- */
var INCOME_NAME = { welcome_bonus: 'Welcome Reward', commission: 'Team Reward', tapduel_boost: 'Boost purchase', tapduel_win: 'Duel earnings', tapduel_stake: 'Duel entry fee', tapduel_refund: 'Entry fee returned', admin_credit: 'Balance Adjustment', admin_debit: 'Balance Adjustment', deposit: 'Deposit', withdraw: 'Withdrawal' };
function txName(t) { return INCOME_NAME[t.type] || String(t.description || t.type || 'Record'); }
PAGES.balance = {
  html: function () {
    var rows = S.tx ? S.tx.filter(function (t) { return t.status !== 'pending' && t.status !== 'failed'; }).map(function (t) { var n = Number(t.amount) || 0; return '<div class="rrow"><div class="a"><b>' + esc(txName(t)) + '</b><span>' + esc(dateOf(t)) + '</span></div><div class="m ' + (n < 0 ? 'neg' : 'pos') + '">' + (n < 0 ? '-' : '+') + money(Math.abs(n)) + '</div></div>'; }).join('') : null;
    return '<div class="pg">' + hdr('Balance Records') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : rows + empty()) + '</div>';
  },
  after: function (a, top) { if (!top) return; loadTx().then(function () { if (cur().name === 'balance' && !busyInput()) draw(); }); }
};
var WST = { Successful: 'ok', Failed: 'no', Processing: 'pn' };
PAGES.withdrawRec = {
  html: function () {
    var rows = S.wl ? S.wl.map(function (x) { var c = WST[x.status] || 'pn'; return '<div class="wr"><div class="a1"><span>' + esc(x.ref) + '</span><span class="' + c + '">' + esc(x.status) + '</span></div>' + kv('Amount', money(x.amount)) + kv('Received', money(x.received)) + kv('Date', esc(x.date + ' ' + x.time)) + '</div>'; }).join('') : '';
    return '<div class="pg">' + hdr('Withdrawal Records') + (S.wl ? rows + empty() : '<div class="nomore"><i class="spk"></i></div>') + '</div>';
  },
  after: function (a, top) { if (!top) return; loadWl().then(function () { if (cur().name === 'withdrawRec' && !busyInput()) draw(); }); }
};
function kv(k, v) { return '<div class="k"><span>' + k + '</span><span>' + v + '</span></div>'; }
PAGES.depositRec = {
  html: function () {
    var lab = { success: ['Successful', 'ok'], failed: ['Failed', 'no'], progress: ['In Progress', 'pn'] };
    var rows = S.dr ? S.dr.map(function (t) { var s = lab[t.state] || lab.progress; return '<div class="wr"><div class="a1"><span>' + esc(t.no) + '</span><span class="' + s[1] + '">' + s[0] + '</span></div>' + kv('Amount', money(t.amount)) + kv('Date', esc(trDate(t.at))) + '</div>'; }).join('') : null;
    return '<div class="pg">' + hdr('Deposit Records') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : rows + empty()) + '</div>';
  },
  after: function (a, top) { if (!top) return; loadDr().then(function () { if (cur().name === 'depositRec' && !busyInput()) draw(); }); }
};
PAGES.duels = {
  html: function () {
    var h = (_td.cfg && _td.cfg.history) || null;
    var rows = h ? h.map(function (x) { var cls = x.result === 'win' ? 'w' : x.result === 'lose' ? 'l' : 'd', word = x.result === 'win' ? 'WIN' : x.result === 'lose' ? 'LOSS' : 'DRAW', amt = x.result === 'draw' ? '0' : (x.net > 0 ? '+' : '-') + fmt(Math.abs(x.net)); return '<div class="td-h ' + cls + '"><span class="td-hc">' + word + '</span><div><b>You ' + x.myTaps + ' : ' + x.oppTaps + ' ' + esc(x.tag || 'Player') + '</b><small>' + x.seconds + ' sec</small></div><em>' + amt + '</em></div>'; }).join('') : null;
    return '<div class="pg">' + hdr('Duel History') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : '<div class="td-hist pad2">' + (rows || '<div class="td-empty">No duels yet.</div>') + '</div>') + '</div>';
  },
  after: function (a, top) { if (top) loadDuelConfig(true).then(function () { if (cur().name === 'duels') draw(); }); }
};

/* ---------- TEXT PAGES, SERVICE, PASSWORD ---------- */
function sizeCss(key, d) { var n = Math.max(14, Math.min(80, Number(setting(key, d)) || d)); return 'font-size:' + U(n) + ';line-height:1.55'; }
function textPage(title, key, dflt, sizeKey) { return '<div class="pg">' + hdr(title) + '<div class="rg-t" id="rg_t" style="' + sizeCss(sizeKey, 26) + '">' + rich(setting(key, '') || dflt) + '</div></div>'; }
PAGES.about = { html: function () { return textPage('About us', 'aboutText', brandNow() + ' is a live tapping contest. Pick an entry fee, meet a real opponent, and the faster tapper takes the pot.', 'aboutSize'); } };
PAGES.rules = { html: function () { return textPage('Rules', 'rulesText', '1. One person may register one account.\n\n2. A duel is between two real players with the same entry fee and round length. The most taps earns both entry fees, less the house fee.\n\n3. Withdrawals are processed in 1 to 5 minutes.\n\n4. Any cheating, auto-tapping or abuse of the platform leads to the account being closed.', 'rulesSize'); } };
PAGES.cs = {
  html: function () {
    var hrs = String(setting('supportHours', '9:00 AM-7:00 PM')), svc = serviceLink(), chn = channelLink(), em = String(setting('supportEmail', '') || '');
    var row = function (t, k, on) { return '<button data-a="' + k + '"' + (on ? '' : ' class="off"') + '><span class="t">' + t + '</span><span class="c">' + ic('chev') + '</span></button>'; };
    return '<div class="pg">' + hdr('Customer Service') + '<div class="cs-on">Online time: ' + esc(hrs) + '</div><div class="menu">' + row('Chat with customer service', 'svc', svc) + row('Official channel', 'chn', chn) + (em ? '<a class="mail" href="mailto:' + esc(em) + '">' + esc(em) + '</a>' : '') + '</div>' +
      '<div class="tips"><h6>TIPS</h6><p>1. If you have any questions, contact our online customer service.<br>2. Keep your password secure and never share it. Official staff will never ask for it.</p></div></div>';
  }
};
PAGES.chpw = {
  html: function () {
    var f = function (id, label, ph) { return '<div class="fl"><label>' + label + '</label><div class="pwbox"><input id="' + id + '" type="password" placeholder="' + ph + '" autocomplete="' + (id === 'cp_o' ? 'current-password' : 'new-password') + '">' + eyeBtn() + '</div></div>'; };
    return '<div class="pg">' + hdr('Change Password') + '<div class="card2">' + f('cp_o', 'Current password', 'Enter current password') + f('cp_n', 'New password', 'Enter new password') + f('cp_c', 'Confirm new password', 'Confirm new password') + '</div><button class="bigbtn" data-a="chpwGo">Confirm</button></div>';
  }
};
var _cpBusy = false;
async function chpwGo() {
  var o = $('#cp_o').value, n = $('#cp_n').value, c = $('#cp_c').value;
  if (!o) { toast('Please enter the current password'); return; }
  if (!n) { toast('Please enter the new password'); return; }
  if (n.length < 6) { toast('Password must be at least 6 characters'); return; }
  if (n !== c) { toast('The passwords do not match'); return; }
  if (_cpBusy) return; _cpBusy = true;
  try {
    var u = window.fbAuth.currentUser; await window.fbChangePassword(u.email, o, n);
    toast('Password changed successfully'); $('#cp_o').value = $('#cp_n').value = $('#cp_c').value = '';
  } catch (e) { toast(e && e.message && e.message !== 'not-signed-in' && e.code !== 'auth/network-request-failed' ? (e.code === 'auth/invalid-credential' ? 'The current password is incorrect' : e.message) : 'Could not change the password'); }
  finally { _cpBusy = false; }
}

PAGES.messages = {
  html: function () {
    var rows = S.msgs ? S.msgs.map(function (x) { return '<div class="msg' + (x.read ? '' : ' un') + '"><b>' + esc(x.title) + '</b><span>' + esc((x.date || '') + ' ' + (x.time || '')) + '</span><p>' + esc(x.body) + '</p></div>'; }).join('') : null;
    return '<div class="pg">' + hdr('Messages') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : rows + (S.msgs.length ? '' : '<div class="nomore">No messages yet</div>')) + '</div>';
  },
  after: function (a, top) { if (!top) return; loadMsgs().then(function () { if (cur().name === 'messages') { draw(); (S.msgs || []).filter(function (x) { return !x.read; }).forEach(function (x) { api('/messages/read', { messageId: x.id }); x.read = true; }); } }); }
};

/* ---------- DEPOSIT (MTN / Airtel through the automatic gateway; the amount, number and provider go to the server sealed) ---------- */
/* the network follows the NUMBER (the gateway refuses a number on the wrong network). 73 is on both, so it keeps the member's choice. */
var MTN_PFX = ['77', '78', '76', '79', '86', '31', '39'], AIR_PFX = ['70', '75', '74', '20'];
function netOf(local) { var p = String(local || '').slice(0, 2); return MTN_PFX.indexOf(p) >= 0 ? 'MTN Mobile Money' : AIR_PFX.indexOf(p) >= 0 ? 'Airtel Money' : ''; }
function localPhone(raw) { var d = String(raw || '').replace(/\D/g, ''); if (d.indexOf('256') === 0) d = d.slice(3); return d.replace(/^0+/, ''); }
function amountOf(id) { return Number(String(($('#' + id) || {}).value || '').replace(/[^\d]/g, '')) || 0; }
function depChips() { var t = (window._td && _td.cfg && _td.cfg.tiers) || [], v = t.map(function (x) { return Number(x.stake) || 0; }).filter(Boolean); return (v.length ? v : [2500, 5000, 15000, 50000, 200000, 500000]).slice(0, 6); }
PAGES.deposit = {
  html: function () {
    var min = Number(setting('minDeposit', 2500)), me = localPhone((S.acct || {}).phone), net = S.sel.net || netOf(me) || 'MTN Mobile Money';
    var chips = depChips().map(function (v) { return '<button class="chip" data-a="chip" data-v="' + v + '">' + fmt(v) + '</button>'; }).join('');
    return '<div class="pg">' + hdr('Deposit', '<button class="rec" data-a="go" data-v="depositRec" aria-label="Records">' + ic('list') + '</button>') +
      '<div class="bal2"><span>Current balance</span><b>' + money(bal()) + '</b></div>' +
      '<div class="card2"><label>Amount</label><div class="in"><b>' + CUR + '</b><input id="dp_amt" type="tel" inputmode="numeric" maxlength="9" placeholder="Minimum ' + fmt(min) + '" autocomplete="off"></div><div class="chips">' + chips + '</div>' +
      '<label>Pay with</label><div class="nets"><button class="' + (net === 'MTN Mobile Money' ? 'on' : '') + '" data-a="net" data-v="MTN Mobile Money">MTN Mobile Money</button><button class="' + (net === 'Airtel Money' ? 'on' : '') + '" data-a="net" data-v="Airtel Money">Airtel Money</button></div>' +
      '<label>Mobile money number</label><div class="in"><b>+256</b><input id="dp_ph" type="tel" inputmode="numeric" maxlength="10" placeholder="7XXXXXXXX" autocomplete="off" value="' + esc(S.sel.dph != null ? S.sel.dph : me) + '"></div></div>' +
      '<button class="bigbtn" id="dp_go" data-a="dpGo">Pay</button>' +
      '<div class="note">A payment request is sent to your phone. Enter your mobile money PIN to approve it and your balance is credited at once.<br>Minimum deposit ' + money(min) + '.</div></div>';
  },
  after: function () { if (!(window._td && _td.cfg)) loadDuelConfig().then(function () { if (cur().name === 'deposit' && !busyInput()) draw(); }); var i = $('#dp_ph'); if (i) i.addEventListener('input', function () { var n = netOf(localPhone(i.value)); S.sel.dph = i.value; if (n && n !== S.sel.net) { S.sel.net = n; document.querySelectorAll('.nets button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === n); }); } }); }
};
var _clk = 0;
function pgB64u(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function pgUnB64u(t) { var s = atob(String(t).replace(/-/g, '+').replace(/_/g, '/')); var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
/* the payment details travel encrypted for this server only (a key made for each payment); the answer comes back encrypted too */
async function sealedPost(path, body, again) {
  var w = window, sub = w.crypto && w.crypto.subtle;
  if (!sub || w.isSecureContext === false) return post(path, body);
  var t0 = Date.now(), kr = await api('/pay/key'), t1 = Date.now(), k = kr.j;
  if (!kr.ok || !k.jwk) return { status: 'error', message: msgOf(kr, 'Could not start the payment. Please try again.') };
  if (typeof k.now === 'number') _clk = k.now - (t0 + t1) / 2;
  var enc = new TextEncoder();
  var server = await sub.importKey('jwk', k.jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  var mine = await sub.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  var aes = await sub.importKey('raw', await sub.digest('SHA-256', await sub.deriveBits({ name: 'ECDH', public: server }, mine.privateKey, 256)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  var epk = pgB64u(new Uint8Array(await sub.exportKey('raw', mine.publicKey)));
  var iv = w.crypto.getRandomValues(new Uint8Array(12)), nonce = pgB64u(w.crypto.getRandomValues(new Uint8Array(18)));
  var ct = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc.encode(k.kid + '.' + epk) }, aes, enc.encode(JSON.stringify(Object.assign({ ts: Date.now() + _clk, nonce: nonce }, body)))));
  var r = await post(path, { sealed: { kid: k.kid, epk: epk, iv: pgB64u(iv), ct: pgB64u(ct) } });
  if (r && r.code === 'SEAL_KEY' && !again) return sealedPost(path, body, true);   // the server restarted and has a new key
  if (r && r.sealed) {
    try {
      var plain = await sub.decrypt({ name: 'AES-GCM', iv: pgUnB64u(r.sealed.iv), additionalData: enc.encode(k.kid + '.res') }, aes, pgUnB64u(r.sealed.ct));
      return JSON.parse(new TextDecoder().decode(plain));
    } catch (_) { return { status: 'error', message: 'Could not read the answer. Check Deposit Records before trying again.' }; }
  }
  return r;
}
var _dpBusy = false;
async function dpGo() {
  if (_dpBusy) return;
  var min = Number(setting('minDeposit', 2500)), amount = amountOf('dp_amt'), me = localPhone(($('#dp_ph') || {}).value), net = netOf(me) || S.sel.net || 'MTN Mobile Money';
  if (!amount) { toast('Please enter the deposit amount'); return; }
  if (amount < min) { toast('Minimum deposit is ' + money(min)); return; }
  if (me.length !== 9 || me.charAt(0) !== '7') { toast('Enter a valid mobile money number: 9 digits like 7XXXXXXXX, or 10 with the 0 in front'); return; }
  _dpBusy = true; busyBtn('#dp_go', true);
  var r; try { r = await sealedPost('/deposit/marzpay', { amount: amount, phone: '+256' + me, network: net }); } catch (_) { r = null; }
  _dpBusy = false; busyBtn('#dp_go', false);
  if (!r || r.status !== 'success' || !r.depositId) { toast((r && r.message) || 'Could not start the payment. Please try again.'); return; }
  S.pay = { id: r.depositId, ref: r.reference || '', amount: amount, phone: me, net: net, state: 'wait', token: ++_payTok };
  go('pay');
}
/* waiting for the answer: the page asks the server about the payment every second (a first look at 0.7 s) and turns into its result */
var _payTok = 0;
PAGES.pay = {
  html: function () {
    var p = S.pay || {}, st = p.state;
    var body = st === 'done' ? '<div class="pcirc ok">' + ic('check') + '</div><h3>Deposit received</h3><p>' + money(p.amount) + ' is in your wallet.</p><button class="bigbtn" data-a="payHome">Continue</button>'
      : st === 'failed' ? '<div class="pcirc no">' + ic('x') + '</div><h3>Payment not completed</h3><p>' + esc(p.msg || 'The payment was declined or timed out.') + '</p><button class="bigbtn" data-a="payBack">Try again</button><button class="ghostbtn" data-a="payHome">Close</button>'
      : '<div class="pcirc wait"><i></i></div><h3>Approve on your phone</h3><p>A payment request for <b>' + money(p.amount) + '</b> was sent to <b>+256 ' + esc(p.phone) + '</b> (' + esc(p.net) + '). Enter your PIN to approve.</p><div class="note">You can leave this page. Your balance is credited as soon as the payment is approved.</div><button class="ghostbtn" data-a="payHome">Close</button>';
    return '<div class="pg payp"><div class="payc">' + body + '</div></div>';
  },
  after: function (a, top) { if (top && S.pay && S.pay.state === 'wait') payPoll(S.pay.token); }
};
async function payPoll(tok) {
  var began = Date.now(), p = S.pay;
  await new Promise(function (r) { setTimeout(r, 700); });
  while (S.pay && S.pay.token === tok && Date.now() - began < 240000) {
    var t0 = Date.now(), r = await post('/deposit/marzpay/status', { depositId: p.id });
    if (!S.pay || S.pay.token !== tok) return;
    if (r && r.status === 'success' && r.state === 'matched') { S.pay.state = 'done'; loadAccount().then(function () { patchBal(); }); loadDr(); if (cur().name === 'pay') draw(); return; }
    if (r && r.status === 'success' && r.state === 'failed') { S.pay.state = 'failed'; S.pay.msg = r.message; if (cur().name === 'pay') draw(); return; }
    var spent = Date.now() - t0; if (spent < (Date.now() - began < 70000 ? 1000 : 4000)) await new Promise(function (r2) { setTimeout(r2, (Date.now() - began < 70000 ? 1000 : 4000) - spent); });
  }
}

/* ---------- WITHDRAW (to a saved mobile money number) ---------- */
function acctLabel(b) { return b.network + ' - ' + b.phone; }
var STD_FEES = [[1000, 2500, 350], [2501, 5000, 500], [5001, 15000, 750], [15001, 30000, 950], [30001, 45000, 1250], [45001, 60000, 1600], [60001, 125000, 2200], [125001, 250000, 4000], [250001, 500000, 7500], [500001, 1000000, 13500], [1000001, 2000000, 17000], [2000001, 4000000, 21000], [4000001, 7000000, 25000]];
/* the withdrawal fee table (set by the owner; the server charges exactly these) */
function feeBands() { var b = setting('withdrawFeeBands', null); return Array.isArray(b) && b.length ? b.map(function (x) { return { min: +x.min, max: +x.max, fee: +x.fee }; }) : STD_FEES.map(function (x) { return { min: x[0], max: x[1], fee: x[2] }; }); }
function feeFor(v) { var b = feeBands(); for (var i = 0; i < b.length; i++) if (v >= b[i].min && v <= b[i].max) return b[i].fee; return null; }
function wdMin() { var b = feeBands(); return Math.max(Number(setting('minWithdraw', 1000)) || 0, b[0].min); }
var _bsT = 0;
PAGES.boosts = {
  html: function () {
    var c = (window._td && _td.cfg) || null, list = c ? (c.boosts || []) : null, a = S.acct || {}, b = a.boost, now = Date.now();
    var left = b && b.until ? b.until - (b.now + (now - (S.acctAt || now))) : 0, run = left > 0 ? b.level : 0, hrs = c ? c.boostHours : 24;
    var card = run ? '<div class="bs-run"><span>' + ic('bolt') + '</span><div><b>+' + run + ' boost is running</b><small id="bsLeft">' + tdLeft(left) + ' left</small></div></div>' : '<div class="bs-run off"><span>' + ic('bolt') + '</span><div><b>No boost running</b><small>Buy one below, then play.</small></div></div>';
    var rows = list === null ? '<div class="nomore">Loading...</div>' : list.length ? list.map(function (x) {
      var can = x.level > run;
      return '<div class="bs-row' + (x.level === run ? ' on' : '') + '"><div class="bs-n">+' + x.level + '</div><div class="bs-t"><b>+' + x.level + ' on every tap</b><small>' + hrs + ' hours</small></div><div class="bs-p"><b>' + money(x.price) + '</b><button data-a="boostBuy" data-v="' + x.level + '"' + (can ? '' : ' disabled') + '>' + (x.level === run ? 'Running' : can ? 'Buy' : 'Lower') + '</button></div></div>';
    }).join('') : '<div class="nomore">No boosts are on sale right now.</div>';
    return '<div class="pg">' + hdr('Boosts') + card + '<div class="note">A boost makes every tap in a duel count for more. Buy one, then play: for ' + hrs + ' hours from the moment you buy, each tap you make counts as the number on the boost (+2 means every tap counts 2). A higher boost can replace a running one.</div><div class="bs-list">' + rows + '</div><div class="pad"></div></div>';
  },
  after: function (a, top) {
    if (top || !(window._td && _td.cfg)) loadDuelConfig(true).then(function () { if (cur().name === 'boosts' && !busyInput()) draw(); });
    clearInterval(_bsT);
    _bsT = setInterval(function () {
      if (cur().name !== 'boosts') { clearInterval(_bsT); return; }
      var e = $('#bsLeft'), b = (S.acct || {}).boost; if (!e || !b) return;
      var l = b.until - (b.now + (Date.now() - (S.acctAt || Date.now()))); if (l <= 0) { draw(); return; } e.textContent = tdLeft(l) + ' left';
    }, 1000);
  }
};
PAGES.fees = {
  html: function () {
    var rows = feeBands().map(function (b) { return '<tr><td>' + fmt(b.min) + '</td><td>' + fmt(b.max) + '</td><td>' + fmt(b.fee) + '</td></tr>'; }).join('');
    return '<div class="pg">' + hdr('Withdrawal Fee Rates') + '<div class="ftab"><table><thead><tr><th>Min Amount<br><i>(UGX)</i></th><th>Max Amount<br><i>(UGX)</i></th><th>Transfer Fee<br><i>(UGX)</i></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="note">The fee is taken from the amount you withdraw: you receive the amount less the fee in the row your amount falls in.</div></div>';
  }
};
PAGES.withdraw = {
  html: function () {
    var min = wdMin(), banks = S.banks || [], b = banks.find(function (x) { return x.id === S.sel.bank; }) || banks[0] || null;
    if (b) S.sel.bank = b.id;
    var pick = banks.length ? '<div class="accts">' + banks.map(function (x) { return '<button class="' + (b && x.id === b.id ? 'on' : '') + '" data-a="useBank" data-v="' + esc(x.id) + '"><b>' + esc(x.network) + '</b><span>' + esc(x.phone) + '</span><i data-a="delBank" data-v="' + esc(x.id) + '">' + ic('x') + '</i></button>'; }).join('') + '</div>' : '';
    var add = '<div class="addacct"><label>' + (banks.length ? 'Add another number' : 'Where should we send your money?') + '</label><div class="nets"><button class="' + ((S.sel.wnet || 'MTN Mobile Money') === 'MTN Mobile Money' ? 'on' : '') + '" data-a="wnet" data-v="MTN Mobile Money">MTN Mobile Money</button><button class="' + (S.sel.wnet === 'Airtel Money' ? 'on' : '') + '" data-a="wnet" data-v="Airtel Money">Airtel Money</button></div>' +
      '<div class="in"><b>+256</b><input id="wd_ph" type="tel" inputmode="numeric" maxlength="10" placeholder="7XXXXXXXX" autocomplete="off"></div><div class="in"><input id="wd_nm" type="text" placeholder="Name on the mobile money account" autocomplete="off"></div><button class="ghostbtn" data-a="saveAcct">Save number</button>' + (banks.length ? '<button class="linkb" data-a="addClose">Cancel</button>' : '') + '</div>';
    return '<div class="pg">' + hdr('Withdraw', '<button class="rec" data-a="go" data-v="withdrawRec" aria-label="Records">' + ic('list') + '</button>') +
      '<div class="bal2"><span>Current balance</span><b>' + money(bal()) + '</b></div>' +
      '<div class="card2"><label>Withdraw to</label>' + pick + (banks.length && !S.sel.addOpen ? '<button class="linkb" data-a="addOpen">+ Add another number</button>' : add) +
      '<label>Amount</label><div class="in"><b>' + CUR + '</b><input id="wd_amt" type="tel" inputmode="numeric" maxlength="9" placeholder="Minimum ' + fmt(min) + '" autocomplete="off"></div>' +
      '<div class="rv"><span>You receive: <span id="wd_rv">' + money(0) + '</span></span><span>Fee: <span id="wd_fee">' + money(0) + '</span></span></div><button class="linkb" data-a="go" data-v="fees">Tap to see the fee rates</button></div>' +
      '<button class="bigbtn" id="wd_go" data-a="wdGo">Confirm</button>' +
      '<div class="note">1. The minimum withdrawal is ' + money(min) + '.<br>2. The fee depends on the amount (tap the fee rates link to see them).<br>3. ' + ((S.s || {}).withdrawEta ? 'Withdrawals are processed in ' + S.s.withdrawEta + '.' : 'Withdrawals are processed shortly.') + '<br>4. Withdrawals go only to a mobile money number you have saved here.</div></div>';
  },
  after: function (a, top) {
    var i = $('#wd_amt'); if (i) i.addEventListener('input', wdCalc); wdCalc();
    var wp = $('#wd_ph'); if (wp) wp.addEventListener('input', function () { var n = netOf(localPhone(wp.value)); if (n && n !== S.sel.wnet) { S.sel.wnet = n; document.querySelectorAll('.addacct .nets button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === n); }); } });
    if (top) loadBanks().then(function () { if (cur().name === 'withdraw' && !busyInput()) draw(); });
  }
};
function wdCalc() { var i = $('#wd_amt'), e = $('#wd_rv'), f = $('#wd_fee'); if (!i || !e) return; var v = Number(String(i.value).replace(/[^\d]/g, '')) || 0, fee = v ? feeFor(v) : 0; if (fee === null) { e.textContent = money(0); if (f) f.textContent = '-'; return; } e.textContent = money(Math.max(0, v - fee)); if (f) f.textContent = money(fee); }
var _wdBusy = false;
async function saveAcct() {
  var ph = localPhone(($('#wd_ph') || {}).value), nm = String(($('#wd_nm') || {}).value || '').trim(), net = netOf(ph) || S.sel.wnet || 'MTN Mobile Money';
  if (ph.length !== 9 || ph.charAt(0) !== '7') { toast('Enter a valid mobile money number: 9 digits like 7XXXXXXXX, or 10 with the 0 in front'); return; }
  if (!nm) { toast('Enter the name on the account'); return; }
  var r = await api('/bank/save', { holder: nm, network: net, phone: '+256' + ph });
  if (!r.ok) { toast(msgOf(r, 'Could not save the number.')); return; }
  S.sel.addOpen = false; await loadBanks(); if (S.banks.length) S.sel.bank = S.banks[S.banks.length - 1].id; toast('Number saved'); draw();
}
async function wdGo() {
  var b = (S.banks || []).find(function (x) { return x.id === S.sel.bank; }), v = amountOf('wd_amt');
  if (!b) { toast('Save a mobile money number first'); return; }
  if (!v) { toast('Please enter the amount'); return; }
  if (v > bal()) { toast('Insufficient balance'); return; }
  if (v < wdMin()) { toast('Minimum withdrawal is ' + money(wdMin())); return; }
  if (feeFor(v) === null) { toast('The most you can withdraw at once is ' + money(feeBands()[feeBands().length - 1].max)); return; }
  if (_wdBusy) return; _wdBusy = true; busyBtn('#wd_go', true);
  try {
    var r = await api('/withdraw/request', { amount: v, network: b.network, phone: b.phone });
    if (!r.ok) { toast(msgOf(r, 'Withdrawal failed. Please try again.')); return; }
    toast('Withdrawal request submitted'); var i = $('#wd_amt'); if (i) i.value = ''; await Promise.all([loadAccount(), loadWl()]); S.sel.addOpen = false; draw();
  } finally { _wdBusy = false; busyBtn('#wd_go', false); }
}

/* ====================== TAP DUEL (the real-time duel screens from PersonalCare) ====================== */
/* ====================== TAP DUEL ======================
   Two members, the same stake, the same round length. The server pairs them, counts 3-2-1, and for the length of the round each one taps the big circle.
   The most taps takes both stakes (less the owner's fee on the loser's). The server counts the taps it is told about (never more than a person can tap), so
   everything on screen about the OTHER player comes from /duel/sync, about 4 times a second. The phone's own count is shown at once so a tap always feels instant. */
var _td = { pos: [], multi: 0, synth: 0, ptype: '', open: false, cfg: null, tier: 0, secs: 0, seat: null, phase: 'lobby', poll: null, polling: false, taps: 0, shown: [0, 0], view: null, goAt: 0, endAt: 0, ref: 0, bestRtt: 1e9, raf: 0, hist: [], off: 0, offOk: false, samples: [], stamps: [], ack: 0, inflight: false, lastSend: 0, over: false, useStamps: false, stream: null, noStream: false,
  maxTps: 12, busy: false, toastT: null, lastCount: -1, cfgAt: 0, ignorePop: false, rulesOpen: false, balAt: 0 };
var TD_ICON = {
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.4 2 5 13.2h5.4L9.3 22 19 9.6h-5.6L13.4 2Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a1 1 0 0 1 1 1v2"/><path d="M3 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-3"/><path d="M21 9.5h-5a2.2 2.2 0 0 0 0 4.4h5a.5.5 0 0 0 .5-.5v-3.4a.5.5 0 0 0-.5-.5Z"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.6 1.6M9.5 2.8h5"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 20c.4-3.6 3-5.6 6.2-5.6s5.8 2 6.2 5.6"/><path d="M16.2 5.4a3.2 3.2 0 0 1 0 6.2M18 14.8c1.8.7 3 2.4 3.2 5.2"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.6"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  trophy: '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="tdTg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".55" stop-color="#ffb000"/><stop offset="1" stop-color="#e07b00"/></linearGradient></defs><path d="M18 8h28v14c0 9-6 15-14 15S18 31 18 22V8Z" fill="url(#tdTg)"/><path d="M18 12H8c0 9 4 15 11 16M46 12h10c0 9-4 15-11 16" fill="none" stroke="url(#tdTg)" stroke-width="4" stroke-linecap="round"/><path d="M28 37h8v8h-8z" fill="#e07b00"/><path d="M20 52h24l-2-7H22l-2 7Z" fill="url(#tdTg)"/><rect x="17" y="52" width="30" height="5" rx="2.5" fill="#c46800"/><path d="M24 11v11c0 4 2 7 5 8" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.6" stroke-linecap="round"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 5h11l-2 4 2 4H5"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.1"/><path d="M4 21c.5-4.5 4-7 8-7s7.5 2.5 8 7Z"/></svg>'
};
// On Home only, while the owner has Tap Duel on. Sits just above the Lucky Wheel icon (and drops into its place when the wheel is off).
async function loadDuelConfig(force){
  if (!S.uid) return null;
  if (!force && _td.cfg && Date.now() - _td.cfgAt < 20000) { return _td.cfg; }
  var r = await getj('/duel/config');
  if (r.stale) return null;
  if (r.status === 'success') { _td.cfg = r; _td.cfgAt = Date.now(); tdCfgSave(); var ls = r.lengths || []; if (!_td.secs || ls.indexOf(_td.secs) < 0) _td.secs = ls[Math.min(1, ls.length - 1)] || 20; if (_td.tier >= (r.tiers || []).length) _td.tier = 0; }
  else if (!_td.cfg) _td.cfg = { enabled: false };
  return _td.cfg;
}
window.loadDuelConfig = loadDuelConfig;

/* ---------- the page ---------- */
function tdEnsure(){
  var el = tdEl('tdRoot'); if (el) return el;
  el = document.createElement('div'); el.id = 'tdRoot'; el.className = 'td-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Tap Duel');
  el.innerHTML = '<div class="td-bg"><i class="td-glow a"></i><i class="td-glow b"></i></div>'
    + '<header class="td-top"><button type="button" class="td-ib" id="tdBack" aria-label="Back" data-a="tdBack">' + TD_ICON.back + '</button>'
    + '<h2 class="td-title"><span class="td-title-ic">' + TD_ICON.bolt + '</span>Tap Duel</h2>'
    + '<div class="td-wal" id="tdWal">' + TD_ICON.wallet + '<b id="tdBal">0</b></div></header>'
    + '<main class="td-main" id="tdMain"></main><div class="td-toast" id="tdToast" role="status"></div>';
  document.body.appendChild(el);
  var r = document.createElement('div'); r.id = 'tdRules'; r.className = 'td-rules'; document.body.appendChild(r);
  return el;
}
/* ---- WebSocket (wss on https): logs in with its first message, then every sync is one small message; the other player's count and the end of the round are pushed down it. A phone or a network that
   refuses it just keeps using POST /duel/sync (same answers), and the connection is tried again later. ---- */
function tdWsUrl(){ var u = new URL(API_BASE + '/duel/ws', location.href); u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'; return u.href; }
function tdWsOpen(){
  if (_td.ws || typeof WebSocket === 'undefined' || Date.now() < (_td.wsRetryAt || 0)) return;
  var ws; try { ws = new WebSocket(tdWsUrl()); } catch (_) { _td.wsRetryAt = Date.now() + 30000; return; }
  var w = { s: ws, ready: false, ever: false, pend: {}, k: 0, closing: false }; _td.ws = w;
  ws.onopen = async function(){ var tok = ''; try { if (window.fbAuth && window.fbAuth.currentUser) tok = await window.fbAuth.currentUser.getIdToken(); } catch (_) {} try { ws.send(JSON.stringify({ t: 'auth', token: tok })); } catch (_) {} };
  ws.onmessage = function(e){
    var m; try { m = JSON.parse(e.data); } catch (_) { return; }
    if (m.t === 'hi') { w.ready = w.ever = true; _td.wsFails = 0; tdCloseStream(); return; }
    if ((m.t === 'view' || m.t === 'gone') && w.pend[m.n]) { var f = w.pend[m.n]; delete w.pend[m.n]; f(m); return; }
    if (m.t === 'opp' || m.t === 'done') tdPush(m);
  };
  ws.onclose = function(){
    if (_td.ws === w) _td.ws = null; w.ready = false;
    Object.keys(w.pend).forEach(function(k){ var f = w.pend[k]; delete w.pend[k]; f(null); });
    if (w.closing) return;
    if (!w.ever) { _td.wsFails = (_td.wsFails || 0) + 1; _td.wsRetryAt = Date.now() + 15000 * Math.min(4, _td.wsFails); }   // never got in (a network that refuses it): try again later, not every sync
    else _td.wsRetryAt = Date.now() + 300;
    if (_td.polling) tdOpenStream();   // the live counts keep coming the old way meanwhile
  };
  ws.onerror = function(){};
}
function tdWsClose(){ var w = _td.ws; if (!w) return; w.closing = true; _td.ws = null; try { w.s.close(); } catch (_) {} }
function tdWsCall(body){
  var w = _td.ws; if (!w || !w.ready || w.s.readyState !== 1) return null;
  return new Promise(function(res){
    var id = ++w.k, to = setTimeout(function(){ if (w.pend[id]) { delete w.pend[id]; res(null); } }, 3500);
    w.pend[id] = function(m){ clearTimeout(to); res(m); };
    try { w.s.send(JSON.stringify(Object.assign({ t: 'sync', n: id }, body))); } catch (_) { clearTimeout(to); delete w.pend[id]; res(null); }
  });
}
async function tdSyncVia(body){
  tdWsOpen();
  var p = tdWsCall(body);
  if (p) { var m = await p; if (m) { if (m.t === 'gone') return { status: 'error', code: 'GONE' }; delete m.t; delete m.n; return m; } }
  return post('/duel/sync', body);   // (a repeated sync is harmless: the server counts every stamped tap once)
}
function tdMoney(n){ return numGroup(Number(n) || 0, false); }
function tdToast(msg){
  var t = tdEl('tdToast'); if (!t || !_td.open) { toast(msg); return; } t.textContent = msg; t.classList.add('show');
  clearTimeout(_td.toastT); _td.toastT = setTimeout(function(){ t.classList.remove('show'); }, 2600);
}
function tdSetBal(v){
  if (typeof v === 'number' && S.acct) { S.acct.walletBalance = v; patchBal(); }
  var b = tdEl('tdBal'); if (b) b.textContent = tdMoney((S.acct || {}).walletBalance);
}
function tdAvatar(tag, cls){
  var h = 0, s = String(tag || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  var ph = cls === 'me' ? (S.acct || {}).photo : (cls === 'opp' && _td.oppPh && _td.oppPh.id === (_td.view || {}).duelId) ? _td.oppPh.photo : '';
  return '<span class="td-av ' + (cls || '') + (ph ? ' ph' : '') + '" style="--h:' + h + '">' + (ph ? '<img alt="" src="' + esc(ph) + '">' : TD_ICON.person) + '</span>';
}
function tdLoadOppPhoto(){
  var v = _td.view || {}; if (!v.duelId || !v.seat || (_td.oppPh && _td.oppPh.id === v.duelId)) return;
  var id = v.duelId; _td.oppPh = { id: id, photo: '' };
  getj('/duel/photo?seat=' + encodeURIComponent(v.seat)).then(function(r){
    if (r.status !== 'success' || !r.photo || !_td.view || _td.view.duelId !== id) return; _td.oppPh = { id: id, photo: r.photo };
    document.querySelectorAll('.td-av.opp').forEach(function(el){ el.classList.add('ph'); el.innerHTML = '<img alt="" src="' + esc(r.photo) + '">'; });
  });
}
/* the duel screens other than the lobby fill the whole phone; the lobby itself is part of Home */
function tdShow(){
  var el = tdEnsure(); if (_td.open) return; _td.open = true; tdSetBal();
  el.classList.add('show'); document.body.classList.add('td-open');
  try { if (history.state && history.state.td) history.replaceState({ td: 1 }, ''); else history.pushState({ td: 1 }, ''); } catch (e) {}
}
function tdHide(fromPop){
  if (!_td.open) return; _td.open = false; tdStopPoll(); tdWsClose(); cancelAnimationFrame(_td.raf); _td.raf = 0;
  var el = tdEl('tdRoot'); if (el) el.classList.remove('show');
  document.body.classList.remove('td-open');
  if (!fromPop) { try { if (history.state && history.state.td) { _td.ignorePop = true; setTimeout(function(){ _td.ignorePop = false; }, 700); history.back(); } } catch (e) {} }
}
/* after signing in: look for a duel that is still running (the app was closed in the middle of one) and pick it up */
function tdBoot(){
  loadDuelConfig(true).then(function(c){
    if (c && c.enabled && c.active && c.active.seat && _td.phase === 'lobby') {
      _td.seat = c.active.seat; _td.tier = Math.max(0, (c.tiers || []).findIndex(function(t){ return t.stake === c.active.stake; })); _td.secs = c.active.seconds || _td.secs;
      tdStartPoll();
    } else if (cur().name === 'home') { var b = tdEl('tdLobbyBox'); if (b && _td.phase === 'lobby') tdRenderLobby(b); }
  });
}
function tdReset(){ tdStopPoll(); tdWsClose(); _td.seat = null; _td.phase = 'lobby'; _td.cfg = null; _td.cfgAt = 0; if (_td.open) tdHide(true); }
function tdFlash(msg){ toast(msg); }
// Back closes the page and stays on Home; while waiting it backs out (the stake returns); once a round is on, it stays.
function tdLeave(fromPop){ tdHide(fromPop); loadDuelConfig(true).catch(function(){}); loadAccount(); }
window.tdBack = function(){ if (!tdGuard()) return; _td.phase = 'lobby'; _td.seat = null; tdRender(); };
// false = the member must stay (a round is running)
function tdGuard(){
  var p = _td.phase;
  if (p === 'searching') { tdCancel(true); return false; }
  if (p === 'countdown' || p === 'live' || p === 'settling') { tdToast('Finish the duel first'); return false; }
  return true;
}
function tdPop(){
  if (_td.ignorePop) { _td.ignorePop = false; return true; }
  if (_td.rulesOpen) { tdRules(false); try { history.pushState(history.state, ''); } catch (e) {} return true; }
  if (!_td.open) return false;
  if (!tdGuard()) { try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }
  _td.phase = 'lobby'; _td.seat = null; tdHide(true); loadDuelConfig(true).then(function(){ var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); }); loadAccount(); return true;
}
function tdRules(open){
  tdEnsure(); var box = tdEl('tdRules'); if (!box) return;
  if (!open) { box.classList.remove('show'); _td.rulesOpen = false; return; }
  var c = _td.cfg || {}, fee = Number(c.feePct) || 0;
  box.innerHTML = '<div class="td-rules-card"><button type="button" class="td-x" data-a="tdRulesClose" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><h3>How Tap Duel works</h3><ol>'
    + '<li>Pick an entry fee and how long the round lasts. The entry fee leaves your wallet as soon as you press Find opponent.</li>'
    + '<li>We pair you with a real player who picked the same entry fee and the same length.</li>'
    + '<li>After the 3-2-1 countdown, tap the big circle as fast as you can until the clock stops.</li>'
    + '<li>The most taps earns both entry fees' + (fee > 0 ? ', less ' + fee + '% of the loser\'s entry fee.' : '.') + '</li>'
    + '<li>Same number of taps is a draw: both entry fees go back, with no fee.</li>'
    + '<li>No opponent within 30 seconds: your entry fee goes back to your wallet.</li>'
    + '<li>Taps faster than a person can tap are not counted, so auto-tappers do not help.</li></ol>'
    + '<button type="button" class="td-btn alt" data-a="tdRulesClose">Got it</button></div>';
  box.classList.add('show'); _td.rulesOpen = true; box.onclick = function(e){ if (e.target === box) tdRules(false); };
  var cd = box.querySelector('.td-rules-card'); if (cd) cd.scrollTop = 0;
}
window.tdRules = tdRules;
function tdCfgSave(){ try { if (_td.cfg && S.uid) localStorage.setItem('td_cfg', JSON.stringify({ uid: S.uid, c: _td.cfg })); } catch (_) {} }
function tdCfgLoad(){
  try {
    var b = JSON.parse(localStorage.getItem('td_cfg') || 'null'), c = b && b.c;
    if (!c || b.uid !== S.uid || !c.enabled || !(c.tiers || []).length || _td.cfg) return;
    delete c.active; _td.cfg = c; _td.cfgAt = 0;
    var ls = c.lengths || []; if (!_td.secs || ls.indexOf(_td.secs) < 0) _td.secs = ls[Math.min(1, ls.length - 1)] || 20; if (_td.tier >= c.tiers.length) _td.tier = 0;
  } catch (_) {}
}
function tdRender(){
  var ph = _td.phase;
  if (ph === 'lobby') { if (_td.open) { _td.open = true; tdHide(false); } var box = tdEl('tdLobbyBox'); if (box && cur().name === 'home') tdRenderLobby(box); return; }
  tdShow(); var main = tdEl('tdMain'); if (!main) return;
  tdEl('tdRoot').dataset.phase = ph;
  var wal = tdEl('tdWal'); if (wal) wal.style.visibility = (ph === 'live' || ph === 'countdown') ? 'hidden' : '';
  if (ph === 'searching') tdRenderSearching(main);
  else if (ph === 'countdown') tdRenderCountdown(main);
  else if (ph === 'live' || ph === 'settling') tdRenderBattle(main);
  else if (ph === 'done') tdRenderResult(main);
}

/* ---- lobby ---- */
function tdBoostChip(){
  var b = (S.acct || {}).boost, now = Date.now(); if (!b || !b.until) return '';
  var left = b.until - (b.now + (now - (S.acctAt || now))); if (!(left > 0)) return '';
  return '<button type="button" class="td-bchip" onclick="go(\'boosts\')"><span>' + TD_ICON.bolt + '</span><b>+' + b.level + ' boost</b><em>' + tdLeft(left) + ' left</em></button>';
}
/* Live Duels: rounds being played now and the latest finished ones, refreshed every 2 seconds while it is on screen */
function tdLiveHtml(){
  var d = _td.live; if (!d) return '<div class="td-empty">Loading the live duels...</div>';
  var rows = (d.live || []).map(function(x){
    var st = x.startsIn > 0 ? 'Starts in ' + Math.ceil(x.startsIn / 1000) + 's' : Math.ceil(x.left / 1000) + 's left';
    var bd = function(q){ return q.boost ? ' <u>+' + q.boost + '</u>' : ''; };
    return '<div class="td-h live"><span class="td-hc">LIVE</span><div><b>' + esc(x.a.tag) + bd(x.a) + ' ' + x.a.taps + ' : ' + x.b.taps + ' ' + esc(x.b.tag) + bd(x.b) + '</b><small>Entry fee ' + tdMoney(x.stake) + ' - ' + x.seconds + ' sec - ' + st + '</small></div><em>Earn ' + tdMoney(x.earn) + '</em></div>';
  }).join('');
  var done = (d.recent || []).map(function(x){
    return '<div class="td-h ' + (x.draw ? 'd' : 'w') + '"><span class="td-hc">' + (x.draw ? 'DRAW' : 'WON') + '</span><div><b>' + esc(x.winner) + ' ' + x.taps[0] + ' : ' + x.taps[1] + ' ' + esc(x.loser) + '</b><small>Entry fee ' + tdMoney(x.stake) + ' - ' + x.seconds + ' sec' + (x.draw ? ' - draw' : '') + '</small></div><em>' + (x.draw ? '0' : '+' + tdMoney(x.earned)) + '</em></div>';
  }).join('');
  if (!rows && !done) return '<div class="td-empty">No duels yet. Be the first to play.</div>';
  return rows + (rows && done ? '<div class="td-sep">Finished</div>' : '') + done;
}
function tdLiveLoad(){ getj('/duel/live').then(function(r){ if (r.status !== 'success') return; _td.live = r; var l = tdEl('tdHomeList'); if (l && _td.homeTab !== 'my') l.innerHTML = tdLiveHtml(); }); }
function tdLiveStart(){
  if (_td.homeTab !== 'my') tdLiveLoad();
  if (_td.liveT) return;
  _td.liveT = setInterval(function(){
    if (document.hidden) return;
    if (!tdEl('tdHomeList')) { clearInterval(_td.liveT); _td.liveT = 0; return; }
    var bc = tdEl('tdBchipBox'); if (bc) bc.innerHTML = tdBoostChip();
    if (_td.homeTab === 'my' || _td.phase !== 'lobby') return;
    tdLiveLoad();
  }, 2000);
}
window.tdHomeTab = function(t){ _td.homeTab = t; var b = tdEl('tdLobbyBox'); if (b) tdRenderLobby(b); };
function tdRenderLobby(main){
  var c = _td.cfg || {}, tiers = c.tiers || [], bal = Number((S.acct || {}).walletBalance) || 0, t = tiers[_td.tier] || tiers[0] || { stake: 0, win: 0 };
  var online = Number(c.online) || 0, fee = Number(c.feePct) || 0;
  var stakes = tiers.map(function(x, i){
    var can = bal + 0.5 >= x.stake;
    return '<button type="button" class="td-stake' + (i === _td.tier ? ' on' : '') + (can ? '' : ' no') + '" onclick="tdPickTier(' + i + ')"><b>' + tdMoney(x.stake) + '</b><small>Earn ' + tdMoney(x.win) + '</small>' + (can ? '' : '<i class="td-lk">' + TD_ICON.lock + '</i>') + '</button>';
  }).join('');
  var lens = (c.lengths || []).map(function(s){ return '<button type="button" class="td-len' + (s === _td.secs ? ' on' : '') + '" onclick="tdPickLen(' + s + ')">' + TD_ICON.clock + '<b>' + s + '</b><small>sec</small></button>'; }).join('');
  var hist = (c.history || []).slice(0, 6).map(function(h){
    var cls = h.result === 'win' ? 'w' : h.result === 'lose' ? 'l' : 'd', word = h.result === 'win' ? 'WIN' : h.result === 'lose' ? 'LOSS' : 'DRAW';
    var amt = h.result === 'draw' ? '0' : (h.net > 0 ? '+' : '-') + tdMoney(Math.abs(h.net));
    return '<div class="td-h ' + cls + '"><span class="td-hc">' + word + '</span><div><b>You ' + h.myTaps + ' : ' + h.oppTaps + ' ' + esc(h.tag || 'Player') + '</b><small>' + h.seconds + ' sec</small></div><em>' + amt + '</em></div>';
  }).join('');
  var can = bal + 0.5 >= t.stake;
  main.innerHTML = '<div class="td-lobby"><section class="td-hero"><div class="td-orbs"><i class="o1"></i><i class="o2"></i><span class="td-clash">' + TD_ICON.bolt + '</span></div>'
    + '<h3>Tap faster. Take the pot.</h3><p>Face a real player. Most taps wins the money.</p>'
    + '<div class="td-online"><i></i>' + (online > 0 ? '<b>' + online + '</b> ' + (online === 1 ? 'player in the arena' : 'players in the arena') : 'Be the first in the arena') + '</div></section>'
    + '<h4 class="td-h4">Choose your entry fee</h4><div class="td-stakes">' + stakes + '</div>'
    + '<h4 class="td-h4">Round length</h4><div class="td-lens">' + lens + '</div>'
    + '<div class="td-sum"><div><small>Your entry fee</small><b>' + CUR + ' ' + tdMoney(t.stake) + '</b></div><div><small>You earn</small><b class="g">' + CUR + ' ' + tdMoney(t.win) + '</b></div><div><small>Fee</small><b>' + fee + '%</b></div></div>'
    + '<button type="button" class="td-cta" id="tdGo" onclick="tdJoin()">' + (can ? TD_ICON.bolt + '<span>Find opponent</span>' : '<span>Not enough balance - Add funds</span>') + '</button>'
    + '<div id="tdBchipBox">' + tdBoostChip() + '</div>'
    + '<div class="td-tabs2"><button type="button" class="' + (_td.homeTab !== 'my' ? 'on' : '') + '" onclick="tdHomeTab(\'live\')">Live Duels</button><button type="button" class="' + (_td.homeTab === 'my' ? 'on' : '') + '" onclick="tdHomeTab(\'my\')">My Duels</button></div>'
    + '<div class="td-hist" id="tdHomeList">' + (_td.homeTab === 'my' ? (hist || '<div class="td-empty">No duels yet. Your first one is waiting.</div>') : tdLiveHtml()) + '</div></div>';
  tdLiveStart();
}
window.tdPickTier = function(i){ _td.tier = i; tdRenderLobby(tdEl('tdLobbyBox')); };
window.tdPickLen = function(s){ _td.secs = s; tdRenderLobby(tdEl('tdLobbyBox')); };

/* ---- join / cancel ---- */
window.tdJoin = async function(){
  var c = _td.cfg; if (!c || _td.busy) return;
  var t = (c.tiers || [])[_td.tier]; if (!t) return;
  var bal = Number((S.acct || {}).walletBalance) || 0;
  if (bal + 0.5 < t.stake) { go('deposit'); return; }
  _td.busy = true; var gob = tdEl('tdGo'); if (gob) gob.disabled = true;
  // the searching screen opens at once; the server's answer fills it in (and puts the lobby back if it said no)
  _td.pend = true; _td.cancelAsk = false;
  _td.view = { phase: 'searching', stake: t.stake, seconds: _td.secs, searchLeft: 30000, searchTotal: 30000, online: 1 };
  _td.phase = 'searching'; tdRender(); tdPaintSearch(_td.view);
  var cb = tdEl('tdCancelBtn'); if (cb) cb.classList.add('wait');
  var r = await post('/duel/join', { tier: t.tier, seconds: _td.secs, v: c.v });
  _td.busy = false; _td.pend = false; if (gob) gob.disabled = false;
  if (r.stale || r.status !== 'success') {
    if (!(r.status !== 'success' && r.code === 'ACTIVE' && r.seat)) { _td.phase = 'lobby'; _td.view = null; _td.cancelAsk = false; tdRender(); }
  }
  if (r.stale) return;
  if (r.status !== 'success') {
    if (r.code === 'STALE') { await loadDuelConfig(true); tdToast(r.message || 'Entry fees were updated'); tdRender(); return; }
    if (r.code === 'ACTIVE' && r.seat) { _td.seat = r.seat; tdStartPoll(); return; }
    if (r.code === 'NEEDS_DEPOSIT') { tdToast(r.message || 'Make your first deposit to play'); setTimeout(function(){ go('deposit'); }, 700); return; }
    if (r.code === 'FUNDS') { tdToast(r.message || 'Not enough balance'); try { await refreshAccountQuiet(); } catch (_) {} tdRender(); return; }
    tdToast(r.message || 'Could not start the duel'); return;
  }
  _td.seat = r.seat; tdSetBal(r.walletBalance); tdApply(r, Date.now());
  if (_td.cancelAsk && r.phase === 'searching') { _td.cancelAsk = false; _td.phase = 'searching'; tdCancel(); return; }
  _td.cancelAsk = false; var cb2 = tdEl('tdCancelBtn'); if (cb2) cb2.classList.remove('wait');
  tdStartPoll();
};
async function refreshAccountQuiet(){ var a = await getj('/account'); if (a && a.status === 'success' && a.account) { S.acct = a.account; tdSetBal(); } }
window.tdCancel = async function(fromBack){
  if (!_td.seat && _td.pend && _td.phase === 'searching') { _td.cancelAsk = true; var cw = tdEl('tdCancelBtn'); if (cw) cw.disabled = true; return; }
  if (!_td.seat || _td.phase !== 'searching') return;
  var b = tdEl('tdCancelBtn'); if (b) b.disabled = true;
  var r = await post('/duel/cancel', { seat: _td.seat });
  if (r.status === 'success' || r.code === 'GONE') { tdStopPoll(); tdSetBal(r.walletBalance); _td.seat = null; _td.phase = 'lobby'; await loadDuelConfig(true); tdRender(); tdToast('Search cancelled. Your entry fee is back.'); if (fromBack === true && false) tdLeave(false); }
  else if (r.code === 'STARTED') { if (b) b.disabled = false; }
  else { if (b) b.disabled = false; tdToast(r.message || 'Could not cancel'); }
};

/* ---- the polling loop ---- */
function tdStopPoll(){ clearTimeout(_td.poll); _td.poll = null; _td.polling = false; tdCloseStream(); }
function tdStartPoll(){ tdStopPoll(); _td.polling = true; tdSyncOnce(); }
function tdEvery(){ var p = _td.phase; return p === 'live' ? (_td.useStamps && _td.stamps.length > _td.ack ? 1 : 200) : p === 'settling' ? 150 : p === 'countdown' ? 300 : p === 'searching' ? 700 : 450; }
/* ONE CLOCK: the server's time is read from every answer (Cristian's method: the server's clock was read about half a trip before the answer arrived) and the reading from the
   shortest trip of the last 15 seconds is kept. The round's start and end are absolute server times, so this phone and the opponent's show the same 3-2-1, GO and Time!
   to within a few tens of milliseconds, whatever either phone's own clock says. */
function tdClock(){ return _td.useStamps ? Date.now() + _td.off : Date.now(); }
function tdLearnClock(r, sent, got){
  if (!r || typeof r.serverNow !== 'number') return;
  var rtt = got - sent, s = _td.samples; s.push({ rtt: rtt, off: r.serverNow + rtt / 2 - got, at: got });
  while (s.length && got - s[0].at > 15000) s.shift();
  if (s.length > 20) s.shift();
  var best = s[0]; for (var i = 1; i < s.length; i++) if (s[i].rtt < best.rtt) best = s[i];
  _td.off = best.off; _td.offOk = true;
}
// Taps go to the server as soon as they are made (not on a timer): one request at a time, the next straight after the answer.
function tdKick(){ if (!_td.polling || !_td.seat || _td.inflight) return; if (Date.now() - _td.lastSend < 1) return; clearTimeout(_td.poll); tdSyncOnce(); }
// The other player's count and the end of the round arrive the moment they happen (one JSON line per change). A phone or a server without it just polls.
function tdOpenStream(){
  if (_td.ws && _td.ws.ready) return;   // the WebSocket carries the live counts
  if (_td.stream || !_td.seat || _td.noStream || typeof AbortController === 'undefined') return;
  var ac = new AbortController(), seat = _td.seat; _td.stream = ac;
  (async function(){
    try {
      var tok = ''; try { if (window.fbAuth && window.fbAuth.currentUser) tok = await window.fbAuth.currentUser.getIdToken(); } catch (_) {}
      var resp = await fetch(API_BASE + '/duel/stream?seat=' + encodeURIComponent(seat), { headers: tok ? { Authorization: 'Bearer ' + tok } : {}, signal: ac.signal, cache: 'no-store' });
      if (!resp.ok || !resp.body || !resp.body.getReader || typeof TextDecoder === 'undefined') { if (resp.status === 404 || !resp.body) _td.noStream = true; return; }
      var rd = resp.body.getReader(), dec = new TextDecoder(), buf = '';
      for (;;) {
        var x = await rd.read(); if (x.done) break;
        buf += dec.decode(x.value, { stream: true }); var i;
        while ((i = buf.indexOf('\n')) >= 0) { var line = buf.slice(0, i); buf = buf.slice(i + 1); if (line) { try { tdPush(JSON.parse(line)); } catch (_) {} } }
      }
    } catch (_) {} finally { if (_td.stream === ac) _td.stream = null; }
  })();
}
function tdCloseStream(){ if (_td.stream) { try { _td.stream.abort(); } catch (_) {} _td.stream = null; } }
function tdPush(m){
  if (m.t === 'opp' && _td.view) { var n = Number(m.oppTaps) || 0; if (n >= (Number(_td.view.oppTaps) || 0)) _td.view.oppTaps = n; }
  else if (m.t === 'done') tdKick();
  if (m.t === 'opp' && typeof m.serverNow === 'number' && typeof m.myTaps === 'number') tdSnap(m.serverNow, m.myTaps, Number(m.oppTaps) || 0);
}
/* SAME NUMBERS ON BOTH PHONES AT THE SAME TIME: every count that arrives (a push line or a sync answer) carries the server's time. The numbers on screen are the server's counts of BOTH
   players as of a moment TD_SHOW_MS before the phone's reading of the server's clock now, so two phones show the same two numbers at the same instant (a count that arrives later than
   that is shown as soon as it arrives, as close as the network allows). The tap itself is felt at once (ripple, buzz, bump); the number follows with the server. */
var TD_SHOW_MS = 120;
function tdSnap(at, me, opp){
  var h = _td.hist, last = h.length ? h[h.length - 1] : null;
  if (last && at <= last.at) { if (at === last.at) { last.me = Math.max(last.me, me); last.opp = Math.max(last.opp, opp); } return; }
  h.push({ at: at, me: Math.max(me, last ? last.me : 0), opp: Math.max(opp, last ? last.opp : 0) }); if (h.length > 400) h.splice(0, h.length - 300);
}
function tdPickSnap(showAt){
  var h = _td.hist, r = { me: 0, opp: 0 };
  for (var i = h.length - 1; i >= 0; i--) if (h[i].at <= showAt) { r = h[i]; break; }
  return { me: r.me, opp: r.opp };
}
async function tdSyncOnce(){
  if (!_td.polling || !_td.seat || _td.inflight) return;
  _td.inflight = true;
  var sent = Date.now(), r, n = _td.stamps.length, body = { seat: _td.seat, taps: _td.taps };
  _td.lastSend = sent;
  if (_td.useStamps) { body.stamps = _td.stamps.slice(_td.ack, _td.ack + 240); body.from = _td.ack; body.total = n; body.fin = !!_td.over; body.pos = _td.pos.slice(_td.ack * 2, (_td.ack + 240) * 2); body.meta = { tr: _td.synth ? 0 : 1, pt: _td.ptype || '', wd: navigator.webdriver ? 1 : 0, mt: _td.multi || 0 }; }
  try { r = await tdSyncVia(body); } catch (_) { r = null; }
  _td.inflight = false;
  if (!_td.polling) return;
  var got = Date.now();
  if (r && r.stale) return;
  if (!r || (r.status !== 'success' && r.code !== 'GONE')) { _td.poll = setTimeout(tdSyncOnce, 900); return; }
  if (r.code === 'GONE') { tdGone(); return; }
  if (typeof r.ack === 'number' && r.ack > _td.ack) _td.ack = Math.min(r.ack, n);
  var rtt = got - sent;
  if (rtt <= _td.bestRtt * 1.6 + 30) _td.bestRtt = Math.min(_td.bestRtt, rtt);
  tdLearnClock(r, sent, got);
  if (typeof r.serverNow === 'number' && typeof r.myTaps === 'number' && (r.phase === 'countdown' || r.phase === 'live' || r.phase === 'settling')) tdSnap(r.serverNow, r.myTaps, Number(r.oppTaps) || 0);
  // (a server without the shared clock: the time the answer was made is worked out from this answer's own trip, as before)
  _td.ref = got - Math.min(rtt, _td.bestRtt * 1.6 + 30) / 2;
  tdApply(r, got);
  if (_td.polling) { clearTimeout(_td.poll); _td.poll = setTimeout(tdSyncOnce, tdEvery()); }
}
// The server restarted, or the round is long gone: whatever was staked came back (or the result is in the history).
async function tdGone(){
  tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; await refreshAccountQuiet(); await loadDuelConfig(true); tdRender(); tdToast('That duel ended. Your balance is up to date.');
}
function tdApply(v, got){
  var prev = _td.phase;
  // a count that arrived on the live stream is never replaced by an older one from a slower answer
  var po = _td.view && _td.view.duelId && _td.view.duelId === v.duelId ? Number(_td.view.oppTaps) || 0 : 0; if (po > (Number(v.oppTaps) || 0)) v.oppTaps = po;
  _td.view = v;
  if (v.maxTps) _td.maxTps = v.maxTps;
  if (v.duelId) _td.boost = v.boost && v.boost.until ? v.boost : null;
  var ph = v.phase;
  if (ph === 'searching') { _td.phase = 'searching'; if (prev !== 'searching') tdRender(); tdPaintSearch(v); return; }
  if (ph === 'cancelled') {
    tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; tdSetBal(v.walletBalance); tdRender();
    refreshAccountQuiet().then(function(){ return loadDuelConfig(true); }).then(function(){ if (_td.phase === 'lobby') tdRender(); });
    tdToast(v.reason === 'nobody' ? 'No opponent found. Your entry fee is back in your wallet.' : 'Search cancelled. Your entry fee is back.'); return;
  }
  if (ph === 'gone') { tdGone(); return; }
  if (ph === 'countdown' || ph === 'live' || ph === 'settling') {
    var ref = _td.ref || got, cur0 = _td.phase;
    if (typeof v.startAt === 'number' && typeof v.endAt === 'number' && _td.offOk) { _td.useStamps = true; _td.goAt = v.startAt; _td.endAt = v.endAt; }   // ONE clock: absolute server times
    else {
      _td.useStamps = false;
      if (ph === 'countdown') { _td.goAt = ref + v.startIn; _td.endAt = ref + v.left; }
      else if (ph === 'live') { _td.endAt = ref + v.left; _td.goAt = _td.endAt - v.seconds * 1000; }
    }
    tdOpenStream();
    if (ph === 'countdown') {
      if (cur0 !== 'countdown' && cur0 !== 'live' && cur0 !== 'settling') { _td.taps = 0; _td.stamps = []; _td.pos = []; _td.multi = 0; _td.synth = 0; _td.ack = 0; _td.over = false; _td.hist = []; _td.shown = [0, 0]; _td.phase = 'countdown'; tdRender(); }
    } else if (ph === 'live') {
      if (cur0 !== 'live' && cur0 !== 'settling') {
        if (cur0 !== 'countdown') { _td.taps = Math.max(_td.taps, v.myTaps || 0); _td.shown = [_td.taps, 0]; _td.over = false; _td.hist = []; _td.stamps = []; _td.pos = []; _td.ack = Number(v.ack) || 0; for (var q = 0; q < _td.ack; q++) { _td.stamps.push(0); _td.pos.push(0, 0); } }   // opened mid-round (the app was closed): carry on from the server's count
        _td.phase = 'live'; tdRender();
      }
    } else if (cur0 !== 'live' && cur0 !== 'settling') { _td.phase = 'settling'; tdRender(); }
    else _td.phase = 'settling';
    if (_td.phase === 'countdown') tdPaintCount(); else tdPaintBattle(v);
    if (!_td.raf) _td.raf = requestAnimationFrame(tdFrame);
    return;
  }
  if (ph === 'done') {
    _td.phase = 'done'; tdStopPoll(); cancelAnimationFrame(_td.raf); _td.raf = 0; _td.result = v; tdSetBal(v.walletBalance); tdRender(); return;
  }
}

/* ---- searching ---- */
function tdRenderSearching(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-find"><div class="td-radar"><i></i><i></i><i></i><span class="td-me">' + TD_ICON.person + '</span></div>'
    + '<h3>Finding an opponent</h3><p id="tdFindSub">Waiting for a player with the same entry fee.</p>'
    + '<div class="td-chips"><span><small>Entry fee</small><b>' + CUR + ' ' + tdMoney(v.stake) + '</b></span><span><small>Round</small><b>' + (v.seconds || _td.secs) + ' sec</b></span></div>'
    + '<div class="td-bar"><i id="tdFindBar"></i></div><div class="td-find-t"><span id="tdFindT">30</span> s left to find a match</div>'
    + '<div class="td-online"><i></i><b id="tdFindOn">0</b> <span id="tdFindOnW">players in the arena</span></div>'
    + '<button type="button" class="td-btn alt" id="tdCancelBtn" onclick="tdCancel()">Cancel and take my entry fee back</button></div>';
}
function tdPaintSearch(v){
  var t = tdEl('tdFindT'); if (!t) return;
  t.textContent = Math.ceil((v.searchLeft || 0) / 1000);
  var b = tdEl('tdFindBar'); if (b) b.style.width = Math.max(0, Math.min(100, 100 * (v.searchLeft || 0) / (v.searchTotal || 30000))) + '%';
  var sub = tdEl('tdFindSub'); if (sub) sub.textContent = (v.others > 0 && !(v.same > 0)) ? 'Players are waiting, but for a different entry fee or round length. Pick the same entry fee and the same seconds as them to be matched.' : 'Waiting for a player with the same entry fee.';
  var o = tdEl('tdFindOn'); if (o) o.textContent = String(v.online || 1); var ow = tdEl('tdFindOnW'); if (ow) ow.textContent = (v.online || 1) === 1 ? 'player in the arena' : 'players in the arena';
}

/* ---- match found + 3-2-1 ---- */
function tdRenderCountdown(main){
  var v = _td.view || {}; tdLoadOppPhoto();
  main.innerHTML = '<div class="td-cd"><div class="td-vsrow"><div class="td-who me">' + tdAvatar('you', 'me') + '<b>You</b></div><div class="td-vs">VS</div><div class="td-who opp">' + tdAvatar((v.opp || {}).tag, 'opp') + '<b>' + esc((v.opp || {}).tag || 'Player') + '</b></div></div>'
    + '<div class="td-pot2"><small>Winner earns</small><b>' + CUR + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-bigcount" id="tdBigCount"><span id="tdBigN">Match found</span></div><p class="td-cdhint">Get ready to tap the circle as fast as you can.</p></div>';
  _td.lastCount = -1;
}
function tdPaintCount(){
  var n = tdEl('tdBigN'); if (!n) return;
  var left = _td.goAt - tdClock(), k = left > 3000 ? 4 : Math.max(0, Math.ceil(left / 1000));
  if (k === _td.lastCount) return; _td.lastCount = k;
  n.textContent = k >= 4 ? 'Match found' : k > 0 ? String(k) : 'GO!';
  n.className = k >= 4 ? 'small' : k > 0 ? 'n' : 'go'; var bc = tdEl('tdBigCount'); if (bc) { bc.classList.remove('pop'); void bc.offsetWidth; bc.classList.add('pop'); }
  try { if (navigator.vibrate) navigator.vibrate(k === 0 ? 40 : 12); } catch (e) {}
}

/* ---- the battle ---- */
function tdRenderBattle(main){
  var v = _td.view || {}; tdLoadOppPhoto();
  main.innerHTML = '<div class="td-arena"><div class="td-vsbar"><div class="td-side me">' + tdAvatar('you', 'me') + '<div><small>You</small><b id="tdMyN">0</b></div></div>'
    + '<div class="td-clock"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="28"/><circle class="fg" id="tdClockArc" cx="32" cy="32" r="28" pathLength="100"/></svg><b id="tdSecs">' + (v.seconds || _td.secs) + '</b></div>'
    + '<div class="td-side opp"><div><small>' + esc((v.opp || {}).tag || 'Player') + '</small><b id="tdOpN">0</b></div>' + tdAvatar((v.opp || {}).tag, 'opp') + '</div></div>'
    + '<div class="td-tug"><i class="me" id="tdTugMe"></i><i class="opp" id="tdTugOpp"></i><u id="tdKnob">' + TD_ICON.bolt + '</u></div>'
    + '<div class="td-pot3"><small>Winner earns</small><b>' + CUR + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-padwrap" id="tdPadWrap"><svg class="td-padring" viewBox="0 0 200 200" aria-hidden="true"><circle class="bg" cx="100" cy="100" r="94"/><circle class="fg" id="tdPadArc" cx="100" cy="100" r="94" pathLength="100"/></svg>'
    + '<button type="button" class="td-pad" id="tdPad" aria-label="Tap"><span class="td-gloss"></span><span class="td-padbolt">' + TD_ICON.bolt + '</span><b>TAP!</b></button></div>'
    + tdBoostBar()
    + '<p class="td-hint" id="tdHint">Tap the circle as fast as you can</p>'
    + '<div class="td-time" id="tdTimeUp"><span>Time!</span><small>Counting the taps...</small></div></div>';
  var pad = tdEl('tdPad');
  if (_td.phase === 'settling') { var tu0 = tdEl('tdTimeUp'); if (tu0) tu0.classList.add('show'); if (pad) pad.disabled = true; }
  if (pad) { pad.addEventListener('pointerdown', tdTap, { passive: false }); pad.addEventListener('contextmenu', function(e){ e.preventDefault(); }); pad.addEventListener('dragstart', function(e){ e.preventDefault(); }); }
}
function tdLeft(ms){ var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h > 0 ? h + 'h ' + (m < 10 ? '0' : '') + m + 'm' : m > 0 ? m + 'm ' + (s % 60 < 10 ? '0' : '') + (s % 60) + 's' : s + 's'; }
function tdBoostBar(){
  var b = _td.boost; if (!b || !(b.until > tdClock())) return '';
  return '<div class="td-boost" id="tdBoost"><span class="td-bb-ic">' + TD_ICON.bolt + '</span><b>+' + b.level + '</b><i><u id="tdBoostFill"></u></i><em id="tdBoostLeft"></em></div>';
}
function tdBoostTick(now){
  var el = tdEl('tdBoost'), b = _td.boost; if (!el) return;
  var left = b ? b.until - now : 0; if (!(left > 0)) { el.parentNode.removeChild(el); _td.boost = null; return; }
  var total = (Number((_td.cfg || {}).boostHours) || 24) * 3600000, f = tdEl('tdBoostFill'), t = tdEl('tdBoostLeft');
  if (f) f.style.width = Math.max(2, Math.min(100, left / total * 100)) + '%'; var txt = tdLeft(left); if (t && t.textContent !== txt) t.textContent = txt;
}
function tdPaintBattle(v){
  if (!_td.view) return;
  var pad = tdEl('tdPad'); if (!pad) return;
  if (_td.phase === 'settling') { var tu = tdEl('tdTimeUp'); if (tu) tu.classList.add('show'); pad.disabled = true; }
}
// Each animation frame: the clock, the ring, the numbers and the tug-of-war follow the latest numbers smoothly.
function tdFrame(){
  _td.raf = 0;
  if (!_td.open) return;
  var now = tdClock(), ph = _td.phase;
  if (ph === 'countdown') {
    tdPaintCount();
    if (now >= _td.goAt) { _td.phase = 'live'; tdRender(); }
    _td.raf = requestAnimationFrame(tdFrame); return;
  }
  if (ph !== 'live' && ph !== 'settling') return;
  var v = _td.view || {}, total = (v.seconds || _td.secs) * 1000, left = Math.max(0, _td.endAt - now);
  if (ph === 'live' && now >= _td.endAt) { _td.phase = 'settling'; ph = 'settling'; _td.over = true; tdKick(); var pad = tdEl('tdPad'); if (pad) pad.disabled = true; var tu = tdEl('tdTimeUp'); if (tu) tu.classList.add('show'); var hint = tdEl('tdHint'); if (hint) hint.style.visibility = 'hidden'; }
  tdBoostTick(now);
  var secs = tdEl('tdSecs'); if (secs) { var s = Math.ceil(left / 1000); if (secs.textContent !== String(s)) { secs.textContent = String(s); } secs.parentNode.classList.toggle('hot', left <= 3000 && left > 0); }
  var frac = total ? left / total : 0, a = tdEl('tdClockArc'), pa = tdEl('tdPadArc');
  if (a) a.style.strokeDashoffset = String(100 - frac * 100); if (pa) pa.style.strokeDashoffset = String(100 - frac * 100);
  var pw = tdEl('tdPadWrap'); if (pw) pw.classList.toggle('hot', left <= 3000 && left > 0);
  // the numbers: the server's counts of both players as of the same server instant (see tdSnap); without the shared clock (an older server) the old behaviour
  var mine, opp;
  if (_td.useStamps && _td.hist.length) { var sn = tdPickSnap(now - TD_SHOW_MS); mine = _td.taps; opp = sn.opp; _td.shown[0] = mine; _td.shown[1] = opp; }
  else { mine = _td.taps; opp = Number(v.oppTaps) || 0; _td.shown[0] += (mine - _td.shown[0]) * 0.6; _td.shown[1] += (opp - _td.shown[1]) * 0.5; if (Math.abs(_td.shown[0] - mine) < 0.5) _td.shown[0] = mine; if (Math.abs(_td.shown[1] - opp) < 0.5) _td.shown[1] = opp; }
  var m = tdEl('tdMyN'), o = tdEl('tdOpN'); if (m && m.textContent !== String(Math.round(_td.shown[0]))) m.textContent = String(Math.round(_td.shown[0])); if (o) o.textContent = String(Math.round(_td.shown[1]));
  var sum = _td.shown[0] + _td.shown[1], share = sum > 0 ? _td.shown[0] / sum : 0.5;
  var tm = tdEl('tdTugMe'), to = tdEl('tdTugOpp'), kn = tdEl('tdKnob'); if (tm) tm.style.width = (share * 100) + '%'; if (to) to.style.width = ((1 - share) * 100) + '%'; if (kn) kn.style.left = (share * 100) + '%';
  _td.raf = requestAnimationFrame(tdFrame);
}
var _tdPtr = {};
function tdPtrUp(e){ delete _tdPtr[e.pointerId]; }
window.addEventListener('pointerup', tdPtrUp, true); window.addEventListener('pointercancel', tdPtrUp, true); window.addEventListener('blur', function(){ _tdPtr = {}; });
function tdPlusFly(x, y, n){
  var host = tdEl('tdRoot'), tgt = tdEl('tdMyN'); if (!host || !tgt) return;
  var live = host.querySelectorAll('.td-plus'); if (live.length > 14) host.removeChild(live[0]);
  var r = tgt.getBoundingClientRect(), i = document.createElement('i'); i.className = 'td-plus' + (n > 1 ? ' big' : ''); i.textContent = '+' + (n || 1);
  i.style.left = x + 'px'; i.style.top = y + 'px'; i.style.setProperty('--dx', Math.round(r.left + r.width / 2 - x) + 'px'); i.style.setProperty('--dy', Math.round(r.top + r.height / 2 - y) + 'px');
  host.appendChild(i); setTimeout(function(){ if (i.parentNode) i.parentNode.removeChild(i); }, 640);
}
function tdTap(ev){
  ev.preventDefault();
  // ONE finger only: while one finger is down, a second one on the circle is not a tap
  var id = ev.pointerId, t0 = Date.now(), k, other = false;
  for (k in _tdPtr) { if (t0 - _tdPtr[k] > 1500) delete _tdPtr[k]; else if (String(k) !== String(id)) other = true; }
  _tdPtr[id] = t0;
  if (other || ev.isPrimary === false) { _td.multi = (_td.multi || 0) + 1; return; }
  // a tap made by a script (not a real touch or click) is never counted
  if (ev.isTrusted === false) { _td.synth = (_td.synth || 0) + 1; return; }
  if (_td.phase !== 'live') return;
  var now = tdClock(); if (now < _td.goAt || now > _td.endAt) return;
  var cap = Math.floor((now - _td.goAt - 120) / 1000 * (_td.maxTps || 12)) + 3;
  var pad = tdEl('tdPad'), wrap = tdEl('tdPadWrap');
  var phys = _td.useStamps ? _td.stamps.length : _td.taps;
  if (phys >= cap) { if (pad) { pad.classList.add('slow'); setTimeout(function(){ pad.classList.remove('slow'); }, 120); } return; }
  var mult = (_td.boost && now < _td.boost.until) ? _td.boost.level : 1; _td.taps += mult;
  var r = pad.getBoundingClientRect();
  if (_td.useStamps) { _td.stamps.push(Math.round(now)); _td.pos.push(Math.round(ev.clientX - r.left), Math.round(ev.clientY - r.top)); _td.ptype = ev.pointerType || ''; tdKick(); }
  try { if (navigator.vibrate) navigator.vibrate(5); } catch (e) {}
  if (pad) { pad.classList.add('hit'); clearTimeout(pad._t); pad._t = setTimeout(function(){ pad.classList.remove('hit'); }, 60); }
  if (wrap) {
    var i = document.createElement('i'); i.className = 'td-rip';
    i.style.left = (ev.clientX - r.left) + 'px'; i.style.top = (ev.clientY - r.top) + 'px'; pad.appendChild(i);
    if (pad.querySelectorAll('.td-rip').length > 10) pad.removeChild(pad.querySelector('.td-rip'));
    setTimeout(function(){ if (i.parentNode) i.parentNode.removeChild(i); }, 520);
  }
  tdPlusFly(ev.clientX, ev.clientY, mult);
  var m = tdEl('tdMyN'); if (m) { m.textContent = String(_td.taps); m.classList.remove('bump'); void m.offsetWidth; m.classList.add('bump'); }
}

/* ---- the result ---- */
function tdRenderResult(main){
  var v = _td.result || {}, res = v.result, w = res === 'win', d = res === 'draw';
  var title = w ? 'You won!' : d ? 'It\'s a draw' : 'You lost', amt = w ? '+' + tdMoney(v.net) : d ? '0' : '-' + tdMoney(Math.abs(v.net));
  var sub = v.flag ? (d ? 'Auto-tapping was detected on both sides, so the entry fees went back.' : 'Auto-tapping was detected on your side, so this duel was lost.') : w ? 'Your earnings are in your wallet.' : d ? 'Same number of taps. Your entry fee went back to your wallet.' : 'So close. Take your revenge.';
  var conf = ''; if (w) for (var i = 0; i < 34; i++) conf += '<i style="--x:' + Math.round(Math.random() * 100) + '%;--r:' + Math.round(Math.random() * 720 - 360) + 'deg;--d:' + (Math.random() * .7).toFixed(2) + 's;--t:' + (2.2 + Math.random() * 1.6).toFixed(2) + 's;--c:' + ['#ffb000', '#2de2ff', '#ff4d8d', '#52f0a5', '#fff'][i % 5] + '"></i>';
  var bal = Number((S.acct || {}).walletBalance) || 0, t = ((_td.cfg || {}).tiers || [])[_td.tier], can = t ? bal + 0.5 >= t.stake : false;
  var tot = (v.myTaps || 0) + (v.oppTaps || 0), pm = tot ? Math.round(100 * v.myTaps / tot) : 50;
  main.innerHTML = '<div class="td-res ' + (w ? 'w' : d ? 'd' : 'l') + '"><div class="td-conf">' + conf + '</div>'
    + '<div class="td-medal">' + (w ? TD_ICON.trophy : d ? TD_ICON.flag : TD_ICON.bolt) + '</div><h2>' + title + '</h2><p>' + sub + '</p>'
    + '<div class="td-amt ' + (w ? 'g' : d ? '' : 'r') + '"><small>' + CUR + '</small><b id="tdAmt">' + amt + '</b></div>'
    + '<div class="td-score"><div>' + tdAvatar('you', 'me') + '<small>You</small><b>' + (v.myTaps || 0) + '</b></div><div class="td-sbar"><i style="width:' + pm + '%"></i></div><div>' + tdAvatar((v.opp || {}).tag, 'opp') + '<small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTaps || 0) + '</b></div></div>'
    + '<div class="td-newbal"><small>Wallet balance</small><b>' + CUR + ' ' + tdMoney(bal) + '</b></div>'
    + '<button type="button" class="td-cta" onclick="tdAgain()">' + TD_ICON.bolt + '<span>' + (can ? 'Play again' : 'Back to lobby') + '</span></button>'
    + '<button type="button" class="td-btn alt" onclick="tdLobby()">Back to lobby</button></div>';
  try { if (navigator.vibrate) navigator.vibrate(w ? [30, 40, 30, 40, 60] : 30); } catch (e) {}
  if (w) tdCountUp(tdEl('tdAmt'), Number(v.net) || 0, '+');
}
function tdCountUp(el, to, sign){
  if (!el || !to) return; var t0 = Date.now(), dur = 900;
  (function step(){ var k = Math.min(1, (Date.now() - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = sign + tdMoney(Math.round(to * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); })();
}
window.tdLobby = async function(){ _td.seat = null; _td.phase = 'lobby'; _td.taps = 0; await loadDuelConfig(true); tdRender(); };
window.tdAgain = async function(){
  var t = ((_td.cfg || {}).tiers || [])[_td.tier], bal = Number((S.acct || {}).walletBalance) || 0;
  await tdLobby(); if (t && bal + 0.5 >= t.stake) tdJoin();
};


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
function signedOut() { if (window.fbAuth && window.fbAuth.currentUser) window.fbSignOut(); }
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
  payHome: function () { S.pay = null; tab('home'); }, payBack: function () { S.pay = null; back(); }
};
A.tdBack = function(){ window.tdBack(); };
A.tdRulesClose = function(){ tdRules(false); };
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
  if (!user) { try { tdReset(); } catch (_) {} S.uid = ''; S.acct = null; S.welcomed = false; S.stack = []; S.tx = S.wl = S.team = S.dr = null; S.members = {}; S.banks = []; S.sel = {}; S.pay = null; S.ready = false;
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

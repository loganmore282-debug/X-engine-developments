
/* ---------- AUTH ---------- */
/* the show / hide eye inside every password field */
function eyeBtn() { return '<button type="button" class="eye" data-a="eye" aria-label="Show password" aria-pressed="false"><span class="e1">' + ic('eye') + '</span><span class="e2">' + ic('eyeoff') + '</span></button>'; }
var ph9 = function (s) { return String(s || '').replace(/\D/g, ''); };
var BOLT = '<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(-13 24 34)"><rect x="9" y="13" width="26" height="36" rx="5" fill="#fff6dc" stroke="#7a3d00" stroke-width="1.8"/></g><g transform="rotate(11 40 32)"><rect x="25" y="11" width="27" height="38" rx="5" fill="#ffc21f" stroke="#7a3d00" stroke-width="1.8"/><path d="M38.5 19c-3.4 5.2-9 7.6-9 12.2a4.4 4.4 0 0 0 7.6 3c-.1 2.4-.8 4-2 5.8h6.8c-1.2-1.8-1.9-3.4-2-5.8a4.4 4.4 0 0 0 7.6-3c0-4.6-5.6-7-9-12.2Z" fill="#7a3d00"/></g></svg>';
function authForm(kind) {
  var reg = kind === 'reg', p = reg ? 'r' : 'l', code = new URLSearchParams(location.search).get('code') || '';
  var f = function (id, ph, type) { return '<div class="f"><input id="' + p + '_' + id + '" type="' + (type || 'text') + '" placeholder="' + ph + '" ' + (type === 'password' ? 'name="' + (id === 'pw2' ? 'password2' : 'password') + '" ' : '') + 'autocomplete="' + (type === 'password' ? (reg ? 'new-password' : 'current-password') : 'off') + '"' + (id === 'ic' && code ? ' value="' + esc(code) + '"' : '') + '>' + (type === 'password' ? eyeBtn() : '') + '</div>'; };
  var phone = '<div class="f em"><input id="' + p + '_ph" name="username" type="email" inputmode="email" maxlength="120" placeholder="Email address" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false"></div>';
  return '<div class="au ' + (reg ? 'reg' : 'log') + '" id="au_' + p + '"><div class="hero"><i class="g1"></i><i class="g2"></i><div class="mark">' + BOLT + '</div><div class="nm">' + esc(brandNow()) + '</div><div class="sb">' + (reg ? 'Create your account and start winning' : 'Play every card first. Take the pot.') + '</div></div>' +
    '<form class="form" id="aform_' + p + '" method="post" action="#" autocomplete="on" novalidate><div class="title">' + (reg ? 'Register' : 'Log in') + '</div>' +
    phone + f('pw', 'Enter password', 'password') + (reg ? f('pw2', 'Re-enter password', 'password') + f('ic', 'Enter invitation code' + (S.s.referralRequired === false ? ' (optional)' : '')) : '') +
    '<input class="tdx" name="tdx_' + p + '" tabindex="-1" autocomplete="off" aria-hidden="true">' +
    '<button class="go" data-a="' + (reg ? 'doReg' : 'doLogin') + '">' + (reg ? 'Register' : 'Log in') + '</button>' +
    '<a class="lnk" data-a="' + (reg ? 'toLogin' : 'toReg') + '">' + (reg ? 'Already have an account? Log in' : 'No account yet? Register') + '</a></form></div>';
}
/* A real <form> with a "username" field and a "password" field is what lets the phone offer the saved accounts when the PHONE box is tapped, and offer to save the login afterwards. The page itself never navigates: the button's own action does the work. */
document.addEventListener('submit', function (e) { var t = e.target; if (t && t.id && /^aform_/.test(t.id)) e.preventDefault(); }, true);
function showAuth(kind) {
  _pageKey = '';   // the next page after signing in arrives with its entrance again
  var nh0 = document.getElementById('tdnav'); if (nh0) { nh0.hidden = true; nh0.innerHTML = ''; }
  S.ready = true; S.auth = kind === 'reg' ? 'reg' : 'log'; S.stack = []; document.body.dataset.page = S.auth;
  if (!$('#au_l')) { app.innerHTML = authForm('log') + authForm('reg'); }
  $('#au_l').classList.toggle('hide', S.auth !== 'log'); $('#au_r').classList.toggle('hide', S.auth !== 'reg');
  window.scrollTo(0, 0); hideLoader();
  window._tdFormAt = Date.now();   // (the human check reads how long the form has been on screen)
  try { var nt = sessionStorage.getItem('td_notice'); if (nt) { sessionStorage.removeItem('td_notice'); setTimeout(function () { toast(nt); }, 350); } } catch (_) {}   // why the login screen is back (a reset at noon or midnight, or a login ended elsewhere)
  if (lockInfo()) authLockTick();
}
/* ---------- the human check: an animated shield while the phone solves the little puzzle the server sent ---------- */
window.addEventListener('td-human', function (ev) {
  var d = ev.detail || {}, el = document.getElementById('hc');
  if (!d.on) { if (el) { el.classList.remove('show'); setTimeout(function () { var x = document.getElementById('hc'); if (x && !x.classList.contains('show')) x.remove(); }, 450); } return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'hc'; el.setAttribute('role', 'status');
    el.innerHTML = '<div class="hc-card"><div class="hc-shield"><i></i><i></i><i></i><svg viewBox="0 0 24 24"><path class="sh" d="M12 2.6 19.6 5.4v5.7c0 4.7-3.2 8.8-7.6 10.3-4.4-1.5-7.6-5.6-7.6-10.3V5.4L12 2.6z"/><path class="ck" d="M8.3 12.3l2.7 2.7 4.9-5.4"/></svg><b class="scan"></b></div><h4>Checking that you are human</h4><p>One moment. This keeps bots out.</p><div class="hc-bar"><i></i></div></div>';
    document.body.appendChild(el); void el.offsetWidth;
  }
  el.classList.add('show');
  if (d.ok) { el.classList.add('ok'); el.querySelector('h4').textContent = 'You are verified'; el.querySelector('p').textContent = 'Welcome in.'; }
  else { el.classList.remove('ok'); el.querySelector('h4').textContent = 'Checking that you are human'; el.querySelector('p').textContent = 'One moment. This keeps bots out.'; }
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
    var o = lockInfo(), typed = idKey(inp ? inp.value : '');
    var mine = o && (o.scope === 'network' || !o.phone || idKey(o.phone) === typed || !typed);
    if (!b.dataset.t) b.dataset.t = (b.classList.contains('ld') ? 'Log in' : b.textContent);
    if (!o) { clearInterval(_lockT); try { localStorage.removeItem('td_lock'); } catch (_) {} b.disabled = false; b.classList.remove('locked'); b.textContent = b.dataset.t; return; }
    if (!mine) { b.disabled = false; b.classList.remove('locked'); b.textContent = b.dataset.t; return; }   // a different email is not locked
    var left = Math.ceil((o.until - Date.now()) / 1000);
    b.disabled = true; b.classList.add('locked'); b.textContent = 'Try again in ' + Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2);
  };
  run(); _lockT = setInterval(run, 1000);
}
function refreshAuth() { var ic = $('#r_ic'); if (ic && !ic.value) ic.placeholder = 'Enter invitation code' + (S.s.referralRequired === false ? ' (optional)' : ''); var n = document.querySelectorAll('.au .hero .nm'); n.forEach(function (x) { x.textContent = brandNow(); }); }
/* a login is an email address (lower-case, no spaces). Accounts made before the change were made with a phone number: those can still be typed on the Log in screen. */
var EMAIL_OK = /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
function idKey(v) { v = String(v || '').trim().toLowerCase(); return v.indexOf('@') >= 0 ? v : localPhone(v); }
function emailCheck(raw, form, id, loginOnly) {
  var v = String(raw || '').replace(/\s+/g, '').toLowerCase();
  if (!v) { authToast('Please enter your email address', form); return null; }
  if (v.indexOf('@') < 0 && loginOnly) {   // an old account: the phone number it was made with
    var d = ph9(v); if (d.indexOf('256') === 0) d = d.slice(3); if (d.charAt(0) === '0') d = d.slice(1);
    if (d.length === 9 && d.charAt(0) === '7') { var i0 = $('#' + id); if (i0) i0.value = d; return '+256' + d + '@tapduel.app'; }
  }
  if (v.length > 120 || /\.\./.test(v) || !EMAIL_OK.test(v)) { authToast('Enter a valid email address, like name@example.com', form); return null; }
  var inp = $('#' + id); if (inp) inp.value = v;
  return v;
}
var _authBusy = false, _regBusy = false;
function busyBtn(sel, on, word) {
  var b = $(sel); if (!b) return;
  if (on) { b._was = b.innerHTML; b._word = word || 'Processing'; b.textContent = b._word; b.classList.add('ld'); }
  else { b.classList.remove('ld'); if (b._was != null) { if (b.textContent === b._word) b.innerHTML = b._was; b._was = null; } }   // the old label comes back, unless something (the lock countdown) has already written a new one
}
async function doLogin() {
  if (_authBusy) return; var form = $('#aform_l'), d = emailCheck($('#l_ph').value, form, 'l_ph', true); if (!d) return;
  var pw = $('#l_pw').value; if (!pw) { authToast('Please enter your password', form); return; }
  _authBusy = true; busyBtn('#au_l .go', true, 'Logging in');
  try { await window.fbSignIn(d, pw); }
  catch (e) { if (e && e.code === 'auth/too-many-requests' && e.retryAfterSec > 0) authLock(e.retryAfterSec, e.scope, d.replace(/@tapduel\.app$/, '')); authToast(e && e.code === 'auth/too-many-requests' ? (e.message && e.retryAfterSec ? e.message : 'Too many attempts. Try again later') : e && e.code === 'auth/network-request-failed' ? 'Network error. Please try again.' : e && e.code === 'auth/old-password' ? 'That is your previous password. Use the new password you were given.' : 'Incorrect email or password', form); if (e && (e.code === 'auth/invalid-credential' || e.code === 'auth/old-password')) { var pwi = $('#l_pw'); if (pwi) { pwi.value = ''; try { pwi.focus(); } catch (_) {} } } }
  finally { _authBusy = false; busyBtn('#au_l .go', false); }
}
async function doReg() {
  if (_authBusy) return; var form = $('#aform_r'), d = emailCheck($('#r_ph').value, form, 'r_ph', false); if (!d) return;
  var pw = $('#r_pw').value, pw2 = $('#r_pw2').value, ic2 = $('#r_ic').value.trim();
  if (!pw) { authToast('Please enter your password', form); return; }
  if (pw.length < 6) { authToast('Password must be at least 6 characters', form); return; }
  if (pw !== pw2) { authToast('Passwords do not match', form); return; }
  if (!ic2 && S.s.referralRequired !== false) { authToast('Invitation code is required', form); return; }
  _authBusy = true; _regBusy = true; busyBtn('#au_r .go', true, 'Registering');
  try {
    var made;
    try { made = await window.fbCreateUser(d, pw, { referralCode: ic2, registerNow: true }); }   // signs up AND registers in one trip
    catch (e) { authToast(e && e.code === 'auth/email-already-in-use' ? 'This email is already registered. Please log in instead.' : e && e.code === 'auth/invalid-email' ? 'Enter a valid email address, like name@example.com' : e && e.code === 'auth/weak-password' ? 'Password must be at least 6 characters' : e && e.code === 'auth/too-many-requests' ? 'Too many attempts. Try again later' : e && e.code === 'ps/bad-referral' ? 'That invitation code is not valid' : e && e.code === 'ps/referral-required' ? 'Invitation code is required' : e && e.code === 'auth/network-request-failed' ? 'Network error. Please try again.' : (e && e.message) || 'Registration failed. Please try again.', form); _regBusy = false; return; }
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

/* ---------- HOME: balance, Deposit and Withdraw, Service and Channel, then the game lobby ---------- */
PAGES.home = {
  html: function () {
    var b = money(bal()), svc = serviceLink(), chn = channelLink();
    return '<div class="home"><div class="top"><div class="lg"><span class="lgi">' + BOLT + '</span><b>' + esc(brandNow()) + '</b></div><button class="rl" data-a="tdRules">' + ic('i_rules') + '<span>Rules</span></button></div>' +
      '<div class="bc"><div class="bl">My balance</div><div class="ba"' + fitStyle(b, 66, 560) + '>' + b + '</div>' +
      '<div class="bb"><button class="dp" data-a="go" data-v="deposit">' + ic('i_depo') + '<span>Deposit</span></button><button class="wd" data-a="go" data-v="withdraw">' + ic('i_wd') + '<span>Withdraw</span></button></div></div>' +
      '<div class="two"><button class="tl' + (svc ? '' : ' off') + '" data-a="svc">' + ic('i_cs') + '<div><b>Service</b><span>Talk to our team</span></div></button><button class="tl' + (chn ? '' : ' off') + '" data-a="chn">' + ic('i_chan') + '<div><b>Channel</b><span>News and winners</span></div></button></div>' +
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
    var a = S.acct || {}, t = S.team || {}, code = String(a.referralCode || '').toLowerCase(), url = shareUrl(code), rt = t.commRates || { l1: setting('refDepL1', 10), l2: setting('refDepL2', 5), l3: setting('refDepL3', 1) }, tm = t.team || { l1: 0, l2: 0, l3: 0 }, lc = t.levelCommission || { l1: 0, l2: 0, l3: 0 };
    var lv = function (n) { var k = 'l' + n; return '<div class="lv"><div class="n">LV' + n + '</div><div class="c"><div><b>' + rt[k] + '%</b><span>Reward</span></div><div><b>' + (tm[k] || 0) + '</b><span>Players</span></div><div><b' + fitStyle(money(lc[k] || 0), 34, 170) + '>' + money(lc[k] || 0) + '</b><span>Earned</span></div></div></div>'; };
    var tot = money(t.teamCommission || 0);
    return '<div class="pg tm">' + '<div class="tm-h"><b>My Team</b><span>Invite players and earn from their first deposit</span></div>' +
      '<div class="inv"><div class="l1">Your invitation code</div><div class="cdrow"><div class="cd">' + esc(code || '------') + '</div><button class="mini" data-a="copy" data-v="' + esc(code) + '" data-m="Invitation code copied">' + ic('copy') + '<span>Copy</span></button></div>' +
      '<div class="l1">Your invitation link</div><div class="lkrow"><div class="lk">' + esc(url) + '</div><button class="mini" data-a="lkCopy">' + ic('copy') + '<span>Copy</span></button></div>' +
      '<button class="shr" data-a="share">' + ic('share') + '<span>Share with friends</span></button></div>' +
      '<div class="st-p"><div data-a="go" data-v="teamRec"><span>Total players</span><b>' + (t.totalTeam || 0) + '</b></div><div data-a="go" data-v="teamRec"><span>Total rewards</span><b' + fitStyle(tot, 44, 280) + '>' + tot + '</b></div></div>' +
      '<div class="tl-h"><b>TEAM LEVELS</b><span>Rewards from their first deposit</span></div>' + lv(1) + lv(2) + lv(3) +
      '<div class="tm-n">When a player you invited makes their first deposit' + (t.minGames > 0 ? ' and has played ' + t.minGames + (t.minGames === 1 ? ' game' : ' games') : '') + ', you receive ' + rt.l1 + '% of that deposit. Players invited by your players pay you ' + rt.l2 + '%, and the next level ' + rt.l3 + '%. It is paid once for each player, added to your balance, and can be withdrawn.</div><div class="pad"></div></div>' + nav();
  },
  after: function (a, top) { if (!top) return; S.shLabel = shareLabel(); loadTeam().then(function () { if (cur().name === 'team' && !busyInput()) draw(); }); }
};
function trDate(ms) { var d = new Date(Number(ms) || 0); if (!ms) return ''; var p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
function maskAcct(x) { var d = String(x.phoneRef || x.phoneMasked || '').replace(/\D/g, ''); return d.length >= 4 ? '******' + d.slice(-4) : (x.phoneMasked || ''); }
PAGES.teamRec = {
  html: function (lv) {
    lv = lv || S.tl || 1; S.tl = lv; var m = S.members[lv], rows = m ? m.map(function (x) { return '<div class="rrow"><div class="a"><b>' + esc(maskAcct(x)) + '</b><span>' + esc(trDate(Date.parse(x.createdAt) || 0)) + '</span></div><div class="m">' + money(x.deposited || 0) + '</div></div>'; }).join('') : '';
    return '<div class="pg">' + hdr('Team Records') + '<div class="tabs">' + [1, 2, 3].map(function (n) { return '<button class="' + (n === lv ? 'on' : '') + '" data-a="tlv" data-v="' + n + '">Level ' + n + '</button>'; }).join('') + '</div>' +
      '<div class="sm2"><div><span>Players</span><b>' + (m ? m.length : 0) + '</b></div></div>' + (m ? (rows ? rows + empty() : emptyArt('rec', 'No players yet')) : '<div class="nomore"><i class="spk"></i></div>') + '</div>';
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
  return '<span class="rav">' + ic('i_user') + (src ? '<img alt="" loading="lazy" src="' + esc(src) + '" onerror="this.remove()">' : '') + '</span>';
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
    var meBar = !d ? '' : me ? '<div class="rk-me">' + rkBadge(me.rank, me.over) + rkAvatar({}, true) + '<div class="rt"><b>Your rank</b><span>' + fmt(me.wins) + (me.wins === 1 ? ' win' : ' wins') + ' &middot; ' + fmt(me.played) + (me.played === 1 ? ' game' : ' games') + '</span></div><div class="rw"><small>Points</small><b>' + fmt(me.pts) + ' pts</b></div><button data-a="rkMe" aria-label="Show my place">' + ic('ranks') + '</button></div>'
      : '<div class="rk-me none"><div class="rt"><b>Not ranked yet</b><span>Play a game to enter the ranks</span></div></div>';
    var rows = d ? d.rows.map(function (r) {
      return '<div class="rk-row' + (r.me ? ' me' : '') + (r.rank <= 3 ? ' top t' + r.rank : '') + '">' + rkBadge(r.rank, false) + rkAvatar(r, r.me) + '<div class="rt"><b>' + esc(r.phone) + (r.me ? ' <i>You</i>' : '') + '</b><span>' + fmt(r.wins) + (r.wins === 1 ? ' win' : ' wins') + ' &middot; ' + fmt(r.played) + (r.played === 1 ? ' game' : ' games') + '</span></div><div class="rw"><small>Points</small><b>' + fmt(r.pts) + ' pts</b></div></div>';
    }).join('') : '';
    var first = d ? d.batch * d.size + 1 : 0, last = d ? Math.min(d.total, (d.batch + 1) * d.size) : 0;
    var sizes = (d ? d.sizes : [100, 200, 500, 1000]).map(function (n) { return '<button class="' + (n === k.size ? 'on' : '') + '" data-a="rkSize" data-v="' + n + '">' + fmt(n) + '</button>'; }).join('');
    var pager = d && d.total ? '<div class="rk-pg"><button data-a="rkPrev"' + (d.batch <= 0 ? ' disabled' : '') + ' aria-label="Previous">' + ic('back') + '</button><div><b>' + fmt(first) + ' - ' + fmt(last) + '</b><span>of ' + fmt(d.total) + ' players' + (d.total >= d.max ? ' (top ' + fmt(d.max) + ')' : '') + '</span></div><button data-a="rkNext"' + (d.batch >= d.pages - 1 ? ' disabled' : '') + ' aria-label="Next">' + ic('chev') + '</button></div>' : '';
    var body = !d ? (k.err ? '<div class="nomore">' + esc(k.err) + '</div>' : '<div class="nomore"><i class="spk"></i></div>') : d.total ? rows : '<div class="nomore">No one is ranked yet. Win a game to take rank 1.</div>';
    var ctl = d && !d.total ? '' : '<div class="rk-sz"><span>Show</span>' + sizes + '</div>' + pager;
    return '<div class="pg rk"><div class="rk-h"><b>Ranks</b><span>The best players, by their points (pts)</span></div>' + (meBar ? '<div class="rk-stk">' + meBar + '</div>' : '') + ctl +
      '<div class="rk-list">' + body + '</div>' + (d && d.total > 5 ? pager : '') + '<div class="pad"></div>' + nav() + '</div>';
  },
  after: function (a, top) { rkStuck(); if (!top) return; loadRanks(S.rk && S.rk.d && S.rk.d.me ? 'me' : 0); }
};

/* ---------- ACCOUNT ---------- */
PAGES.account = {
  html: function () {
    var a = S.acct || {}, p = String(a.phone || ''), disp = p.replace(/^\+(\d{3})(\d+)$/, '+$1 $2'), row = function (act, v, icon, label) { return '<button data-a="' + act + '" data-v="' + v + '"><span class="i">' + ic(icon) + '</span><span class="t">' + label + '</span><span class="c">' + ic('chev') + '</span></button>'; };
    var w = (S.hist && S.hist.won) || 0;
    return '<div class="mn"><div class="u"><button class="av" data-a="photo" aria-label="Change profile photo">' + (a.photo ? '<img alt="" src="' + esc(a.photo) + '">' : ic('i_user')) + '<i class="cam">' + ic('camera') + '</i></button><div class="pi"><div class="ph">' + esc(disp) + '</div><div class="id">ID ' + esc(a.publicId || '') + '</div>' + (a.photo ? '<button class="rmp" data-a="photoDel">Remove photo</button>' : '<button class="rmp" data-a="photo">Add a photo</button>') + '</div></div>' +
      '<div class="mt-mypts" data-a="go" data-v="ranks" role="button" tabindex="0"><span>My points</span><b>' + fmt(a.duelPts || 0) + ' pts</b></div><div class="wl"><div><span>Balance</span><b' + fitStyle(money(bal()), 34, 280) + '>' + money(bal()) + '</b></div><div><span>Total earned</span><b' + fitStyle(money(income()), 34, 280) + '>' + money(income()) + '</b></div></div>' +
      '<div class="ab"><button class="dp" data-a="go" data-v="deposit">' + ic('i_depo') + '<span>Deposit</span></button><button class="wd" data-a="go" data-v="withdraw">' + ic('i_wd') + '<span>Withdraw</span></button></div>' +
      '<div class="menu"><h5>Records</h5>' + row('go', 'duels', 'i_duel', 'Matatu history') + row('go', 'balance', 'i_bal', 'Balance records') + row('go', 'depositRec', 'i_depo', 'Deposit records') + row('go', 'withdrawRec', 'i_wd', 'Withdrawal records') + '</div>' +
      '<div class="menu"><h5>Help</h5>' + row('go', 'messages', 'i_msg', 'Messages' + (S.msgs && S.msgs.some(function (x) { return !x.read; }) ? ' <i class="dot"></i>' : '')) + row('go', 'cs', 'i_cs', 'Customer service') + row('go', 'about', 'i_about', 'About us') + row('go', 'rules', 'i_rules', 'Rules') + row('go', 'chpw', 'i_chpw', 'Change password') + '</div>' +
      '<button class="lo" data-a="logout">' + ic('logout') + '<span>Log out</span></button><div class="pad"></div></div>' + nav();
  },
  after: function (a, top) { if (top) loadAccount().then(function () { if (cur().name === 'account' && !busyInput()) draw(); }); }
};

/* ---------- RECORDS ---------- */
var INCOME_NAME = { welcome_bonus: 'Welcome Reward', commission: 'Team Reward', tapduel_win: 'Game earnings', withdrawal_reward: 'Withdrawal reward', tapduel_stake: 'Game entry fee', tapduel_refund: 'Entry fee returned', tournament_fee: 'Tournament joining fee', tournament_win: 'Tournament prize', tournament_refund: 'Joining fee returned', admin_credit: 'Balance Adjustment', admin_debit: 'Balance Adjustment', deposit: 'Deposit', withdraw: 'Withdrawal' };
function txName(t) { return INCOME_NAME[t.type] || String(t.description || t.type || 'Record'); }
PAGES.balance = {
  html: function () {
    var rows = S.tx ? S.tx.filter(function (t) { return t.status !== 'pending' && t.status !== 'failed'; }).map(function (t) { var n = Number(t.amount) || 0; return '<div class="rrow"><div class="a"><b>' + esc(txName(t)) + '</b><span>' + esc(dateOf(t)) + '</span></div><div class="m ' + (n < 0 ? 'neg' : 'pos') + '">' + (n < 0 ? '-' : '+') + money(Math.abs(n)) + '</div></div>'; }).join('') : null;
    return '<div class="pg">' + hdr('Balance Records') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : rows ? rows + empty() : emptyArt('rec', 'No balance records')) + '</div>';
  },
  after: function (a, top) { if (!top) return; loadTx().then(function () { if (cur().name === 'balance' && !busyInput()) draw(); }); }
};
var WST = { Successful: 'ok', Failed: 'no', Processing: 'pn' };
PAGES.withdrawRec = {
  html: function () {
    var rows = S.wl ? S.wl.map(function (x) { var c = WST[x.status] || 'pn'; return '<div class="wr"><div class="a1"><span>' + esc(x.ref) + '</span><span class="' + c + '">' + esc(x.status) + '</span></div>' + kv('Amount', money(x.amount)) + kv('Received', money(x.received)) + kv('Date', esc(x.date + ' ' + x.time)) + '</div>'; }).join('') : '';
    return '<div class="pg">' + hdr('Withdrawal Records') + (S.wl ? (rows ? rows + empty() : emptyArt('rec', 'No withdrawal records')) : '<div class="nomore"><i class="spk"></i></div>') + '</div>';
  },
  after: function (a, top) { if (!top) return; loadWl().then(function () { if (cur().name === 'withdrawRec' && !busyInput()) draw(); }); }
};
function kv(k, v) { return '<div class="k"><span>' + k + '</span><span>' + v + '</span></div>'; }
PAGES.depositRec = {
  html: function () {
    var lab = { success: ['Successful', 'ok'], failed: ['Failed', 'no'], progress: ['In Progress', 'pn'] };
    var rows = S.dr ? S.dr.map(function (t) { var s = lab[t.state] || lab.progress; return '<div class="wr"><div class="a1"><span>' + esc(t.no) + '</span><span class="' + s[1] + '">' + s[0] + '</span></div>' + kv('Amount', money(t.amount)) + kv('Date', esc(trDate(t.at))) + '</div>'; }).join('') : null;
    return '<div class="pg">' + hdr('Deposit Records') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : rows ? rows + empty() : emptyArt('rec', 'No deposit records')) + '</div>';
  },
  after: function (a, top) { if (!top) return; loadDr().then(function () { if (cur().name === 'depositRec' && !busyInput()) draw(); }); }
};
PAGES.duels = {
  html: function () {
    var h = (_td.cfg && _td.cfg.history) || null;
    var rows = h ? h.map(function (x) { var cls = x.result === 'win' ? 'w' : x.result === 'lose' ? 'l' : 'd', word = x.result === 'win' ? 'WIN' : x.result === 'lose' ? 'LOSS' : 'DRAW', amt = x.result === 'draw' ? '0' : (x.net > 0 ? '+' : '-') + fmt(Math.abs(x.net)); return '<div class="td-h ' + cls + '"><span class="td-hc">' + word + '</span><div><b>You vs ' + esc(x.tag || 'Player') + '</b><small>' + mtHistNote(x) + '</small></div><em>' + amt + '</em></div>'; }).join('') : null;
    return '<div class="pg">' + hdr('Matatu History') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : rows ? '<div class="td-hist pad2">' + rows + '</div>' : emptyArt('rec', 'No Matatu history')) + '</div>';
  },
  after: function (a, top) { if (top) loadDuelConfig(true).then(function () { if (cur().name === 'duels') draw(); }); }
};

/* ---------- TEXT PAGES, SERVICE, PASSWORD ---------- */
function sizeCss(key, d) { var n = Math.max(14, Math.min(80, Number(setting(key, d)) || d)); return 'font-size:' + U(n) + ';line-height:1.55'; }
function textPage(title, key, dflt, sizeKey) { return '<div class="pg">' + hdr(title) + '<div class="rg-t" id="rg_t" style="' + sizeCss(sizeKey, 26) + '">' + rich(setting(key, '') || dflt) + '</div></div>'; }
PAGES.about = { html: function () { return textPage('About us', 'aboutText', brandNow() + ' is the Matatu card game for two. Pick an entry fee, meet a real opponent, and the first to play all their cards takes the pot.', 'aboutSize'); } };
PAGES.rules = { html: function () { return textPage('Rules', 'rulesText', '1. One person may register one account.\n\n2. A game is between two real players with the same entry fee. The table starts empty: the player who goes first (picked by chance) plays any card from their hand and the other player answers it by suit or number. The first to play all their cards takes the whole pot. If the game is cut, or runs past its time or turn limit, the lower card total wins.\n\n3. A player who is too slow has a card played for them. Missing several turns in a row loses the game.\n\n4. Withdrawals are processed in 1 to 5 minutes.\n\n5. Cheating, using more than one account, or playing against yourself or a friend to move money leads to the account being closed.', 'rulesSize'); } };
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
    return '<div class="pg">' + hdr('Messages') + (rows === null ? '<div class="nomore"><i class="spk"></i></div>' : rows + (S.msgs.length ? '' : emptyArt('msg', 'No messages'))) + '</div>';
  },
  after: function (a, top) { if (!top) return; loadMsgs().then(function () { if (cur().name === 'messages') { draw(); (S.msgs || []).filter(function (x) { return !x.read; }).forEach(function (x) { api('/messages/read', { messageId: x.id }); x.read = true; }); } }); }
};

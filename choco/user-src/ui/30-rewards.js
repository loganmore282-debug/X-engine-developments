// ═══════════════════════════════════════════════════════════════════════════
// PROFILE and REWARDS (Daily Lucky Draw)   (design: profile.html, rewards.html, rewards-winners.html)
// ═══════════════════════════════════════════════════════════════════════════
function profileName(a){ return String(a.name || '').trim() || formatPhoneDisplay(a.phone) || 'Member'; }
function profileAvatar(a){
  if (a.avatar && /^(https:|data:image\/)/.test(String(a.avatar))) return '<img src="' + uiEscAttr(a.avatar) + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">';
  return uiIc('user');
}
function vipLabel(){ const v = (STATE.account || {}).vip || (STATE.vip && STATE.vip.level) || null; return v && v.level ? 'Level ' + v.level : 'Level 1'; }
uiDefine('profile', {
  nav: 'profile', title: 'Profile', swirlTop: 0,
  async load(){ await Promise.all([loadAccount(0), loadUnread(), loadSettings(20000), loadTeam(15000), loadImages()]); },
  render(){
    const a = STATE.account || {}, t = STATE.teamStats || {}, pts = Number(a.points) || 0;
    const S3 = { chart: 'earnings', 'credit-card': 'deposit', 'arrow-down': 'withdrawal', users: 'team' };
    const stat = (ic, lab, val) => '<div>' + (S3[ic] ? '<span class="s3">' + ic3Img('s-' + S3[ic]) + '</span>' : '<span class="si">' + uiIc(ic) + '</span>') + '<small>' + lab + '</small><b data-money' + (String(val).length > 11 ? ' style="font-size:' + (String(val).length > 15 ? 7.6 : String(val).length > 13 ? 8.8 : 10) + 'px"' : '') + '>' + val + '</b></div>';   // a long figure gets smaller, it never breaks in two
    const qa = (glow, pic, lab, to) => '<a href="#" onclick="uiGo(\'' + to + '\');return false;">' + ic3Tile(pic, glow) + '<span>' + lab + '</span></a>';
    const L3 = { bank: 'l-payout', gear: 'l-settings', headset: 'l-help', logout: 'l-logout' };
    const row = (tone, ic, lab, click, red) => '<a class="row" href="#" onclick="' + click + 'return false;">' + (L3[ic] ? '<span class="l3">' + ic3Img(L3[ic]) + '</span>' : '<span class="tile-ic ' + tone + ' sm">' + uiIc(ic) + '</span>') + '<div class="grow"><div class="t' + (red ? ' red' : '') + '">' + lab + '</div></div><span class="end">' + uiIc('chevron-right') + '</span></a>';
    const promo = (STATE.images && STATE.images.promo && uiUi().banners && uiUi().banners.promo) ? '' : '';
    const pointsOn = uiSet().pointsEnabled !== false;
    return { head: '<header class="topbar"><a class="brand" href="#" onclick="navigatePage(\'home\');return false;">' + uiBrandImg() + '</a><div class="topbar-actions"><a class="icon-btn red" href="#" onclick="uiGo(\'help\');return false;" aria-label="Support">' + uiIc('headset') + '</a>' + uiBellHtml('red') + '</div></header>', style: 'padding:0 0 130px',
      body: '<section class="p-head" style="margin-top:28px"><div class="avatar" style="margin-top:9px">' + profileAvatar(a) + '<a class="cam" href="#" onclick="uiGo(\'profileedit\');return false;" aria-label="Change photo">' + uiIc('camera') + '</a></div>' +
        '<div class="p-id"><div class="p-name"><span class="nm"><b>' + esc(profileName(a)) + '</b>' + uiFic('verified', 'vf') + '</span><a class="pill pill-level" href="#" onclick="uiGo(\'vip\');return false;">' + uiFic('crown-fill') + vipLabel() + '</a></div>' +
        '<div class="p-rows"><div>' + uiIc('phone') + '<span>ID: ' + esc(a.publicId || '') + '</span></div><div>' + uiIc('card-id') + '<span>Username: ' + esc(a.referralCode || '') + '</span></div>' + (a.joinedAt ? '<div>' + uiIc('calendar') + '<span>Joined: ' + uiDateShort(a.joinedAt) + '</span></div>' : '') + '</div></div></section>' +
        '<section class="card-dark wallet on-dark" style="margin-top:12px"><div class="w-head"><b>' + uiIc('wallet') + 'My Wallet</b><a href="#" onclick="uiGo(\'transactions\');return false;">View All' + uiIc('chevron-right') + '</a></div>' +
        '<div class="w-mid" style="margin-top:9px"><div class="w-amount-wrap"><div class="w-label">Available Balance</div><div class="w-amount"><span data-money data-bind="balance">' + uiMoney(a.walletBalance) + '</span><button data-eye aria-label="Show or hide balance">' + uiIc('eye') + '</button></div>' +
        (pointsOn ? '<div class="hr dotted" style="margin:10px 0 7px"></div><div class="w-label">Total Points</div><div class="w-points"><span class="coin">' + uiIc('clock') + '</span><b>' + uiNum(pts) + ' P</b><a class="btn btn-ghost-gold exch" href="#" onclick="uiGo(\'points\');return false;">Exchange' + uiIc('arrow-right') + '</a></div>' : '') + '</div>' +
        '<div class="w-btns"><a class="btn btn-red" href="#" onclick="uiGo(\'deposit\');return false;">' + uiIc('plus') + 'Deposit</a><a class="btn btn-ghost-gold" href="#" onclick="uiGo(\'withdraw\');return false;">' + uiIc('arrow-up') + 'Withdraw</a></div></div>' +
        '<div class="w-stats">' + stat('chart', 'Total Earnings', uiMoney(a.totalEarned)) + stat('credit-card', 'Total Deposit', uiMoney(a.totalDeposited)) + stat('arrow-down', 'Total Withdrawal', uiMoney(a.totalWithdrawn)) + stat('users', 'Total Team', uiNum(t.totalTeam || 0) + (Number(t.totalTeam) === 1 ? ' Member' : ' Members')) + '</div></section>' +
        '<section class="card qa-card" style="margin:16px var(--pad-profile) 0"><div class="card-title">' + ic3Glyph('bolt', 'b3') + 'Quick Access</div><div class="qa-grid">' + qa('206,30,50', 'q-team', 'My Team', 'team') + qa('46,160,90', 'q-orders', 'My Orders', 'orders') + qa('236,140,30', 'q-vip', 'VIP Level', 'vip') + qa('50,110,220', 'q-transactions', 'Transactions', 'transactions') + qa('232,84,36', 'q-gift', 'Gift Code', 'giftcode') + '</div></section>' +
        (artInfo('profilebanner') ? '<section class="promo on-dark" style="margin:16px var(--pad-profile) 0;height:155px;cursor:pointer" onclick="uiGo(\'spin\')">' + artImg('profilebanner', '', { lazy: true, style: 'width:100%;height:100%;object-fit:cover' }) + '</section>' : '<section class="promo on-dark" style="margin:16px var(--pad-profile) 0;height:155px"><img src="art/profile-banner.webp" alt="" width="366" height="155" decoding="async" loading="lazy"><div class="txt" style="width:58%"><div><small>Choco rewards</small><h3>Unwrap daily surprises</h3></div><a class="btn btn-gold btn-sm" href="#" onclick="uiGo(\'rewards\');return false;">Explore Now' + uiIc('arrow-right') + '</a></div></section>') +
        '<section class="list" style="margin:16px var(--pad-profile) 0">' + row('soft', 'bank', 'Payout account', "uiGo('bank');") + row('soft', 'gear', 'Settings', "uiGo('settings');") + row('soft', 'headset', 'Help Center', "uiGo('help');") + row('soft-red', 'logout', 'Log out', 'confirmLogout();', true) + '</section>' };
  },
  async live(){ return false === (await loadTeam(0)) ? false : undefined; },
});
window.confirmLogout = async function(){
  const ok = await uiDialog({ title: 'Log out?', text: 'You will need to sign in again to use your account.', icon: 'logout', tone: 'red', ok: 'Log out', cancel: 'Cancel' });
  if (ok) doLogout();
};

// ── REWARDS ──
var WHEEL = { tab: 'guide', rot: 0, spinning: false, rid: '' };
function wheelLabels(){
  const secs = (STATE.wheel && STATE.wheel.sections) || [];
  return secs.map(s => s.type === 'cash' ? (Number(s.amount) ? uiMoney(s.amount) : uiMoney(0)) : (uiNum(s.amount) + (Number(s.amount) === 1 ? ' Point' : ' Points')));
}
function wheelSvg(labels){
  const cx = 138, cy = 138, R = 124, n = labels.length || 1, step = 360 / n;
  const pt = (r, a) => { const t = a * Math.PI / 180; return [(cx + r * Math.sin(t)).toFixed(2), (cy - r * Math.cos(t)).toFixed(2)]; };
  let secs = '', txt = '', sep = '', pegs = '';
  labels.forEach((lab, i) => {
    const a0 = i * step, a1 = a0 + step, p0 = pt(R, a0), p1 = pt(R, a1), dark = i % 2 === 1;
    secs += '<path d="M' + cx + ' ' + cy + 'L' + p0[0] + ' ' + p0[1] + 'A' + R + ' ' + R + ' 0 0 1 ' + p1[0] + ' ' + p1[1] + 'z" fill="url(#' + (dark ? 'wd' : 'wl') + ')"/>';
    sep += '<path d="M' + cx + ' ' + cy + 'L' + p0[0] + ' ' + p0[1] + '" stroke="url(#wsep)" stroke-width="1.1" stroke-linecap="round"/>';
    const pg = pt(R - 3.4, a0); pegs += '<circle cx="' + pg[0] + '" cy="' + pg[1] + '" r="2.5" fill="url(#wpeg)" stroke="#8a5a12" stroke-width=".6"/>';
    const mid = a0 + step / 2, c = pt(88, mid), outward = Math.cos(mid * Math.PI / 180) > 0, rot = outward ? mid - 90 : mid + 90;
    const fs = lab.length > 12 ? 9.6 : lab.length > 9 ? 11 : 12.4;
    txt += '<text transform="translate(' + c[0] + ' ' + c[1] + ') rotate(' + rot.toFixed(1) + ')" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="Inter,sans-serif" font-weight="800" font-size="' + fs + '" letter-spacing=".2" data-no-i18n>' + esc(lab) + '</text>';
  });
  let bulbs = ''; const lit = ['', '']; for (let i = 0; i < 24; i++) { const q = pt(132.4, i * 15), c = ' cx="' + q[0] + '" cy="' + q[1] + '" r="'; bulbs += '<circle class="bulb"' + c + '2.7"/>'; lit[i % 2] += '<circle fill="rgba(255,226,140,.5)"' + c + '4.4"/><circle fill="#fff6d6"' + c + '2.7"/>'; }
  const layer = (cls, inner, more) => '<svg viewBox="0 0 276 276"' + (cls ? ' class="' + cls + '"' : '') + (more || '') + ' aria-hidden="true">' + inner + '</svg>';
  const defs = '<defs><linearGradient id="wrim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbe49a"/><stop offset=".28" stop-color="#e1ad4c"/><stop offset=".55" stop-color="#b98425"/><stop offset=".8" stop-color="#f0cb6c"/><stop offset="1" stop-color="#c8952f"/></linearGradient>' +
    '<radialGradient id="wl" cx="138" cy="138" r="124" gradientUnits="userSpaceOnUse"><stop offset=".2" stop-color="#bf111e"/><stop offset=".72" stop-color="#d4202e"/><stop offset="1" stop-color="#e5404a"/></radialGradient>' +
    '<radialGradient id="wd" cx="138" cy="138" r="124" gradientUnits="userSpaceOnUse"><stop offset=".2" stop-color="#6c0a13"/><stop offset=".72" stop-color="#8a0e19"/><stop offset="1" stop-color="#a51826"/></radialGradient>' +
    '<linearGradient id="wsep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1c96b" stop-opacity="0"/><stop offset=".45" stop-color="#f1c96b" stop-opacity=".55"/><stop offset="1" stop-color="#f6dc8e" stop-opacity=".9"/></linearGradient>' +
    '<radialGradient id="wpeg" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff3c2"/><stop offset="1" stop-color="#d49b32"/></radialGradient>' +
    '<radialGradient id="wgloss" cx="138" cy="60" r="150" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".09"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>';
  return '<div class="wheel-box" aria-label="Lucky wheel"><div class="rim"></div><svg viewBox="0 0 276 276" role="img">' + defs + '<circle cx="138" cy="138" r="138" fill="url(#wrim)"/><circle cx="138" cy="138" r="127.6" fill="#5a3410"/><circle cx="138" cy="138" r="126.4" fill="none" stroke="rgba(255,236,170,.6)" stroke-width=".8"/><circle cx="138" cy="138" r="137.2" fill="none" stroke="rgba(255,244,200,.7)" stroke-width=".8"/>' + bulbs + '<circle cx="138" cy="138" r="126" fill="#3a0a0a"/></svg>' + layer('lit b1', lit[0]) + layer('lit b2', lit[1]) +
    layer('wheel-rot', secs + sep + pegs + txt, ' id="wheelRot" style="transform:rotate(' + WHEEL.rot + 'deg)"') + layer('', '<circle cx="138" cy="138" r="124" fill="url(#wgloss)"/><circle cx="138" cy="138" r="124.6" fill="none" stroke="rgba(50,0,6,.55)" stroke-width="1.6"/>') +
    '<svg class="ptr" viewBox="0 0 24 30"><defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e63a47"/><stop offset=".5" stop-color="#c0121f"/><stop offset="1" stop-color="#8f0b17"/></linearGradient><radialGradient id="pc" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff3c2"/><stop offset="1" stop-color="#cf982f"/></radialGradient></defs><path d="M12 29 4.6 12.4A8 8 0 1 1 19.4 12.4z" fill="url(#pg)" stroke="#7d0813" stroke-width="1" stroke-linejoin="round"/><circle cx="12" cy="9" r="3.6" fill="url(#pc)" stroke="#8a5a12" stroke-width=".8"/></svg>' +
    '<button class="hub" id="wheelHub" onclick="wheelSpin()" aria-label="Spin the wheel">' + artImg('logo', 'logo-mark.svg', { w: 96, h: 96 }) + '<b>SPIN</b><small>1 Token</small></button></div>';
}
function wheelDrawTimeText(w){ const t = String((w && w.drawTime) || (uiSet().wheelDrawTime) || '19:00').split(':'); return uiClock(t[0], t[1]); }
function prizeGuideHtml(w){
  const secs = (w && w.sections) || [];
  const groups = {}; secs.forEach(s => { const k = s.type + ':' + s.amount; groups[k] = groups[k] || { type: s.type, amount: Number(s.amount) || 0, n: 0 }; groups[k].n++; });
  const list = Object.keys(groups).map(k => groups[k]).sort((a, b) => (a.type === b.type ? b.amount - a.amount : (a.type === 'cash' ? -1 : 1)));
  let rank = 0;
  const rows = list.map(g => { const isRank = g.type === 'cash' && g.amount > 0 && rank < 3; if (isRank) rank++; const nm = g.type === 'cash' ? uiMoney(g.amount) : uiNum(g.amount) + ' Points';
    return '<div class="prize-row"><span class="rk ' + (isRank ? 'g' + rank : '') + '">' + (isRank ? rank : uiIc('gift', 'ic-16')) + '</span><div class="grow"><div style="font-weight:700;font-size:13.5px">' + (g.amount ? nm : 'Try again') + '</div><div class="s" style="font-size:11.5px;color:var(--muted)">' + g.n + (g.n === 1 ? ' slot on the wheel' : ' slots on the wheel') + '</div></div>' + uiIc('chevron-right', 'ic-16') + '</div>'; }).join('<div class="hr" style="margin:0 14px"></div>');
  const earn = w && w.earn || {}, ways = [];
  if (earn.codes) ways.push('Token codes shared by Choco');
  if (earn.purchase && earn.purchase.minPrice) ways.push('Buy a product of ' + uiMoney(earn.purchase.minPrice) + ' or more: ' + earn.purchase.tokens + (earn.purchase.tokens === 1 ? ' token' : ' tokens'));
  if (earn.referral && earn.referral.every) ways.push('Every ' + earn.referral.every + ' friends who buy: ' + earn.referral.tokens + (earn.referral.tokens === 1 ? ' token' : ' tokens'));
  return (rows || '<p class="help-txt" style="padding:16px;margin:0">The prize list is not available yet.</p>') +
    (w && w.guide ? '<div class="hr" style="margin:0 14px"></div><div style="padding:12px 16px;font-size:12px;color:var(--ink-2);line-height:1.5;white-space:pre-line">' + linkifyText(w.guide) + '</div>' : '') +
    (ways.length ? '<div class="hr" style="margin:0 14px"></div><div style="padding:12px 16px"><b style="font-size:12px">How to get tokens</b>' + ways.map(x => '<div style="font-size:11.5px;color:var(--muted);margin-top:4px">' + x + '</div>').join('') + '</div>' : '');
}
function winnersHtml(){
  const ws = STATE.wheelWinners;
  if (!ws) return '<p class="help-txt" style="padding:16px;margin:0">Winners could not be loaded.</p>';
  if (!ws.length) return '<p class="help-txt" style="padding:16px;margin:0">No winners yet today. Be the first!</p>';
  return ws.map(w => '<div class="member"><span class="av">' + esc(String(w.name || '?').charAt(0).toUpperCase()) + '</span><div class="grow"><div style="font-weight:700;font-size:13.5px">' + esc(w.name) + '</div><div style="font-size:11.5px;color:var(--muted)">' + uiWhen(w.at) + '</div></div><b class="green" style="font-size:13px;white-space:nowrap">' + (w.type === 'cash' ? uiMoney(w.amount) : uiNum(w.amount) + ' Points') + '</b></div>').join('<div class="hr" style="margin:0 14px"></div>');
}
uiDefine('spin', {
  nav: 'spin', keepOnAccount: true, darkTop: true, theme: '#1b0c04', swirlTop: 82, title: 'Spin',
  async load(){ await Promise.all([loadWheel(0), loadUnread(), loadAccount(5000), api('/wheel/winners').then(r => { STATE.wheelWinners = r.status === 'success' ? (r.winners || []) : null; })]); },
  render(){
    const w = STATE.wheel, on = !!(w && w.enabled !== false);
    const head = uiDarkHead('<a class="icon-btn ghost sq" href="#" onclick="navigatePage(\'home\');return false;" aria-label="Back">' + uiIc('arrow-left') + '</a>', uiBrandImg(true, 'height:28px;margin:0 auto'), '<a class="icon-btn ghost" href="#" onclick="uiGo(\'redeem\');return false;" aria-label="Redeem">' + uiIc('archive') + '</a>' + uiBellHtml('ghost'));
    if (!w) return { head, style: 'padding-top:12px', body: uiLoadError() };
    const tok = Number(w.tokens) || 0, labels = wheelLabels(), cap = Number(w.dailyWinnersCap) || 0;
    return { head, style: 'padding-top:12px', scope: 1,
      body: '<div data-scope><section class="card lg lucky-hero"><div><h1 data-no-i18n>' + (LANG === 'fr' ? 'Tirage<em>du jour</em>' : 'Daily<em>Lucky Draw</em>') + '</h1><p>Use token, spin the wheel and win amazing rewards!</p></div>' + artImg('luckyhero', 'lucky-hero.svg', { w: 100, h: 90, style: 'object-fit:contain' }) + '</section>' +
        '<section class="mini-stats" style="margin-top:13px"><div class="card mini"><span class="tile-ic soft">' + uiIc('ticket') + '<span class="plus-badge">' + uiIc('plus') + '</span></span><div style="min-width:0"><small>Your Tokens</small><b id="wheelTokens">' + uiNum(tok) + '</b></div></div>' +
        '<div class="card mini"><span class="tile-ic soft">' + uiIc('clock') + '</span><div style="min-width:0"><small>Draw Time</small><b>' + wheelDrawTimeText(w) + '</b></div></div></section>' +
        (on ? '<section class="card token-card lg" style="margin-top:13px"><h4>' + uiIc('ticket') + 'Enter token to activate wheel</h4><div class="token-row"><label class="input"><input type="text" id="tokenCode" placeholder="Enter your token number" autocomplete="off" autocapitalize="characters" aria-label="Token number" data-no-i18n-ph></label><button class="btn btn-red" id="tokenBtn" onclick="wheelActivate()">Activate</button></div>' +
          '<p class="note">Note: Each token can only be used once. Token will be valid for today\'s draw only.</p></section>' + (labels.length ? wheelSvg(labels) : '') :
          '<section class="card empty" style="margin-top:13px">' + artImg('emptyticket', 'empty-ticket.svg', { w: 140, h: 120 }) + '<h3>The Lucky Draw is paused</h3><p>Please check back soon.</p></section>') +
        (on ? '<section class="card lucky-note" style="margin-top:22px"><span class="tile-ic">' + uiIc('users') + '</span><div style="min-width:0"><b>' + (cap ? cap + ' lucky users will win daily!' : 'Lucky users win every day!') + '</b><small>Rewards will be credited instantly to your account.</small></div></section>' : '') +
        '<div class="tab-flap" style="margin-top:14px" data-tabs><button class="' + (WHEEL.tab === 'guide' ? 'on' : '') + '" data-tab="guide">Prize Guide</button><button class="' + (WHEEL.tab === 'winners' ? 'on' : '') + '" data-tab="winners">Winners</button></div>' +
        '<section class="list" style="border-radius:0 18px 18px 18px"><div data-panel="guide" class="' + (WHEEL.tab === 'guide' ? '' : 'hide') + '">' + prizeGuideHtml(w) + '</div><div data-panel="winners" class="' + (WHEEL.tab === 'winners' ? '' : 'hide') + '">' + winnersHtml() + '</div></section></div>' };
  },
  mount(host){
    host.querySelectorAll('.tab-flap [data-tab]').forEach(b => b.addEventListener('click', () => { WHEEL.tab = b.getAttribute('data-tab'); }));
    const inp = host.querySelector('#tokenCode'); if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter') wheelActivate(); });
    wheelButtonState();
  },
  // The status carries a countdown (secondsToDraw) that is different on EVERY poll: compared as it is, the page counted as "changed" each tick and repainted
  // itself every few seconds (the whole page flashed). Only a real change (tokens, draw open/closed, sections, winners cap...) repaints it.
  async live(){
    if (WHEEL.spinning) return;
    // Only a change to the WHEEL ITSELF (switched on/off, sections, draw time, guide, winners cap) rebuilds the page. The things that change all the time
    // (the countdown, the token count, today's winners) are put in place without touching the rest: rebuilding made the whole page flash after every spin.
    const shape = w => JSON.stringify(['enabled', 'sections', 'drawTime', 'guide', 'dailyWinnersCap', 'earn'].map(k => (w || {})[k]));   // name what counts: a list of what does NOT count missed mySpinsToday
    const before = shape(STATE.wheel); await loadWheel(0);
    if (before !== shape(STATE.wheel)) { const t = document.getElementById('tokenCode'); return !(t && t.value) || undefined; }
    const el = document.getElementById('wheelTokens'), w = STATE.wheel; if (el && w && !WHEEL.spinning) el.textContent = uiNum(Number(w.tokens) || 0);
    wheelButtonState();
  },
});
function wheelButtonState(){
  const hub = document.getElementById('wheelHub'); const w = STATE.wheel; if (!hub || !w) return;
  hub.classList.toggle('is-off', !(Number(w.tokens) > 0) || !w.drawOpen);
}
function wheelRequestId(){
  try { const a = new Uint8Array(12); crypto.getRandomValues(a); return 'sp' + Array.prototype.map.call(a, b => ('0' + b.toString(16)).slice(-2)).join(''); } catch (_) { return 'sp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
}
window.wheelActivate = async function(){
  const inp = document.getElementById('tokenCode'), btn = document.getElementById('tokenBtn'); if (!inp || !btn || btn.disabled) return;
  const code = inp.value.trim(); if (!code) { notify('Enter your token number', null, 'err'); inp.focus(); return; }
  btn.disabled = true; const l = btn.textContent; btn.textContent = 'Checking…';
  const r = await api('/wheel/activate', { method: 'POST', body: JSON.stringify({ code }) });
  btn.disabled = false; btn.textContent = l;
  if (r.status !== 'success') { notify(r.message || 'That token could not be used', null, 'err'); return; }
  inp.value = ''; if (STATE.wheel) STATE.wheel.tokens = r.tokens; const el = document.getElementById('wheelTokens'); if (el) el.textContent = uiNum(r.tokens);
  DATA.at.wheel = 0; loadWheel(0).then(wheelButtonState);
  notify('Token activated. Spin the wheel!', null, 'ok');
};
window.wheelSpin = async function(){
  const w = STATE.wheel, hub = document.getElementById('wheelHub'); if (!w || !hub || WHEEL.spinning) return;
  if (!w.drawOpen) { notify('The draw opens at ' + wheelDrawTimeText(w), null, 'info'); return; }
  if (!(Number(w.tokens) > 0)) { notify('You need a token to spin. Enter one above.', null, 'info'); return; }
  WHEEL.spinning = true; const box = hub.closest('.wheel-box'); box.classList.add('spinning'); hub.disabled = true;
  WHEEL.rid = WHEEL.rid || wheelRequestId();
  const r = await api('/wheel/spin', { method: 'POST', body: JSON.stringify({ requestId: WHEEL.rid }) });
  if (r.status !== 'success' || typeof r.sectionIndex !== 'number') {
    if (r.code) WHEEL.rid = '';    // a definite answer: the next try is a new spin
    WHEEL.spinning = false; box.classList.remove('spinning'); hub.disabled = false;
    if (r.code === 'DRAW_NOT_OPEN') { loadWheel(0); notify('The draw opens at ' + wheelDrawTimeText(w), null, 'info'); }
    else notify(r.message || 'Could not spin. Please try again.', null, 'err');
    return;
  }
  WHEEL.rid = '';
  const wheel = document.getElementById('wheelRot'), n = (w.sections || []).length || 1, sector = 360 / n, ptr = box.querySelector('.ptr');
  const jitter = (Math.random() - .5) * sector * .6, target = ((360 - (r.sectionIndex * sector + sector / 2 + jitter)) % 360 + 360) % 360, cur = ((WHEEL.rot % 360) + 360) % 360;
  WHEEL.rot += 360 * 6 + ((target - cur) + 360) % 360;
  const angle = () => { const st = getComputedStyle(wheel).transform, v = st && st.match(/matrix\(([^)]+)\)/); if (!v) return 0; const p = v[1].split(',').map(parseFloat); return (Math.atan2(p[1], p[0]) * 180 / Math.PI + 360) % 360; };
  let last = -1, raf = 0; const watch = () => { const i = Math.floor(((360 - angle()) % 360) / sector); if (last !== -1 && i !== last && ptr) { ptr.classList.remove('kick'); void ptr.getBoundingClientRect(); ptr.classList.add('kick'); } last = i; if (WHEEL.spinning) raf = requestAnimationFrame(watch); };
  let finished = false;
  const finish = () => {
    if (finished) return; finished = true; WHEEL.spinning = false; cancelAnimationFrame(raf); box.classList.remove('spinning'); hub.disabled = false;
    if (STATE.account) { STATE.account.walletBalance = r.balance; STATE.account.points = r.points; }
    if (STATE.wheel) { STATE.wheel.tokens = r.tokens; STATE.wheel.winnersToday = (STATE.wheel.winnersToday || 0) + (r.prize && r.prize.amount ? 1 : 0); }
    const el = document.getElementById('wheelTokens'); if (el) el.textContent = uiNum(r.tokens); wheelButtonState();
    setTimeout(() => wheelResultSheet(r.prize || {}), 280);
    DATA.at = {}; api('/wheel/winners').then(x => { if (x.status === 'success') STATE.wheelWinners = x.winners || []; const p = document.querySelector('[data-panel=winners]'); if (p) p.innerHTML = winnersHtml(); });
  };
  wheel.style.transform = 'rotate(' + WHEEL.rot + 'deg)'; raf = requestAnimationFrame(watch);
  wheel.addEventListener('transitionend', ev => { if (ev.propertyName === 'transform') finish(); }, { once: true });
  setTimeout(finish, UI_REDUCED ? 60 : 5700);
};
function uiConfetti(){
  if (UI_REDUCED) return;
  const L = document.createElement('div'); L.className = 'confetti'; L.setAttribute('aria-hidden', 'true');
  const cols = ['#f6d675', '#e5424f', '#c0121f', '#fff3c2', '#eebb4a', '#8b0a16', '#ffffff'];
  for (let i = 0; i < 56; i++) { const q = document.createElement('i'), side = Math.random() * 2 - 1; q.style.setProperty('--c', cols[i % cols.length]); q.style.setProperty('--x', Math.round(side * 190) + 'px'); q.style.setProperty('--up', -Math.round(120 + Math.random() * 160) + 'px'); q.style.setProperty('--fall', Math.round(260 + Math.random() * 360) + 'px'); q.style.setProperty('--r', Math.round((Math.random() - .5) * 900) + 'deg'); q.style.setProperty('--dl', (Math.random() * .18).toFixed(2) + 's'); L.appendChild(q); }
  document.body.appendChild(L); setTimeout(() => L.remove(), 3000);
}
function wheelResultSheet(prize){
  const amt = Number(prize.amount) || 0, lose = !amt;
  const label = prize.type === 'cash' ? uiMoney(amt) : uiNum(amt) + ' Points';
  uiSheet('<div class="win-ic' + (lose ? ' lose' : '') + '">' + uiIc(lose ? 'sparkle' : 'gift') + '</div><h3>' + (lose ? 'Not this time' : 'Congratulations!') + '</h3>' + (lose ? '' : '<div class="win-amt">' + label + '</div>') +
    '<p class="sub">' + (lose ? 'No prize on this spin. Come back tomorrow with a new token.' : 'Your reward was credited instantly to your account.') + '</p><div class="btns"><button class="btn btn-red btn-lg btn-block" data-close>' + (lose ? 'Close' : 'Collect reward') + '</button></div>', { cls: 'win-sheet', id: 'winSheet' });
  if (!lose) uiConfetti();
}

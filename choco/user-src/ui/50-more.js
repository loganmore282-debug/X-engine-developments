// ═══════════════════════════════════════════════════════════════════════════
// TEAM, VIP, CHECK-IN, GIFT CODE, POINTS, REDEEM, SALARY, NOTIFICATIONS, HELP, SETTINGS, DOCUMENTS, APP DOWNLOAD
// ═══════════════════════════════════════════════════════════════════════════
function uiTile(c, ic, cls){ return '<span class="tile-ic ' + c + (cls ? ' ' + cls : '') + '">' + uiIc(ic) + '</span>'; }
function uiRow(c, ic, label, sub, click, end){ return '<a class="row" href="#" onclick="' + click + 'return false;">' + uiTile(c, ic, 'sm') + '<div class="grow"><div class="t">' + label + '</div>' + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>' + (end || '<span class="end">' + uiIc('chevron-right') + '</span>') + '</a>'; }
function uiPageError(title, retry){ return { head: uiInnerHead(title, ''), body: uiLoadError(retry) }; }

// ── TEAM ──
var TEAM = { lvl: '1' };
function teamLink(){ return shareLinkFor(); }
function teamMemberRow(m){
  const ph = m.phoneMasked || maskPhone(m.phone), initial = m.initial || String(m.phone || '?').replace(/\D/g, '').slice(-1) || '?';
  return '<div class="member"><span class="av">' + esc(initial) + '</span><div class="grow"><div style="font-weight:700;font-size:12.5px" data-no-i18n>' + esc(ph) + '</div><div style="font-size:10.5px;color:var(--muted)">' + (m.createdAt ? 'Joined ' + uiDateShort(m.createdAt) : '') + '</div></div><span class="status ' + (m.active ? 'ok' : 'wait') + '" style="font-size:9.5px">' + (m.active ? 'Active' : 'Inactive') + '</span></div>';
}
function teamPanel(l){
  const list = (STATE.teamMembers || {})[l];
  if (!list) return '<p class="help-txt" style="padding:16px;margin:0">Members could not be loaded.</p>';
  if (!list.length) return '<div style="text-align:center;padding:14px 16px">' + artImg('emptyteam', 'empty-team.webp', { w: 140, h: 120, lazy: true, style: 'width:96px;height:auto;margin:0 auto' }) + '<p class="help-txt" style="margin:0">No members at this level yet.</p></div>';
  return list.map(teamMemberRow).join('<div class="hr" style="margin:0 14px"></div>');
}
uiDefine('team', {
  title: 'My Team',
  async load(){ STATE.teamMembers = STATE.teamMembers || {}; await Promise.all([loadTeam(0), loadAccount(5000), loadVip(30000)].concat([1, 2, 3].map(l => api('/team/members?level=' + l).then(r => { STATE.teamMembers[l] = r.status === 'success' ? (r.members || []) : null; })))); },
  render(){
    const t = STATE.teamStats, a = STATE.account || {};
    const share = '<button class="icon-btn cream" onclick="shareInvite()" aria-label="Share">' + uiIc('share') + '</button>';
    if (!t) return uiPageError('My Team');
    const rates = t.commRates || {}, tm = t.team || {}, extra = (STATE.vip && STATE.vip.level && Number(STATE.vip.level.extraCommissionPct)) || 0;
    const code = a.referralCode || t.referralCode || '', link = code ? teamLink() : '';
    const lvl = (n, k) => '<button class="' + (TEAM.lvl === String(n) ? 'on' : '') + '" data-tab="' + n + '"><b>Level ' + n + '</b><small>' + (Number(rates[k]) + extra) + '% · ' + (tm[k] || 0) + '</small></button>';
    return { head: uiInnerHead('My Team', share), scope: 1,
      body: '<section class="card-dark on-dark" style="margin-top:4px;padding:16px"><div class="flex between items-c"><div><div class="w-label">Total commission</div><div class="w-amount" data-money style="margin-top:2px">' + uiMoney(t.teamCommission) + '</div></div><span class="q3 s44" style="--g:110,70,10">' + ic3Img('t-users') + '</span></div>' +
        '<div class="w-stats"><div><small>Members</small><b>' + uiNum(t.totalTeam) + '</b></div><div><small>Level 1</small><b>' + (tm.l1 || 0) + '</b></div><div><small>Level 2</small><b>' + (tm.l2 || 0) + '</b></div><div><small>Level 3</small><b>' + (tm.l3 || 0) + '</b></div></div></section>' +
        '<section class="card lg pad" style="margin-top:13px;text-align:center"><div class="card-title" style="justify-content:center">' + uiIc('link', 'ic-16') + 'Invite friends</div><div class="qr-box" style="margin-top:12px" id="qrBox" data-link="' + uiEscAttr(link) + '"></div><p class="help-txt">Scan to sign up with your invite code</p>' +
        '<div class="copy-row" style="margin-top:12px"><span style="color:var(--muted);font-weight:500;flex:none;font-size:11px">Code</span><span style="letter-spacing:1.5px;font-weight:800" data-no-i18n>' + esc(code || '-') + '</span><button class="btn btn-xs btn-red" data-copy="' + uiEscAttr(code) + '" data-msg="Code copied">' + uiIc('copy') + 'Copy</button></div>' +
        '<div class="copy-row" style="margin-top:8px"><span style="color:var(--muted);font-weight:500;flex:none;font-size:11px">Link</span><span data-no-i18n style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(link.replace(/^https?:\/\//, '') || '-') + '</span><button class="btn btn-xs btn-gold" data-copy="' + uiEscAttr(link) + '" data-msg="Link copied">' + uiIc('copy') + 'Copy</button></div>' +
        '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:9px;margin-top:12px"><button class="btn btn-red" onclick="shareInvite()">' + uiIc('share') + 'Share link</button><button class="btn btn-cream" onclick="saveInviteQr()">' + uiIc('download') + 'Save QR</button></div></section>' +
        '<div class="sec-title"><h2>Team members</h2></div><div data-scope><div class="lvl-tabs" data-tabs>' + lvl(1, 'l1') + lvl(2, 'l2') + lvl(3, 'l3') + '</div><section class="list" style="margin-top:11px">' +
        [1, 2, 3].map(l => '<div data-panel="' + l + '" class="' + (TEAM.lvl === String(l) ? '' : 'hide') + '">' + teamPanel(l) + '</div>').join('') + '</section></div>' +
        '<section class="card pad" style="margin-top:13px"><div class="card-title" style="margin-bottom:4px">' + uiIc('percent', 'ic-16') + 'Commission rates</div>' + uiKv('Level 1', (Number(rates.l1) + extra) + '%') + uiKv('Level 2', (Number(rates.l2) + extra) + '%') + uiKv('Level 3', (Number(rates.l3) + extra) + '%') + (extra ? '<p class="help-txt" style="margin-top:6px">Includes +' + extra + '% from your VIP level.</p>' : '') + '</section>' };
  },
  mount(host){
    host.querySelectorAll('.lvl-tabs [data-tab]').forEach(b => b.addEventListener('click', () => { TEAM.lvl = b.getAttribute('data-tab'); }));
    const box = host.querySelector('#qrBox'); if (box && box.getAttribute('data-link')) uiQrInto(box, box.getAttribute('data-link'), 'QR code to sign up with your invite link');
  },
});
// The Rewards tab IS the referral page: the same invite code, QR, commission and team as My Team, set in the bottom-bar frame.
uiDefine('rewards', Object.assign({}, UI_PAGES.team, {
  nav: 'rewards', title: 'Rewards',
  render(){
    const r = UI_PAGES.team.render.call(this);
    const share = '<button class="icon-btn cream" onclick="shareInvite()" aria-label="Share">' + uiIc('share') + '</button>';
    r.head = uiTopbar(share + uiBellHtml('cream'));
    r.body = '<section class="shop-head"><div class="tt"><h1 class="page-title">Rewards</h1><span class="bar"></span><p class="page-sub">Invite friends and earn on every purchase</p></div></section>' + (r.body || '');
    return r;
  },
}));
// Phones only offer their own share menu on an https address. Anywhere else (the plain IP address, some in-app browsers) the app shows its own.
const SHARE_ICONS = {
  whatsapp: ['#25D366', 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z'],
  telegram: ['#29A9EB', 'M21.9 3.4 18.7 19.2c-.2 1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 12.900l-4.800-1.500c-1-.3-1-1 .2-1.500l18.900-7.300c.9-.3 1.700.200 1.400.800z'],
  facebook: ['#1877F2', 'M14 24V13.200h3.600l.550-4.200H14V6.300c0-1.200.330-2.050 2.080-2.050h2.220V.490A29.800 29.800 0 0 0 15.060.320C11.850.320 9.660 2.280 9.660 5.870V9H6v4.200h3.660V24z'],
};
window.shareSheet = function(url, text){
  const e = encodeURIComponent, it = (k, name, href) => '<a class="sh-it" href="' + uiEscAttr(href) + '"' + (/^http/.test(href) ? ' target="_blank" rel="noopener"' : '') + ' onclick="setTimeout(uiCloseSheets,300)">' + (SHARE_ICONS[k] ? '<span class="sh-ic" style="background:' + SHARE_ICONS[k][0] + '"><svg viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="' + SHARE_ICONS[k][1] + '"/></svg></span>' : '<span class="sh-ic" style="background:#4fae62">' + uiIc(k) + '</span>') + '<b data-no-i18n>' + name + '</b></a>';
  uiSheet('<h3>Share with friends</h3><p class="sub" data-no-i18n style="overflow-wrap:anywhere">' + esc(url) + '</p><div class="sh-row">' +
    it('whatsapp', 'WhatsApp', 'https://wa.me/?text=' + e(text + ' ' + url)) + it('telegram', 'Telegram', 'https://t.me/share/url?url=' + e(url) + '&text=' + e(text)) +
    it('facebook', 'Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + e(url)) + it('message', 'SMS', 'sms:?body=' + e(text + ' ' + url)) +
    '</div><button class="btn btn-red btn-lg btn-block mt16" id="shCopy">' + uiIc('copy') + 'Copy link</button>', { id: 'shareSheet' });
  const c = document.getElementById('shCopy'); if (c) c.onclick = () => { copyText(url); uiCloseSheets(); };
};
window.shareOut = function(url, text, title){
  if (!navigator.share) return window.shareSheet(url, text);
  navigator.share({ title, text, url }).catch(e => { if (!e || e.name !== 'AbortError') window.shareSheet(url, text); });   // closing the phone's own menu is not a failure
};
window.shareInvite = function(){ window.shareOut(teamLink(), t('Join me on') + ' ' + brandName(), brandName()); };
window.saveInviteQr = function(){
  // a sharp PNG (1024 px) drawn from the vector QR, never a small picture stretched
  uiQrPng(teamLink(), 1024, blob => {
    if (!blob) return notify('Could not save the QR code', null, 'err');
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'invite-qr.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); notify('QR saved', null, 'ok');
  });
};

// ── VIP ──
uiDefine('vip', {
  title: 'VIP Level',
  async load(){ await loadVip(0); },
  render(){
    const v = STATE.vip; if (!v || !v.level) return uiPageError('VIP Level');
    const isMoney = v.unit !== 'members', val = n => isMoney ? uiMoney(n) : uiNum(n) + (Number(n) === 1 ? ' member' : ' members');
    const pct = Math.round(uiClamp(Number(v.progress && v.progress.pct) || 0, 0, 1) * 100), lv = v.level, nx = v.next;
    const VB = { 'trending-up': 'v-trend', 'arrow-up': 'v-up', calendar: 'v-calendar', crown: 'v-crown' };
    const benefit = (tone, ic, big, small) => '<div class="card stat">' + (VB[ic] ? ic3Tile(VB[ic], '214,150,30', 's36') : uiTile(tone, ic, 'sm')) + '<b style="margin-top:8px;font-size:13px">' + big + '</b><small>' + small + '</small></div>';
    const ben = benefit('t-gold', 'trending-up', '+' + (Number(lv.extraCommissionPct) || 0) + '%', 'Extra team commission') + benefit('t-gold', 'arrow-up', Number(lv.extraWithdrawLimit) && Number(uiSet().maxWithdraw) > 0 ? '+' + uiMoney(lv.extraWithdrawLimit) : 'Standard', 'Withdrawal limit') + benefit('t-gold', 'calendar', lv.salaryEligible ? 'Unlocked' : 'Locked', 'Salary claims') + (nx ? benefit('t-gold', 'crown', 'VIP ' + nx.level, 'Next level') : benefit('t-gold', 'crown', 'Top level', 'You are at the top'));
    const perks = (lv.perks || []).map(p => '<div class="row">' + uiTile('t-gold', 'sparkle', 'sm') + '<div class="grow"><div class="t">' + esc(p) + '</div></div></div>').join('');
    return { head: uiInnerHead('VIP Level', ''),
      body: '<section class="vip-card" style="margin-top:4px;background:linear-gradient(150deg,#d82032,#8d0a17 70%,#5e0710);box-shadow:var(--sh-red)"><span class="crown-bg">' + uiFic('crown-fill', 'ic-28') + '</span><style>.crown-bg .ic{width:120px;height:120px}</style>' +
        '<div class="pill" style="background:rgba(255,255,255,.2);color:#fff">' + uiFic('crown-fill', 'ic-14') + 'Current level</div><div style="font-size:26px;font-weight:800;margin-top:10px">VIP ' + lv.level + ' · ' + esc(lv.name) + '</div>' +
        '<div class="flex between" style="margin-top:14px;font-size:10px;color:#ffd7db"><span>' + (isMoney ? 'Total invested ' : 'Team size ') + val(v.value) + '</span><span>' + (nx ? 'Next: VIP ' + nx.level : 'Top level') + '</span></div><div class="progress" style="margin-top:6px;background:rgba(255,255,255,.22)"><i style="width:' + (nx ? pct : 100) + '%"></i></div>' +
        (nx ? '<div style="font-size:10px;color:#ffd7db;margin-top:6px">' + (isMoney ? 'Invest ' : 'Add ') + val(v.progress.remaining) + ' more to reach VIP ' + nx.level + '</div>' : '<div style="font-size:10px;color:#ffd7db;margin-top:6px">You have reached the highest level.</div>') + '</section>' +
        '<div class="sec-title"><h2>Your benefits</h2></div><div class="stat-grid">' + ben + '</div>' + (perks ? '<section class="list" style="margin-top:11px">' + perks + '</section>' : '') +
        '<div class="sec-title"><h2>All levels</h2></div><section class="list">' + (v.levels || []).map(l => { const cur = l.level === lv.level; return '<div class="row">' + (cur ? ic3Tile('v-crown-red', '214,30,70', 's36') : ic3Tile('v-crown-cream', '200,150,70', 's36')) + '<div class="grow"><div class="t">VIP ' + l.level + ' · ' + esc(l.name) + '</div><div class="s">' + (isMoney ? 'Total invested ' : 'Team of ') + val(l.threshold) + '</div></div><span class="end"><b class="' + (cur ? 'red' : 'green') + '" style="font-size:11px">+' + (Number(l.extraCommissionPct) || 0) + '%</b>' + (cur ? '<span class="pill pill-red">Current</span>' : (l.unlocked ? '<span class="pill pill-green">Unlocked</span>' : uiIc('lock'))) + '</span></div>'; }).join('') + '</section>' };
  },
});

// ── CHECK-IN ──
function ciMonthName(ym){ const p = String(ym).split('-'); return uiMonths()[(Number(p[1]) || 1) - 1] + ' ' + p[0]; }
uiDefine('checkin', {
  title: 'Daily Check-In',
  async load(){ await Promise.all([loadCheckin('', 0), loadAccount(5000)]); },
  render(){
    const c = STATE.checkin; if (!c) return uiPageError('Daily Check-In');
    const days = c.claimedDays || [], todayN = Number(String(c.today).slice(8)) || 0, isThisMonth = c.month === String(c.today).slice(0, 7);
    const wd = LANG === 'fr' ? ['L', 'M', 'M', 'J', 'V', 'S', 'D'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    let cells = wd.map(d => '<div class="h" data-no-i18n>' + d + '</div>').join('') + '<div class="d off"></div>'.repeat(Number(c.firstWeekday) || 0);
    const ladderDays = (c.ladder || []).map(l => l.day);
    for (let d = 1; d <= c.daysInMonth; d++) { const done = days.indexOf(d) >= 0, today = isThisMonth && d === todayN; cells += '<div class="d ' + (today && !done ? 'today' : done ? 'done' : '') + (ladderDays.indexOf(d) >= 0 ? ' gift' : '') + '">' + (done ? uiIc('check') : d) + '</div>'; }
    const nextStep = (c.ladder || []).filter(l => l.day > c.streak)[0];
    const ladder = (c.ladder || []).map(l => { const got = c.streak >= l.day; return '<div class="row">' + uiTile(got ? 't-green' : 'soft', got ? 'check' : 'gift', 'sm') + '<div class="grow"><div class="t">' + l.day + '-day streak</div><div class="s">' + uiMoney(l.reward) + ' cash bonus</div></div><span class="end">' + (got ? '<span class="pill pill-green">Reached</span>' : uiIc('lock')) + '</span></div>'; }).join('');
    return { head: uiInnerHead('Daily Check-In', ''), style: 'padding-bottom:110px',
      body: (artInfo('checkinbanner') ? '<section class="ci-banner" style="margin-top:4px">' + artImg('checkinbanner', '', { high: true }) + '</section>' : '') + '<section class="card-dark on-dark" style="margin-top:' + (artInfo('checkinbanner') ? '13' : '4') + 'px;padding:16px;display:flex;align-items:center;gap:14px"><span class="tile-ic t-flame" style="width:56px;height:56px;border-radius:18px">' + uiIc('flame', 'ic-28') + '</span><div class="grow"><div class="w-label">Current streak</div><div style="font-size:26px;font-weight:800;line-height:1.1">' + c.streak + (c.streak === 1 ? ' day' : ' days') + '</div>' + (nextStep ? '<div style="font-size:10.5px;color:var(--gold-300);margin-top:3px">' + (nextStep.day - c.streak) + (nextStep.day - c.streak === 1 ? ' more day' : ' more days') + ' for the ' + nextStep.day + '-day bonus</div>' : '') + '</div></section>' +
        '<section class="card lg pad" style="margin-top:13px"><div class="flex between items-c" style="margin-bottom:10px"><b style="font-size:13px">' + ciMonthName(c.month) + '</b><span class="pill pill-gold" data-no-i18n>' + (LANG === 'fr' ? days.length + ' jour' + (days.length > 1 ? 's' : '') + ' sur ' + (isThisMonth ? todayN : c.daysInMonth) : days.length + ' of ' + (isThisMonth ? todayN : c.daysInMonth) + ' days') + '</span></div><div class="cal" style="grid-template-columns:repeat(7,1fr)">' + cells + '</div></section>' +
        (ladder ? '<div class="sec-title"><h2>Streak rewards</h2></div><section class="list">' + ladder + '</section>' : ''),
      cta: c.claimedToday ? '<button class="btn btn-cream btn-lg btn-block is-disabled" disabled>' + uiIc('check') + 'Checked in today · come back tomorrow</button>' : '<button class="btn btn-red btn-lg btn-block" id="ciBtn" onclick="doCheckin()">' + uiIc('calendar-check') + 'Check in now · +' + uiMoney(c.rewardToday) + '</button>' };
  },
});
window.doCheckin = async function(){
  const btn = document.getElementById('ciBtn'); if (!btn || btn.disabled) return; btn.disabled = true; const l = btn.innerHTML; btn.textContent = 'Checking in…';
  const r = await post('/checkin', {});
  if (r.status !== 'success') { btn.disabled = false; btn.innerHTML = l; return notify(r.message || 'Could not check in. Please try again.', null, 'err'); }
  notify('Checked in! +' + uiMoney(r.bonus), null, 'ok'); DATA.at = {}; await Promise.all([loadCheckin('', 0), loadAccount(0)]); uiRepaint();
};

// ── GIFT CODE ──
uiDefine('giftcode', {
  title: 'Gift Code',
  async load(){ await loadTransactions(30000); },
  render(){
    const recent = (STATE.transactions || []).filter(t => t.type === 'promocode').slice(0, 5);
    const rows = recent.map(g => '<div class="row">' + uiTile('t-flame', 'gift', 'sm') + '<div class="grow"><div class="t">' + esc(txTitle(g)) + '</div><div class="s">' + uiDateShort(g.createdAt) + '</div></div><b class="green" style="font-size:12px">+' + uiMoney(Math.abs(txAmount(g))) + '</b></div>').join('');
    return { head: uiInnerHead('Gift Code', ''),
      body: '<section class="card lg big-hero" style="margin-top:6px">' + artImg('giftcode', 'spot-gift.webp', { w: 110, h: 110 }) + '<h2>Redeem a gift code</h2><p>Enter the code from our channel to get a surprise bonus.</p>' +
        '<div class="field" style="width:100%;margin-top:16px"><div class="input" style="justify-content:center"><input id="chestKey" type="text" maxlength="14" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="Enter gift code" style="text-align:center;font-size:20px;font-weight:800;letter-spacing:4px;text-transform:uppercase" aria-label="Gift code"></div></div>' +
        '<button class="btn btn-red btn-lg btn-block mt16" id="chestOpenBtn" onclick="submitChestKey()">Redeem</button></section>' +
        (rows ? '<div class="sec-title"><h2>Recent codes</h2></div><section class="list">' + rows + '</section>' : '') +
        '<div class="banner-note mt16">' + uiIc('info') + '<span>Each code can be used once per member and may expire. Follow our channel for new codes.</span></div>' };
  },
  mount(host){ const i = host.querySelector('#chestKey'); if (i) i.addEventListener('keydown', e => { if (e.key === 'Enter') submitChestKey(); }); },
});
window.submitChestKey = async function(){
  const el = document.getElementById('chestKey'), btn = document.getElementById('chestOpenBtn'); if (!el || !btn || btn.disabled) return;
  const raw = (el.value || '').trim(); if (!raw) return notify('Please enter a gift code', null, 'err');
  btn.disabled = true; const l = btn.textContent; btn.textContent = 'Redeeming…';
  const r = await post('/redeem', { code: raw });
  btn.disabled = false; btn.textContent = l;
  if (r.status !== 'success') return notify(r.message || 'That gift code could not be redeemed.', null, 'err');
  const reward = Number(r.reward) || 0; if (STATE.account && Number.isFinite(Number(r.walletBalance))) STATE.account.walletBalance = Number(r.walletBalance);
  el.value = ''; DATA.at = {};
  await uiDialog({ title: 'Code redeemed!', text: uiMoney(reward) + ' has been added to your wallet.', icon: 'gift', tone: 'flame', single: true, ok: 'Great' });
  loadAccount(0); loadTransactions(0).then(() => { if (UI.cur === 'giftcode') uiRepaint(); });
};

// ── POINTS EXCHANGE ──
var PTS = { amount: 0 };
uiDefine('points', {
  title: 'Exchange Points',
  async load(){ await Promise.all([loadPoints(0), loadAccount(5000), api('/points/ledger?limit=20').then(r => { STATE.pointsLedger = r.status === 'success' ? (r.entries || []) : null; })]); },
  render(){
    const p = STATE.points, right = '<a class="icon-btn cream" href="#" onclick="uiGo(\'redeem\');return false;" aria-label="Redeem">' + ic3Glyph('h-gift', 'h3 hg') + '</a>';
    if (!p) return { head: uiInnerHead('Exchange Points', right), body: uiLoadError() };
    if (p.enabled === false || (p.exchange && p.exchange.enabled === false)) return { head: uiInnerHead('Exchange Points', right), body: uiEmpty('empty-box', 'Points are not available', 'Points exchange is switched off right now.', '') };
    const x = p.exchange || {}, per = Number(x.pointsPer) || 100, cash = Number(x.cashPer) || 0, total = Number(p.points) || 0, min = Number(x.minPoints) || per;
    const all = Math.floor(total / per) * per, quick = Array.from(new Set([per, per * 2, all].filter(n => n >= min && n <= total || n === per))).slice(0, 3);
    const amt = PTS.amount || (quick[1] || quick[0] || 0);
    const ledger = (STATE.pointsLedger || []).map(h => '<div class="row">' + (h.type === 'exchange' ? uiTile('t-gold', 'swap', 'sm') : ic3Tile('pt-coin', '214,160,60', 's38')) + '<div class="grow"><div class="t">' + esc(h.label || h.type) + '</div><div class="s">' + uiDateShort(h.createdAt) + '</div></div><div style="text-align:right"><b style="font-size:12px;color:var(--purple-500)">' + (h.delta > 0 ? '+' : '') + uiNum(h.delta) + ' P</b></div></div>').join('');
    return { head: uiInnerHead('Exchange Points', right), style: 'padding-bottom:110px',
      body: '<section class="card-dark on-dark" style="margin-top:4px;padding:16px;display:flex;align-items:center;justify-content:space-between;gap:10px"><div><div class="w-label">Total Points</div><div style="font-size:30px;font-weight:800;color:var(--purple-300);letter-spacing:1px;margin-top:2px">' + uiNum(total) + ' P</div></div><div style="text-align:right"><div class="w-label">Rate</div><div style="font-weight:800;font-size:13px;margin-top:3px">' + per + ' P = ' + uiMoney(cash) + '</div></div></section>' +
        '<div class="sec-title"><h2>Points to exchange</h2></div><label class="amount-input"><span style="color:var(--purple-500)">P</span><input id="ptsAmt" inputmode="numeric" autocomplete="off" value="' + (amt || '') + '" oninput="ptsSync()" aria-label="Points"></label>' +
        '<div class="quick-amts">' + quick.map((q, i) => '<button type="button" class="' + (q === amt ? 'on' : '') + '" onclick="ptsPick(' + q + ',this)">' + (q === all && quick.length > 1 && i === quick.length - 1 ? 'All · ' : '') + uiNum(q) + ' P</button>').join('') + '</div>' +
        '<p class="help-txt">Minimum ' + uiNum(min) + ' P, in steps of ' + uiNum(per) + ' P' + (x.remainingToday != null ? ' · ' + uiNum(x.remainingToday) + ' P left to exchange today' : '') + '.</p>' +
        '<section class="card pad" style="margin-top:13px" id="ptsSum">' + ptsSummary(amt, per, cash) + '</section>' +
        (ledger ? '<div class="sec-title"><h2>History</h2></div><section class="list">' + ledger + '</section>' : ''),
      cta: '<button class="btn btn-red btn-lg btn-block" id="ptsBtn" onclick="ptsDo()">' + uiIc('swap') + 'Exchange now</button>' };
  },
});
function ptsSummary(amt, per, cash){ return uiKv('You exchange', uiNum(amt) + ' P') + uiKv('You receive', '<span class="green">' + uiMoney(Math.floor(amt / per) * cash) + '</span>') + uiKv('Credited to', 'Wallet balance'); }
window.ptsSync = function(){ const i = document.getElementById('ptsAmt'); PTS.amount = parseInt(String(i.value).replace(/\D/g, ''), 10) || 0; const x = (STATE.points || {}).exchange || {}; const s = document.getElementById('ptsSum'); if (s) s.innerHTML = ptsSummary(PTS.amount, Number(x.pointsPer) || 100, Number(x.cashPer) || 0); };
window.ptsPick = function(n, b){ const i = document.getElementById('ptsAmt'); i.value = n; ptsSync(); if (b) b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
var _ptsBusy = false;
window.ptsDo = async function(){
  if (_ptsBusy) return;   // a second tap in the same instant must never send a second exchange
  const btn = document.getElementById('ptsBtn'); if (!btn || btn.disabled) return; ptsSync();
  const x = (STATE.points || {}).exchange || {}, per = Number(x.pointsPer) || 100, pts = PTS.amount;
  if (!pts || pts % per !== 0) return notify('Enter points in steps of ' + per + ' P', null, 'err');
  if (pts < (Number(x.minPoints) || per)) return notify('Minimum is ' + (Number(x.minPoints) || per) + ' P', null, 'err');
  _ptsBusy = true; btn.disabled = true; const l = btn.innerHTML; btn.textContent = 'Exchanging…';
  let r; try { r = await post('/points/exchange', { points: pts, requestId: wheelRequestId() }); } finally { _ptsBusy = false; btn.disabled = false; btn.innerHTML = l; }
  if (r.status !== 'success') return notify(r.message || 'Could not exchange points', null, 'err');
  notify('Exchanged ' + uiNum(pts) + ' P for ' + uiMoney(r.cash), null, 'ok'); PTS.amount = 0; DATA.at = {}; await Promise.all([loadAccount(0), loadPoints(0), api('/points/ledger?limit=20').then(q => { if (q.status === 'success') STATE.pointsLedger = q.entries || []; })]); uiRepaint();
};

// ── REDEEM POINTS ──
var RDM = { kind: 'all' };
function redeemArt(it){ return it.image ? '<img src="' + uiEscAttr(it.image) + '" alt="" style="height:76px;width:auto;max-width:100%;object-fit:contain">' : (it.kind === 'tokens' ? artImg('redeemtoken', 'empty-ticket.svg', { w: 140, h: 120, style: 'height:76px;width:auto;object-fit:contain' }) : artImg('redeemcash', 'spot-wallet.svg', { w: 120, h: 120, style: 'height:76px;width:auto;object-fit:contain' })); }
function redeemCard(it){
  const can = !!it.canRedeem;
  return '<article class="card" style="padding:10px;text-align:center"><div style="height:86px;display:grid;place-items:center;border-radius:12px;background:radial-gradient(circle at 50% 40%,#fff3c8,#f5d58b)">' + redeemArt(it) + '</div><h3 style="font-size:11.5px;font-weight:800;margin-top:9px;line-height:1.25;min-height:29px">' + esc(it.name) + '</h3><div style="font-size:12px;font-weight:800;color:var(--purple-500);margin:4px 0 8px">' + uiNum(it.pointsCost) + ' P</div>' +
    '<button class="btn btn-sm btn-block ' + (can ? 'btn-red' : 'btn-cream is-disabled') + '" style="padding:6px 8px" ' + (can ? 'onclick="redeemDo(' + uiEscAttr(JSON.stringify(it.id)) + ')"' : 'disabled') + '>' + (can ? 'Redeem' : (it.reason ? esc(it.reason) : 'Need more points')) + '</button></article>';
}
function redeemGrid(){
  const items = (STATE.redeemItems || []).filter(i => RDM.kind === 'all' || i.kind === RDM.kind);
  return items.length ? '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-top:6px">' + items.map(redeemCard).join('') + '</div>' : uiEmpty('empty-box', 'Nothing here yet', 'New rewards are added regularly.', '');
}
window.redeemKind = function(k){ RDM.kind = k; document.querySelectorAll('#rdChips .chip').forEach(c => c.classList.toggle('on', c.getAttribute('data-k') === k)); const g = document.getElementById('rdGrid'); if (g) { g.innerHTML = redeemGrid(); applyLanguage && applyLanguage(); } };
uiDefine('redeem', {
  title: 'Redeem Points',
  async load(){ await Promise.all([loadPoints(0), api('/points/redeem/items').then(r => { STATE.redeemItems = r.status === 'success' ? (r.items || []) : null; })]); },
  render(){
    const pts = (STATE.points && STATE.points.points) || 0, right = '<span class="pill" style="background:#efe3ff;color:var(--purple-500);height:26px;font-size:11px">' + uiNum(pts) + ' P</span>';
    if (!STATE.redeemItems) return { head: uiInnerHead('Redeem Points', right), body: uiLoadError() };
    const chip = (k, ic, t) => '<button class="chip' + (RDM.kind === k ? ' on' : '') + '" data-k="' + k + '" onclick="redeemKind(\'' + k + '\')">' + uiIc(ic) + t + '</button>';
    return { head: uiInnerHead('Redeem Points', right), body: '<div class="chips" id="rdChips" style="margin-top:2px">' + chip('all', 'grid', 'All') + chip('tokens', 'ticket', 'Tokens') + chip('cash', 'coin', 'Cash') + '</div><div id="rdGrid">' + redeemGrid() + '</div>' };
  },
});
window.redeemDo = async function(id){
  const it = (STATE.redeemItems || []).find(i => i.id === id); if (!it) return;
  const ok = await uiDialog({ title: 'Redeem ' + it.name + '?', text: uiNum(it.pointsCost) + ' points will be used.', icon: 'gift', tone: 'flame', ok: 'Redeem', cancel: 'Cancel' }); if (!ok) return;
  const r = await post('/points/redeem', { itemId: id, requestId: wheelRequestId() });
  if (r.status !== 'success') return notify(r.message || 'Could not redeem this reward', null, 'err');
  notify(r.message || 'Redeemed!', null, 'ok'); DATA.at = {}; await Promise.all([loadAccount(0), loadPoints(0), api('/points/redeem/items').then(q => { if (q.status === 'success') STATE.redeemItems = q.items || []; })]); uiRepaint();
};

// ── SALARY ──
var SAL = { weekly: { art: 'salary-page-weekly', title: 'Weekly Salary', every: 'every week', bg: 'linear-gradient(160deg,#fcebc2,#f1cc80)' }, monthly: { art: 'salary-page-monthly', title: 'Monthly Salary', every: 'every month', bg: 'linear-gradient(160deg,#d6f2e0,#a5dcc0)' }, annual: { art: 'salary-page-annual', title: 'Annual Salary', every: 'every year', bg: 'linear-gradient(165deg,#4a2a6b,#2a0e3a)' } };
function salCountdown(ms){ const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400); return (d ? d + 'd ' : '') + [Math.floor(s % 86400 / 3600), Math.floor(s % 3600 / 60), s % 60].map(n => uiPad(n, 2)).join(':'); }
uiDefine('salary', {
  title: 'Weekly Salary',
  async load(p){ const per = SAL[p.period] ? p.period : 'weekly'; DATA.sal = DATA.sal || {}; await Promise.all([api('/salary/status?period=' + per).then(r => { DATA.sal[per] = r.status === 'success' ? r.period : null; }), api('/salary/history?period=' + per).then(r => { DATA.salHist = r.status === 'success' ? (r.claims || []) : []; }), loadAccount(5000)]); },
  render(p){
    const per = SAL[p.period] ? p.period : 'weekly', cfg = SAL[per], s = DATA.sal && DATA.sal[per], annual = per === 'annual';
    if (!s) return uiPageError(cfg.title);
    if (!s.enabled) return { head: uiInnerHead(cfg.title, ''), body: uiEmpty('empty-box', cfg.title + ' is not available', 'This salary is switched off right now.', '') };
    const reqs = (s.requirements || []).map(r => '<div class="row">' + uiTile(r.met ? 'soft-green' : 'soft', r.met ? 'check' : 'lock', 'sm') + '<div class="grow"><div class="t">' + esc(r.text) + '</div></div><span class="end">' + (r.met ? '<span class="pill pill-green">Done</span>' : '<span class="pill pill-grey">Not yet</span>') + '</span></div>').join('');
    const hist = (DATA.salHist || []);
    // Already open and not claimed: the opening day is behind us, so the page says it is open and counts to the END of the period.
    const live = !!(s.open && !s.claimed), until = Number(live ? s.periodEnd : s.nextClaimAt) || 0;
    const state = s.claimed ? 'claimed' : s.claimable ? 'ok' : !s.open ? 'wait' : 'no';
    const lbl = { ok: uiIc('coin') + 'Claim now', claimed: uiIc('check') + 'Claimed this period', wait: uiIc('lock') + 'Opens soon', no: uiIc('lock') + 'Requirements not met' }[state];
    return { head: uiInnerHead(cfg.title, ''), style: 'padding-bottom:110px',
      body: '<section class="card lg big-hero" style="margin-top:4px;background:' + cfg.bg + ';' + (annual ? 'color:#fff' : '') + '">' + artImg('salarypage' + per, cfg.art + '.webp', { w: 120, h: 120 }) + '<h2>' + cfg.title + '</h2><p style="' + (annual ? 'color:#d9c6ef' : 'color:#5b4a2e') + '">Claim ' + cfg.every + '</p><div style="font-size:26px;font-weight:800;margin-top:8px;letter-spacing:-.3px;overflow-wrap:anywhere;' + (annual ? 'color:var(--gold-300)' : '') + '">' + uiMoney(s.amount) + '</div></section>' +
        (reqs ? '<div class="sec-title"><h2>Requirements</h2></div><section class="list">' + reqs + '</section>' : '') +
        '<section class="card pad" style="margin-top:13px">' + (live ? uiKv('Next claim', 'Open now') + uiKv('Last day to claim', uiDateShort(until - 1)) : uiKv('Next claim', until ? uiDateShort(until) : '-')) + uiKv('Time left', '<span class="num" id="salLeft" data-until="' + until + '">' + (until ? salCountdown(until - uiNow()) : '-') + '</span>') + uiKv('Last claimed', s.lastClaimedAt ? uiDateShort(s.lastClaimedAt) : '-') + '</section>' +
        '<div class="sec-title"><h2>Claim history</h2></div>' + (hist.length ? '<section class="list">' + hist.map(h => '<div class="row">' + uiTile('t-gold', 'coin', 'sm') + '<div class="grow"><div class="t">' + esc(h.periodKey) + '</div><div class="s">' + uiDateTime(h.createdAt) + '</div></div><b class="green" style="font-size:12px">+' + uiMoney(h.amount) + '</b></div>').join('') + '</section>' : '<section class="card empty" style="padding:18px">' + artImg('emptyreceipt', 'empty-receipt.svg', { w: 140, h: 120, style: 'width:110px;height:auto' }) + '<p style="margin-top:0">No claims yet. Meet the requirements to claim your first salary.</p></section>'),
      cta: '<button class="btn btn-red btn-lg btn-block ' + (state === 'ok' ? '' : 'is-disabled') + '" id="salBtn" ' + (state === 'ok' ? 'onclick="salClaim(' + uiEscAttr(JSON.stringify(per)) + ')"' : 'disabled') + '>' + lbl + '</button>' };
  },
  mount(host){ const el = host.querySelector('#salLeft'); if (!el) return; const at = Number(el.getAttribute('data-until')); if (!at) return; const t0 = uiNow(), iv = setInterval(() => { if (!el.isConnected) return clearInterval(iv); el.textContent = salCountdown(at - uiNow()); if (at <= uiNow()) { clearInterval(iv); if (at > t0) setTimeout(() => { if (el.isConnected && UI.cur === 'salary') uiReloadSalary(SAL[UI.params && UI.params.period] ? UI.params.period : 'weekly'); }, 1500); } }, 1000); },
});
window.salClaim = async function(per){
  const b = document.getElementById('salBtn'); if (!b || b.disabled) return; b.disabled = true; const l = b.innerHTML; b.textContent = 'Claiming…';
  const r = await post('/salary/claim', { period: per });
  if (r.status !== 'success') { b.disabled = false; b.innerHTML = l; if (r.code === 'ALREADY_CLAIMED' || r.code === 'NOT_OPEN' || r.code === 'NOT_ELIGIBLE') { uiReloadSalary(per); } return notify(r.message || 'Could not claim the salary', null, 'err'); }
  notify('Salary claimed! +' + uiMoney(r.amount), null, 'ok'); DATA.at = {}; loadAccount(0); uiGo('salary', { period: per }, { replace: true, fast: true });
};
function uiReloadSalary(per){ uiGo('salary', { period: per }, { replace: true, fast: true }); }

// ── NOTIFICATIONS ──
var NOTIF = { cat: 'all' };
var NOTIF_KIND = { announcement: ['t-red', 'bell'], money: ['t-green', 'wallet'], reward: ['t-flame', 'gift'], account: ['t-blue', 'user'] };
function notifShort(ts){ return uiToMs(ts) > 0 ? uiDateShort(ts) : ''; }
function notifListHtml(){
  const all = (STATE.notifications || []).filter(n => NOTIF.cat === 'all' || n.category === NOTIF.cat);
  if (!all.length) return uiEmpty('empty-bell', 'No notifications', 'Messages about your deposits, rewards and account will show up here.', '');
  return '<section class="list" style="margin-top:6px">' + all.map(n => { const k = NOTIF_KIND[n.category] || NOTIF_KIND.announcement; return '<a class="notif ' + (n.read ? '' : 'unread') + '" href="#" onclick="uiGo(\'notification\',{id:' + uiEscAttr(JSON.stringify(n.id)) + '});return false;">' + uiTile(k[0], k[1], 'sm') + '<div class="grow"><div class="t">' + esc(n.title) + '</div><div class="s">' + esc(String(n.body || '').slice(0, 120)) + '</div></div><time>' + notifShort(n.createdAt) + '</time></a>'; }).join('') + '</section>';
}
window.notifCat = function(c){ NOTIF.cat = c; document.querySelectorAll('#ntChips .chip').forEach(x => x.classList.toggle('on', x.getAttribute('data-c') === c)); const b = document.getElementById('ntList'); if (b) { b.innerHTML = notifListHtml(); applyLanguage && applyLanguage(); } };
uiDefine('notifications', {
  title: 'Notifications',
  async load(){ await loadNotifications(); },
  render(){
    const right = '<button class="icon-btn cream" onclick="notifAllRead()" aria-label="Mark all read">' + uiIc('check') + '</button>';
    if (!STATE.notifications) return { head: uiInnerHead('Notifications', right), body: uiLoadError() };
    const chip = (c, t) => '<button class="chip' + (NOTIF.cat === c ? ' on' : '') + '" data-c="' + c + '" onclick="notifCat(\'' + c + '\')">' + t + '</button>';
    return { head: uiInnerHead('Notifications', right), body: '<div class="chips" id="ntChips" style="margin-top:2px">' + chip('all', 'All') + chip('announcement', 'News') + chip('money', 'Money') + chip('reward', 'Rewards') + chip('account', 'Account') + '</div><div id="ntList">' + notifListHtml() + '</div>' };
  },
  async live(){ const b = JSON.stringify(STATE.notifications); await loadNotifications(); return b !== JSON.stringify(STATE.notifications) || undefined; },
});
window.notifAllRead = async function(){ const r = await post('/notifications/read', { all: true }); if (r.status !== 'success') return notify(r.message || 'Could not update', null, 'err'); (STATE.notifications || []).forEach(n => n.read = true); STATE.unread = 0; updateBellBadges(); uiRepaint(); notify('All marked as read', null, 'ok'); };
uiDefine('notification', {
  title: 'Message',
  async load(p){ DATA.notif = null; const r = await api('/notifications/detail?id=' + encodeURIComponent(p.id)); if (r.status === 'success') { DATA.notif = r.notification; const n = (STATE.notifications || []).find(x => x.id === p.id); if (n) n.read = true; DATA.at.unread = 0; loadUnread(); } },
  render(p){
    const n = DATA.notif, del = '<button class="icon-btn cream" onclick="notifDelete()" aria-label="Delete">' + uiIc('trash') + '</button>';
    if (!n) return { head: uiInnerHead('Message', ''), body: uiLoadError('uiBack()') };
    const k = NOTIF_KIND[n.category] || NOTIF_KIND.announcement, catName = { announcement: 'News', money: 'Money', reward: 'Rewards', account: 'Account' }[n.category] || 'News';
    const go = n.category === 'reward' ? '<a class="btn btn-red btn-lg btn-block mt16" href="#" onclick="uiGo(\'spin\');return false;">' + uiIc('ticket') + 'Go to Lucky Draw</a>' : '';
    return { head: uiInnerHead('Message', del), body: '<section class="card lg pad" style="margin-top:4px"><div class="flex gap12 items-c">' + uiTile(k[0], k[1]) + '<div><div style="font-weight:800;font-size:14px;line-height:1.25">' + esc(n.title) + '</div><div class="muted" style="font-size:10.5px;margin-top:2px">' + uiDateTime(n.createdAt) + ' · ' + catName + '</div></div></div><div class="hr" style="margin:14px 0"></div><div class="doc" style="margin-top:12px"><p style="white-space:pre-line">' + linkifyText(n.body || '') + '</p></div></section>' + go };
  },
});
window.notifDelete = async function(){
  const n = DATA.notif; if (!n) return; const ok = await uiDialog({ title: 'Delete this message?', text: 'It will be removed from your inbox.', icon: 'trash', tone: 'red', ok: 'Delete', cancel: 'Cancel' }); if (!ok) return;
  const r = await post('/notifications/delete', { id: n.id }); if (r.status !== 'success') return notify(r.message || 'Could not delete the message', null, 'err');
  STATE.notifications = (STATE.notifications || []).filter(x => x.id !== n.id); STATE.unread = Number(r.unread) || 0; notify('Message deleted', null, 'ok'); uiBack();
};

// ── HELP CENTER ──
var FAQ = [
  ['How do daily earnings work?', 'Each active product pays its daily profit automatically. Your orders show every payout.'],
  ['How long do withdrawals take?', 'Most withdrawals are processed within minutes during the withdrawal hours shown on the Withdraw page.'],
  ['How do I get lucky draw tokens?', 'Enter a token code from our channel, buy a qualifying product, invite friends who buy, or redeem points.'],
  ['I forgot my password', 'Use "Forgot password?" on the login page. We will text you a 6-digit code.'],
  ['Is my money safe?', 'Payments are processed by licensed mobile money providers and protected by your withdrawal PIN.'],
];
function helpCard(tone, ic, title, sub, href){ return '<a class="card pad" href="' + uiEscAttr(href) + '" target="_blank" rel="noopener" style="text-align:center;padding:16px 10px">' + uiTile(tone, ic) + '<b style="display:block;margin-top:9px;font-size:12px">' + title + '</b><small class="muted" style="font-size:10px">' + sub + '</small></a>'; }
uiDefine('help', {
  title: 'Help Center',
  async load(){ await Promise.all([loadSettings(10000), loadArt(false)]); },
  render(){
    const s = uiSet(), cards = [];
    if (s.whatsappGroup) cards.push(helpCard('t-green', 'message-circle', 'WhatsApp Channel', 'News and gift codes', s.whatsappGroup));
    if (s.whatsappContact) cards.push(helpCard('t-green', 'message-circle', 'WhatsApp Chat', 'Chat with an agent', s.whatsappContact));
    if (s.supportTelegram) cards.push(helpCard('t-red', 'headset', 'Customer Service', 'Chat with an agent', s.supportTelegram));
    if (s.telegramGroup) cards.push(helpCard('t-gold', 'users', 'Telegram Group', 'Join our group', s.telegramGroup));
    if (s.supportHours) cards.push('<div class="card pad" style="text-align:center;padding:16px 10px">' + uiTile('t-blue', 'clock') + '<b style="display:block;margin-top:9px;font-size:12px">Working hours</b><small class="muted" style="font-size:10px">' + esc(s.supportHours) + '</small></div>');
    return { head: uiInnerHead('Help Center', ''),
      body: '<section class="card-dark on-dark" style="margin-top:4px;padding:18px;display:flex;align-items:center;gap:14px"><span class="tile-ic soft-dark" style="width:52px;height:52px;border-radius:16px">' + uiIc('headset', 'ic-24') + '</span><div><h2 style="font-size:16px;font-weight:800">How can we help?</h2><p style="font-size:10.8px;color:var(--on-dark-muted);margin-top:3px;line-height:1.4">' + (s.supportHours ? 'Our team replies during ' + esc(s.supportHours) + '.' : 'Our team replies every day.') + '</p></div></section>' +
        (artInfo('helpbanner') ? artImg('helpbanner', '', { lazy: true, style: 'width:100%;height:auto;display:block;border-radius:16px;margin-top:13px' }) : '') +
        (cards.length ? '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-top:13px">' + cards.join('') + '</div>' : '') +
        '<div class="sec-title"><h2>Frequently asked questions</h2></div><section class="list">' + FAQ.map((f, i) => '<details class="faq"' + (i === 0 ? ' open' : '') + '><summary><span>' + f[0] + '</span>' + uiIc('chevron-down') + '</summary><p>' + f[1] + '</p></details>').join('') + '</section>' };
  },
});

// ── SETTINGS ──
uiDefine('settings', {
  title: 'Settings',
  async load(){ await Promise.all([loadAccount(5000), loadBanks(30000), loadPinInfo(0)]); },
  render(){
    const a = STATE.account || {}, w = (STATE.bankAccounts || [])[0], pin = STATE.pinInfo;
    return { head: uiInnerHead('Settings', ''),
      body: '<section class="card lg pad" style="margin-top:4px;display:flex;align-items:center;gap:12px"><div class="avatar" style="margin:0">' + profileAvatar(a) + '</div><div class="grow"><div style="font-weight:800;font-size:14px">' + esc(profileName(a)) + '</div><div class="muted" style="font-size:11px" data-no-i18n>' + (String(a.name || '').trim() ? esc(formatPhoneDisplay(a.phone)) : 'ID: ' + esc(String(a.publicId || ''))) + '</div></div><a class="btn btn-sm btn-cream" href="#" onclick="uiGo(\'profileedit\');return false;">Edit</a></section>' +
        '<div class="sec-title"><h2>Account &amp; security</h2></div><section class="list">' + uiRow('soft', 'lock', 'Change password', '', "uiGo('changepw');") + uiRow('soft', 'key', 'Withdrawal PIN', pin && pin.set ? 'Protects your withdrawals' : 'Not set yet', "uiGo('pinset');") + uiRow('soft', 'bank', 'Payout account', w ? '<span data-no-i18n>' + esc(w.network + ' · ' + maskedWalletLine(w).split(' · ')[0]) + '</span>' : 'Not added yet', "uiGo('bank');") + '</section>' +
        '<div class="sec-title"><h2>About</h2></div><section class="list">' + uiRow('soft', 'info', 'About ' + brandName(), '', "uiGo('about');") + uiRow('soft', 'book', 'Platform rules', '', "uiGo('rules');") + uiRow('soft', 'file-text', 'Terms of service', '', "uiGo('terms');") + uiRow('soft', 'shield-check', 'Privacy policy', '', "uiGo('privacy');") + uiRow('soft', 'download', 'App download', '', "uiGo('appdownload');") + '</section>' +
        '<button class="btn btn-block btn-lg btn-line mt20" onclick="confirmLogout()">' + uiIc('logout') + 'Log out</button><p class="center help-txt" style="margin-top:12px" data-no-i18n>' + esc(brandName()) + ' v1.0.0</p>' };
  },
});
uiDefine('profileedit', {
  title: 'Edit profile',
  render(){
    const a = STATE.account || {};
    return { head: uiInnerHead('Edit profile', ''), style: 'padding-bottom:110px', body: '<section class="card lg pad" style="margin-top:4px;text-align:center"><div class="avatar" id="peAv" style="margin:0 auto 12px">' + profileAvatar(a) + '</div>' +
      '<input id="peFile" type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="pickProfilePhoto(this)">' +
      '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><label class="btn btn-line" id="pePhotoBtn" for="peFile" style="cursor:pointer">' + uiIc('camera') + ' Change photo</label><button class="btn" id="peRemoveBtn" type="button" onclick="removeProfilePhoto()" style="background:#fffaf0;color:#8a5a12;box-shadow:0 0 0 1.5px #e6c777 inset;' + (a.avatar ? '' : 'display:none') + '">Remove photo</button></div>' +
      '<p class="help-txt" style="margin-top:10px">Choose a picture from your phone. It is cropped to a square.</p></section>' +
      '<section class="card lg pad" style="margin-top:12px"><div class="field"><label>Name</label><div class="input">' + uiIc('user') + '<input id="peName" type="text" maxlength="40" autocomplete="name" value="' + uiEscAttr(a.name || '') + '" placeholder="Your name"></div><p class="help-txt">Shown on your profile. Other members never see it.</p></div></section>', cta: '<button class="btn btn-red btn-lg btn-block" id="peBtn" onclick="saveProfileEdit()">Save</button>' };
  },
});
// A chosen photo is cropped to a centred square, scaled to 256 px and saved as a small JPEG (the server accepts up to 200,000 characters).
function profilePhotoData(file){
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpe?g|webp)$/i.test(file.type || '')) return reject(new Error('TYPE'));
    if (file.size > 20 * 1024 * 1024) return reject(new Error('TYPE'));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight, m = Math.min(w, h); if (!m) throw new Error('READ');
        let out = '';
        for (const [S, q] of [[256, 0.85], [256, 0.65], [192, 0.6], [128, 0.6]]) {
          const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, S, S);
          x.drawImage(img, (w - m) / 2, (h - m) / 2, m, m, 0, 0, S, S); out = c.toDataURL('image/jpeg', q); if (out.length <= 150000) break;
        }
        URL.revokeObjectURL(url); resolve(out);
      } catch (e) { URL.revokeObjectURL(url); reject(new Error('READ')); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('READ')); };
    img.src = url;
  });
}
function profilePhotoShown(){
  const a = STATE.account || {}, av = document.getElementById('peAv'), rm = document.getElementById('peRemoveBtn');
  if (av) av.innerHTML = profileAvatar(a); if (rm) rm.style.display = a.avatar ? '' : 'none';
}
window.pickProfilePhoto = async function(input){
  const file = input && input.files && input.files[0]; if (input) input.value = ''; if (!file) return;
  const btn = document.getElementById('pePhotoBtn'); if (btn && btn.dataset.busy) return; const label = btn ? btn.innerHTML : '';
  if (btn) { btn.dataset.busy = '1'; btn.style.opacity = '.6'; btn.textContent = t('Uploading…'); }
  const done = () => { if (btn) { delete btn.dataset.busy; btn.style.opacity = ''; btn.innerHTML = label; } };
  let data; try { data = await profilePhotoData(file); } catch (e) { done(); return notify(e.message === 'TYPE' ? 'That file is not a picture we can use. Choose a PNG, JPG or WebP image.' : 'Could not read that picture', null, 'err'); }
  const r = await post('/account/profile', { avatar: data }); done();
  if (r.status !== 'success') return notify(r.message || 'Could not save', null, 'err');
  if (STATE.account) STATE.account.avatar = r.avatar || data; profilePhotoShown(); notify('Photo updated', null, 'ok');
};
window.removeProfilePhoto = async function(){
  const b = document.getElementById('peRemoveBtn'); if (!b || b.disabled) return; b.disabled = true;
  const r = await post('/account/profile', { avatar: '' }); b.disabled = false;
  if (r.status !== 'success') return notify(r.message || 'Could not save', null, 'err');
  if (STATE.account) STATE.account.avatar = ''; profilePhotoShown(); notify('Photo removed', null, 'ok');
};
window.saveProfileEdit = async function(){
  const b = document.getElementById('peBtn'); if (!b || b.disabled) return; const name = (document.getElementById('peName').value || '').trim();
  b.disabled = true; const l = b.textContent; b.textContent = 'Saving…'; const r = await post('/account/profile', { name }); b.disabled = false; b.textContent = l;
  if (r.status !== 'success') return notify(r.message || 'Could not save', null, 'err');
  if (STATE.account) STATE.account.name = name; notify('Profile saved', null, 'ok'); uiBack();
};
uiDefine('changepw', {
  title: 'Change password',
  render(){
    const pw = (id, l, p) => '<div class="field"><label>' + l + '</label><div class="input">' + uiIc('lock') + '<input id="' + id + '" type="password" autocomplete="' + (id === 'lpOld' ? 'current-password' : 'new-password') + '" placeholder="' + p + '"><button type="button" class="eye" data-pw onclick="uiTogglePw(this)">' + uiIc('eye') + '</button></div></div>';
    return { head: uiInnerHead('Change password', ''), style: 'padding-bottom:110px', body: '<section class="card lg pad" style="margin-top:4px">' + pw('lpOld', 'Current password', '••••••••') + pw('lpNew', 'New password', 'At least 6 characters') + pw('lpNew2', 'Confirm new password', 'Re-enter new password') + '</section>', cta: '<button class="btn btn-red btn-lg btn-block" id="lpSaveBtn" onclick="submitLoginPasswordChange()">Update password</button>' };
  },
});
window.uiTogglePw = function(b){ const i = b.parentElement.querySelector('input'); const on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.innerHTML = uiIc(on ? 'eye-off' : 'eye'); };
window.submitLoginPasswordChange = async function(){
  const oldPass = document.getElementById('lpOld').value, newPass = document.getElementById('lpNew').value, confirm = document.getElementById('lpNew2').value;
  if (!oldPass) return notify('Enter your current login password.', null, 'err');
  if (!newPass || newPass.length < 6) return notify('Your new password must be at least 6 characters.', null, 'err');
  if (newPass !== confirm) return notify('The two new passwords do not match.', null, 'err');
  if (newPass === oldPass) return notify('Your new password must be different from the old one.', null, 'err');
  const btn = document.getElementById('lpSaveBtn'); if (btn.disabled) return; btn.disabled = true; const l = btn.textContent; btn.textContent = 'Saving…';
  try { await window.fbChangePassword(phoneToEmail((STATE.account || {}).phone), oldPass, newPass); btn.disabled = false; btn.textContent = l; notify('Login password changed', null, 'ok'); uiBack(); }
  catch (e) { btn.disabled = false; btn.textContent = l; const code = e && e.code || ''; notify(code === 'auth/invalid-credential' || code === 'auth/wrong-password' ? 'That is not your current login password.' : fbErrMsg(e), null, 'err'); }
};

// ── WITHDRAWAL PIN ──
var PINSET = { step: 0, old: '', val: '', first: '' };
uiDefine('pinset', {
  title: 'Withdrawal PIN',
  async load(){ await loadPinInfo(0); },
  reset(){ PINSET = { step: 0, old: '', val: '', first: '' }; },
  render(){
    const info = STATE.pinInfo || {}, has = !!info.set;
    PINSET.has = has; const stepTitle = PINSET.step === 0 && has ? 'Enter your current PIN' : PINSET.step === 2 ? 'Confirm your new PIN' : (has ? 'Enter your new PIN' : 'Set a 4-digit PIN');
    return { head: uiInnerHead('Withdrawal PIN', ''), style: 'padding-bottom:110px', body: '<section class="card lg big-hero" style="margin-top:4px"><span class="tile-ic t-red" style="width:56px;height:56px;border-radius:18px;margin-bottom:10px">' + uiIc('key', 'ic-24') + '</span><h2 id="pinsTitle">' + stepTitle + '</h2><p>You will enter this PIN every time you withdraw. Do not share it with anyone.</p>' +
      (info.locked ? '<div class="banner-note red mt12">' + uiIc('alert') + '<span>Withdrawals are locked for a short time after too many wrong PINs. Try again later.</span></div>' : '') +
      '<div class="pin mt16" id="pinsCells" data-pin>' + pinCellsHtml(0) + '</div>' + pinKeypad().replace(/pinKey\(/g, 'pinsKey(').replace('onclick="pinForgot()"', 'onclick="pinsForgot()"') + '</section>', cta: '<button class="btn btn-red btn-lg btn-block" id="pinsBtn" disabled onclick="pinsNext()">' + (has && PINSET.step === 0 ? 'Next' : 'Save PIN') + '</button>' };
  },
});
window.pinsKey = function(k){ if (PINSET.busy) return; if (k === 'del') PINSET.val = PINSET.val.slice(0, -1); else if (PINSET.val.length < 4) PINSET.val += k; const c = document.getElementById('pinsCells'); if (c) c.innerHTML = pinCellsHtml(PINSET.val.length); const b = document.getElementById('pinsBtn'); if (b) b.disabled = PINSET.val.length < 4; };
window.pinsForgot = function(){ window.pinForgot(); };
window.pinsNext = async function(){
  const v = PINSET.val; if (v.length < 4 || PINSET.busy) return;
  if (PINSET.has && PINSET.step === 0) { PINSET.old = v; PINSET.val = ''; PINSET.step = 1; return pinsRefresh('Enter your new PIN', 'Next'); }
  if (PINSET.step === 0 || PINSET.step === 1) { if (/^(\d)\1+$/.test(v)) return notify('Choose a PIN that is not all the same digit.', null, 'err'); PINSET.first = v; PINSET.val = ''; PINSET.step = 2; return pinsRefresh('Confirm your new PIN', 'Save PIN'); }
  if (v !== PINSET.first) { PINSET.val = ''; PINSET.step = PINSET.has ? 1 : 0; notify('The two PINs do not match. Try again.', null, 'err'); return pinsRefresh(PINSET.has ? 'Enter your new PIN' : 'Set a 4-digit PIN', 'Next'); }
  PINSET.busy = true; const b = document.getElementById('pinsBtn'); b.disabled = true; b.textContent = 'Saving…';
  const body = { pin: v }; if (PINSET.has) body.oldPin = PINSET.old;
  const r = await post('/account/withdrawal-pin', body); PINSET.busy = false;
  if (r.status !== 'success') { notify(r.message || 'Could not save the PIN', null, 'err'); PINSET.val = ''; PINSET.step = PINSET.has ? 0 : 0; return pinsRefresh(PINSET.has ? 'Enter your current PIN' : 'Set a 4-digit PIN', PINSET.has ? 'Next' : 'Save PIN'); }
  DATA.at.pin = 0; STATE.pinInfo = Object.assign(STATE.pinInfo || {}, { set: true }); notify('Withdrawal PIN saved', null, 'ok'); uiBack();
};
function pinsRefresh(title, btn){ const t = document.getElementById('pinsTitle'), c = document.getElementById('pinsCells'), b = document.getElementById('pinsBtn'); if (t) t.textContent = title; if (c) c.innerHTML = pinCellsHtml(0); if (b) { b.textContent = btn; b.disabled = true; } applyLanguage && applyLanguage(); }

// ── DOCUMENTS ──
function docBlocks(blocks){ return blocks.map(b => b.type === 'image' ? '<img src="' + uiEscAttr(b.image) + '" alt="" style="width:100%;height:auto;display:block;border-radius:12px;margin:10px 0">' : '<p style="white-space:pre-line">' + linkifyText(b.text || '') + '</p>').join(''); }
function docStatic(sections, intro){ return '<p style="margin-top:10px">' + intro + '</p>' + sections.map((s, i) => '<h3>' + (i + 1) + '. ' + s[0] + '</h3><p>' + s[1] + '</p>').join(''); }
function docCard(inner){ return '<section class="card lg pad doc" style="margin-top:4px;padding-top:6px">' + inner + '</section>'; }
uiDefine('about', {
  title: 'About',
  async load(){ DATA.about = null; const r = await api('/public/about-content'); if (r.status === 'success' && Array.isArray(r.blocks) && r.blocks.length) DATA.about = r.blocks; await loadSettings(20000); },
  render(){
    const s = uiSet(), blocks = DATA.about || [{ type: 'text', text: s.aboutText || (brandName() + ' is a mobile money platform where members buy chocolate-themed products, earn daily profit, and grow a team for extra commission. We focus on fast mobile money payments, clear numbers and friendly support.') }];
    return { head: uiInnerHead('About ' + brandName(), ''), body: '<section class="card lg big-hero" style="margin-top:4px">' + artImg('logo', 'logo-mark.svg', { alt: brandName(), w: 96, h: 96, style: 'border-radius:26px;box-shadow:0 16px 24px -10px rgba(60,20,0,.6);object-fit:contain' }) + '<h2 data-no-i18n>' + esc(brandName()) + '</h2><p>Version 1.0.0 · Sweet returns, every day.</p></section>' + '<section class="card lg pad doc" style="margin-top:13px">' + docBlocks(blocks) + '</section>' +
      '<section class="list mt16">' + uiRow('soft', 'book', 'Platform rules', '', "uiGo('rules');") + uiRow('soft', 'file-text', 'Terms of service', '', "uiGo('terms');") + uiRow('soft', 'shield-check', 'Privacy policy', '', "uiGo('privacy');") + '</section>' };
  },
});
uiDefine('rules', {
  title: 'Platform rules',
  async load(){ DATA.rules = null; const r = await api('/public/rules-content'); if (r.status === 'success' && Array.isArray(r.blocks) && r.blocks.length) DATA.rules = r.blocks; await loadSettings(20000); },
  render(){
    const s = uiSet();
    const inner = DATA.rules ? docBlocks(DATA.rules) : s.rulesText ? docBlocks([{ type: 'text', text: s.rulesText }]) : docStatic([
      ['Deposits', 'The minimum deposit is ' + uiMoney(s.minDeposit) + '. Deposits are credited after the payment is confirmed.'],
      ['Withdrawals', 'The minimum withdrawal is ' + uiMoney(s.minWithdraw) + (Number(s.withdrawMultiple) ? ' in multiples of ' + uiMoney(s.withdrawMultiple) : '') + (feeTable(s) ? '. The transfer fee depends on the amount: see Fee rates on the Withdraw page.' : '. A ' + withdrawalFeePct(s) + '% service fee applies.')],
      ['Products', 'Daily profit is paid automatically. Every order shows its payouts.'],
      ['Lucky draw', 'Each token is valid for one draw on the day it is activated.'],
      ['Fair use', 'One account per person. Multiple accounts or abuse can lead to suspension.']], 'Please read these rules carefully. They keep Choco fair for every member.');
    return { head: uiInnerHead('Platform rules', ''), body: docCard(inner) };
  },
});
uiDefine('terms', {
  title: 'Terms of service',
  render(){ return { head: uiInnerHead('Terms of service', ''), body: docCard(docStatic([['Acceptance', 'By creating an account you agree to these terms and to our privacy policy.'], ['Eligibility', 'You must be 18 or older and provide accurate information.'], ['Your account', 'Keep your password and withdrawal PIN secret. You are responsible for activity on your account.'], ['Payments', 'Payments are handled by licensed mobile money providers. Fees and limits are shown before you confirm.'], ['Prize draw', 'Draw results are final. Prizes are credited instantly to your wallet.'], ['Changes', 'We may update these terms and will notify you in the app.']], 'Welcome to Choco. These terms explain how the service works.')) }; },
});
uiDefine('privacy', {
  title: 'Privacy policy',
  render(){ return { head: uiInnerHead('Privacy policy', ''), body: docCard(docStatic([['What we collect', 'Phone number, name, transaction history and device information needed to run the service.'], ['How we use it', 'To process payments, protect your account, send notifications and improve Choco.'], ['Sharing', 'We share data only with payment providers and when required by law. We never sell your data.'], ['Your choices', 'You can change your password, PIN and notification settings at any time, or ask us to delete your account.']], 'Your privacy matters. This page explains what we do with your information.')) }; },
});

// ── APP DOWNLOAD ──
uiDefine('appdownload', {
  title: 'App Download',
  async load(){ await loadSettings(20000); },
  render(){
    const d = (uiUi().appDownload) || {}, steps = t => String(t || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
    const stepHtml = list => list.map((x, i) => '<div class="step"><span class="n">' + (i + 1) + '</span><div><b>' + esc(x) + '</b></div></div>').join('');
    const aSteps = steps(d.androidSteps), iSteps = steps(d.iosSteps);
    const defA = '<div class="step"><span class="n">1</span><div><b>Open the menu</b><small>Tap the three dots at the top right of your browser.</small></div></div><div class="step"><span class="n">2</span><div><b>Add to Home screen</b><small>Choose Install app or Add to Home screen.</small></div></div><div class="step"><span class="n">3</span><div><b>Open ' + esc(brandName()) + '</b><small>Find the icon on your home screen.</small></div></div>';
    const defI = '<div class="step"><span class="n">1</span><div><b>Tap Share</b><small>Use the share button in Safari.</small></div></div><div class="step"><span class="n">2</span><div><b>Add to Home Screen</b><small>Scroll down and tap Add to Home Screen.</small></div></div>';
    const links = (d.apkUrl ? '<a class="btn btn-gold btn-sm mt12" href="' + uiEscAttr(d.apkUrl) + '" target="_blank" rel="noopener">' + uiIc('download') + 'Download for Android</a> ' : '') + (d.iosUrl ? '<a class="btn btn-gold btn-sm mt12" href="' + uiEscAttr(d.iosUrl) + '" target="_blank" rel="noopener">' + uiIc('download') + 'Download for iPhone</a>' : '');
    return { head: uiInnerHead('App Download', ''), scope: 1,
      body: '<section class="dl-hero card-dark on-dark" style="margin-top:4px;background:var(--g-choco)"><div style="width:60%;position:relative;z-index:2">' + artImg('logo', 'logo-mark.svg', { w: 96, h: 96, style: 'width:44px;height:44px;border-radius:12px;object-fit:contain' }) + '<h2 style="font-size:19px;font-weight:800;margin-top:12px;line-height:1.15">Install ' + esc(brandName()) + ' on your phone</h2><p style="font-size:10.8px;color:#d8c8b0;margin-top:6px;line-height:1.4">' + (d.note ? esc(d.note) : 'Faster, full screen and always one tap away.') + '</p>' + (links || '<button class="btn btn-gold btn-sm mt12" onclick="promptInstallApp()">' + uiIc('download') + 'Install now</button>') + '</div>' +
        (artInfo('appdownload') ? '<div class="dl-art">' + artImg('appdownload', '', { style: 'width:100%;height:100%;object-fit:contain;object-position:right bottom' }) + '</div>' : '<div class="phone-mock"><div class="scr"><i style="top:24px;height:20px"></i><i style="top:50px;height:34px;background:#2b1409"></i><i style="top:90px;height:26px"></i><i style="top:122px;height:26px"></i></div></div>') + '</section>' +
        '<div class="sec-title"><h2>How to install</h2></div><div data-scope><div class="seg" data-tabs><button class="on" data-tab="a">Android</button><button data-tab="i">iPhone</button></div><section class="card pad" style="margin-top:11px"><div data-panel="a" class="stack" style="display:grid;gap:13px">' + (aSteps.length ? stepHtml(aSteps) : defA) + '</div><div data-panel="i" class="stack hide" style="display:grid;gap:13px">' + (iSteps.length ? stepHtml(iSteps) : defI) + '</div></section></div>' +
        '<section class="card pad" style="margin-top:13px;display:flex;gap:14px;align-items:center"><div class="dl-qr" id="dlQr" data-link="' + uiEscAttr(shareOrigin()) + '"></div><div><b style="font-size:13px">Scan to open on another phone</b><p class="muted" style="font-size:10.8px;margin-top:3px" data-no-i18n>' + esc(shareOrigin().replace(/^https?:\/\//, '')) + '</p></div></section>' };
  },
  mount(host){ const b = host.querySelector('#dlQr'); if (b) uiQrInto(b, b.getAttribute('data-link'), 'QR code that opens the app'); },
});
// Android: the phone's own install question, in one tap. Where the browser offers none (the page opened inside another app, or an iPhone) it says exactly what to do.
window.promptInstallApp = async function(){
  if (window.matchMedia && matchMedia('(display-mode: standalone)').matches || navigator.standalone) return notify('The app is already installed', null, 'ok');
  for (let i = 0; i < 10 && !window._installPrompt; i++) await new Promise(r => setTimeout(r, 150));
  const pr = window._installPrompt;
  if (pr) { window._installPrompt = null; try { await pr.prompt(); const c = await pr.userChoice; if (c && c.outcome === 'accepted') notify('Installing. Look for the icon on your home screen.', null, 'ok'); } catch (_) {} return; }
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1), secure = location.protocol === 'https:';
  if (ios) { const b = document.querySelector('[data-tab="i"]'); if (b) b.click(); return notify('Tap Share, then Add to Home Screen', null, 'info'); }
  if (/Android/.test(ua) && secure) return uiSheet('<h3>Install from Chrome</h3><p class="sub">Open this page in Chrome, then tap Install now. If it is already open in Chrome, tap the three dots and choose Install app.</p><a class="btn btn-red btn-lg btn-block mt16" href="' + uiEscAttr('intent://' + location.host + '/#Intent;scheme=https;package=com.android.chrome;end') + '">' + uiIc('download') + 'Open in Chrome</a>', { id: 'installSheet' });
  notify('Choose Add to Home screen in your browser menu', null, 'info');
};
// the short names the old app used
window.openSupportSheet = window.openHelpSheet = function(){ uiGo('help'); };
window.openAboutSheet = function(){ uiGo('about'); };
window.openRulesSheet = function(){ uiGo('rules'); };

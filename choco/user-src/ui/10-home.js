// ═══════════════════════════════════════════════════════════════════════════
// HOME  (design: pages/home.html, announcement.html)
// ═══════════════════════════════════════════════════════════════════════════
// Where an app route key (CONTRACT section 3) leads. A value starting with https:// opens outside the app.
var UI_ROUTES = {
  shop: ['shop'], orders: ['orders'], rewards: ['rewards'], wheel: ['spin'], lucky_draw: ['spin'], spin: ['spin'], points: ['points'], redeem: ['redeem'], redeem_points: ['redeem'], team: ['team'], vip: ['vip'], vip_level: ['vip'],
  giftcode: ['giftcode'], gift_code: ['giftcode'], checkin: ['checkin'], deposit: ['deposit'], withdraw: ['withdraw'], transactions: ['transactions'], notifications: ['notifications'], settings: ['settings'],
  support: ['help'], help: ['help'], app_download: ['appdownload'], salary_weekly: ['salary', { period: 'weekly' }], salary_monthly: ['salary', { period: 'monthly' }], salary_annual: ['salary', { period: 'annual' }], profile: ['profile'], shopping: ['shop'],
};
function uiLink(target){
  target = String(target || '').trim(); if (!target) return;
  if (/^https:\/\//i.test(target)) { const w = window.open(target, '_blank', 'noopener'); if (!w) location.href = target; return; }
  const r = UI_ROUTES[target]; if (r) uiGo(r[0], r[1]);
}
window.uiLink = uiLink;
function uiLinkAttr(target){ return target ? ' href="#" onclick="uiLink(' + uiEscAttr(JSON.stringify(String(target))) + ');return false;"' : ' href="#" onclick="return false;"'; }

var HOME_TILES = {
  shopping: ['bag', 'Shopping', 'shop'], redeem_points: ['shield-check', 'Redeem Points', 'redeem'], app_download: ['download', 'App Download', 'app_download'], team: ['users', 'Team', 'team'],
  lucky_draw: ['ticket', 'Lucky Draw', 'wheel'], vip_level: ['crown', 'VIP Level', 'vip'], gift_code: ['gift', 'Gift Code', 'giftcode'], settings: ['gear', 'Settings', 'settings'],
};
var HOME_QA = {
  checkin: ['c-green', 'calendar-check', 'Daily', 'Check-In', 'checkin'], team: ['c-orange', 'user-plus', 'Invite', 'Friends', 'team'], orders: ['c-red', 'box', 'My', 'Products', 'orders'],
  transactions: ['c-gold', 'file-text', 'Transactions', '', 'transactions'], support: ['c-slate', 'message', 'Help', 'Center', 'support'],
  deposit: ['c-green', 'wallet-plus', 'Deposit', '', 'deposit'], withdraw: ['c-orange', 'arrow-up', 'Withdraw', '', 'withdraw'], gift_code: ['c-red', 'gift', 'Gift', 'Code', 'giftcode'],
  wheel: ['c-gold', 'wheel', 'Lucky', 'Draw', 'wheel'], vip: ['c-slate', 'crown', 'VIP', 'Level', 'vip'], points: ['c-orange', 'coins', 'My', 'Points', 'points'],
};
var HOME_DEFAULT_QA = ['checkin', 'team', 'orders', 'transactions', 'support'];

function homeLaunchAt(){
  const s = uiSet(); let at = Number(s.launchAt); if (!at && s.launchDate) at = new Date(s.launchDate).getTime();
  return at > 0 && !isNaN(at) ? at : 0;
}
function homeHeroSlides(){
  const ui = uiUi(), hero = (ui.banners && ui.banners.hero) || [];
  // The owner's pictures, in the order the admin set. A slide with no picture is skipped once any slide has one (the built-in slides are samples).
  const real = hero.map(h => ({ slot: h.slot, a: artInfo(h.slot) || (h.slot === 'home' && STATE.homeBanner ? { url: STATE.homeBanner, w: 1098, h: 468 } : null), link: h.link })).filter(h => h.a);
  if (!real.length && !hero.length && STATE.homeBanner) real.push({ slot: 'home', a: { url: STATE.homeBanner, w: 1098, h: 468 }, link: '' });
  if (real.length) return real.map((h, i) => '<div class="hero-slide"' + (h.link ? ' style="cursor:pointer" onclick="uiLink(' + uiEscAttr(JSON.stringify(h.link)) + ')"' : '') + '><img src="' + uiEscAttr(h.a.url) + '" alt="" width="' + (h.a.w || 1098) + '" height="' + (h.a.h || 468) + '" data-art="' + h.slot + '" decoding="async"' + (i === 0 ? ' fetchpriority="high"' : '') + ' style="width:100%;height:100%;object-fit:cover"></div>');
  return [
    '<div class="hero-slide"><img src="art/hero-1.webp" alt="" width="366" height="156" decoding="async"><div class="txt"><small>New season</small><h3>Sweet daily earnings</h3><p>Pick a product and watch your balance grow.</p><a class="btn btn-red btn-sm" href="#" onclick="uiGo(\'shop\');return false;">Shop Now' + uiIc('arrow-right') + '</a></div></div>',
    '<div class="hero-slide dark"><img src="art/hero-2.webp" alt="" width="366" height="156" decoding="async"><div class="txt"><small>Invite and earn</small><h3>Earn on every friend</h3><p>Up to ' + (Number(uiSet().commL1) || 20) + '% commission on level 1.</p><a class="btn btn-gold btn-sm" href="#" onclick="uiGo(\'team\');return false;">Invite Friends' + uiIc('arrow-right') + '</a></div></div>',
    '<div class="hero-slide dark"><img src="art/hero-3.webp" alt="" width="366" height="156" decoding="async"><div class="txt"><small style="color:#ffe9a0">Daily lucky draw</small><h3>Win cash and points every day</h3><p style="opacity:.9">Spin the wheel with a token.</p><a class="btn btn-gold btn-sm" href="#" onclick="uiGo(\'spin\');return false;">Spin Now' + uiIc('arrow-right') + '</a></div></div>',
  ];
}
function homePromo(){
  const ui = uiUi(), pr = (ui.banners && ui.banners.promo) || null, a = artInfo((pr && pr.slot) || 'promo');
  if (a) return '<section class="promo on-dark"' + (pr && pr.link ? ' onclick="uiLink(' + uiEscAttr(JSON.stringify(pr.link)) + ')"' : '') + '><img src="' + uiEscAttr(a.url) + '" alt="" width="' + a.w + '" height="' + a.h + '" data-art="promo" decoding="async" loading="lazy" style="width:100%;height:100%;object-fit:cover"></section>';
  return '<section class="promo on-dark"><img src="art/promo-banner.webp" alt="" width="366" height="143" decoding="async" loading="lazy"><div class="txt"><div><small>Premium collection</small><h3>Rich cocoa. Richer returns.</h3></div><a class="btn btn-red btn-sm" href="#" onclick="uiGo(\'shop\');return false;">Shop Now' + uiIc('arrow-right') + '</a></div></section>';
}
function homeQuickActions(){
  let keys = (uiUi().quickActions || []).map(q => q.key).filter(k => HOME_QA[k]); if (!keys.length) keys = HOME_DEFAULT_QA;
  return keys.slice(0, 5).map(k => { const q = HOME_QA[k], i3 = IC3_QUICK[k]; return '<a href="#" onclick="uiLink(\'' + q[4] + '\');return false;">' + (i3 ? ic3Tile(i3[0], i3[1]) : '<span class="circ ' + q[0] + '">' + uiIc(q[1]) + '</span>') + '<span style="display:block;' + (q[3] ? 'max-width:52px;margin:0 auto;white-space:normal;text-wrap:balance' : '') + '">' + q[2] + (q[3] ? ' ' + q[3] : '') + '</span></a>'; }).join('');
}
function homeTiles(){
  let list = uiUi().tiles; if (!Array.isArray(list) || !list.length) list = Object.keys(HOME_TILES).map(k => ({ key: k, enabled: true }));
  return list.filter(t => t.enabled !== false && HOME_TILES[t.key]).map(t => { const d = HOME_TILES[t.key]; return '<a href="#" onclick="uiLink(\'' + d[2] + '\');return false;">' + (IC3_TILES[t.key] ? ic3Tile(IC3_TILES[t.key], '236,140,30') : '<span class="tile-ic">' + uiIc(d[0]) + '</span>') + '<span>' + d[1] + '</span></a>'; }).join('');
}
// The gear: in the page's top bar next to the bell, so it never lies on top of a banner or a card. Its menu opens under it.
function homeFab(){
  const f = uiUi().fab || { enabled: true, target: 'support' };
  if (f.enabled === false) return '';
  if (f.target && f.target !== 'support') return '<div class="fab-wrap"><button class="icon-btn cream fab" aria-label="Quick access" onclick="uiLink(' + uiEscAttr(JSON.stringify(f.target)) + ')">' + ic3Glyph('h-gear', 'h3') + '</button></div>';
  return '<div class="fab-wrap"><button class="icon-btn cream fab" aria-label="Quick settings" aria-expanded="false">' + ic3Glyph('h-gear', 'h3') + '</button><div class="fab-menu"><a href="#" onclick="uiGo(\'help\');return false;">' + ic3Glyph('m-headset', 'm3') + 'Support</a><a href="#" onclick="uiGo(\'settings\');return false;">' + ic3Glyph('m-gear', 'm3') + 'Settings</a><a href="#" onclick="uiGo(\'giftcode\');return false;">' + ic3Glyph('m-gift', 'm3') + 'Gift code</a></div></div>';
}
// The launch card. A launch date still to come: it counts DOWN to it (no LIVE badge); from that second on it counts up. Times by uiNow(), never the phone's own clock.
function homeLiveCard(){
  const at = homeLaunchAt(); if (!at) return '';
  const soon = uiNow() < at, days = String(Math.floor(Math.abs(uiNow() - at) / 864e5)).length, z = '0'.repeat(Math.max(3, days));
  const u = (v, l) => '<div class="u"><b data-u>' + v + '</b><small>' + l + '</small></div>', c = '<span class="c">:</span>';
  return '<section class="card-dark live-card on-dark' + (soon ? ' soon' : '') + '" aria-label="' + (soon ? 'Launching In' : 'Platform Live Since') + '"><span class="ant">' + uiIc(soon ? 'clock' : 'antenna', 'ic-18') + '</span><div class="mid"><div class="lbl">' + (soon ? 'Launching In' : 'Platform Live Since') + '</div>' +
    '<div class="cd" data-since="' + at + '">' + u(z, 'Days') + c + u('00', 'Hours') + c + u('00', 'Minutes') + c + u('00', 'Seconds') + '</div></div>' +
    '<div class="rt"><small>' + (soon ? 'Launch Date' : 'Launched On') + '</small><b>' + uiDateShort(at) + '</b><span class="pill ' + (soon ? 'pill-soon">SOON' : 'pill-live">LIVE') + '</span></div></section>';
}
// The launch moment has come while the card is on the screen: the card alone is written again, the rest of the page stays as it is.
function homeLiveFlip(cd){
  const old = cd.closest('.live-card'); if (!old) return; const w = document.createElement('div'); w.innerHTML = homeLiveCard(); const card = w.firstElementChild; if (!card) return;
  old.replaceWith(card); uiEnhance(card, { still: true }); applyLanguage && applyLanguage();
  if (UI.cur === 'home' && !UI.loading) UI.html = uiFrame(UI_PAGES.home, uiPartsFor(UI_PAGES.home, UI.params));
}
uiDefine('home', {
  nav: 'home', cls: 'pg-home', title: 'Home', keepOnAccount: true, has: () => !!(STATE.settings && STATE.account),
  async load(){ await Promise.all([loadUnread(), loadImages(), loadSettings(20000), loadAccount(5000)]); },
  render(){
    const sal = (cls, href, t, sub, img) => '<a class="' + cls + '" href="#" onclick="uiGo(\'salary\',{period:\'' + href + '\'});return false;"><b>' + t + '</b><small>' + sub + '</small>' + artImg('salary' + href, img + '.webp', { w: 91, h: 70 }) + '</a>';
    const dots = (n) => n > 1 ? '<div class="hero-dots">' + Array.from({ length: n }, (_, i) => '<i' + (i ? '' : ' class="on"') + '></i>').join('') + '</div>' : '';
    const slides = homeHeroSlides();
    const salaryOn = (uiSet().salaryEnabled !== false);
    return { head: uiTopbar(homeFab() + uiBellHtml('cream')), 
      body: '<section class="hero" aria-label="Promotions"><div class="hero-track">' + slides.join('') + '</div>' + dots(slides.length) + '</section>' +
        homeLiveCard() +
        '<nav class="card qa-home" aria-label="Quick actions"><div class="qa-grid">' + homeQuickActions() + '</div></nav>' +
        (salaryOn ? '<section class="salary">' + sal('wk', 'weekly', 'Weekly Salary', 'Claim every week', 'salary-weekly') + sal('mo', 'monthly', 'Monthly Salary', 'Claim every month', 'salary-monthly') + sal('an', 'annual', 'Annual Salary', 'Claim every year', 'salary-annual') + '</section>' : '') +
        homePromo() +
        '<section class="tiles">' + homeTiles() + '</section>' };
  },
});

// ── Announcement (the design's bottom sheet with the building artwork, Cancel + Learn More) ──
window.closeAnnouncement = function(){ uiCloseSheets(); };
function isAnyOverlayOpen(){ return !!(UI.sheets.length || UI.dialog || (window._mp && _mp.root && _mp.root.classList && _mp.root.classList.contains('show'))); }
function maybeShowAnnouncement(){
  const s = STATE.settings || {};
  if (!s.annEnabled || !(s.annTitle || s.annBody)) return;
  if (UI.cur !== 'home' || isAnyOverlayOpen()) return;
  uiSheet('<div class="sheet-hero"' + (artInfo('announcement') ? ' style="background:linear-gradient(180deg,rgba(27,12,4,.1),rgba(27,12,4,.55)),' + artCssUrl('announcement') + ' center/cover"' : '') + '><span class="grab"></span><span class="tile-ic t-red">' + uiIc('bell') + '</span></div>' +
    '<h3 style="margin-top:26px">' + esc(s.annTitle || 'Announcement') + '</h3>' +
    (s.annBody ? '<p class="sub" style="font-size:13px;line-height:1.5;margin:8px 4px 0;color:var(--ink-2)">' + linkifyText(s.annBody) + '</p>' : '') +
    '<div class="dialog-btns" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px"><button class="btn btn-cream btn-lg btn-pill" data-close>Cancel</button><button class="btn btn-red btn-lg btn-pill" onclick="uiCloseSheets();uiGo(\'about\')">Learn More</button></div>', { cls: 'hq', id: 'annSheet', nograb: true });
}
function maybeAnnounceOnEntry(){ setTimeout(() => { try { if (!isAnyOverlayOpen()) maybeShowAnnouncement(); } catch (_) {} }, 900); }
function maybeAnnounceAfterHomeNav(prev){ if (['shop', 'spin', 'rewards', 'profile', 'team'].indexOf(prev) === -1) return; if (!isAnyOverlayOpen()) maybeShowAnnouncement(); }

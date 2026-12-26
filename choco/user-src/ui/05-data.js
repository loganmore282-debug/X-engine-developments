// ═══════════════════════════════════════════════════════════════════════════
// VIEW LAYER, PART 2: data loaders. Each one fetches an endpoint of CONTRACT.md, keeps the last good answer in STATE and reports success.
// A missing or failing endpoint leaves the old value (or null) so the page shows its empty / error state; nothing is ever invented here.
// ═══════════════════════════════════════════════════════════════════════════
var DATA = { at: {} };
function dataFresh(key, ms){ return DATA.at[key] && Date.now() - DATA.at[key] < ms; }
async function dataGet(key, path, assign, maxAgeMs){
  if (maxAgeMs && dataFresh(key, maxAgeMs)) return true;
  const r = await api(path);
  if (r && r.status === 'success') { try { assign(r); } catch (_) {} DATA.at[key] = Date.now(); return true; }
  return false;
}
function dataReset(){ DATA.at = {}; STATE.orders = null; STATE.points = null; STATE.pointsLedger = null; STATE.redeemItems = null; STATE.wheel = null; STATE.wheelWinners = null; STATE.wheelHistory = null; STATE.vip = null; STATE.salary = null; STATE.salaryHistory = null; STATE.checkin = null; STATE.notifications = null; STATE.unread = 0; STATE.pinInfo = null; STATE.images = null; STATE.withdrawals = null; }
async function loadAccount(maxAge){
  return dataGet('account', '/account', r => { STATE.account = r.account; if (r.region) applyRegion(r.region); }, maxAge);
}
async function loadSettings(maxAge){
  return dataGet('settings', '/public/settings', r => { STATE.settings = r.settings || {}; if (STATE.settings.region) applyRegion(STATE.settings.region); applyBrandName(); }, maxAge);
}
async function loadProducts(maxAge, filter){
  return dataGet('products', '/public/products', r => { STATE.products = r.products || []; }, maxAge);
}
async function loadImages(maxAge){ return loadArt(false); }
async function loadOrders(filter, maxAge){
  const f = filter || 'all';
  return dataGet('orders:' + f, '/orders?filter=' + f, r => { STATE.orders = STATE.orders || {}; STATE.orders[f] = { orders: r.orders || [], counts: r.counts || {}, totals: r.totals || {} }; }, maxAge);
}
async function loadUnread(){
  return dataGet('unread', '/notifications/unread', r => { STATE.unread = Number(r.unread) || 0; updateBellBadges(); npopFeed(r.latest); }, 4000);
}
async function loadNotifications(){
  return dataGet('notifications', '/notifications?limit=50', r => { STATE.notifications = r.notifications || []; STATE.unread = Number(r.unread) || 0; updateBellBadges(); }, 0);
}
async function loadPoints(maxAge){
  return dataGet('points', '/points', r => { STATE.points = r; }, maxAge);
}
async function loadWheel(maxAge){
  return dataGet('wheel', '/wheel/status', r => { STATE.wheel = r; }, maxAge);
}
async function loadVip(maxAge){
  return dataGet('vip', '/vip/status', r => { STATE.vip = r; }, maxAge);
}
async function loadSalary(maxAge){
  return dataGet('salary', '/salary/status', r => { STATE.salary = r.periods || {}; }, maxAge);
}
async function loadCheckin(month, maxAge){
  return dataGet('checkin:' + (month || ''), '/checkin/status' + (month ? '?month=' + month : ''), r => { STATE.checkin = r; }, maxAge);
}
async function loadPinInfo(maxAge){
  return dataGet('pin', '/account/withdrawal-pin', r => { STATE.pinInfo = { set: !!r.set, required: !!r.required, locked: !!r.locked, lockedUntil: r.lockedUntil || null }; }, maxAge);
}
async function loadTransactions(maxAge){
  return dataGet('transactions', '/transactions', r => { STATE.transactions = r.transactions || []; STATE.transactionsTruncated = !!r.truncated; }, maxAge);
}
async function loadBanks(maxAge){
  return dataGet('banks', '/bank/list', r => { STATE.bankAccounts = r.accounts || []; }, maxAge);
}
async function loadTeam(maxAge){
  return dataGet('team', '/team/stats', r => { STATE.teamStats = r; }, maxAge);
}
function updateBellBadges(){
  document.querySelectorAll('[data-bell]').forEach(b => {
    let dot = b.querySelector('.badge-dot'); const n = unreadMessageCount();
    if (n && !dot) { dot = document.createElement('span'); dot.className = 'badge-dot'; b.appendChild(dot); }
    if (dot) { if (n) dot.textContent = n > 99 ? '99+' : String(n); else dot.remove(); }
  });
}
function unreadMessageCount(){ return Number(STATE.unread) || 0; }
function uiAcc(){ return STATE.account || {}; }
function uiSet(){ return STATE.settings || {}; }
function uiUi(){ return (STATE.settings && STATE.settings.ui) || {}; }
// A product as the new design needs it, from either the new contract fields or the old names.
function uiProduct(p){
  p = p || {};
  const status = p.status || (p.comingSoon ? 'coming_soon' : (p.active === false ? 'sold_out' : 'active')); const st = status === 'soldout' ? 'sold_out' : status === 'soon' ? 'coming_soon' : status;
  return {
    key: p.key, name: p.name || '', image: (/^\/products\/product-\d+\.jpg$/.test(p.image || '') ? '' : (p.image || '')), price: Number(p.price) || 0,
    days: Number(p.durationDays != null ? p.durationDays : p.cycle) || 0, total: Number(p.totalReturn != null ? p.totalReturn : p.expectedReturn) || 0, daily: Number(p.dailyProfit != null ? p.dailyProfit : p.dailyPayout) || 0,
    cashback: Number(p.cashback) || 0, cashbackDelay: Number(p.cashbackDelayMinutes) || 0, invite: Number(p.inviteBonus) || 0, points: Number(p.points) || 0, featured: !!p.featured, status: st,
    open: p.isOpen !== false && p.open !== false, opensAt: p.opensAt || null, closesAt: p.closesAt || null, order: p.order, raw: p,
  };
}
function uiProducts(){ return (STATE.products || []).map(uiProduct); }
function uiProductByKey(k){ return uiProducts().find(p => p.key === k) || null; }
// A product's own picture (an address from the server, never a data: blob), else the default for its place in the list (Pictures tab: product1..product12, one for each of the first twelve products, climbing in richness with the price), else the built-in art.
function uiProductPic(p){
  // the picture always fills the box it is put in (a card's 54px square, the order page's 64px, the buy sheet's 132px): the art is 150px and the uploaded one 450px, so without this a small box shows only the corner of it
  const fill = 'width:100%;height:100%;object-fit:cover;display:block';
  if (p.image) return '<img src="' + uiEscAttr(p.image) + '" alt="' + uiEscAttr(p.name) + '" width="450" height="450" decoding="async" loading="lazy" style="' + fill + '">';
  // which of the twelve: its place in the shop list, or (when the list is not loaded yet, e.g. My Orders opened first) the number in its name
  let i = uiProducts().findIndex(x => x.key === p.key);
  if (i < 0) { const m = /(\d+)\s*$/.exec(String(p.key || p.name || '')); i = m ? Number(m[1]) - 1 : 0; }
  i = ((i % 12) + 12) % 12 + 1;
  return artImg('product' + i, 'product-' + i + '.svg', { alt: p.name, w: 150, h: 150, lazy: true, style: fill });
}

// ── small shared helpers (phone display, copy) ───────────────────────────────
// "+256 771 234 567" / "+225 07 48 31 92 56" from whatever the server stored.
function formatPhoneDisplay(phone){
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  const dc = dial();
  if (d.slice(0, dc.length) === dc && d.length > localLen()) d = d.slice(dc.length);
  if (!keepsLeadZero()) d = d.replace(/^0+/, '');
  const groups = d.length === 9 ? d.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : d.length === 10 ? d.replace(/(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/, '$1 $2 $3 $4 $5') : d;
  return dialPlus() + ' ' + groups;
}
function maskPhone(phone){
  const s = String(phone || '').replace(/\D/g, '');
  if (s.length < 7) return phone || '';
  return s.slice(0, s.length - 7) + '****' + s.slice(-4);
}
function maskedTail(phone){ const d = String(phone || '').replace(/\D/g, ''); return d ? '****' + d.slice(-4) : '****'; }
var _lastTapAt = {};
function rapidTapGuardOk(key){ const now = Date.now(); if (now - (_lastTapAt[key] || 0) < 700) return false; _lastTapAt[key] = now; return true; }
function writeClipboard(text, btn){
  const done = () => { if (btn) { btn.classList.add('copy-flash'); setTimeout(() => btn.classList.remove('copy-flash'), 600); } notify(btnCopiedMsg(btn), null, 'ok'); };
  const fallback = () => { try { const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch (_) { notify('Could not copy'); } };
  if (!navigator.clipboard) return fallback();
  navigator.clipboard.writeText(text).then(done).catch(fallback);
}
function btnCopiedMsg(btn){ return (btn && btn.getAttribute && btn.getAttribute('data-msg')) || 'Copied'; }
window.copyText = function(text, btn){ if (!text || !rapidTapGuardOk('copy:' + text)) return; writeClipboard(text, btn || null); };
// true while the member is typing: a data refresh must never repaint under their fingers
function uiFormBusy(){ const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.id !== 'countrySearch'); }
function uiOnAccountChanged(){
  const def = UI_PAGES[UI.cur];
  uiPatchBalances();
  if (!def || def.static || def.keepOnAccount || UI.sheets.length || UI.dialog || uiFormBusy() || UI.loading || document.body.classList.contains('skel')) return;
  // a page with a form on it is never painted again under the member's hands (the wallet figure in it is updated in place just above)
  if (typeof ART_NO_REPAINT !== 'undefined' && ART_NO_REPAINT.indexOf(UI.cur) >= 0) return;
  uiRepaint(true);
}
function uiOnSettingsChanged(){ const def = UI_PAGES[UI.cur]; if (def && def.onSettings && !UI.sheets.length && !uiFormBusy()) def.onSettings(); }
// pages with forms keep their DOM; the wallet figure inside them updates in place
function uiPatchBalances(){ const a = STATE.account || {}; document.querySelectorAll('[data-bind="balance"]').forEach(e => { e.textContent = uiMoney(a.walletBalance); }); }
function renderHome(){ uiOnAccountChanged(); }
function renderAccount(){ uiOnAccountChanged(); }

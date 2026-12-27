// ═══════════════════════════════════════════════════════════════════════════
// SHOP, PRODUCT, BUY SHEET, MY ORDERS  (design: shop.html, product.html, product-buy*.html, orders*.html, order-detail.html)
// ═══════════════════════════════════════════════════════════════════════════
function uiKv(a, b){ return '<div class="kv"><span>' + a + '</span><b>' + b + '</b></div>'; }
function uiSeg(items, on){ return '<div class="seg" data-tabs>' + items.map((t, i) => '<button class="' + (i === on ? 'on' : '') + '" data-tab="' + i + '">' + t + '</button>').join('') + '</div>'; }
function uiEmpty(img, title, text, btn){
  return '<div class="card empty" style="margin-top:6px">' + artImg('empty' + String(img).replace(/^empty-/, ''), img + (img === 'empty-box' ? '.webp' : '.svg'), { w: 140, h: 120 }) + '<h3>' + title + '</h3><p>' + text + '</p>' + (btn || '') + '</div>';
}
function uiLoadError(retry){
  return '<div class="card empty load-error" style="margin-top:6px">' + artImg('emptybox', 'empty-box.webp', { w: 140, h: 120 }) + '<h3>Could not load</h3><p>Check your connection and try again.</p><button class="btn btn-red btn-sm" onclick="' + (retry || 'uiReload()') + '">Try again</button></div>';
}
function uiReload(){ DATA.at = {}; uiGo(UI.cur, UI.params, { replace: true }); }
window.uiReload = uiReload;

// ── product card (list) ──
function productStatusPill(p){ return p.status === 'active' ? '<span class="act">Active</span>' : p.status === 'sold_out' ? '<span class="act off">Sold out</span>' : '<span class="act off">Coming soon</span>'; }
function productBuyable(p){ return p.status === 'active' && p.open; }
function productCard(p){
  const buyOk = productBuyable(p);
  const figs = [['Daily Profit', p.daily], ['Total Return', p.total], ['Invite Bonus', p.invite], ['Cashback', p.cashback]].map(f => '<div><small>' + f[0] + '</small><b>' + uiMoney(f[1]) + '</b></div>').join('') + (p.points ? '<div><small>Points</small><b>' + uiNum(p.points) + ' P</b></div>' : '');
  return '<article class="pcard" data-item="' + uiEscAttr(p.key) + '"><a class="top" href="#" onclick="uiGo(\'product\',{key:' + uiEscAttr(JSON.stringify(p.key)) + '});return false;"><div class="pic">' + uiProductPic(p) + '</div><div class="info"><h3>' + esc(p.name) + '</h3>' +
    '<div class="meta"><span class="pill pill-gold">' + uiIc('calendar') + p.days + ' Days</span>' + productStatusPill(p) + '</div><div class="figs">' + figs + '</div>' +
    '<div class="earn">' + uiIc('gift') + '<span>Earn daily profit and get attractive bonuses.</span></div></div></a>' +
    '<div class="foot"><div><small>Price</small><div class="price">' + uiMoney(p.price) + '</div></div><div class="buy"><a class="btn btn-red' + (buyOk ? '' : ' is-disabled') + '" href="#" ' + (buyOk ? 'onclick="openInvestConfirm(' + uiEscAttr(JSON.stringify(p.key)) + ');return false;"' : 'onclick="return false;" aria-disabled="true"') + '>' + uiIc('cart') + (p.status === 'coming_soon' ? 'Coming soon' : p.status === 'sold_out' ? 'Sold out' : 'Buy Now') + '</a><span class="secure">' + uiIc('shield-check') + '100% Secure</span></div></div></article>';
}
var SHOP = { filter: 'all' };
function shopList(){
  const all = uiProducts();
  return all.filter(p => SHOP.filter === 'all' || (SHOP.filter === 'active' ? p.status === 'active' : p.featured));
}
function shopListHtml(){
  const list = shopList();
  if (!(STATE.products || []).length && !SHOP.ok) return uiLoadError();
  if (!list.length) return uiEmpty('empty-box', 'No products here yet', 'New chocolate collections are coming soon. Check back later or browse all products.', SHOP.filter === 'all' ? '' : '<button class="btn btn-red btn-sm" onclick="shopFilter(\'all\')">All Products</button>');
  return list.map(productCard).join('');
}
window.shopFilter = function(f){
  SHOP.filter = f;
  document.querySelectorAll('.chips [data-filter]').forEach(b => b.classList.toggle('on', b.getAttribute('data-filter') === f));
  const el = document.getElementById('plist'); if (el) { el.innerHTML = shopListHtml(); applyLanguage && applyLanguage(); }
};
uiDefine('shop', {
  nav: 'shop', title: 'Shop',
  async load(){ const ok = await Promise.all([loadProducts(0), loadUnread(), loadSettings(20000)]); SHOP.ok = ok[0]; startProductCountdowns && 0; },
  render(){
    const chip = (k, ic, t) => '<button class="chip' + (SHOP.filter === k ? ' on' : '') + '" data-filter="' + k + '" onclick="shopFilter(\'' + k + '\')">' + uiIc(ic) + t + '</button>';
    return { head: uiTopbar(), body: '<section class="shop-head"><div class="tt"><h1 class="page-title">Products</h1><span class="bar"></span><p class="page-sub">Choose a product and start earning</p></div>' +
      '<a class="card-dark my-orders on-dark" href="#" onclick="uiGo(\'orders\');return false;"><span class="tile-ic soft-dark">' + uiIc('bag') + '</span><span style="min-width:0"><b>My Orders</b><small>View your orders' + uiIc('chevron-right') + '</small></span></a></section>' +
      '<div class="chips" style="margin-top:14px">' + chip('all', 'grid', 'All Products') + chip('active', 'bolt', 'Active') + chip('featured', 'star', 'Featured') + '</div>' +
      '<div style="margin-top:6px" id="plist">' + shopListHtml() + '</div>' };
  },
  async live(){ const before = JSON.stringify(STATE.products); const r = await api('/public/products'); if (r.status !== 'success') return false; STATE.products = r.products || []; return before !== JSON.stringify(STATE.products) || undefined; },
});

// ── product detail ──
var PRODUCT_DETAIL = null;
uiDefine('product', {
  title: 'Product details',
  stale(){ return !dataFresh('products', 60000); },   // a price is only shown from memory when it was fetched a moment ago
  async load(params){ await Promise.all([loadProducts(10000), loadAccount(5000)]); },
  render(params){
    const p = uiProductByKey(params.key);
    const share = '<button class="icon-btn cream" onclick="shareProduct()" aria-label="Share">' + uiIc('share') + '</button>';
    if (!p) return { head: uiInnerHead('Product details', ''), body: uiLoadError('uiBack()'), };
    const stat = (k, tone, ic, lab, val) => '<div class="card stat" style="text-align:center;padding:12px 6px"><span class="tile-ic ' + tone + ' sm" style="margin:0 auto 7px">' + uiIc(ic) + '</span><small>' + lab + '</small><b style="font-size:11.5px">' + val + '</b></div>';
    const pill = p.status === 'active' ? '<span class="pill pill-green" style="position:absolute;right:12px;top:12px">Active</span>' : '<span class="pill pill-grey" style="position:absolute;right:12px;top:12px">' + (p.status === 'sold_out' ? 'Sold out' : 'Coming soon') + '</span>';
    const buyOk = productBuyable(p);
    return { head: uiInnerHead('Product details', share), style: 'padding-bottom:110px',
      body: '<section class="card lg" style="margin-top:4px;overflow:hidden"><div style="height:176px;display:grid;place-items:center;background:radial-gradient(circle at 50% 40%,#fff3c8,#f7d98f 70%);position:relative">' +
        '<span style="width:132px;height:132px;border-radius:26px;box-shadow:0 18px 26px -10px rgba(60,20,0,.6);overflow:hidden;display:block">' + uiProductPic(p).replace('<img ', '<img style="width:100%;height:100%;object-fit:cover" ') + '</span>' + pill + '</div>' +
        '<div style="padding:14px 16px 16px"><div class="flex between items-c gap8"><h2 style="font-size:17px;font-weight:800;min-width:0;overflow-wrap:anywhere">' + esc(p.name) + '</h2><span class="pill pill-gold" style="height:20px">' + uiIc('calendar', 'ic-14') + p.days + ' Days</span></div>' +
        '<div class="flex between items-c" style="margin-top:8px;gap:10px"><div><small class="muted" style="font-size:9.5px">Price</small><div class="red" style="font-size:21px;font-weight:800;line-height:1.1;overflow-wrap:anywhere">' + uiMoney(p.price) + '</div></div><div style="text-align:right"><small class="muted" style="font-size:9.5px">Total return</small><div style="font-size:15px;font-weight:800;color:var(--green-500)">' + uiMoney(p.total) + '</div></div></div></div></section>' +
        '<section class="stat-grid" style="grid-template-columns:repeat(3,1fr);margin-top:13px;gap:8px">' + stat('d', 't-gold', 'trending-up', 'Daily Profit', uiMoney(p.daily)) + stat('i', 't-gold', 'users', 'Invite Bonus', uiMoney(p.invite)) + stat('c', 't-gold', 'coin', 'Cashback', uiMoney(p.cashback)) + '</section>' +
        '<section class="card pad" style="margin-top:13px"><div class="card-title" style="margin-bottom:6px">' + uiIc('list', 'ic-16') + 'Details</div>' + uiKv('Cycle', p.days + ' days') + uiKv('Daily profit paid', 'Every day') + uiKv('Principal returned', 'Within the total return') +
        (p.cashback ? uiKv('Cashback', p.cashbackDelay ? 'After ' + p.cashbackDelay + ' minutes' : 'Instantly') : '') + uiKv('Points', p.points ? '+' + uiNum(p.points) + ' P' : 'None') + '</section>' +
        '<section class="card pad" style="margin-top:13px"><div class="card-title" style="margin-bottom:12px">' + uiIc('sparkle', 'ic-16') + 'How it works</div><div class="timeline"><div class="it done"><b>Buy the product</b><small>Paid from your wallet balance.</small></div><div class="it"><b>Earn every day</b><small>Daily profit is credited automatically.</small></div><div class="it"><b>Cycle completes</b><small>Your full return has been paid out.</small></div></div></section>',
      cta: buyOk ? '<button class="btn btn-red btn-lg btn-block" onclick="openInvestConfirm(' + uiEscAttr(JSON.stringify(p.key)) + ')">' + uiIc('cart') + 'Buy Now · ' + uiMoney(p.price) + '</button>' : '<button class="btn btn-cream btn-lg btn-block is-disabled" disabled>' + (p.status === 'sold_out' ? 'Sold out' : 'Coming soon') + '</button>' };
  },
});
window.shareProduct = function(){ const p = UI.params && uiProductByKey(UI.params.key); const url = shareLinkFor(); window.shareOut(url, p ? p.name + ' · ' + brandName() : t('Join me on') + ' ' + brandName(), p ? p.name : brandName()); };
function shareLinkFor(){ const a = STATE.account || {}; return a.referralCode ? shareOrigin() + '/code=' + encodeURIComponent(a.referralCode) : shareOrigin(); }

// ── buy sheet: Confirm purchase ──
window.openInvestConfirm = function(key, btn){
  const p = uiProductByKey(key); if (!p) return;
  const bal = Number((STATE.account || {}).walletBalance) || 0, low = bal < p.price, short = Math.max(0, p.price - bal);
  const html = '<h3>Confirm purchase</h3><div class="flex items-c gap12" style="margin-top:14px;padding:10px;border-radius:14px;background:#fbf7ec;box-shadow:0 0 0 1px #eadfc6 inset"><span style="width:54px;height:54px;border-radius:12px;flex:none;overflow:hidden;display:block">' + uiProductPic(p).replace('<img ', '<img style="width:100%;height:100%;object-fit:cover" ') + '</span><div style="min-width:0"><div style="font-weight:800;font-size:13px">' + esc(p.name) + '</div><div class="muted" style="font-size:10.5px">' + p.days + ' days · Daily ' + uiMoney(p.daily) + '</div></div></div>' +
    '<div style="margin-top:6px">' + uiKv('Price', uiMoney(p.price)) + uiKv('Wallet balance', '<span class="' + (low ? 'red' : '') + '">' + uiMoney(bal) + '</span>') + (p.cashback ? uiKv('Cashback you get', '<span class="green">+' + uiMoney(p.cashback) + '</span>') : '') + (low ? '' : uiKv('Balance after purchase', uiMoney(bal - p.price))) + '</div>' +
    (low ? '<div class="banner-note red mt12">' + uiIc('alert') + '<span>Not enough balance. Deposit at least <b>' + uiMoney(short) + '</b> to continue.</span></div>' : '') +
    '<div class="dialog-btns" style="display:grid;grid-template-columns:1fr 1.5fr;gap:10px;margin-top:16px"><button class="btn btn-cream btn-lg" data-close>Cancel</button>' +
    (low ? '<button class="btn btn-red btn-lg" onclick="uiCloseSheets();uiGo(\'deposit\')">' + uiIc('plus') + 'Deposit</button>' : '<button class="btn btn-red btn-lg" id="buyConfirmBtn" onclick="doInvest(' + uiEscAttr(JSON.stringify(key)) + ',this)">Confirm purchase</button>') + '</div>';
  uiSheet(html, { id: 'buySheet' });
};
window.doInvest = async function(key, btn){
  if (!btn || btn.disabled) return;
  const p = uiProductByKey(key); btn.disabled = true; const label = btn.textContent; btn.textContent = 'Buying…';
  const r = await api('/invest/create', { method: 'POST', body: JSON.stringify({ tierKey: key }) });
  if (r.status !== 'success') {
    btn.disabled = false; btn.textContent = label;
    if (r.code === 'INSUFFICIENT_BALANCE' || /^Need .*, have /.test(String(r.message || ''))) { uiCloseSheets(true); await loadAccount(0); openInvestConfirm(key); return; }
    notify(r.message || 'Could not complete the purchase', null, 'err'); return;
  }
  DATA.at = {}; await loadAccount(0);
  uiCloseSheets();
  notify('Purchase successful!', null, 'ok');
  uiGo('orders', null, { fast: true });
};

// ── My Orders ──
var ORDERS = { tab: 0 };
function orderCard(o){
  const done = o.status === 'finished', pct = Math.round(uiClamp(Number(o.progress) || 0, 0, 1) * 100), day = Math.min(o.durationDays || 0, o.payoutsMade != null ? o.payoutsMade : Math.round(pct / 100 * (o.durationDays || 0)));
  return '<article class="card" data-oid="' + uiEscAttr(String(o.id)) + '" style="padding:13px"><a href="#" style="display:block" onclick="uiGo(\'order\',{id:' + uiEscAttr(JSON.stringify(o.id)) + '});return false;"><div class="flex gap12"><div class="pic" style="width:54px;height:54px;border-radius:12px;overflow:hidden;flex:none">' + (o.image ? '<img src="' + uiEscAttr(o.image) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : uiProductPic({ key: o.productKey, name: o.productName, image: '' })) + '</div><div class="grow"><div class="flex between items-c gap8"><h3 style="font-size:12.6px;font-weight:800;min-width:0;overflow-wrap:anywhere">' + esc(o.productName) + '</h3>' + (done ? '<span class="pill pill-grey">Completed</span>' : '<span class="pill pill-green">Running</span>') + '</div>' +
    '<div class="muted" style="font-size:10px;margin-top:3px">Order #' + esc(String(o.id).slice(-8).toUpperCase()) + '</div><div class="flex between" style="margin-top:8px;font-size:10px;color:var(--muted)"><span>Day ' + day + '/' + (o.durationDays || 0) + '</span><b style="color:var(--ink)" data-pct>' + pct + '%</b></div><div class="progress" style="margin-top:4px"><i data-bar style="width:' + pct + '%"></i></div></div></div>' +
    '<div class="figs" style="margin-top:12px"><div><small>Earned so far</small><b class="green">' + uiMoney(o.paidOut) + '</b></div><div><small>Daily Profit</small><b>' + uiMoney(o.dailyProfit) + '</b></div><div><small>' + (done ? 'Ended on' : 'Ends on') + '</small><b>' + uiDateShort(o.endsAt) + '</b></div></div></a></article>';
}
function ordersPanel(list, emptyTitle, emptyText){
  if (!list.length) return uiEmpty('empty-box', emptyTitle, emptyText, '<button class="btn btn-red btn-sm" onclick="uiGo(\'shop\')">Shop Now</button>');
  return list.map(orderCard).join('');
}
uiDefine('orders', {
  title: 'My Orders',
  async load(){ await Promise.all([loadOrders('all', 0), loadAccount(5000)]); },
  render(){
    const d = (STATE.orders && STATE.orders.all) || null;
    const right = '<a class="icon-btn cream" href="#" onclick="uiGo(\'shop\');return false;" aria-label="Shop">' + ic3Glyph('h-bag', 'h3 hb') + '</a>';
    if (!d) return { head: uiInnerHead('My Orders', right), body: uiLoadError() };
    const act = d.orders.filter(o => o.status !== 'finished'), fin = d.orders.filter(o => o.status === 'finished');
    const tot = d.totals || {};
    return { head: uiInnerHead('My Orders', right), scope: 1,
      body: '<div data-scope><div class="stat-grid" style="margin:4px 0 13px"><div class="card-dark on-dark stat dark" style="padding:12px 14px"><small>Total invested</small><b data-money>' + uiMoney(tot.invested) + '</b></div><div class="card stat"><small>Earned so far</small><b class="green" data-money>' + uiMoney(tot.earned) + '</b></div></div>' +
        uiSeg(['Active (' + act.length + ')', 'Finished (' + fin.length + ')'], ORDERS.tab) +
        '<div data-panel="0" class="stack ' + (ORDERS.tab ? 'hide' : '') + '" style="margin-top:13px;display:grid;gap:12px">' + ordersPanel(act, 'No active orders', 'Buy a product to start earning every day.') + '</div>' +
        '<div data-panel="1" class="stack ' + (ORDERS.tab ? '' : 'hide') + '" style="margin-top:13px;display:grid;gap:12px">' + ordersPanel(fin, 'No finished orders', 'Completed orders show up here.') + '</div></div>' };
  },
  mount(host){ host.querySelectorAll('[data-tabs] [data-tab]').forEach(b => b.addEventListener('click', () => { ORDERS.tab = Number(b.getAttribute('data-tab')); })); },
  // The running orders' progress moves every second (it is worked out from the clock), so it is NOT what decides to redraw the page: that made the whole page fade out and back every few seconds.
  // The page is redrawn only when something real changed (a new order, an order finished, money paid out); the bars are moved in place.
  async live(){
    const sig = () => JSON.stringify(((STATE.orders && STATE.orders.all && STATE.orders.all.orders) || []).map(o => Object.assign({}, o, { progress: 0, nextPayoutAt: 0 }))) + JSON.stringify((STATE.orders && STATE.orders.all && STATE.orders.all.totals) || {});
    const before = sig(); await loadOrders('all', 0);
    if (before !== sig()) return true;
    try { const root = document; ((STATE.orders && STATE.orders.all && STATE.orders.all.orders) || []).forEach(o => { const card = root.querySelector('[data-oid="' + String(o.id).replace(/["\\]/g, '') + '"]'); if (!card) return; const pct = Math.round(uiClamp(Number(o.progress) || 0, 0, 1) * 100), bar = card.querySelector('[data-bar]'), t = card.querySelector('[data-pct]'); if (bar) bar.style.width = pct + '%'; if (t) t.textContent = pct + '%'; }); } catch (_) {}
    // (nothing returned = nothing to redraw; `false` would mean the refresh FAILED)
  },
});
uiDefine('order', {
  title: 'Order details',
  async load(p){ DATA.order = null; const r = await api('/orders/detail?id=' + encodeURIComponent(p.id)); if (r.status === 'success') DATA.order = r; },
  render(){
    const d = DATA.order;
    if (!d) return { head: uiInnerHead('Order details', ''), body: uiLoadError() };
    const o = d.order, done = o.status === 'finished', pct = Math.round(uiClamp(Number(o.progress) || 0, 0, 1) * 100);
    const pay = (d.payouts || []).map(x => '<div class="it done"><b>+' + uiMoney(x.amount) + '</b><small>' + (x.createdAt ? uiWhen(x.createdAt) : uiDateShort(x.date) + (x.time ? ', ' + esc(String(x.time).slice(0, 5)) : '')) + '</small></div>').join('');
    const next = !done && o.nextPayoutAt ? '<div class="it"><b>Next payout</b><small>' + uiWhen(o.nextPayoutAt) + '</small></div>' : '';
    return { head: uiInnerHead('Order details', ''),
      body: '<section class="card-dark on-dark" style="margin-top:4px;padding:16px"><div class="flex gap12 items-c"><div style="width:64px;height:64px;border-radius:14px;overflow:hidden;flex:none">' + (o.image ? '<img src="' + uiEscAttr(o.image) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : uiProductPic({ key: o.productKey, name: o.productName, image: '' })) + '</div><div class="grow"><div class="flex between items-c gap8"><h2 style="font-size:15px;font-weight:800;min-width:0">' + esc(o.productName) + '</h2>' + (done ? '<span class="pill pill-grey">Completed</span>' : '<span class="pill pill-green">Running</span>') + '</div><div class="w-label" style="margin-top:3px">#' + esc(String(o.id).slice(-8).toUpperCase()) + ' · ' + o.durationDays + ' days</div></div></div>' +
        '<div class="flex between" style="margin-top:16px;font-size:10px;color:var(--on-dark-muted)"><span>Day ' + (o.payoutsMade || 0) + '/' + o.durationDays + '</span><b style="color:#fff">' + pct + '%</b></div><div class="progress" style="margin-top:5px;background:rgba(255,255,255,.14)"><i style="width:' + pct + '%"></i></div>' +
        '<div class="w-stats" style="margin-top:14px"><div style="grid-column:span 2"><small>Earned so far</small><b style="font-size:14px;color:var(--gold-300)">' + uiMoney(o.paidOut) + '</b></div><div style="grid-column:span 2"><small>Total return</small><b style="font-size:14px">' + uiMoney(o.totalReturn) + '</b></div></div></section>' +
        '<section class="card pad" style="margin-top:13px"><div class="card-title" style="margin-bottom:4px">' + uiIc('file-text', 'ic-16') + 'Order information</div>' + uiKv('Order number', '#' + esc(String(o.id).slice(-8).toUpperCase())) + uiKv('Purchased on', uiDateTime(o.startedAt)) + uiKv('Price', uiMoney(o.price)) + uiKv('Daily Profit', uiMoney(o.dailyProfit)) +
        (o.cashback ? (o.cashback.paid ? uiKv('Cashback received', uiMoney(o.cashback.amount)) : uiKv('Cashback pending', uiMoney(o.cashback.amount) + ' · ' + uiDateTime(o.cashback.dueAt))) : '') + uiKv(done ? 'Ended on' : 'Ends on', uiDateShort(o.endsAt)) + '</section>' +
        '<section class="card pad" style="margin-top:13px"><div class="card-title" style="margin-bottom:12px">' + uiIc('history', 'ic-16') + 'Payout history</div>' + ((pay || next) ? '<div class="timeline">' + next + pay + '</div>' : '<p class="help-txt" style="margin:0">No payouts yet.</p>') + '</section>' +
        '<a class="btn btn-red btn-block btn-lg mt16" href="#" onclick="uiGo(\'team\');return false;">' + uiIc('user-plus') + 'Invite friends and earn</a>' };
  },
});
function startProductCountdowns(){}

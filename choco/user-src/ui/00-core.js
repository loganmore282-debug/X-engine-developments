// ═══════════════════════════════════════════════════════════════════════════
// CHOCO MEMBER APP — VIEW LAYER, PART 1: router, overlays, toast, skeleton, behaviours
//
// The design lives in design/ (design-system.css + icons.svg + art/): this file turns it into a single-page app. Every page is one entry in
// UI_PAGES; the router renders it into #pageHost. A page the member has already seen is painted at once from memory and brought up to date behind it;
// a page opened for the first time shows its grey boxes until its data is there. The logic of the app (api, auth, deposits, withdrawals ...) is in original_module.js.
// English only here: French comes from the runtime table (LANG_ROWS / LANG_PATTERNS), as everywhere else in this app.
// ═══════════════════════════════════════════════════════════════════════════
var UI = { cur: null, params: null, seq: 0, sheets: [], skelMs: 220, ready: {}, scroll: {}, skip: 0, alias: { assets: 'shop', catalog: 'shop', products: 'shop', network: 'team', referral: 'team', account: 'profile' } };
var UI_PAGES = {};
var UI_REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
function uiDefine(name, def){ UI_PAGES[name] = def; }
function uiIc(n, cls){ return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
// The owner's 3D icons (design/art/ic-*.webp): a picture instead of a drawn tile. A place with no picture keeps its drawn icon.
//   q3 = a coloured tile with a soft shadow in its own colour (--g is that colour as r,g,b); l3 / s3 = Profile list and wallet-statistic tiles; h3 / m3 / b3 = free glyphs.
function ic3Img(name, cls){ return '<img class="i3' + (cls ? ' ' + cls : '') + '" src="art/ic-' + name + '.webp" alt="" width="40" height="40" decoding="async" draggable="false">'; }
function ic3Tile(name, glow, cls){ return '<span class="q3' + (cls ? ' ' + cls : '') + '" style="--g:' + glow + '">' + ic3Img(name) + '</span>'; }
function ic3Pic(name){ return '<img class="t3" src="art/ic-' + name + '.webp" alt="" decoding="async" draggable="false">'; }   // a picture that IS the whole button (the red Profile header buttons)
function ic3Glyph(name, cls){ return '<img class="' + cls + '" src="art/ic-' + name + '.webp" alt="" decoding="async" draggable="false">'; }
var IC3_QUICK = { checkin: ['checkin', '46,160,90'], team: ['invite', '236,140,30'], deposit: ['deposit', '46,160,90'], withdraw: ['withdraw', '236,140,30'], gift_code: ['gift-red', '206,30,50'],
  orders: ['q-orders', '46,160,90'], transactions: ['q-transactions', '50,110,220'], vip: ['q-vip', '236,140,30'] };
var IC3_TILES = { shopping: 'shopping', redeem_points: 'redeem', app_download: 'download', team: 'team', lucky_draw: 'lucky', vip_level: 'vip', gift_code: 'gift', settings: 'settings' };
function uiFic(id, cls){ return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
function uiBtnIc(n){ return uiIc(n); }
// Money, always in full: "UGX 12,345" (Uganda) / "FCFA 12,345" (Cote d'Ivoire), with a non-breaking space so the currency never wraps off its number.
// (number formatting is one of the slowest things a cheap phone does while a long list is painted: the same figure is worked out once)
var _uiMoneyMemo = {}, _uiMoneyN = 0;
function uiMoney(n){
  const k = cur() + n, hit = _uiMoneyMemo[k]; if (hit) return hit;
  if (++_uiMoneyN > 1500) { _uiMoneyMemo = {}; _uiMoneyN = 0; }
  return (_uiMoneyMemo[k] = fmtUGX(n).replace(/ /g, '\u00A0'));
}
function uiNum(n){ return (Number(n) || 0).toLocaleString('en-US'); }
function uiClamp(n, a, b){ return Math.max(a, Math.min(b, n)); }
function uiTick(ms){ return new Promise(r => setTimeout(r, ms)); }
function uiEscAttr(s){ return esc(String(s == null ? '' : s)); }
function uiRegionKey(){ return (REGION && REGION.key) || 'ug'; }
// Dates and times in the member's OWN country clock (Africa/Kampala UTC+3, Africa/Abidjan UTC+0), whatever the phone's time zone says.
// Now, by the server's clock (the phone's own clock can be wrong by hours: see 'skew' in index.html)
function uiNow(){ return Date.now() + (Number(window._chocoSkew) || 0); }
function uiOffMs(){ return (REGION && REGION.utcOffsetMin != null ? Number(REGION.utcOffsetMin) : 0) * 60000; }
function uiToMs(ts){ if (ts == null || ts === '') return NaN; if (typeof ts === 'number') return ts; if (/^\d{10,}$/.test(String(ts))) return Number(ts); const d = new Date(ts); return d.getTime(); }
function uiLocal(ts){ const ms = uiToMs(ts); if (isNaN(ms)) return null; return new Date(ms + uiOffMs()); }   // read with the getUTC* methods
function uiClock(h, m){ h = Number(h) || 0; m = Number(m) || 0; const mm = (m < 10 ? '0' : '') + m; if (LANG === 'fr') return (h < 10 ? '0' : '') + h + ':' + mm; const ap = h >= 12 ? 'PM' : 'AM'; const h12 = h % 12 || 12; return (h12 < 10 ? '0' : '') + h12 + ':' + mm + ' ' + ap; }
function uiMonths(){ return LANG === 'fr' ? ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; }
function uiDateShort(ts){ const d = uiLocal(ts); if (!d) return ''; return (d.getUTCDate() < 10 ? '0' : '') + d.getUTCDate() + ' ' + uiMonths()[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }
function uiTimeShort(ts){ const d = uiLocal(ts); if (!d) return ''; return uiClock(d.getUTCHours(), d.getUTCMinutes()); }
function uiDateTime(ts){ const d = uiLocal(ts); if (!d) return ''; return uiDateShort(ts) + ', ' + uiTimeShort(ts); }
// Always the date and the time (owner: never "Yesterday" / "2 days ago")
function uiWhen(ts){ return uiToMs(ts) > 0 ? uiDateTime(ts) : ''; }

// ── Headers (the design's three) ─────────────────────────────────────────────
function uiBellHtml(cls){
  const n = (typeof unreadMessageCount === 'function') ? unreadMessageCount() : 0;
  const k = cls || 'cream';
  return '<a class="icon-btn ' + (k === 'red' ? 'pic' : k) + '" href="#" onclick="uiGo(\'notifications\');return false;" aria-label="Notifications" data-bell>' + (k === 'cream' ? ic3Glyph('h-bell', 'h3') : k === 'red' ? ic3Pic('p-bell') : k === 'ghost' ? ic3Glyph('h-bell-w', 'h3 hw') : uiIc('bell')) + (n ? '<span class="badge-dot">' + (n > 99 ? '99+' : n) + '</span>' : '') + '</a>';
}
// The brand at the top of a page: the built-in lockup (mark + name), or, once a logo is uploaded, that logo next to the name
function uiBrandImg(light, style){
  if (artInfo('logo')) return artLockupHtml(light).replace('<span class="brandlock', '<span style="' + (style || '') + '" class="brandlock');
  return '<img src="art/logo-lockup' + (light ? '-light' : '') + '.svg" alt="Choco" height="' + (style ? 28 : 30) + '" width="' + (style ? 109 : 117) + '"' + (style ? ' style="' + style + '"' : '') + ' decoding="async">';
}
function uiTopbar(right){ return '<header class="topbar"><a class="brand" href="#" onclick="navigatePage(\'home\');return false;">' + uiBrandImg() + '</a><div class="topbar-actions">' + (right == null ? uiBellHtml('cream') : right) + '</div></header>'; }
function uiInnerHead(title, right){ return '<header class="head-light' + (right ? ' has-right' : '') + '"><a class="icon-btn back" href="#" onclick="uiBack();return false;" aria-label="Back">' + uiIc('arrow-left') + '</a><h1 class="title">' + title + '</h1>' + (right || '') + '</header>'; }
function uiDarkHead(left, mid, right){ return '<header class="head-dark on-dark"><div class="hd-row">' + left + '<div class="title">' + mid + '</div><div class="topbar-actions" style="gap:10px">' + right + '</div></div></header>'; }

// ── Router ────────────────────────────────────────────────────────────────────
function uiHost(){ return document.getElementById('pageHost'); }
function uiFrame(def, parts){
  const nav = def.nav ? '' : ' no-nav';
  return (parts.head || '') + '<main class="screen' + nav + (def.cls ? ' ' + def.cls : '') + '"' + (parts.style ? ' style="' + parts.style + '"' : '') + (def.scope ? ' data-scope' : '') + '>' + (parts.body || '') + '</main>' +
    (parts.cta ? '<div class="sticky-cta">' + parts.cta + '</div>' : '') + (parts.after || '');
}
// The thin bar and the loading ring appear only when a page keeps the member waiting (a quick page change shows neither).
var _uiProgTimer = 0, _uiLoadTimer = 0;
function uiProgressStart(){
  const bar = document.getElementById('navProgress'), ld = document.getElementById('pageLoader'); if (!bar) return;
  clearTimeout(_uiProgTimer); clearTimeout(_uiLoadTimer);
  bar.classList.remove('run', 'done');
  _uiProgTimer = setTimeout(() => bar.classList.add('run'), 350);
  _uiLoadTimer = setTimeout(() => { if (ld) ld.classList.add('show'); }, 1200);
}
function uiProgressDone(){
  const bar = document.getElementById('navProgress'), ld = document.getElementById('pageLoader');
  clearTimeout(_uiProgTimer); clearTimeout(_uiLoadTimer); if (ld) ld.classList.remove('show');
  if (bar && bar.classList.contains('run')) { bar.classList.remove('run'); bar.classList.add('done'); }
}
// (the page's own bar, its title and the bottom bar stay as they are: only what still has to be fetched turns grey)
function uiSkeletonize(root){
  root = root || document.getElementById('app');
  const out = '.topbar,.head-light,.head-dark,.bg-top,.no-skel,svg', w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), mark = new Set(); let n;
  while ((n = w.nextNode())) if (n.nodeValue.trim()) mark.add(n.parentElement);
  mark.forEach(el => { if (!el.closest(out)) el.classList.add('sk-t'); });
  root.querySelectorAll('svg.ic').forEach(s => { if (!s.closest('.topbar,.head-light,.head-dark,.no-skel')) s.classList.add('sk-i'); });
  root.querySelectorAll('.btn,.chip,.pill,.tile-ic,.circ,.icon-btn,.avatar,.si,.input,.cd .u b,.seg .on,.lvl-tabs .on,.cal .d,.radio-card .logo').forEach(e => { if (!e.closest('.topbar,.head-light,.head-dark,.no-skel')) e.classList.add('sk-b'); });
  root.querySelectorAll('.card-dark,.head-dark,.promo,.live-card,.my-orders').forEach(e => e.classList.add('on-dark'));
  document.body.classList.add('skel');
}
function uiUnskeleton(){
  if (!document.body.classList.contains('skel')) return;
  document.body.classList.remove('skel');
  document.querySelectorAll('.sk-t,.sk-b,.sk-i').forEach(e => e.classList.remove('sk-t', 'sk-b', 'sk-i'));
}
function uiPartsFor(def, params){ const p = def.render(params || {}) || {}; return typeof p === 'string' ? { body: p } : p; }
// Pictures already on the screen are carried over into the new markup (same address = the same, already decoded, <img>). A new <img> is empty for a moment even
// when its file is in the cache, so throwing them away made every picture flicker each time a page was painted again.
function uiKeepPictures(host, html){
  const old = {}; host.querySelectorAll('img').forEach(i => { const k = i.getAttribute('src'); if (k && i.complete && i.naturalWidth) (old[k] = old[k] || []).push(i); });
  host.innerHTML = html;
  host.querySelectorAll('img').forEach(n => {
    const l = old[n.getAttribute('src')], o = l && l.shift(); if (!o) return;
    Array.prototype.slice.call(o.attributes).forEach(a => { if (!n.hasAttribute(a.name)) o.removeAttribute(a.name); });
    Array.prototype.slice.call(n.attributes).forEach(a => { if (a.name !== 'src' && o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value); });
    n.replaceWith(o);
  });
}
function uiPaintFrame(def, params, html){
  const host = uiHost(); if (html == null) html = uiFrame(def, uiPartsFor(def, params));
  uiKeepPictures(host, html); UI.html = html; uiSlideOn(host);
  document.body.classList.toggle('dark-top', !!def.darkTop);
  const bg = document.getElementById('bgTop');
  if (bg) { bg.style.display = def.swirl === false ? 'none' : ''; bg.style.transform = def.swirlTop ? 'translateY(' + def.swirlTop + 'px)' : ''; }
  const nw = document.getElementById('bnavWrap'); if (nw) nw.style.display = def.nav ? '' : 'none';
  document.querySelectorAll('#bnavWrap [data-nav]').forEach(a => { const on = a.getAttribute('data-nav') === def.nav; if (on === a.classList.contains('on')) return; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  try { const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', def.theme || '#fed892'); } catch (_) {}
  return host;
}
// ── The page transition ──
// Only a page change the member made moves: the new page's content slides the last 32 px into place (from the right going deeper, from the left going back) in 220 ms.
// It is a transform only: nothing fades, so the text is readable from the first frame, and it runs on the compositor. Switching between the bottom-bar pages has no slide.
// A repaint (uiRepaint) never starts one. When the page's data arrives during the slide, the new markup picks the slide up where the old one was (uiSlideOn).
var UI_SLIDE_MS = 220, UI_SLIDE_PX = 32;
function uiSlide(host, dir){
  UI.slide = null; if (dir !== 'fwd' && dir !== 'back') return;
  UI.slide = { px: dir === 'back' ? -UI_SLIDE_PX : UI_SLIDE_PX, at: performance.now(), a: null }; uiSlideOn(host);
}
function uiSlideOn(host){
  const sl = UI.slide; if (!sl) return;
  const el = host.querySelector('main.screen'), t = sl.a ? Number(sl.a.currentTime) || 0 : 0;
  if (UI_REDUCED || !el || !el.animate || t >= UI_SLIDE_MS || performance.now() - sl.at > UI_SLIDE_MS + 900) { UI.slide = null; return; }
  try { sl.a = el.animate([{ transform: 'translate3d(' + sl.px + 'px,0,0)' }, { transform: 'none' }], { duration: UI_SLIDE_MS, easing: 'cubic-bezier(.2,.75,.25,1)', id: 'uiSlide' }); if (t) sl.a.currentTime = t; sl.a.onfinish = () => { if (UI.slide === sl) UI.slide = null; }; } catch (_) { UI.slide = null; }
}
// What is in memory belongs to one member in one country, and only until something was bought, paid, claimed ... (every such action empties DATA.at): then the page waits for the server's answer.
function uiKey(name, params){ return name + ' ' + JSON.stringify(params || null) + ' ' + ((STATE.user && STATE.user.uid) || '') + ' ' + uiRegionKey(); }
function uiKnown(def, name, params, o){
  if (!def.load) return true;
  if (def.has && def.has(params || {})) return true;
  return !o.replace && !(def.stale && def.stale(params || {})) && UI.readyFor === DATA.at && UI.ready[name] === uiKey(name, params);
}
['input', 'click'].forEach(ev => document.addEventListener(ev, e => { if (e.isTrusted && e.target.closest && e.target.closest('#pageHost')) UI.touched = UI.seq; }, { capture: true, passive: true }));
function uiSaveScroll(){ if (UI.cur && UI.key) UI.scroll[UI.key] = Math.max(0, Math.round(window.scrollY || 0)); }
// New markup is translated by the engine's own watcher before the next frame is drawn, and English needs nothing: walking the whole page a second time on every paint cost a cheap phone
// 50-130 ms. The full pass stays for a browser without that watcher; a change of language always runs it (setLang).
function uiTranslate(){ if (LANG === 'en' || _i18nObserving) return; applyLanguage(); }
function uiAfterPaint(host, def, params, o){
  uiEnhance(host, o);
  try { def.mount && def.mount(host, params || {}); } catch (e) { try { console.error(e); } catch (_) {} }
  uiTranslate();
}
// o.dir: 'fwd' | 'back' | 'tab' | '' (which way the member moved), o.keepScroll: go back to where this page was left
async function uiRender(name, params, o){
  o = o || {};
  const def = UI_PAGES[name]; if (!def) return;
  const seq = ++UI.seq, key = uiKey(name, params), known = uiKnown(def, name, params, o), y = o.keepScroll ? UI.scroll[key] || 0 : 0;
  UI.cur = name; UI.params = params || null; UI.key = key; STATE.page = name; UI.loading = true; UI.slide = null;
  if (def.reset) def.reset(params || {});
  const t0 = Date.now(), host = uiPaintFrame(def, params);
  if (known) { uiUnskeleton(); uiAfterPaint(host, def, params, { still: true }); } else uiSkeletonize(host);
  if (!o.noScroll) window.scrollTo(0, y);
  uiSlide(host, o.dir);
  if (def.title) { try { document.title = 'Choco - ' + t(def.title); } catch (_) {} }
  uiProgressStart();
  let loadErr = null;
  try { if (def.load) await Promise.race([Promise.resolve(def.load(params || {})), uiTick(9000)]); } catch (e) { loadErr = e; }
  if (seq !== UI.seq) return;   // the member is on another page by now
  if (UI.readyFor !== DATA.at) { UI.ready = {}; UI.readyFor = DATA.at; }
  const ok = () => { if (!/class="[^"]*load-error/.test(UI.html)) UI.ready[name] = key; else delete UI.ready[name]; };   // an error card is never shown from memory
  if (known) {
    UI.loading = false; uiProgressDone(); const form = typeof ART_NO_REPAINT !== 'undefined' && ART_NO_REPAINT.indexOf(name) >= 0;
    // a form the member has already touched is not drawn again under their hands: only the wallet figure in it is brought up to date
    if (form && UI.touched === seq) uiPatchBalances(); else if (!uiFormBusy() && !UI.sheets.length && !UI.dialog) uiRepaint(true);
    ok();
  }
  else {
    const wait = (o.fast ? 0 : UI.skelMs) - (Date.now() - t0); if (wait > 0 && !UI_REDUCED) await uiTick(wait);
    if (seq !== UI.seq) return;
    const at = window.scrollY, host2 = uiPaintFrame(def, params); ok(); UI.loading = false; uiUnskeleton(); uiProgressDone();
    uiAfterPaint(host2, def, params, {});
    if (y && Math.abs(window.scrollY - y) > 1 && (at <= 1 || Math.abs(at - y) <= 1 || at < y)) window.scrollTo(0, y);
  }
  startLiveRefresh && startLiveRefresh();
  return loadErr;
}
// Re-render the current page from memory (data changed), no skeleton. auto = the app's own refresh, not something the member did: then nothing the member has on the
// screen may move: the same markup is not painted again, and the open tab, what was typed and every scroll position stay as they are.
function uiRepaint(auto){
  const def = UI_PAGES[UI.cur]; if (!def) return;
  if (UI.cur === 'spin' && typeof WHEEL !== 'undefined' && WHEEL.spinning) return;   // never rebuild the wheel while it is turning
  const host0 = uiHost(), html = uiFrame(def, uiPartsFor(def, UI.params));
  auto = auto === true;
  if (auto && (html === UI.html || UI.loading)) return;   // while the page is still loading its data is half there: it is painted when it has arrived
  const y = window.scrollY, all = (r, s) => Array.prototype.slice.call(r.querySelectorAll(s));
  const onTab = g => { const b = g.querySelector('[data-tab].on'); return b ? b.getAttribute('data-tab') : null; };
  const tabs = auto ? all(host0, '[data-tabs]').map(onTab) : [];
  const typed = auto ? all(host0, 'input[id],textarea[id]').map(e => [e.id, e.value]) : [];
  const side = all(host0, '.chips,.tabs-u,[data-scroll-x],.scroll-x').filter(e => e.scrollLeft > 0 && e.className && typeof e.className === 'string').map(e => ['.' + e.className.trim().split(/\s+/)[0], e.scrollLeft]);
  const host = uiPaintFrame(def, UI.params, html); uiEnhance(host, { still: true });
  try { def.mount && def.mount(host, UI.params || {}); } catch (_) {}
  all(host, '[data-tabs]').forEach((g, i) => { if (tabs[i] != null && onTab(g) !== tabs[i]) { const b = all(g, '[data-tab]').find(x => x.getAttribute('data-tab') === tabs[i]); if (b) b.click(); } });
  typed.forEach(q => { const e = document.getElementById(q[0]); if (e && host.contains(e) && e.value !== q[1]) { e.value = q[1]; e.dispatchEvent(new Event('input', { bubbles: true })); } });
  side.forEach(q => { const e = host.querySelector(q[0]); if (e) e.scrollLeft = q[1]; });
  window.scrollTo(0, y); uiTranslate();
}
// ── History ──
// Every entry the app makes carries { ui: page, p: params, d: how many entries of the app lie below it, b: 1 when Home is directly below }; an open sheet has its own entry (sheet: 1) so the
// phone's Back button closes it. history.back() answers later (a popstate): the app draws the page at once and skips the answers it is still waiting for (UI.skip). When the last one has
// come and the member has moved on in the meantime, the entry is put right, so quick repeated taps always end on the page tapped last.
function uiState(){ try { return history.state || {}; } catch (_) { return {}; } }
function uiHist(how, st){ UI.st = st; try { history[how + 'State'](st, '', ''); } catch (_) {} }
function uiSkipPop(){ UI.skip++; clearTimeout(UI._skipT); UI._skipT = setTimeout(() => { UI.skip = 0; }, 1000); }
function uiHistBack(n){ uiSkipPop(); try { history.go(-(n || 1)); } catch (_) { UI.skip = 0; } }
function uiDir(a, b){ return a && b && a.nav && b.nav ? 'tab' : ''; }
function uiGo(name, params, opts){
  opts = opts || {};
  name = UI.alias[name] || name;
  if (!UI_PAGES[name]) return;
  dismissNotify && dismissNotify();
  uiCloseSheets(true); clearTimeout(UI._sheetBack);   // an open sheet's history entry becomes the new page's entry
  if (UI._backAt) { UI._backAt = 0; uiSkipPop(); }     // Back was tapped a moment ago and has not answered yet: this tap wins
  uiSaveScroll();
  const was = UI_PAGES[UI.cur], def = UI_PAGES[name], cs = uiState(), sheet = !!cs.sheet, d = Number(cs.d) || 0, tab = uiDir(was, def) === 'tab', o = Object.assign({}, opts);
  const st = { ui: name, p: params || null, d, b: 0 };
  // Switching between the bottom-bar pages must not pile up history, but the phone Back button still has to land on Home first instead of leaving the app: the first jump
  // away from Home is a real entry, further jumps between tab pages replace it, and going back to Home pops it.
  if (tab && !opts.replace) {
    o.dir = 'tab';
    if (name === 'home' && cs.b) { UI.st = { ui: 'home', p: null, d: Math.max(0, d - (sheet ? 2 : 1)), b: 0 }; uiHistBack(sheet ? 2 : 1); }
    else if (UI.cur === 'home' && name !== 'home') { st.b = 1; st.d = sheet ? d : d + 1; uiHist(sheet ? 'replace' : 'push', st); }
    else { st.b = !sheet && cs.b ? 1 : 0; uiHist('replace', st); }
  } else if (opts.replace) { st.b = !sheet && cs.b ? 1 : 0; o.dir = ''; uiHist('replace', st); }
  else { o.dir = 'fwd'; st.d = sheet ? d : d + 1; uiHist(sheet ? 'replace' : 'push', st); }
  return uiRender(name, params, o);
}
function uiBack(){
  if (UI._backAt && Date.now() - UI._backAt < 600) return;   // a double tap goes back once
  uiCloseSheets(true); clearTimeout(UI._sheetBack);
  if (UI.skip) { const c = UI.cur; setTimeout(() => { if (UI.cur === c) uiBack(); }, 40); return; }   // an earlier step back is still under way: this one follows it
  const cs = uiState(), n = cs.sheet ? 2 : 1;
  if (cs.ui && (Number(cs.d) || 0) >= n) { UI._backAt = Date.now(); try { history.go(-n); return; } catch (_) { UI._backAt = 0; } }
  uiGo('home', null, { replace: true });
}
window.showPage = function(name, params){ return uiGo(name, params); };
window.navigatePage = function(name, params){
  name = UI.alias[name] || name;
  if (UI.cur === name && !UI.sheets.length) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  return uiGo(name, params);
};
window.addEventListener('popstate', ev => {
  const st = ev.state || {};
  if (window.ugpHandlePop && window.ugpHandlePop(ev)) return;   // Uganda Pay is on top of the Deposit page: Back closes only it
  if (st.mp || (typeof _mp !== 'undefined' && _mp.ignorePop)) return;   // the Wave pay pages own their history entries
  if (UI.skip) {
    if (--UI.skip) return;
    clearTimeout(UI._skipT);
    if (UI.sheets.length) { if (!st.sheet) uiSheetEntry(st); return; }
    if (UI.st && (st.sheet || st.ui !== UI.cur)) { const d = (Number(st.d) || 0) + 1; uiHist(st.sheet ? 'replace' : 'push', { ui: UI.cur, p: UI.params, d: st.sheet ? d - 1 : d, b: st.ui === 'home' && !st.sheet ? 1 : 0 }); }
    return;
  }
  UI._backAt = 0;
  if (UI.dialog) { uiDialogClose(false); if (UI.st) uiHist('push', UI.st); return; }   // Back answers an open question with No, the page stays
  if (UI.sheets.length) { uiCloseSheets(true, true); return; }
  if (st.sheet) return;
  const was = UI_PAGES[UI.cur], d0 = Number(UI.st && UI.st.d) || 0;
  uiSaveScroll();
  if (st.ui && UI_PAGES[st.ui]) { UI.st = st; return uiRender(st.ui, st.p, { dir: uiDir(was, UI_PAGES[st.ui]) || ((Number(st.d) || 0) > d0 ? 'fwd' : 'back'), keepScroll: true }); }
  if (STATE.user && $('app').style.display !== 'none') { UI.st = null; uiRender('home', null, { dir: uiDir(was, UI_PAGES.home) || 'back', keepScroll: true }); }
});
try { history.scrollRestoration = 'manual'; } catch (_) {}   // the app puts the scroll position back itself, once the page is painted

// ── Overlays: bottom sheets, dialogs, toast ─────────────────────────────────
function uiBackdrop(on){ const b = document.getElementById('backdrop'); if (b) b.classList.toggle('show', !!on); }
function uiSheet(html, o){
  o = o || {};
  const top = UI.sheets[UI.sheets.length - 1]; if (top && (o.id ? top.el.id === o.id : top.html === html) && Date.now() - top.at < 700) return top.el;   // a double tap opens one sheet, not two
  uiCloseSheets(true, false, true);
  const host = document.getElementById('sheetHost');
  const el = document.createElement('section');
  el.className = 'sheet' + (o.cls ? ' ' + o.cls : ''); el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); if (o.id) el.id = o.id;
  el.innerHTML = (o.nograb ? '' : '<div class="grab"></div>') + html; host.appendChild(el);
  void el.offsetWidth; el.classList.add('show'); uiBackdrop(true);
  UI.sheets.push({ el, html, at: Date.now(), onClose: o.onClose, persist: !!o.persist });
  uiSheetEntry(uiState());
  uiEnhance(el);
  applyLanguage && applyLanguage();
  return el;
}
// The sheet's own history entry. A sheet opened from another sheet takes over the entry that is there.
function uiSheetEntry(cs){ clearTimeout(UI._sheetBack); const st = { ui: UI.cur, p: UI.params, sheet: 1, b: cs.b ? 1 : 0, d: cs.sheet ? Number(cs.d) || 0 : (Number(cs.d) || 0) + 1 }; try { history[cs.sheet ? 'replaceState' : 'pushState'](st, '', ''); } catch (_) {} }
function uiCloseSheets(silent, fromPop, keepBackdrop){
  if (!UI.sheets.length) { if (!keepBackdrop) uiBackdrop(false); return; }
  const list = UI.sheets.splice(0);
  list.forEach(s => { s.el.classList.remove('show'); setTimeout(() => { try { s.el.remove(); } catch (_) {} }, 300); try { s.onClose && s.onClose(); } catch (_) {} });
  if (!keepBackdrop) uiBackdrop(false);
  // the sheet's history entry goes too, a moment later: a page or another sheet opened by the same tap takes the entry over instead
  if (!fromPop) { clearTimeout(UI._sheetBack); UI._sheetBack = setTimeout(() => { if (!UI.sheets.length && uiState().sheet) uiHistBack(1); }, 0); }
}
window.closeSheet = function(){ uiCloseSheets(); };
document.addEventListener('click', e => { if (e.target && e.target.id === 'backdrop') { if (UI.dialog) uiDialogClose(false); else uiCloseSheets(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (UI.dialog) uiDialogClose(false); else uiCloseSheets(); } });

// Confirm / info dialog (centred, round icon). Resolves true on the main button, false on cancel / backdrop.
function uiDialog(o){
  return new Promise(resolve => {
    uiDialogClose(false);
    const host = document.getElementById('dialogHost'); const el = document.createElement('section');
    el.className = 'dialog'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    const tone = o.tone || 'red';
    el.innerHTML = '<div class="di tile-ic t-' + tone + '">' + uiIc(o.icon || 'help-circle') + '</div><h3>' + esc(o.title || '') + '</h3>' + (o.text ? '<p>' + esc(o.text) + '</p>' : '') + (o.html || '') +
      '<div class="btns" style="' + (o.single ? 'grid-template-columns:1fr' : '') + '">' + (o.single ? '' : '<button class="btn btn-cream btn-lg btn-pill" data-dlg="0">' + esc(o.cancel || 'Cancel') + '</button>') + '<button class="btn ' + (o.danger ? 'btn-red' : 'btn-red') + ' btn-lg btn-pill" data-dlg="1">' + esc(o.ok || 'OK') + '</button></div>';
    host.appendChild(el); void el.offsetWidth; el.classList.add('show'); uiBackdrop(true);
    UI.dialog = { el, resolve };
    el.addEventListener('click', ev => { const b = ev.target.closest('[data-dlg]'); if (b) uiDialogClose(b.getAttribute('data-dlg') === '1'); });
    applyLanguage && applyLanguage();
  });
}
function uiDialogClose(val){
  const d = UI.dialog; if (!d) return; UI.dialog = null;
  d.el.classList.remove('show'); setTimeout(() => { try { d.el.remove(); } catch (_) {} }, 260);
  if (!UI.sheets.length) uiBackdrop(false);
  d.resolve(!!val);
}
window.openSimpleConfirm = function(title, body, onConfirm){ uiDialog({ title, text: body, icon: 'info', tone: 'gold', single: true, ok: 'OK' }).then(v => { if (v && onConfirm) onConfirm(); }); };
window.closeConfirm = function(){ uiDialogClose(false); };

var _notifyTimer = null, _notifyOnClose = null;
function dismissNotify(){
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  const el = document.getElementById('toast'); if (el) el.classList.remove('show');
  _notifyOnClose = null;
}
function uiToastKind(msg){
  const s = String(msg || '');
  if (/✓|success|successful|sent|copied|saved|updated|activated|claimed|credited|submitted|done|thank|welcome|reset\.|logged|registered|connected|completed/i.test(s) && !/not |could not|cannot|couldn't|fail|invalid|incorrect/i.test(s)) return 'ok';
  if (/not |could not|cannot|couldn't|fail|invalid|incorrect|expired|insufficient|wrong|required|must |unable|error|enter |please|no account|already|too |at least|minimum|maximum|refused|rejected|limit|network|timed out|session|try again|banned|suspended/i.test(s)) return 'err';
  return 'info';
}
window.notify = function(message, onClose, kind){
  const el = document.getElementById('toast'); if (!el) return;
  const msg = String(message || '').replace(/\s*✓\s*$/, '');
  const k = kind || uiToastKind(message);
  el.className = 'toast ' + k;
  el.innerHTML = uiIc(k === 'ok' ? 'check-circle' : k === 'err' ? 'x-circle' : 'info') + '<span></span>';
  el.querySelector('span').textContent = msg;
  _notifyOnClose = typeof onClose === 'function' ? onClose : null;
  void el.offsetWidth; el.classList.add('show');
  applyLanguage && applyLanguage();
  if (_notifyTimer) clearTimeout(_notifyTimer);
  _notifyTimer = setTimeout(window.closeNotify, 2600);
};
window.closeNotify = function(){
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  const el = document.getElementById('toast'); if (el) el.classList.remove('show');
  const fn = _notifyOnClose; _notifyOnClose = null; if (fn) fn();
};
// ── A new message pops up over the top bar of whatever page is open; a tap opens it ──
var NPOP = { q: [], id: '', timer: 0 };
function npopSeen(){ try { return JSON.parse(localStorage.getItem('choco_npop_' + (STATE.user && STATE.user.uid || '')) || '{}') || {}; } catch (_) { return {}; } }
function npopFeed(latest){
  if (!STATE.user || !Array.isArray(latest) || !latest.length) return;
  const seen = npopSeen(), ids = seen.ids || [], at = Number(seen.at) || 0;
  const fresh = latest.filter(n => n && n.id && !ids.includes(n.id) && (Number(n.createdAt) || 0) >= at).reverse();   // the oldest of them first
  if (!fresh.length) return;
  try { localStorage.setItem('choco_npop_' + (STATE.user.uid || ''), JSON.stringify({ at: Math.max(at, ...fresh.map(n => Number(n.createdAt) || 0)), ids: ids.concat(fresh.map(n => n.id)).slice(-40) })); } catch (_) {}
  NPOP.q = NPOP.q.concat(fresh.filter(n => !NPOP.q.some(x => x.id === n.id))).slice(-3); npopNext();
}
function npopNext(){
  if (NPOP.id || !NPOP.q.length) return;
  const toast = document.getElementById('toast'), busy = document.hidden || UI.sheets.length || UI.dialog || (toast && toast.classList.contains('show')) || !UI.cur;
  if (busy) { clearTimeout(NPOP.wait); NPOP.wait = setTimeout(npopNext, 900); return; }   // never over an open sheet, a question or another message
  const n = NPOP.q.shift(); if (UI.cur === 'notifications' || UI.cur === 'notification') return npopNext();   // already looking at them
  NPOP.id = n.id;
  const el = document.getElementById('npop'), k = (typeof NOTIF_KIND !== 'undefined' && NOTIF_KIND[n.category]) || ['t-red', 'bell'];
  el.innerHTML = '<a class="np-in" href="#">' + uiTile(k[0], k[1], 'sm') + '<span class="np-tx"><b></b><small></small></span></a><button type="button" class="np-x" aria-label="Close">' + uiIc('x') + '</button>';
  el.querySelector('b').textContent = n.title || ''; el.querySelector('small').textContent = String(n.body || '').replace(/\s+/g, ' ');
  el.querySelector('.np-in').onclick = e => { e.preventDefault(); npopHide(true); uiGo('notification', { id: n.id }); };
  el.querySelector('.np-x').onclick = () => npopHide();
  let y0 = null; el.ontouchstart = e => { y0 = e.touches[0].clientY; }; el.ontouchmove = e => { if (y0 != null && y0 - e.touches[0].clientY > 24) { y0 = null; npopHide(); } };
  applyLanguage && applyLanguage(); void el.offsetWidth; el.classList.add('show');
  NPOP.timer = setTimeout(() => npopHide(), 6000);
}
function npopHide(all){ clearTimeout(NPOP.timer); if (all) NPOP.q = []; const el = document.getElementById('npop'); if (el) el.classList.remove('show'); setTimeout(() => { NPOP.id = ''; npopNext(); }, 320); }
document.addEventListener('click', e => { const t = document.getElementById('toast'); if (t && t.classList.contains('show') && t.contains(e.target)) window.closeNotify(); });

// ── Behaviours bound after a page (or sheet) is painted ─────────────────────
function uiOnScreen(el){ const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; }
function uiPad(n, l){ n = String(n); while (n.length < l) n = '0' + n; return n; }
function uiSetDigit(c, v, animate){
  if (c._v === v) return; const old = c._v; c._v = v;
  const q = s => c.querySelector(s + ' em');
  if (!animate) { ['.t', '.b', '.ft', '.fb'].forEach(s => { q(s).textContent = v; }); return; }
  q('.ft').textContent = old; q('.b').textContent = old; q('.t').textContent = v; q('.fb').textContent = v;
  c.classList.remove('flip'); void c.offsetWidth; c.classList.add('flip');
  clearTimeout(c._t); c._t = setTimeout(() => { q('.b').textContent = v; q('.ft').textContent = v; c.classList.remove('flip'); }, 520);
}
function uiMoneyHidden(){ try { return localStorage.getItem('choco_hide_money') === '1'; } catch (_) { return false; } }
function uiApplyMoneyHidden(root){
  const hid = uiMoneyHidden(); document.body.classList.toggle('money-hidden', hid);
  (root || document).querySelectorAll('[data-money]').forEach(m => {
    if (!m.hasAttribute('data-real')) m.setAttribute('data-real', m.textContent);
    m.textContent = hid ? '\u2022\u2022\u2022\u2022\u2022' : m.getAttribute('data-real');
  });
  (root || document).querySelectorAll('[data-eye] use').forEach(u => u.setAttribute('href', hid ? '#i-eye-off' : '#i-eye'));
}
function uiCountUp(root){
  if (UI_REDUCED || document.body.classList.contains('skel')) return;
  const els = (root || document).querySelectorAll('[data-money]');
  els.forEach((el, k) => {
    const txt = el.textContent, m = txt.match(/\d[\d,\u00A0\u202F]*/); if (!m) return;
    const raw = m[0].replace(/[^\d]+$/, ''), end = parseInt(raw.replace(/[^\d]/g, ''), 10); if (!end || end > 1e12) return;
    const sep = raw.indexOf(',') > -1 ? ',' : raw.indexOf('\u00A0') > -1 ? '\u00A0' : '';
    const pre = txt.slice(0, m.index), suf = txt.slice(m.index + raw.length);
    const fmt = n => { const s = String(n); return sep ? s.replace(/\B(?=(\d{3})+(?!\d))/g, sep) : s; };
    el.setAttribute('data-real', txt);
    let t0 = null; const dly = 0, dur = 520;
    const step = ts => {
      if (!el.isConnected) return; if (t0 === null) t0 = ts;
      const p = Math.min(1, Math.max(0, (ts - t0 - dly) / dur)), e = 1 - Math.pow(1 - p, 4);
      if (!uiMoneyHidden()) el.textContent = pre + fmt(Math.round(end * e)) + suf;
      if (p < 1) requestAnimationFrame(step); else if (!uiMoneyHidden()) el.textContent = txt;
    };
    el.textContent = pre + fmt(0) + suf; requestAnimationFrame(step);
  });
}
// Only the rows that do not fit are touched: all widths are read first, then the few that need it are shrunk (reading and writing row by row made the phone lay the page out again for every card).
function uiFitAll(list){ list.filter(g => { const w = g.clientWidth; return w && g.scrollWidth > w + 1; }).forEach(uiFitFigs); }
// A money figure is never broken over two lines ("5,400,00 / 0"): the whole row of figures shrinks together, a step at a time, until it fits the card.
function uiFitFigs(g){
  const bs = Array.prototype.slice.call(g.querySelectorAll('b')), sm = Array.prototype.slice.call(g.querySelectorAll('small')); bs.concat(sm).forEach(b => { b.style.fontSize = ''; });
  if (!g.clientWidth) return;
  const size = (l, d) => parseFloat(getComputedStyle(l[0] || g).fontSize) || d; let fb = size(bs, 11), fs = size(sm, 9.8);
  for (let i = 0; i < 14 && g.scrollWidth > g.clientWidth + 1; i++) { fb -= .35; if (fs > 8.6) fs -= .3; bs.forEach(b => { b.style.fontSize = fb + 'px'; }); sm.forEach(b => { b.style.fontSize = fs + 'px'; }); }
}
function uiEnhance(root, o){
  o = o || {};
  const $$ = (s) => Array.prototype.slice.call(root.querySelectorAll(s));
  const figs = $$('.figs'); if (LANG === 'en') uiFitAll(figs); else Promise.resolve().then(() => uiFitAll(figs));   // (French: once the words are translated, still before the page is drawn)
  if (figs.length && document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => uiFitAll(figs)); // again once the web fonts have settled
  // live counter (split-flap digits)
  $$('[data-since]').forEach(cd => {
    const cells = [];
    cd.querySelectorAll('[data-u]').forEach((b, gi) => { const len = b.textContent.trim().length; b.textContent = ''; cells[gi] = []; for (let i = 0; i < len; i++) { const c = document.createElement('span'); c.className = 'fd'; c.innerHTML = '<span class="t"><em>0</em></span><span class="b"><em>0</em></span><span class="ft"><em>0</em></span><span class="fb"><em>0</em></span>'; c._v = '0'; b.appendChild(c); cells[gi].push(c); } });
    // before the moment it counts down to it, from then on it counts up (and the card around it is written again, once: see homeLiveFlip)
    const since = Number(cd.getAttribute('data-since')), down = uiNow() < since; let first = true;
    const tick = () => {
      if (!cd.isConnected) return;
      const left = since - uiNow(); if (down && left <= 0) return homeLiveFlip(cd);
      cd._iv = setTimeout(tick, down ? (left % 1000) + 5 : 1000 - (-left % 1000) + 5);   // on the second, so no second is skipped
      if (document.hidden && !first) return;
      const s = down ? Math.ceil(left / 1000) : Math.floor(-left / 1000);
      const v = [uiPad(Math.floor(s / 86400), cells[0].length), uiPad(Math.floor(s % 86400 / 3600), 2), uiPad(Math.floor(s % 3600 / 60), 2), uiPad(s % 60, 2)];
      const seen = !first && !UI.sheets.length && uiOnScreen(cd);
      cells.forEach((cs, gi) => cs.forEach((c, i) => uiSetDigit(c, v[gi].charAt(i), seen)));
      cd.setAttribute('role', 'timer'); first = false;
    };
    tick();
  });
  // countdown to the next HH:MM in the member's country (draw time)
  $$('[data-countdown]').forEach(el => {
    const tm = (el.getAttribute('data-countdown') || '19:00').split(':');
    const tick = () => { if (!el.isConnected) { clearInterval(el._iv); return; } el.textContent = uiCountdownTo(Number(tm[0]), Number(tm[1])); };
    tick(); el._iv = setInterval(tick, 1000);
  });
  // tabs: [data-tabs] buttons toggle [data-panel] within the data-scope
  $$('[data-tabs]').forEach(g => {
    const scope = g.closest('[data-scope]') || root;
    g.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
      g.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b));
      const id = b.getAttribute('data-tab');
      scope.querySelectorAll('[data-panel]').forEach(p => p.classList.toggle('hide', p.getAttribute('data-panel') !== id));
      if (g.hasAttribute('data-tabcb') && window[g.getAttribute('data-tabcb')]) window[g.getAttribute('data-tabcb')](id);
    }));
  });
  // eye toggle
  $$('[data-eye]').forEach(b => b.addEventListener('click', () => { try { localStorage.setItem('choco_hide_money', uiMoneyHidden() ? '0' : '1'); } catch (_) {} uiApplyMoneyHidden(document); }));
  // hero carousel
  $$('.hero').forEach(hero => {
    const track = hero.querySelector('.hero-track'), dots = Array.prototype.slice.call(hero.querySelectorAll('.hero-dots i')), n = dots.length; if (!track || n < 2) return;
    let k = 0, timer = 0, sx = null;
    const go = i => { k = (i + n) % n; track.style.transform = 'translateX(' + (-100 * k) + '%)'; dots.forEach((d, j) => d.classList.toggle('on', j === k)); };
    const auto = () => { clearInterval(timer); timer = setInterval(() => { if (!hero.isConnected) { clearInterval(timer); return; } if (document.hidden || UI.sheets.length || !uiOnScreen(hero)) return; go(k + 1); }, 4200); };
    hero.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', e => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 30) { go(k + (dx < 0 ? 1 : -1)); auto(); } sx = null; });
    dots.forEach((d, j) => d.addEventListener('click', () => { go(j); auto(); }));
    auto();
  });
  // FAB
  $$('.fab-wrap').forEach(fw => { const f = fw.querySelector('.fab'); if (!f || !fw.querySelector('.fab-menu')) return;
    const set = on => { fw.classList.toggle('open', on); f.setAttribute('aria-expanded', String(on)); };
    f.addEventListener('click', e => { e.preventDefault(); const on = !fw.classList.contains('open'); set(on); if (!on) return;
      const off = ev => { if (ev.type !== 'scroll' && fw.contains(ev.target)) return; set(false); document.removeEventListener('pointerdown', off, true); window.removeEventListener('scroll', off);
        if (ev.type !== 'scroll') { const eat = c => { c.preventDefault(); c.stopPropagation(); }; document.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', eat, true), 500); } };   // a tap anywhere else, or scrolling, closes it
      document.addEventListener('pointerdown', off, true); window.addEventListener('scroll', off, { passive: true }); }); });
  // quick amounts
  $$('[data-amt]').forEach(b => b.addEventListener('click', () => {
    const grp = b.parentElement; grp.querySelectorAll('[data-amt]').forEach(x => x.classList.toggle('on', x === b));
    const i = root.querySelector('[data-amt-input]'); if (i) { i.value = b.getAttribute('data-amt'); i.dispatchEvent(new Event('input', { bubbles: true })); }
  }));
  $$('[data-radio]').forEach(g => g.querySelectorAll('.radio-card').forEach(c => c.addEventListener('click', () => g.querySelectorAll('.radio-card').forEach(x => x.classList.toggle('on', x === c)))));
  $$('[data-switch]').forEach(s => s.addEventListener('click', () => { s.classList.toggle('on'); s.setAttribute('aria-checked', s.classList.contains('on')); }));
  $$('[data-copy]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); writeClipboard(b.getAttribute('data-copy'), b); }));
  $$('[data-close]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); if (UI.dialog) uiDialogClose(false); else uiCloseSheets(); }));
  uiApplyMoneyHidden(root);
  if (!o.still) uiCountUp(root);
}
function uiCountdownTo(h, m){
  // next h:m in the member's country clock (region UTC offset), as HH:MM:SS
  const off = (REGION && REGION.utcOffsetMin != null ? Number(REGION.utcOffsetMin) : 0) * 60000, now = uiNow();
  const local = new Date(now + off); let tgt = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m, 0) - off;
  if (tgt <= now) tgt += 86400000;
  const s = Math.floor((tgt - now) / 1000); return [Math.floor(s / 3600), Math.floor(s % 3600 / 60), s % 60].map(n => uiPad(n, 2)).join(':');
}

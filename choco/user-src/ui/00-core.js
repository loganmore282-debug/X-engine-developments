// ═══════════════════════════════════════════════════════════════════════════
// CHOCO MEMBER APP — VIEW LAYER, PART 1: router, overlays, toast, skeleton, behaviours
//
// The design lives in design/ (design-system.css + icons.svg + art/): this file turns it into a single-page app. Every page is one entry in
// UI_PAGES; the router renders it into #pageHost exactly like the design's separate documents (progress bar + loader on navigation,
// skeleton for the first 650 ms, staggered rise). The logic of the app (api, auth, deposits, withdrawals ...) is in original_module.js.
// English only here: French comes from the runtime table (LANG_ROWS / LANG_PATTERNS), as everywhere else in this app.
// ═══════════════════════════════════════════════════════════════════════════
var UI = { cur: null, params: null, seq: 0, sheets: [], skelMs: 320, alias: { assets: 'shop', catalog: 'shop', products: 'shop', network: 'team', referral: 'team', account: 'profile' } };
var UI_PAGES = {};
var UI_REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
function uiDefine(name, def){ UI_PAGES[name] = def; }
function uiIc(n, cls){ return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
function uiFic(id, cls){ return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
function uiBtnIc(n){ return uiIc(n); }
// Money, always in full: "UGX 12,345" (Uganda) / "FCFA 12,345" (Cote d'Ivoire), with a non-breaking space so the currency never wraps off its number.
function uiMoney(n){ return fmtUGX(n).replace(/ /g, '\u00A0'); }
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
// "Today, 07:00 PM" / "Yesterday" / "2 days ago" / a date
function uiWhen(ts){
  const ms = uiToMs(ts); if (isNaN(ms)) return '';
  const off = uiOffMs(), day = Math.floor((uiNow() + off) / 864e5), then = Math.floor((ms + off) / 864e5), diff = day - then;
  if (!(ms > 0)) return '';                                        // no date recorded: say nothing, never "1970"
  if (diff < -1) return uiDateShort(ms) + ', ' + uiTimeShort(ms);   // a time to come (the next payout) is not "today"
  if (diff === -1) return 'Tomorrow, ' + uiTimeShort(ms);
  if (diff === 0) return 'Today, ' + uiTimeShort(ms); if (diff === 1) return 'Yesterday'; if (diff < 7) return diff + ' days ago'; return uiDateShort(ms);
}

// ── Headers (the design's three) ─────────────────────────────────────────────
function uiBellHtml(cls){
  const n = (typeof unreadMessageCount === 'function') ? unreadMessageCount() : 0;
  return '<a class="icon-btn ' + (cls || 'cream') + '" href="#" onclick="uiGo(\'notifications\');return false;" aria-label="Notifications" data-bell>' + uiIc('bell') + (n ? '<span class="badge-dot">' + (n > 99 ? '99+' : n) + '</span>' : '') + '</a>';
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
var _uiProgTimer = 0, _uiLoadTimer = 0;
function uiProgressStart(){
  const bar = document.getElementById('navProgress'), ld = document.getElementById('pageLoader'); if (!bar) return;
  bar.classList.remove('done'); bar.style.width = '0'; void bar.offsetWidth; bar.classList.add('run');
  clearTimeout(_uiLoadTimer); _uiLoadTimer = setTimeout(() => { if (ld) ld.classList.add('show'); }, 900);
}
function uiProgressDone(){
  const bar = document.getElementById('navProgress'), ld = document.getElementById('pageLoader');
  clearTimeout(_uiLoadTimer); if (ld) ld.classList.remove('show');
  if (bar) { bar.classList.remove('run'); bar.classList.add('done'); }
}
function uiSkeletonize(root){
  root = root || document.getElementById('app');
  root.querySelectorAll('*').forEach(el => {
    if (el.closest('svg') || el.closest('.fab-wrap') || el.closest('.bg-top') || el.closest('.no-skel')) return;
    if (Array.prototype.some.call(el.childNodes, n => n.nodeType === 3 && n.textContent.trim())) el.classList.add('sk-t');
  });
  root.querySelectorAll('svg.ic').forEach(s => { if (!s.closest('.fab-wrap') && !s.closest('.no-skel')) s.classList.add('sk-i'); });
  root.querySelectorAll('.btn,.chip,.pill,.tile-ic,.circ,.icon-btn,.avatar,.si,.input,.cd .u b,.seg .on,.lvl-tabs .on,.cal .d,.radio-card .logo').forEach(e => { if (!e.closest('.no-skel')) e.classList.add('sk-b'); });
  root.querySelectorAll('.card-dark,.head-dark,.promo,.live-card,.my-orders').forEach(e => e.classList.add('on-dark'));
  document.body.classList.add('skel');
}
function uiUnskeleton(){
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
  uiKeepPictures(host, html); UI.html = html;
  document.body.classList.toggle('dark-top', !!def.darkTop);
  const bg = document.getElementById('bgTop');
  if (bg) { bg.style.display = def.swirl === false ? 'none' : ''; bg.style.top = def.swirlTop ? def.swirlTop + 'px' : ''; }
  const nw = document.getElementById('bnavWrap'); if (nw) nw.style.display = def.nav ? '' : 'none';
  document.querySelectorAll('#bnavWrap [data-nav]').forEach(a => { const on = a.getAttribute('data-nav') === def.nav; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  try { const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', def.theme || '#fed892'); } catch (_) {}
  return host;
}
async function uiRender(name, params, o){
  o = o || {};
  const def = UI_PAGES[name]; if (!def) return;
  const seq = ++UI.seq;
  UI.cur = name; UI.params = params || null; STATE.page = name;
  document.documentElement.classList.remove('fwd', 'back'); document.documentElement.classList.add(o.back ? 'back' : 'fwd');
  uiProgressStart();
  const t0 = Date.now(), host = uiPaintFrame(def, params);
  if (!o.noScroll) window.scrollTo(0, 0);
  uiSkeletonize(host);
  let loadErr = null;
  try { if (def.load) await Promise.race([Promise.resolve(def.load(params || {})), uiTick(9000)]); } catch (e) { loadErr = e; }
  if (seq !== UI.seq) return;
  const wait = (o.fast ? 0 : UI.skelMs) - (Date.now() - t0); if (wait > 0 && !UI_REDUCED) await uiTick(wait);
  if (seq !== UI.seq) return;
  const host2 = uiPaintFrame(def, params); uiUnskeleton(); uiProgressDone();
  uiEnhance(host2);
  try { def.mount && def.mount(host2, params || {}); } catch (e) { try { console.error(e); } catch (_) {} }
  applyLanguage && applyLanguage();
  if (def.title) { try { document.title = 'Choco - ' + t(def.title); } catch (_) {} }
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
  if (auto && html === UI.html) return;
  const y = window.scrollY, all = (r, s) => Array.prototype.slice.call(r.querySelectorAll(s));
  const onTab = g => { const b = g.querySelector('[data-tab].on'); return b ? b.getAttribute('data-tab') : null; };
  const tabs = auto ? all(host0, '[data-tabs]').map(onTab) : [];
  const typed = auto ? all(host0, 'input[id],textarea[id]').map(e => [e.id, e.value]) : [];
  const side = all(host0, '*').filter(e => e.scrollLeft > 0 && e.className && typeof e.className === 'string').map(e => ['.' + e.className.trim().split(/\s+/)[0], e.scrollLeft]);
  const host = uiPaintFrame(def, UI.params, html); uiEnhance(host, { still: true });
  try { def.mount && def.mount(host, UI.params || {}); } catch (_) {}
  all(host, '[data-tabs]').forEach((g, i) => { if (tabs[i] != null && onTab(g) !== tabs[i]) { const b = all(g, '[data-tab]').find(x => x.getAttribute('data-tab') === tabs[i]); if (b) b.click(); } });
  typed.forEach(q => { const e = document.getElementById(q[0]); if (e && host.contains(e) && e.value !== q[1]) { e.value = q[1]; e.dispatchEvent(new Event('input', { bubbles: true })); } });
  side.forEach(q => { const e = host.querySelector(q[0]); if (e) e.scrollLeft = q[1]; });
  window.scrollTo(0, y); applyLanguage && applyLanguage();
}
function uiGo(name, params, opts){
  opts = opts || {};
  name = UI.alias[name] || name;
  if (!UI_PAGES[name]) return;
  dismissNotify && dismissNotify();
  uiCloseSheets(true);
  const sameTab = UI_PAGES[name].nav && UI_PAGES[UI.cur] && UI_PAGES[UI.cur].nav;
  const st = { ui: name, p: params || null };
  // Switching between the bottom-bar pages must not pile up history, but the
  // phone Back button still has to land on Home first instead of leaving the
  // app. So the first jump away from Home is a real history entry, further
  // jumps between tab pages replace it, and going back to Home pops it.
  if (sameTab && !opts.replace) {
    if (UI.cur === 'home') { UI.homeBelow = true; try { history.pushState(st, '', ''); } catch (_) {} UI.stack.push(name); return uiRender(name, params, opts); }
    if (name === 'home' && UI.homeBelow) { UI.homeBelow = false; try { history.back(); return; } catch (_) {} }
  }
  try { if (opts.replace || sameTab) history.replaceState(st, '', ''); else history.pushState(st, '', ''); } catch (_) {}
  UI.stack.push(name);
  return uiRender(name, params, opts);
}
UI.stack = [];
function uiBack(){
  uiCloseSheets(true);
  if (history.state && history.state.ui && UI.stack.length > 1) { try { history.back(); return; } catch (_) {} }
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
  if (st.mp || (typeof _mp !== 'undefined' && _mp.ignorePop)) return;   // the Wave pay pages own their history entries
  if (UI._ignorePop) { UI._ignorePop = false; return; }
  if (UI.sheets.length) { uiCloseSheets(true, true); return; }
  if (st.sheet) return;
  if (st.ui && UI_PAGES[st.ui]) { if (UI.stack.length) UI.stack.pop(); return uiRender(st.ui, st.p, { back: true, fast: false }); }
  if (STATE.user && $('app').style.display !== 'none') uiRender('home', null, { back: true });
});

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
  try { history.pushState({ ui: UI.cur, p: UI.params, sheet: 1 }, '', ''); } catch (_) {}
  uiEnhance(el);
  applyLanguage && applyLanguage();
  return el;
}
function uiCloseSheets(silent, fromPop, keepBackdrop){
  if (!UI.sheets.length) { if (!keepBackdrop) uiBackdrop(false); return; }
  const list = UI.sheets.splice(0);
  list.forEach(s => { s.el.classList.remove('show'); setTimeout(() => { try { s.el.remove(); } catch (_) {} }, 520); try { s.onClose && s.onClose(); } catch (_) {} });
  if (!keepBackdrop) uiBackdrop(false);
  if (!fromPop && history.state && history.state.sheet) { try { UI._ignorePop = true; history.back(); } catch (_) {} }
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
  d.el.classList.remove('show'); setTimeout(() => { try { d.el.remove(); } catch (_) {} }, 480);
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
document.addEventListener('click', e => { const t = document.getElementById('toast'); if (t && t.classList.contains('show') && t.contains(e.target)) window.closeNotify(); });

// ── Behaviours bound after a page (or sheet) is painted ─────────────────────
function uiPad(n, l){ n = String(n); while (n.length < l) n = '0' + n; return n; }
function uiSetDigit(c, v, animate){
  if (c._v === v) return; const old = c._v; c._v = v;
  const q = s => c.querySelector(s + ' em');
  if (!animate || UI_REDUCED) { ['.t', '.b', '.ft', '.fb'].forEach(s => { q(s).textContent = v; }); return; }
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
    let t0 = null; const dly = 120 + k * 70, dur = 1000;
    const step = ts => {
      if (!el.isConnected) return; if (t0 === null) t0 = ts;
      const p = Math.min(1, Math.max(0, (ts - t0 - dly) / dur)), e = 1 - Math.pow(1 - p, 4);
      if (!uiMoneyHidden()) el.textContent = pre + fmt(Math.round(end * e)) + suf;
      if (p < 1) requestAnimationFrame(step); else if (!uiMoneyHidden()) el.textContent = txt;
    };
    el.textContent = pre + fmt(0) + suf; requestAnimationFrame(step);
  });
}
// A money figure is never broken over two lines ("5,400,00 / 0"): the whole row of figures shrinks together, a step at a time, until it fits the card.
function uiFitFigs(g){
  const bs = g.querySelectorAll('b'); bs.forEach(b => { b.style.fontSize = ''; });
  if (!g.clientWidth) return;
  let fs = 10.8; for (let i = 0; i < 16 && g.scrollWidth > g.clientWidth + 1 && fs > 7; i++) { fs -= .4; bs.forEach(b => { b.style.fontSize = fs + 'px'; }); }
}
function uiEnhance(root, o){
  o = o || {};
  const $$ = (s) => Array.prototype.slice.call(root.querySelectorAll(s));
  $$('.figs').forEach(uiFitFigs); setTimeout(() => $$('.figs').forEach(uiFitFigs), 400); // again once the web fonts have settled
  // live counter (split-flap digits)
  $$('[data-since]').forEach(cd => {
    const cells = [];
    cd.querySelectorAll('[data-u]').forEach((b, gi) => { const len = b.textContent.trim().length; b.textContent = ''; cells[gi] = []; for (let i = 0; i < len; i++) { const c = document.createElement('span'); c.className = 'fd'; c.innerHTML = '<span class="t"><em>0</em></span><span class="b"><em>0</em></span><span class="ft"><em>0</em></span><span class="fb"><em>0</em></span>'; c._v = '0'; b.appendChild(c); cells[gi].push(c); } });
    const since = Number(cd.getAttribute('data-since')); let first = true;
    const tick = () => {
      if (!cd.isConnected) { clearInterval(cd._iv); return; }
      const s = Math.max(0, Math.floor((uiNow() - since) / 1000));
      const v = [uiPad(Math.floor(s / 86400), cells[0].length), uiPad(Math.floor(s % 86400 / 3600), 2), uiPad(Math.floor(s % 3600 / 60), 2), uiPad(s % 60, 2)];
      cells.forEach((cs, gi) => cs.forEach((c, i) => uiSetDigit(c, v[gi].charAt(i), !first && !o.still)));
      cd.setAttribute('role', 'timer'); first = false;
    };
    tick(); cd._iv = setInterval(tick, 1000);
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
    const auto = () => { clearInterval(timer); timer = setInterval(() => { if (!hero.isConnected) { clearInterval(timer); return; } go(k + 1); }, 4200); };
    hero.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', e => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 30) { go(k + (dx < 0 ? 1 : -1)); auto(); } sx = null; });
    dots.forEach((d, j) => d.addEventListener('click', () => { go(j); auto(); }));
    auto();
  });
  // FAB
  $$('.fab-wrap').forEach(fw => { const f = fw.querySelector('.fab'); if (f) f.addEventListener('click', e => { e.preventDefault(); fw.classList.toggle('open'); }); });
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

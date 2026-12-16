// Snack backend, on the same Hostinger VPS as this frontend (pm2, port 3000
// behind nginx). api./app. are still different subdomains -- different
// browser origins -- so this host must stay in server.js's CORS allowlist.
// Same host as the page: the server answers under /k7x2 (nginx strips the prefix).
// No domain is baked in, so changing the host never needs a rebuild.
var API_BASE = '/k7x2';

// ── LANGUAGE: English or French (owner: "also put French language") ──
// The text of the app IS English (this file, index.html, the server's messages). French is laid over it on request: lang-fr.json holds the French for
// every English sentence. The page is swept for text nodes and the placeholder/title/aria-label/alt attributes, and a MutationObserver sweeps whatever the
// app draws afterwards (pages, toasts, server messages), so nothing needs a t() call. Switching back restores the exact English.
// The choice is kept per phone (localStorage 'snack_lang'); default English.
var LANG_KEY = 'snack_lang';
var LANG = 'en';
try { if (localStorage.getItem(LANG_KEY) === 'fr') LANG = 'fr'; } catch (_) {}
var _FR = null, _FRP = null, _FRK = null, _frLoad = null, _tcache = new Map(), _orig = new WeakMap(), _oattr = new WeakMap(), _mo = null;
function frSet(j){ _FR = j.dict || {}; _FRP = (j.pats || []).map(p => { try { return [new RegExp('^' + p[0] + '$'), p[1]]; } catch (_) { return null; } }).filter(Boolean); }
function frLoad(){
  if (_FR) return Promise.resolve(true);
  if (window._SNACK_FR) { frSet(window._SNACK_FR); return Promise.resolve(true); }
  if (_frLoad) return _frLoad;
  _frLoad = fetch('lang-fr.json', { cache: 'force-cache' }).then(r => r.ok ? r.json() : Promise.reject(new Error('lang'))).then(j => { frSet(j); return true; }).catch(() => { _frLoad = null; return false; });
  return _frLoad;
}
// A leftover that holds no word (a figure, a currency) is "value-like": it can be glued to a known sentence ("Minimum deposit amount is " + 780).
function tValueLike(r){ return !/[A-Za-zÀ-ÿ]{3}/.test(r.replace(/FCFA|XAF|XOF/g, '')); }
function tLookup(key){
  const v = _FR[key]; if (v) return v;
  for (const [re, to] of _FRP) if (re.test(key)) return key.replace(re, to);
  if (!_FRK) _FRK = Object.keys(_FR).filter(k => k.length >= 4).sort((a, b) => b.length - a.length);
  for (const k of _FRK) {
    if (key.length > k.length && key.startsWith(k) && tValueLike(key.slice(k.length))) return _FR[k] + key.slice(k.length);
    if (key.length > k.length && key.endsWith(k) && tValueLike(key.slice(0, key.length - k.length))) return key.slice(0, key.length - k.length) + _FR[k];
  }
  return null;
}
// One English string -> French (whitespace around it kept). Unknown text is returned as it is.
function tTrans(s){
  if (!_FR || typeof s !== 'string' || !/[A-Za-zÀ-ÿ]/.test(s)) return s;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), key = m[2].replace(/\s+/g, ' ');
  if (!key) return s;
  let r = _tcache.get(key);
  if (r === undefined) { r = tLookup(key); if (_tcache.size > 6000) _tcache.clear(); _tcache.set(key, r); }
  return r === null ? s : m[1] + r + m[3];
}
// For text that never lands in the page (a PDF, a native dialog): English in, the chosen language out.
function t(s){ return LANG === 'fr' ? tTrans(s) : s; }
var _I18N_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
function swNode(n){
  const v = n.data, o = _orig.get(n);
  if (LANG === 'fr') {
    if (o && v === o.x) return;
    const x = tTrans(v);
    if (x !== v) { _orig.set(n, { o: v, x: x }); n.data = x; } else if (o) _orig.delete(n);
  } else if (o) { if (v === o.x) n.data = o.o; _orig.delete(n); }
}
function swAttrs(e){
  let rec = _oattr.get(e);
  const list = _I18N_ATTRS.concat(e.tagName === 'INPUT' && /^(button|submit)$/.test(e.type) ? ['value'] : []);
  for (const a of list) {
    if (!e.hasAttribute(a)) continue;
    const v = e.getAttribute(a), o = rec && rec[a];
    if (LANG === 'fr') {
      if (o && v === o.x) continue;
      const x = tTrans(v);
      if (x !== v) { if (!rec) { rec = {}; _oattr.set(e, rec); } rec[a] = { o: v, x: x }; e.setAttribute(a, x); } else if (o) delete rec[a];
    } else if (o) { if (v === o.x) e.setAttribute(a, o.o); delete rec[a]; }
  }
}
function swSkip(e){ return e.nodeType === 1 && (e.hasAttribute('data-no-i18n') || /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(e.tagName)); }
function swTree(root){
  if (!root) return;
  if (root.nodeType === 3) { if (!root.parentNode || !(root.parentNode.closest && root.parentNode.closest('[data-no-i18n]'))) swNode(root); return; }
  if (root.nodeType !== 1 || (swSkip(root) && root.tagName !== 'TEXTAREA') || (root.closest && root.closest('[data-no-i18n]'))) return;
  const w = document.createTreeWalker(root, 5, { acceptNode: n => n.nodeType === 1 && swSkip(n) && n.tagName !== 'TEXTAREA' ? 2 : 1 });
  swAttrs(root);
  for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) { if (!(n.parentNode && n.parentNode.tagName === 'TEXTAREA')) swNode(n); } else swAttrs(n); }
}
function swStart(){
  if (_mo || !document.body) return;
  _mo = new MutationObserver(list => {
    _mo.takeRecords();
    const seen = new Set();
    for (const m of list) {
      if (m.type === 'characterData') seen.add(m.target);
      else if (m.type === 'attributes') seen.add(m.target);
      else m.addedNodes.forEach(n => seen.add(n));
    }
    for (const n of seen) if (n.isConnected) swTree(n);
    _mo.takeRecords();
  });
  _mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: _I18N_ATTRS.concat(['value']) });
}
function swAll(){ if (_mo) _mo.disconnect(); _mo = null; swTree(document.body); swStart(); }
// The two EN pills (login/register header and Home header) show the language in use; the My page row shows its full name.
function paintLangButtons(){
  document.querySelectorAll('#langBtn b, .sn-en b').forEach(b => { b.textContent = LANG.toUpperCase(); });
  document.querySelectorAll('.pt-langnow').forEach(e => { e.textContent = LANG === 'fr' ? 'Français' : 'English'; });
}
window.setLang = async function(code){
  if (code !== 'fr' && code !== 'en') return;
  if (code === 'fr' && !(REGION.languages || ['en', 'fr']).includes('fr')) return;
  if (code !== LANG) { try { snLangLoader(); } catch (_) {} }
  if (code === 'fr' && !(await frLoad())) { try { notify('French needs the internet the first time. Connect and try again.'); } catch (_) {} return; }
  LANG = code;
  try { localStorage.setItem(LANG_KEY, code); } catch (_) {}
  try { _wv.lang = code; } catch (_) {}
  document.documentElement.lang = code;
  try { if (typeof snIsDefaultBanner === 'function' && snIsDefaultBanner(STATE.homeBanner)) { STATE.homeBanner = snBannerNow(); if (typeof paintHome === 'function') paintHome(); } } catch (_) {}
  swAll(); paintLangButtons();
  try { snOrnRefresh(); } catch (_) {}
};
// The language picker. From the EN pill (login, sign-up, Home) it is a small card hanging under the pill, drawn ABOVE the login
// screen (a bottom sheet opened underneath it, so nothing seemed to happen); from the My page row it stays a sheet.
var SN_FLAG_EN = '<svg viewBox="0 0 28 20" width="28" height="20" aria-hidden="true"><rect width="28" height="20" rx="3" fill="#1d3d8f"/><path d="M0 0L28 20M28 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0L28 20M28 0L0 20" stroke="#d3213a" stroke-width="1.6"/><path d="M14 0v20M0 10h28" stroke="#fff" stroke-width="6.4"/><path d="M14 0v20M0 10h28" stroke="#d3213a" stroke-width="3.6"/></svg>';
var SN_FLAG_FR = '<svg viewBox="0 0 28 20" width="28" height="20" aria-hidden="true"><rect width="28" height="20" rx="3" fill="#fff"/><path d="M0 3a3 3 0 0 1 3-3h6v20H3a3 3 0 0 1-3-3z" fill="#1c3f9a"/><path d="M19 0h6a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3h-6z" fill="#e1283c"/></svg>';
var SN_TICK_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 12.8l4.4 4.4L19 7.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
window.closeLangMenu = function(){
  const m = document.getElementById('snLangMenu'); if (m) m.remove();
  document.removeEventListener('pointerdown', window._snLangAway, true);
};
window._snLangAway = function(e){ const m = document.getElementById('snLangMenu'); if (m && !m.contains(e.target) && !(e.target.closest && e.target.closest('#langBtn, .sn-en'))) closeLangMenu(); };
window.pickLang = function(code){ closeLangMenu(); setLang(code); };
window.openLangSheet = function(ev){
  const pill = ev && ev.currentTarget && ev.currentTarget.nodeType === 1 && ev.currentTarget.matches('#langBtn, .sn-en') ? ev.currentTarget : null;
  if (pill) {
    if (document.getElementById('snLangMenu')) { closeLangMenu(); return; }
    const r = pill.getBoundingClientRect(), m = document.createElement('div');
    m.id = 'snLangMenu'; m.setAttribute('data-no-i18n', '');
    m.innerHTML = '<button type="button" class="' + (LANG === 'en' ? 'on' : '') + '" onclick="pickLang(\'en\')">' + SN_FLAG_EN + '<b>English</b><i>' + SN_TICK_SVG + '</i></button>'
      + '<button type="button" class="' + (LANG === 'fr' ? 'on' : '') + '" onclick="pickLang(\'fr\')">' + SN_FLAG_FR + '<b>Français</b><i>' + SN_TICK_SVG + '</i></button>';
    m.style.top = Math.round(r.bottom + 6) + 'px';
    m.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
    document.body.appendChild(m);
    setTimeout(() => document.addEventListener('pointerdown', window._snLangAway, true), 0);
    return;
  }
  const row = (c, name) => '<button type="button" class="pt-lrow' + (LANG === c ? ' on' : '') + '" data-no-i18n onclick="setLang(\'' + c + '\');closeSheet()"><b>' + name + '</b><i></i></button>';
  openSheet('Language', '<div class="pt-langs">' + row('en', 'English') + row('fr', 'Français') + '</div>');
};
(function(){
  const start = () => { document.documentElement.lang = LANG; if (LANG === 'fr') frLoad().then(ok => { if (ok) { swAll(); } else { LANG = 'en'; document.documentElement.lang = 'en'; } paintLangButtons(); }); else paintLangButtons(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  const _al = window.alert, _cf = window.confirm;
  window.alert = function(m){ return _al.call(window, t(m)); };
  window.confirm = function(m){ return _cf.call(window, t(m)); };
})();


// Every money amount elsewhere is always a whole shilling -- only a
// gift-code reward can ever carry cents (Round 137's randomized rewards,
// e.g. 123.39), so this used to Math.round() them away entirely before
// display. Now only shows decimals on a value that actually has them --
// everything else (deposits, withdrawals, prices, cashback) keeps its old,
// clean whole-number look with no changes needed at any call site.
// ── REGION (which country this app is running as) ──
//
// Owner: "l wanted other subdomain to fetch other country code and
// currency, ie fgdr.snack-platform.com in ugx, and country code changeable
// to other country or created, and another can be sfhd.snack-platform in
// KES shs, or any country created, also make when l can edit prices of each
// product and all settings as these of ugx."
//
// The SERVER decides which region this is, never the app: it comes back on
// /public/settings (the region that owns the hostname we were loaded from,
// so Sign Up reads in the right currency) and again on /account (the
// signed-in member's OWN region, which wins -- a member who opens another
// country's subdomain still sees their own currency, prices and number
// rules). Nothing here is ever sent back up; the server re-derives it on
// every request. See the REGIONS section in server.js.
//
// The values below are Cameroon's, and they are also what an offline first
// paint uses -- so a cold start with no network still formats money and
// validates a phone number the way it always did.
var REGION = { key: 'cm', name: 'Cameroon', currency: 'XAF', currencySymbol: 'FCFA', dialCode: '237', localLength: 9, localLengths: [9], prefixes: ['6'], utcOffsetMin: 60, isDefault: true, wallets: ['MTN Money', 'Orange Money'], gateway: 'bankpay', languages: ['en', 'fr'] };
// The server says which country this copy of Snack is for (Cameroon, or Uganda for the Telegram Mini App). The answer is kept on this phone so the next start paints the right
// dialling code and currency at once, before any network answer arrives.
try { const _rc = JSON.parse(localStorage.getItem('snack_region') || 'null'); if (_rc && _rc.key && _rc.dialCode && _rc.currency) REGION = Object.assign(REGION, _rc); } catch (_) {}
try { document.documentElement.classList.toggle('sn-one-lang', !(REGION.languages || ['en', 'fr']).includes('fr')); } catch (_) {}
// What a member READS in front of an amount: the symbol (FCFA for XAF); the code stays XAF underneath.
function cur(){ return (REGION && (REGION.currencySymbol || REGION.currency)) || 'FCFA'; }
// A region whose numbers START WITH the 0 keeps it; Cameroon's numbers start with 6 (9 digits), so a typed leading 0 is dropped.
function keepsLeadZero(){ const p = regionPrefixes(); return p.length > 0 && p.every(x => String(x).startsWith('0')); }
// "6XXXXXXXX": the region's first allowed prefix padded out to
// its local length, used in the placeholders that show the shape to type.
function dial(){ return (REGION && REGION.dialCode) || '237'; }
function dialPlus(){ return '+' + dial(); }
function localLen(){ return Number(REGION && REGION.localLength) || 9; }
// Every length a number may have in this region (9 in Cameroon), longest last.
function localLens(){
  const l = REGION && Array.isArray(REGION.localLengths) && REGION.localLengths.length ? REGION.localLengths : [localLen()];
  return l.map(Number).filter(n => n > 0).sort((a, b) => a - b);
}
// "9 or 10", "9": what the red line under the phone box says a number must have.
function phoneLenWords(){ const l = localLens(); return l.length > 1 ? l.slice(0, -1).join(', ') + ' or ' + l[l.length - 1] : String(l[0]); }
function regionPrefixes(){ return (REGION && Array.isArray(REGION.prefixes) ? REGION.prefixes.filter(Boolean) : []); }
// Applied from whichever response carried a region block. Only the fields
// the server actually sent are taken, so a server that is one deploy behind
// (no region in its replies at all) leaves Cameroon's defaults standing
// instead of blanking the currency.
function applyRegion(r){
  const g = r || (STATE && STATE.settings && STATE.settings.region);
  if (g && g.key && g.dialCode && g.currency) {
    const old = REGION.key + '|' + REGION.dialCode + '|' + REGION.currency;
    for (const k of ['key', 'name', 'currency', 'currencySymbol', 'dialCode', 'localLength', 'localLengths', 'prefixes', 'utcOffsetMin', 'wallets', 'gateway', 'languages']) if (g[k] !== undefined) REGION[k] = g[k];
    try { localStorage.setItem('snack_region', JSON.stringify(REGION)); } catch (_) {}
    if (old !== REGION.key + '|' + REGION.dialCode + '|' + REGION.currency) { try { SN_PROVIDERS = walProviders(); } catch (_) {} }
  }
  paintRegionChrome();
  try { snOneLang(); } catch (_) {}
}
// A region with ONE language (Uganda: English) has no language button, no Language row and never opens French, even if this phone remembered French before.
function snOneLang(){
  const one = !(REGION.languages || ['en', 'fr']).includes('fr');
  document.documentElement.classList.toggle('sn-one-lang', one);
  if (one && LANG === 'fr') { LANG = 'en'; try { localStorage.setItem(LANG_KEY, 'en'); } catch (_) {} try { document.documentElement.lang = 'en'; } catch (_) {} try { setLang('en'); } catch (_) {} }
}
// The bits of the SIGN-IN screen that name a country. Repainted from here,
// because the region arrives from the network AFTER that screen is already
// on display -- and the two dialling-code chips were static "+256" in the
// markup with nothing ever updating them, so every address showed
// the same code. Reported: "why when you tap the other country domain,
// still returns the wrong code on login and register".
//
// That was worse than a cosmetic slip: the chip is the ONLY thing telling a
// member which country the address he opened belongs to, so an address
// pointing at the wrong country looked completely normal right up until the
// password that had always worked was refused.
function paintRegionChrome(){
  try {
    const d = dialPlus();
    for (const id of ['loginDial', 'regDial']) { const el = $(id); if (el) el.textContent = d; }
    // The country and currency are NOT printed on the sign-in screen. They
    // were, briefly, as a way to make a wrongly-mapped address visible --
    // owner: "why showing the country and currency, that should not be
    // shown". The dialling-code chip above already differs per country, and
    // the address checker in the admin panel answers the same question
    // without putting operator diagnostics in front of members. Left in
    // place, blank, so nothing has to move if it is ever wanted again.
    for (const id of ['loginRegionNote', 'regRegionNote']) {
      const el = $(id);
      if (!el) continue;
      el.textContent = '';
      el.style.display = 'none';
    }
  } catch(_){}
}
// The last region this device saw, restored before the first paint so a
// returning member never sees the wrong currency flash
// while /public/settings is still in flight.

// Thousands commas and the decimal point are written here, never left to the phone's own locale (an older phone browser without full
// language data prints 970130.00 or 970 130,00 for the same number). cents=true always shows two decimals.
function numGroup(n, cents){
  let v = Number(n); if (!Number.isFinite(v)) v = 0;
  const neg = v < 0; v = Math.abs(v);
  const fixed = cents ? (Math.round(v * 100) / 100).toFixed(2) : String(Math.round(v));
  const parts = fixed.split('.');
  return (neg ? '-' : '') + parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts[1] ? '.' + parts[1] : '');
}
function fmtUGX(n){
  const v = Number(n)||0;
  const hasCents = Math.round(v*100)%100 !== 0;
  return cur() + ' ' + numGroup(v, hasCents);
}
// Keep investment and payout amounts on the same cents-aware formatter.
function fmtUGXCents(n){ return fmtUGX(n); }
// subagent-audit-caught: the deposit/withdraw amount fields have no
// oninput sanitizer, and every amount the app itself shows (quick-amount
// chips, "min UGX 30,000" hints) is comma-formatted via fmtUGX() -- so a
// member typing "30,000" out of habit fed straight into a bare parseInt()
// stops at the comma (parseInt("30,000",10) === 30), producing a
// nonsensical "Minimum amount is UGX 30,000" rejection right next to an
// input that visibly still reads "30,000". Strips thousands separators
// before parsing.
// Whole numbers only: "20000.5" or "2e4" used to be read as 20000 and 2 (parseInt stops at the first non-digit); now they are not numbers.
function parseMoneyInput(v){ const s = String(v||'').replace(/[,\s]/g,''); return /^\d+$/.test(s) ? parseInt(s, 10) : NaN; }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// ── Snack v2 design helpers ──
// Money the way the screens print it: currency glued to the figure, no
// spaces. vMoney drops the decimals ("UGX11,000"), vMoney2 always shows them
// ("UGX2,200.00"), which is how balances and totals read.
// Long money figures (nine digits and more) step the font down in two sizes so they stay on one line inside their box.
function vMoney2(n){ return cur() + ' ' + numGroup(n, true); }
// Icons traced from the owner's screenshots live in a square box 288 units wide drawn 1:1 with a 22 px picture (13.1 units = 1 px); the stroke sits on the <g> so a bigger/smaller box keeps the same proportions.





// ── THE APP'S NAME ──
// Owner: "l would like to also to edit the app name snack, so make it when it
// can be editable everywhere." It is one admin setting (Settings -> App name)
// and every screen reads it from here. Nothing in this file spells the name
// out any more, so a rename cannot half-land -- which is precisely how the
// last one went, leaving the old name on the screens nobody thought to check.
//
// The fallback is not decoration: settings arrive over the network, and the
// login screen paints before they land. Without it the very first frame of a
// cold open would have a blank space where the name goes.
// What the app is CALLED, if anything actually knows yet. Three sources, in
// order of freshness: the settings this session fetched, then the name this
// device remembered from the last session (written by index.html's own early
// script, which runs before this file inflates), then nothing.
//
// "Nothing" is a real answer and callers must handle it. Owner: "let's not
// make snack to be default name" -- a hardcoded default is exactly what made
// the loading screen keep saying the old name after he had renamed the app,
// because the loader is on screen while the settings request is still in
// flight, so the default was all it could ever show.
function brandNameKnown(){
  const n = STATE.settings && typeof STATE.settings.brandName === 'string'
    ? STATE.settings.brandName.trim() : '';
  if (n) return n;
  const cached = typeof window.__brandCached === 'string' ? window.__brandCached.trim() : '';
  return cached || '';
}
// For SENTENCES, where a blank would read as a broken string ("Welcome to
// the  app"). The wordmark deliberately does NOT use this -- see
// brandWordmarkHtml().
// Was `|| 'Snack'` -- a real bug, not a design choice: with no
// admin-set brandName yet (a fresh Snack deploy, before the owner has
// opened Admin -> Settings), every sentence-form use of the brand name
// literally rendered the word "Snack". Snack is this app's own real name,
// not an inherited-fork placeholder, so it is the correct fallback here --
// unlike the wordmark below, which stays blank on purpose.
function brandName(){
  return brandNameKnown() || 'Snack';
}
var BRAND_CACHE_KEY = 'snack_brand_name';
// The wordmark: just the name, in caps. Used to split off the LAST letter
// into an accent colour ("CHIP+Z") -- a pun specific to Snack's own name
// that means nothing for any other brand, dropped per the owner's "don't
// use anything that was Snack" instruction rather than carried over as a
// rule that happens to have one letter highlighted for no reason.
// The wordmark shows the name or NOTHING. It is the one place a guess is
// worse than a blank: a blank for the half-second before settings land reads
// as the logo loading, while the wrong name reads as the rename not having
// worked -- which is precisely the report that started this.
function brandWordmarkHtml(){
  const n = brandNameKnown().toUpperCase();
  return n ? esc(n) : '';
}
// Paints the name into the places that are NOT re-rendered from JavaScript:
// index.html's own static markup (the pre-launch countdown gate is the only
// [data-brandmark] left -- the loading screen's own wordmark was dropped
// along with the rest of its Snack-derived design) and the browser/tab
// title. Called once the settings land, and safe to call again -- it only
// ever writes.
//
// The document title is as far as a running app can go. manifest.json's own
// `name` and the og: tags are read by Chrome at install time and by link
// crawlers, both of which see the STATIC file and never run a line of this
// code, so those two carry the name at deploy time and a rename needs a
// frontend redeploy to reach them.
// The first letter of the app name wears a Santa hat (Admin > Settings > "Santa hat on the first letter"; on by default).
var SN_SANTA = '<img class="sn-hat" alt="" aria-hidden="true" draggable="false" src="data:image/webp;base64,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">';
// The same hat on the first letter of any text (the welcome dialog's title), when the admin switch is on.
function snHatHtml(text){
  const on = (STATE && STATE.settings && STATE.settings.santaHat === false) ? false : true;
  const chars = Array.from(String(text || ''));
  if (!on || !chars.length || /^\s/.test(chars[0])) return esc(text);
  return '<span class="sn-hl">' + esc(chars[0]) + SN_SANTA + '</span>' + esc(chars.slice(1).join(''));
}
// The same hat worn on the My page profile circle (same admin switch as the name's hat).
function snAvatarHat(){
  if (STATE && STATE.settings && STATE.settings.santaHat === false) return '';
  return SN_SANTA.replace('class="sn-hat"', 'class="sn-hat sn-avhat"');
}
function snBrandText(el, name){
  const on = (STATE && STATE.settings && STATE.settings.santaHat === false) ? false : true;
  const chars = Array.from(String(name || ''));
  if (!on || !chars.length) { el.textContent = name; return; }
  el.innerHTML = '<span class="sn-hl">' + esc(chars[0]) + SN_SANTA + '</span>' + esc(chars.slice(1).join(''));
}
function applyBrandName(){
  const known = brandNameKnown();
  if (!known) return;   // nothing to say yet; leave the blanks blank
  document.querySelectorAll('[data-brandmark]').forEach(el => { el.innerHTML = brandWordmarkHtml(); });
  document.querySelectorAll('[data-brandname]').forEach(el => { snBrandText(el, known); });
  document.querySelectorAll('.home-brand-title').forEach(el => { el.textContent = known; });
  try { document.title = known; } catch (_) {}
  // Remember it for the next launch. This is the whole fix for "on start up
  // loader it was still saying snack": the loading screen paints long before
  // /public/settings answers, so the only way it can show the right name is
  // to already know it. Written on every apply, so a rename reaches the
  // loader on the boot AFTER the one that learned it -- there is no earlier
  // moment available to a screen that is up before the network answers.
  try {
    if (window.__brandCached !== known) {
      localStorage.setItem(BRAND_CACHE_KEY, known);
      window.__brandCached = known;
    }
  } catch (_) {}
}
function sanitizePhoneInput(el){
  let digits = el.value.replace(/\D/g, '');
  const len = localLens()[localLens().length - 1], d = dial();
  if (digits.startsWith(d) && digits.length > len) digits = digits.slice(d.length);
  if (keepsLeadZero()) digits = digits.replace(/^00+/, '0');
  const maxDigits = (!keepsLeadZero() && digits.startsWith('0')) ? len + 1 : len;
  if (digits.length > maxDigits) digits = digits.slice(0, maxDigits);
  el.value = digits;
}
function $(id){ return document.getElementById(id); }

// ── STATE ──
var STATE = { user: null, account: null, settings: null, products: null, investments: null,
  teamStats: null, teamMembers: {1:null,2:null,3:null}, bankAccounts: null, transactions: null, refCode: null, page: 'home',
  // Codex-caught real bug: on a shared device, a request started by member A
  // (e.g. the live-refresh poll, or a tab opened right before logout) could
  // still be in flight when A logs out and B logs in on the same page load --
  // there was nothing stopping that stale response from landing and writing
  // A's balance/investments/team into STATE right after enterApp() just
  // populated it with B's data. Bumped on every auth transition (doLogout()
  // and the snow-auth handler below); api()/post() capture the epoch before
  // the network call and discard the response if it's changed by the time
  // the response lands, so every existing `if (r.status === 'success')
  // STATE.x = ...` call site is automatically safe with no per-site changes.
  authEpoch: 0 };

// The dark bottom-pill toast USED TO LIVE HERE and is gone. Owner: "no more
// saying other stuffs of old small notifies, l nolonger need those dark tiny
// notifies you already know that we have a pop up card with [the warning
// sign]." Every one of its ~30 call sites now goes to window.notify() further
// down -- the same alert card the rest of the app uses.
//
// Nothing may reintroduce a `function toast` here: `notify` is defined as
// window.notify, and a top-level function of either name would shadow it for
// every unqualified call in this file.

// A session ends on real inactivity, even when background polls still succeed.
try { window._suppressAutofillLogin = sessionStorage.getItem('snack_relogin_required') === '1'; } catch (_) {}
var _memberSession = window.createSnackIdleSession('snack_member_session', function(){
  window._triedAutoSignIn = true;
  document.querySelectorAll('.sheet-bg.show,.modal-bg.show,.pay-page.show,#msgDetailBg.show').forEach(el => el.classList.remove('show'));
  unlockBodyScroll();
  resetOverlayState();
  hideLoadingScreen();
  $('app').style.display = 'none';
  $('authScreen').style.display = '';
  // {auto:true} -- see doLogout()'s own comment on why an idle timeout must
  // NOT permanently disable Chrome's autofill-then-submit convenience the
  // way a deliberate "Log Out" tap does.
  window.doLogout({ auto: true }).catch(() => {});
  notify(window._sessionFailureMessage || 'Your session ended. Please log in again. If this repeats, check automatic date and time on your phone.');
  window._sessionFailureMessage = '';
}, () => post('/auth/session/activity', {}));
var _apiPending = new Map();
// The server's own clock (X-Server-Time on every reply): the offset from this phone's clock, from the quickest round trip seen, so the Orders countdown to
// the 00:00 settlement and "Today's Income" follow the SERVER's time even when the phone's clock is wrong. Half the round trip is taken as the delay.
var _ptSkewMs = 0, _ptSkewRtt = Infinity;
function ptNoteServerClock(resp, sentAt){
  try {
    const sv = Number(resp.headers.get('X-Server-Time')); if (!sv) return;
    const now = Date.now(), rtt = now - sentAt;
    if (rtt <= _ptSkewRtt + 150 || _ptSkewRtt === Infinity) { _ptSkewRtt = Math.min(_ptSkewRtt, rtt); _ptSkewMs = sv - (sentAt + rtt / 2); }
  } catch (_) {}
}
function ptServerNow(){ return Date.now() + _ptSkewMs; }
function api(path, opts){
  opts = opts || {};
  // Share only concurrent reads. Payments and all other writes always run once
  // per explicit call, and reads are never cached across account changes.
  if (opts.body || opts.signal || (opts.method && opts.method !== 'GET')) return apiRequest(path, opts);
  const key = STATE.authEpoch + ':' + path;
  if (_apiPending.has(key)) return _apiPending.get(key);
  const pending = apiRequest(path, opts).finally(() => { if (_apiPending.get(key) === pending) _apiPending.delete(key); });
  _apiPending.set(key, pending); return pending;
}
// ── API ──
async function apiRequest(path, opts){
  opts = opts || {};
  // Captured before the network round-trip, checked after -- if a logout or
  // a different user's login happened while this request was in flight (see
  // STATE.authEpoch's own comment), the response belongs to a session that
  // no longer exists on screen and must never be written into STATE.
  // /public/* endpoints are exempt: they're not per-user (settings,
  // products, banners, the About article), so they can never leak one
  // member's data into another's session -- and boot()'s very first
  // /public/settings + /public/products fetch always races the app's own
  // first snow-auth firing (which bumps the epoch unconditionally, see
  // below), so gating them here would discard that legitimate boot data
  // every single page load.
  const isPublicCall = path.indexOf('/public/') === 0;
  if (!isPublicCall && STATE.user && path !== '/auth/session/logout' && !_memberSession.check()) return { status:'error', message:'Session expired. Log in again.' };
  const startEpoch = STATE.authEpoch;
  // ── Content-Type ONLY WHEN THERE IS A BODY ──
  // MEASURED (test-boot-speed.py, against a real cross-origin server):
  // `Content-Type: application/json` is not a CORS-safelisted request
  // header, so sending it turns even a plain GET into a PREFLIGHTED request
  // -- an OPTIONS round trip before every single call, per URL. With eight
  // reads on the boot path that was eight wasted round trips, on the one
  // connection where latency costs the most.
  //
  // It was never needed on a GET: there is no body to describe. Express's
  // JSON parser only runs when a body is present, so nothing on the server
  // depends on it either. The harness proves both directions -- with the
  // header the server logs ['OPTIONS','GET'], without it ['GET'], same
  // answer.
  //
  // POSTs still send it, and their preflight is now cached for a day
  // (cors({maxAge}) in server.js) rather than Chromium's five-second
  // default.
  const headers = Object.assign({}, opts.headers || {});
  if (opts.body != null && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) abort();
    else opts.signal.addEventListener('abort', abort, { once: true });
  }
  const timeout = setTimeout(abort, Number(opts.timeoutMs) || 45000);
  let data, tokenAbort;
  try {
    if (window.fbAuth && window.fbAuth.currentUser) {
      try {
        const token = await Promise.race([
          window.fbAuth.currentUser.getIdToken(),
          new Promise((_, reject) => {
            tokenAbort = () => reject(new Error('Authentication request timed out'));
            if (controller.signal.aborted) tokenAbort();
            else controller.signal.addEventListener('abort', tokenAbort, { once: true });
          })
        ]);
        headers['Authorization'] = 'Bearer ' + token;
      } catch (e) { if (controller.signal.aborted) throw e; }
      finally { if (tokenAbort) controller.signal.removeEventListener('abort', tokenAbort); }
    }
    if (!isPublicCall && STATE.authEpoch !== startEpoch) return { status: 'error', stale: true, message: 'Session changed' };
    const sentAt = Date.now();
    const resp = await fetch(API_BASE + path, Object.assign({}, opts, { headers, signal: controller.signal }));
    ptNoteServerClock(resp, sentAt);
    data = await resp.json();
    if (resp.status === 401 && !isPublicCall && STATE.authEpoch === startEpoch && STATE.user) {
      window._sessionFailureMessage = 'Your login session was rejected. Please log in again. If this continues, contact support.';
      _memberSession.expire();
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid response');
  } catch (e) {
    if (!isPublicCall && STATE.authEpoch !== startEpoch) return { status: 'error', stale: true, message: 'Session changed' };
    return { status: 'error', message: controller.signal.aborted
      ? 'Request timed out. Check Transaction Statement before trying a payment again.'
      : 'Could not reach the server. Check your connection and try again.' };
  } finally {
    clearTimeout(timeout);
    if (opts.signal) opts.signal.removeEventListener('abort', abort);
  }
  // Owner: "l didn't want root domain to work." The server answers every
  // request from a parked address -- the bare domain, its www. form, or
  // anything the admin has retired -- with this code. Handled HERE, in the
  // one place every request passes through, so it cannot matter which call
  // happens to be first: whatever the app was doing, it stops and says so.
  if (data && data.code === 'HOST_PARKED') { showHostParked(data.message); return data; }
  if (!isPublicCall && STATE.authEpoch !== startEpoch) return { status: 'error', message: 'Session changed', stale: true };
  return data;
}
// A plain, final screen. Not notify(): a dialog with an OK button implies
// there is something behind it to go back to, and on this address there is
// nothing -- no amount of tapping will make the app work here. The loading
// screen is taken down with it, or this would sit behind a spinner that
// never stops.
var _hostParkedShown = false;
function showHostParked(msg){
  if (_hostParkedShown) return;
  _hostParkedShown = true;
  try {
    const ls = $('loadingScreen'); if (ls) ls.style.display = 'none';
    const app = $('app'); if (app) app.style.display = 'none';
    const auth = $('authScreen'); if (auth) auth.style.display = 'none';
  } catch(_){}
  // ...and then make it STICK. Hiding the three screens once is not enough:
  // a Firebase session restore landing a moment later runs enterApp(), which
  // shows #app again, and the member is then looking at a half-painted app
  // on an address where every single request is refused. Caught by
  // test-region-currency.py's parked scenario the moment this notice started
  // appearing earlier than it used to. A stylesheet rule with !important
  // beats the inline style any later code can set, which an inline style set
  // from here does not.
  try {
    const st = document.createElement('style');
    st.textContent = '#loadingScreen,#app,#authScreen{display:none !important}';
    document.head.appendChild(st);
  } catch(_){}
  const host = (typeof location !== 'undefined' && location.hostname) || '';
  const box = document.createElement('div');
  box.id = 'hostParked';
  box.setAttribute('style', 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--snow-canvas,#fbf1e8);');
  box.innerHTML = `<div style="max-width:340px;text-align:center;">
    <div style="font-size:26px;font-weight:800;margin-bottom:12px;">${esc(brandName())}</div>
    <div style="font-size:16px;line-height:1.55;color:var(--snow-ink,#201a14);">${esc(msg || 'This address does not serve the app.')}</div>
    ${host ? `<div style="font-size:13px;margin-top:14px;color:var(--snow-muted,#8c7f76);">You opened <b>${esc(host)}</b>.</div>` : ''}
  </div>`;
  document.body.appendChild(box);
}
function post(path, body){ return api(path, { method: 'POST', body: JSON.stringify(body || {}) }); }

// ── AUTH ──
// The local (national) digits for THIS region -- the dialling code or the
// leading 0 taken off, and the right length or nothing. Mirrors
// localDigits() in server.js.
function localDigits(raw){
  const v = localDigitsRaw(raw);
  return v && REGION && REGION.padZero && v.length === 9 && v.charAt(0) !== '0' ? '0' + v : v;
}
function localDigitsRaw(raw){
  const d = dial(), lens = localLens();
  const s = String(raw||'').replace(/\D/g,'');
  if (s.startsWith(d) && lens.some(l => s.length === d.length + l)) return s.slice(d.length);
  if (!keepsLeadZero() && s.startsWith('0') && lens.some(l => s.length === l + 1)) return s.slice(1);
  if (lens.includes(s.length)) return s;
  return null;
}
// The synthetic address this account signs in to Firebase with. It MUST
// produce exactly the same string as phoneToEmail() in server.js, or a
// member would create one account and then log in looking for another.
// The founding region uses the bare local digits as the login address.
// The login address for a number, in THIS region's shape. Must match
// server.js's phoneToEmail() exactly, character for character -- they are
// two implementations of one string, and a disagreement means a member
// creates one Firebase account and then signs in looking for another.
//
// `usesBareLocal` comes from the server (publicRegionView) because the
// answer depends on the FOUNDING region's dialling code, which the app
// cannot see. The `!== false` default keeps the bare form when talking to a
// server that is a deploy behind and does not send the flag -- that is the
// shape every account created before regions existed already has.
function phoneToEmail(phone){
  return loginAddressFor(phone, true);
}
function loginAddressFor(phone, bare){
  const local = localDigits(phone) || (keepsLeadZero() ? String(phone).replace(/\D/g,'') : String(phone).replace(/\D/g,'').replace(/^0+/, ''));
  return (bare ? local : dial() + local) + '@snack-platform.com';
}
// Every address this number could have been registered under, most likely
// first. Firebase folds "no such account" into the same
// auth/invalid-credential as a wrong password, so a member locked out by a
// region setting changing under him is indistinguishable from someone
// typing the wrong password -- he just sees "Incorrect phone number or
// password" for a password that is correct, which is exactly what was
// reported from a live subdomain.
//
// So sign-in tries the other shape too. Deliberately only the two shapes for
// THIS region -- never another country's -- so it cannot become a way to
// sign in to another country's account.
function loginAddressCandidates(phone){
  // One address is enough now: the server reduces whatever it is given
  // (national or international shape) to the same canonical number, so there
  // is no second spelling to try. Trying two would also count every wrong
  // password twice toward the server's lockout.
  return [loginAddressFor(phone, true)];
}
function cleanPhone(raw){
  const local = localDigits(raw);
  if (!local) return null;
  const pfx = regionPrefixes();
  if (pfx.length && !pfx.some(p => local.startsWith(p))) return null;
  return dialPlus() + local;
}
// Login and Create Account are two states of one screen: the title and which form is shown.
// The banner is ALWAYS the whole picture (245.3 px tall) at the top of a page that scrolls as one piece. On the owner's recording the pages rest
// scrolled down 66.6 px (the top of the picture is above the screen, scrolling up reveals it) except Create Account for an invitation link, which
// rests at the very top. The banner never changes height and never animates.
var PA_REST = 0;
function paRestScroll(){
  const sc = $('authScroll'); if (!sc) return;
  const ref = $('regReferral'), invited = !!(ref && (ref.value || '').trim()) && $('registerPane').style.display !== 'none';
  sc.scrollTop = invited ? 0 : PA_REST;
}
// The invitation box is ALWAYS on Create Account (owner): an invitation link fills it with the code, otherwise the member can type one. Only the scroll rest
// differs: with a code the page rests at the very top (banner showing), without one it rests scrolled down.
function paSyncInvite(){
  const ref = $('regReferral'); if (!ref) return;
  const box = ref.closest('.pa-f'); if (box) box.style.display = '';
  paRestScroll();
}
// The sign-in password boxes are switched off whenever the sign-in screen is hidden: with a password box anywhere in the page Chrome offers "Use saved
// password?" over every other box (the Deposit amount, for one). They are switched on again when the sign-in screen shows.
function paLockPasswordBoxes(lock){
  document.querySelectorAll('#authScreen input[type=password]').forEach(i => { i.disabled = !!lock; });
}
(function(){
  const as = $('authScreen'); if (!as || !window.MutationObserver) return;
  let hidden = as.style.display === 'none';
  paLockPasswordBoxes(hidden);
  new MutationObserver(() => { const now = as.style.display === 'none'; if (hidden && !now) { paLockPasswordBoxes(false); paRestScroll(); paLogoPlay(); } if (now) paLockPasswordBoxes(true); hidden = now; }).observe(as, { attributes: true, attributeFilter: ['style'] });
})();
// Switching between the two pages, as on the owner's recording (60 fps): the page goes blank at once, the banner fades in over 0.25 s, then the title and
// every box / button / link rise ~28 px into place while fading in, one after the other (the title after 0.17 s, then every 0.06 s, 0.3 s each).
var _paEnterTimer = 0, _paLogoTimer = 0;
// The round picture rises into place from below, growing and fading in (the owner's recording); on the first showing of the sign-in screen too.
function paLogoPlay(){
  const root = $('authScroll'); if (!root) return;
  // The rise is two-stop and runs on the compositor (translate3d + will-change in the CSS), so no frame is drawn half-way / broken.
  root.classList.remove('pa-logo-in'); void root.offsetWidth; root.classList.add('pa-logo-in');
  clearTimeout(_paLogoTimer); _paLogoTimer = setTimeout(() => root.classList.remove('pa-logo-in'), 1000);
}
function paEnter(){
  const root = $('authScroll'); if (!root) return;
  const pane = $('registerPane').style.display !== 'none' ? $('registerPane') : $('loginPane');
  const items = [$('authTitle')].concat(Array.prototype.filter.call(pane.children, el => el.offsetParent !== null && /(^| )(pa-f|pa-rem|pa-btn|pa-alt)( |$)/.test(el.className)));
  items.forEach((el, i) => { el.setAttribute('data-pa-i', i); el.style.setProperty('--pa-d', (0.17 + 0.06 * i).toFixed(2) + 's'); });
  root.classList.remove('pa-entering'); void root.offsetWidth; root.classList.add('pa-entering');
  clearTimeout(_paEnterTimer); _paEnterTimer = setTimeout(() => root.classList.remove('pa-entering'), 1100);
}
function showAuthTab(tab){
  const reg = tab === 'register';
  const changed = ($('registerPane').style.display !== 'none') !== reg;
  $('loginPane').style.display = reg ? 'none' : '';
  $('registerPane').style.display = reg ? '' : 'none';
  const title = $('authTitle'); if (title) title.textContent = reg ? 'Create Account' : 'Login';
  phoneError('login', ''); phoneError('reg', '');
  paSyncInvite();
  if (changed && $('authScreen').style.display !== 'none') paEnter();
  stopSmsCodeListener();
}
// The eye on a password box: shows what was typed, and hides it again.
window.toggleAuthEye = function(btn){
  const box = btn && btn.closest('.pa-f'), input = box && box.querySelector('input');
  if (!input) return;
  // The Trade Password box is a plain text box drawn as dots (.pa-mask), so Chrome's password manager does not offer to fill a long suggested
  // password into a 6-digit box; the eye then switches the dots off and on instead of the box's type.
  const masked = input.classList.contains('pa-mask');
  const show = masked ? !input.classList.contains('pa-clear') : input.type === 'password';
  if (masked) input.classList.toggle('pa-clear', show); else input.type = show ? 'text' : 'password';
  btn.classList.toggle('shown', show);   // the eye is struck through while the password is hidden, open while it is shown
  btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
};
// Owner: "on login it should not say please wait, it should say logging
// in... so everywhere saying please wait... it should be removed."
//
// "Please wait" tells the member the app is busy, which they can already see
// from the disabled button -- and tells them nothing about WHAT is happening,
// which is the one thing that makes a two-second pause on a money screen feel
// safe rather than stuck. Every busy button in this file now names its own
// action, so `busy` is a required argument, not a default: adding a new
// loading button and forgetting the label is now a visible blank rather than
// a silent fall back to the wrong words.
function setBtnLoading(id, loading, label, busy){
  const btn = $(id);
  btn.disabled = loading;
  btn.textContent = loading ? (busy || '') : label;
}
function fbErrMsg(e){
  const code = e && e.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') return 'Incorrect phone number or password.';
  if (code === 'auth/user-not-found') return 'No account found for that number.';
  if (code === 'auth/bad-otp') { try { window._snOtpId = ''; const b = $('regOtpBtn'); if (b) { b.className = 'pa-otpbtn'; b.textContent = 'OTP'; } const o = $('regOtp'); if (o) o.value = ''; } catch (_) {} return 'Incorrect OTP, please retry'; }
  if (code === 'auth/referral-required') return 'Invitation code is required';
  if (code === 'auth/email-already-in-use') return 'An account with that number already exists.';
  if (code === 'auth/weak-password') return 'Password must be at least 6 characters.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Try again shortly.';
  // A weak connection is the commonest real failure here, and without these
  // the member was shown Firebase's own developer text, e.g.
  // "Firebase: Error (auth/network-request-failed)."
  if (code === 'auth/network-request-failed' || code === 'auth/timeout') return 'Could not reach the sign-in service. Check your connection and try again.';
  if (code === 'auth/user-disabled') return 'This account has been disabled. Contact support.';
  if (code === 'auth/invalid-email') return 'Enter a valid mobile number.';
  if (code === 'auth/operation-not-allowed' || code === 'auth/internal-error' || code === 'auth/quota-exceeded' || code === 'auth/app-not-authorized' || code === 'auth/invalid-api-key')
    return 'Sign-in is temporarily unavailable. Please try again shortly.';
  const msg = e && e.message;
  // Any other Firebase code, or its "Firebase: ..." wording, is not for members.
  if (code.indexOf('auth/') === 0 || /^Firebase:/i.test(msg || '')) return 'Something went wrong. Try again.';
  return msg ? msg : 'Something went wrong. Try again.';
}
// ── THE SIGN-IN SERVICE MAY NOT BE THERE ──
// Firebase is a separate <script type="module"> that imports from gstatic
// and awaits setPersistence() before it defines window.fbSignIn/fbAuth. If
// that import or call fails (a blocked or flaky connection on a first visit,
// storage disabled), none of them are ever defined and, worse,
// onAuthStateChanged never runs -- so nothing ever took the loading screen
// down: the app sat on its spinner forever and said nothing. Two guards:
//   - firebaseReady(): login/sign-up wait briefly for it, then say so
//     instead of throwing "window.fbSignIn is not a function" at a member;
//   - a watchdog that, if it has still not appeared, hides the spinner,
//     shows the login screen and says what is wrong. Non-destructive: if
//     Firebase arrives late, its own snow-auth event carries on as normal.
function firebaseReady(maxMs, needs){
  maxMs = Number(window._FIREBASE_READY_MS) || maxMs;
  return new Promise(resolve => {
    const t0 = Date.now();
    (function poll(){
      if (window.fbAuth && window[needs]) return resolve(true);
      if (Date.now() - t0 >= maxMs) return resolve(false);
      setTimeout(poll, 100);
    })();
  });
}
setTimeout(function(){
  if (window.fbAuth) return;
  try {
    hideLoadingScreen();
    if ($('app').style.display === 'none') $('authScreen').style.display = '';
    notify('Could not load the sign-in service. Check your connection, then reload the app.');
  } catch (_) {}
}, Number(window._FIREBASE_WATCHDOG_MS) || 15000);
// ── SAVED-CREDENTIAL AUTO SIGN-IN ──
// Chrome (and other Credential Management API browsers) can silently hand
// back a previously-stored password credential with zero user interaction
// -- the "sign in automatically next visit" behaviour the owner asked for
// after seeing it on another site. This is a real browser API for exactly
// that, not something achievable by just reading autofilled input values
// (browsers deliberately keep autofilled field contents out of reach of
// script for privacy, so there's no DOM-level way to detect/trigger this).
function credManSupported(){
  return !!(window.PasswordCredential && navigator.credentials && navigator.credentials.get && navigator.credentials.store);
}
// The saved username (`id`) is the member's phone number, not the synthetic
// Firebase address. Owner: "Why is Google saving authentication data like
// this, l only wanted it to be without @". An earlier attempt set only the
// cosmetic `name` field and kept the email as `id`, but Android's Google
// Password Manager lists the `id` and ignores `name`, so the
// "<digits>@snack-platform.com" kept showing. The Firebase address is a
// pure function of the phone number, so nothing is lost by not storing it:
// tryAutoSignIn() rebuilds it with loginAddressCandidates().
async function storeCredentialIfPossible(email, pass, displayPhone){
  if (!credManSupported()) return;
  const local = displayPhone ? localDigits(displayPhone) : null;
  const id = local ? (keepsLeadZero() ? local : '0' + local) : email;
  try { await navigator.credentials.store(new PasswordCredential({ id, password: pass, name: id })); } catch (_) {}
}
// The red line under the phone box ('login' or 'reg' screen). Only the phone number gets a line (as on the owner's screen); every other
// refusal is the notice in the middle of the screen.
function phoneError(which, msg){ const el = $(which === 'reg' ? 'regPhoneErr' : 'loginPhoneErr'); if (el) el.textContent = msg || ''; }
// What the red line says: the length AND the first digit (Cameroon: 9 digits starting with 6). A number typed with a leading 0 loses that 0, so
// "059672005" is 8 digits starting with 5 -- saying only "9 digits" looked wrong to someone who had typed nine.
function phoneErrorText(){ const pf = regionPrefixes(); return 'Enter ' + phoneLenWords() + ' digits' + (pf.length ? ' starting with ' + pf.join(' or ') : ''); }
function loginError(where, msg){
  if (!msg) return phoneError('login', '');
  if (where === 'phone') return phoneError('login', msg);
  notify(msg);
}
window.loginError = loginError;
window.doLogin = async function(){
  if (window._loginInProgress) return;
  window._loginInProgress = true;
  try {
  if (window._logoutPromise) await window._logoutPromise;
  const phone = cleanPhone($('loginPhone').value);
  const pass = $('loginPassword').value;
  loginError('', '');
  if (!phone) return phoneError('login', phoneErrorText());
  if (!pass) return notify('Missing required parameter');
  if (pass.length < 6) return notify('Password must be at least 6 characters');
  setBtnLoading('loginBtn', true, 'Login', 'Logging in...');
  window._pendingLoginSuccess = true;
  try {
    // Tries this region's address, then the other shape for the same region
    // -- see loginAddressCandidates(). The LAST error is the one reported, so
    // a genuinely wrong password still reads as a wrong password.
    if (!(await firebaseReady(8000, 'fbSignIn'))) throw new Error('Sign-in is not available right now. Check your connection and try again.');
    const tries = loginAddressCandidates(phone);
    let email = tries[0], lastErr = null;
    for (const cand of tries) {
      try { await window.fbSignIn(cand, pass); email = cand; lastErr = null; break; }
      catch (e) {
        lastErr = e;
        // Only an "address not known / credentials rejected" answer is worth
        // retrying under a different address. A throttle, a network failure
        // or a disabled account means stop.
        const code = (e && e.code) || '';
        if (code !== 'auth/invalid-credential' && code !== 'auth/wrong-password' && code !== 'auth/user-not-found') break;
      }
    }
    if (lastErr) throw lastErr;
    await handleMemberAuth(window.fbAuth && window.fbAuth.currentUser);
    if (!STATE.user || !STATE.account) { window._pendingLoginSuccess = false; return; }
    // "Remember me" (Main.dc.html) gates the saved-credential store that
    // drives tryAutoSignIn() on the next visit. Unchecked -> nothing is
    // saved, so the login screen asks again next time.
    const remember = $('rememberMe');
    if (!remember || remember.checked) { storeCredentialIfPossible(email, pass, phone); try { localStorage.setItem('snack_remembered', '1'); } catch (_) {} }
    else { try { localStorage.removeItem('snack_remembered'); } catch (_) {} }
  }
  catch (e) {
    window._pendingLoginSuccess = false;
    // Only a wrong phone number has a red line (the owner's screen); every other refusal is the centred notice.
    const code = (e && e.code) || '';
    notify(code === 'auth/invalid-credential' || code === 'auth/wrong-password' ? 'Incorrect phone number or password' : fbErrMsg(e));
    setBtnLoading('loginBtn', false, 'Login');
  }
  } finally {
    window._loginInProgress = false;
    if (!window._suppressAutofillLogin) window._autofillLoginTried = false;
    setBtnLoading('loginBtn', false, 'Login');
  }
};
// ── SIGN UP: phone -> OTP -> password -> confirm password ──
// Rebuilt to the owner's exact mockup: ONE screen -- phone, verification
// phone, password, confirmation, trade PIN and invitation code.
// Owner: "l nolonger need such notifies of in page... all notifies in
// middle not bottom" -- was an inline pink box written into #regError,
// sitting inside the form itself. Routed through the same app-wide
// notify() toast every other screen already uses, instead of a second,
// auth-screen-only error pattern. Kept as its own function (rather than
// replacing every call site with notify() directly) purely so nothing
// else about doRegSendOtp()/doRegister() has to change.
function regError(msg){ if (msg) notify(msg); }
// Android Chrome can hand the code straight to the page when the SMS ends
// with the "@host #code" line the server adds (see otpSmsText() in
// server.js): one tap on the system prompt fills the box. Anywhere else the
// feature test fails and nothing changes -- the member just types it.
var _webOtpAbort = null;
function stopSmsCodeListener(){
  if (_webOtpAbort) { try { _webOtpAbort.abort(); } catch (_) {} _webOtpAbort = null; }
}
window.doRegister = async function(){
  phoneError('reg', '');
  const phone = cleanPhone($('regPhone').value);
  const pass = $('regPassword').value;
  const pass2 = $('regPassword2').value;
  // Referral code box is prefilled from ?ref= (see captureReferralFromUrl)
  // but stays editable -- whatever's in the box at submit time wins,
  // whether that's the link's code, untouched, or something typed by hand.
  // The invitation code is optional.
  const referral = $('regReferral').value.trim();
  if (!phone) return phoneError('reg', phoneErrorText());
  if (!pass || !pass2) return regError('Missing required parameter');
  if (pass.length < 6) return regError('Password must be at least 6 characters');
  if (pass !== pass2) return regError('The two passwords do not match');
  // See firebaseReady(): without the sign-in service there is nothing to
  // create the account with, and the code below would only throw at the member.
  if (!(window.fbCreateUser && window.fbAuth)) {
    setBtnLoading('regBtn', true, 'Register', 'Signing up...');
    const ready = await firebaseReady(8000, 'fbCreateUser');
    setBtnLoading('regBtn', false, 'Register');
    if (!ready) return regError('Sign-up is not available right now. Check your connection and try again.');
  }
  setBtnLoading('regBtn', true, 'Register', 'Signing up...');
  STATE.refCode = referral; window._snRef = referral;
  window._pendingRegPin = '';
  window._pendingRegPhone = phone;
  try {
    const email = phoneToEmail(phone);
    await window.fbCreateUser(email, pass);
    // The browser is asked to save the password only once the sign-up has really finished (finishSignupToLogin), not at this half-way point.
  }
  catch (e) {
    // Owner-reported real bug: a Firebase Auth account can exist with no
    // matching Snack profile -- e.g. an earlier registration attempt whose
    // account-creation step succeeded but the network call to /register
    // never finished (closed tab, lost connection, a crash) -- the classic
    // "ghost account" this file already self-heals ON LOGIN
    // (bootFromNetwork()'s own NOT_FOUND branch). But hitting Register
    // again with that same number always failed at account-creation itself
    // (auth/email-already-in-use) and stopped right here, before that
    // self-heal ever got a chance to run -- a real dead end with no way
    // forward, exactly what was reported.
    //
    // Fixed: try signing in with exactly what was just typed. A wrong
    // password (a genuinely different person's number, or a mistyped one)
    // fails and falls through to the normal error below, unchanged. A
    // correct password succeeds -- which can only mean either a ghost
    // account of THIS same attempt (ordinary sign-in), or an account that
    // was actually already fully registered (registerCurrentUser() below
    // treats server status 'already_done' as success too, so re-registering
    // an already-complete account just lands them in the app instead of
    // erroring). window._pendingRegPin/_pendingRegPhone are already set
    // above with what was just typed, so the normal snow-auth event fires
    // straight into bootFromNetwork()'s existing "just registered in this
    // tab" branch and finishes the profile with the real PIN -- no separate
    // recovery UI needed.
    if (e && e.code === 'auth/email-already-in-use') {
      const retryEmail = phoneToEmail(phone);
      try {
        const sameUid = STATE.user && STATE.user.email === retryEmail ? STATE.user.uid : null;
        await window.fbSignIn(retryEmail, pass);
        storeCredentialIfPossible(retryEmail, pass, phone);
        if (sameUid && STATE.user && STATE.user.uid === sameUid)
          await bootFromNetwork(sameUid);
        return;
      } catch (_) { /* wrong password -- fall through to the real error */ }
    }
    // No Firebase account came out of this attempt, so what was staged for
    // finishing it means nothing. Left set, the next thing to sign in on this
    // tab -- possibly a different member logging in -- would be treated by
    // bootFromNetwork() as a registration that just happened: a needless
    // /register call, and a "Registration successful" toast on a plain login.
    window._pendingRegPin = ''; window._pendingRegPhone = '';
    regError(fbErrMsg(e));
    setBtnLoading('regBtn', false, 'Register');
  }
};
// ── FORGOT PASSWORD: phone -> OTP -> new password, one screen ──
window.doLogout = function(opts){
  try { annCancel(); } catch (_) {}
  if (window._logoutPromise) return window._logoutPromise;
  window._logoutPromise = performMemberLogout(opts).finally(() => { window._logoutPromise = null; });
  return window._logoutPromise;
};
async function performMemberLogout(opts){
  // {auto:true} marks an AUTOMATIC sign-out (the idle-session timeout
  // above) rather than the member tapping Log Out themselves. Owner: "auto
  // login when Google details are put, it fails to login automatically, so
  // l have to press button, why" -- traced to this function: every logout,
  // idle-triggered or not, was permanently setting the SAME
  // snack_relogin_required flag that blocks Chrome's autofill-then-submit
  // convenience (see the big comment lower down) for the rest of the tab's
  // life. That is exactly right for a DELIBERATE "log me out" ("l don't
  // want to use that very account" -- the original owner quote this was
  // built for), but an idle timeout is not the member choosing to leave;
  // it is a security measure they didn't ask for, and permanently adding
  // "now also retype your password every single time for the rest of this
  // tab" on top of it is friction nobody asked for. Only an explicit call
  // sets the persistent suppression now.
  const auto = !!(opts && opts.auto);
  // Clear before asynchronous sign-out, never after a new autofill selection.
  // Keep the phone on automatic expiry so the member can retry.
  const phoneInput = $('loginPhone'), passwordInput = $('loginPassword');
  if (!auto && phoneInput) phoneInput.value = '';
  if (passwordInput) passwordInput.value = '';
  // Revoke the captured session without delaying the UI sign-out. The normal
  // api() epoch guard would intentionally cancel this call during logout.
  const leavingUser = window.fbAuth && window.fbAuth.currentUser;
  if (leavingUser) leavingUser.getIdToken().then(token => {
    // AbortSignal.timeout() does not exist on older phones: a throw here would skip the server logout and leave the token valid for hours.
    const ac = new AbortController(); setTimeout(() => ac.abort(), 5000);
    return fetch(API_BASE + '/auth/session/logout', { method:'POST', headers:{Authorization:'Bearer ' + token}, signal: ac.signal });
  }).catch(() => {});
  _memberSession.clear();
  resetOverlayState();
  window._triedAutoSignIn = true;
  if (!auto) { try { sessionStorage.setItem('snack_relogin_required', '1'); } catch (_) {} }
  // Signing out always lands on Login, even when this visitor last used Sign Up.
  showAuthTab('login');
  stopLiveRefresh();
  // Defense in depth alongside the _openSheetTitle fix on the checkin
  // countdown's own tick: a sign-out that happens to land while Daily
  // Check-in is still open shouldn't leave this ticking into a signed-out
  // session either.
  if (_checkinCountdownTimer) { clearInterval(_checkinCountdownTimer); _checkinCountdownTimer = null; }
  STATE.authEpoch++;
  Object.assign(STATE, { account: null, investments: null, teamStats: null, teamMembers: {1:null,2:null,3:null}, bankAccounts: null, transactions: null, messages: null, salary: null, page: 'home' }); _teamMembersAt = {}; _teamMembersFailed = {};
  clearCachedState();
  // Without this, an explicit logout would immediately silently sign the
  // member right back in on the next boot via tryAutoSignIn() -- Chrome
  // still has the credential, it's just been told not to hand it back
  // without asking first.
  if (credManSupported() && navigator.credentials.preventSilentAccess) {
    try { await navigator.credentials.preventSilentAccess(); } catch (_) {}
  }
  // THE OTHER auto-login path, and the one that was actually biting. Owner:
  // "why is it that when l try to log out the app logs in automatically again
  // because the cached credentials autofills hence triggering auto login yet l
  // don't want to use that very account."
  //
  // preventSilentAccess() above only stops the Credential Management route.
  // The autofill auto-submit below is a SECOND route: landing back on the
  // login screen, Chrome refills the saved phone/password, that fires
  // onAutoFillStart, and maybeAutoSubmit() calls doLogin() -- straight back
  // into the account the member just left. `_autofillLoginTried = false` was
  // making it worse, not better: it RE-ARMED the submitter for exactly the
  // moment Chrome was about to refill.
  //
  // A deliberate sign-out disables auto-submit for the rest of the page
  // session. Nothing re-enables it, on purpose -- after saying "log me out",
  // no amount of refilling should sign anyone in without a tap. Logging back
  // into the same account still takes one tap on Login, with the fields
  // already filled.
  //
  // An AUTOMATIC (idle-timeout) sign-out skips both of these: the member
  // is still right there and did not choose to leave, so Chrome refilling
  // the fields and auto-submitting straight back in is a legitimate,
  // still-interactive re-authentication (the member still had to pick the
  // credential in Chrome's own picker), not the silent bypass this guard
  // exists to stop.
  if (!auto) {
    window._suppressAutofillLogin = true;
    window._autofillLoginTried = true;
  }
  await window.fbSignOut();
}

// ── AUTOFILL AUTO-SUBMIT (Login only) ──
// This is a SEPARATE case from tryAutoSignIn() above. That covers the one
// stored credential, zero-UI scenario; this covers what actually happens
// once Chrome has several saved logins for the site and falls back to its
// own native "Use saved password?" picker (its own bubble, not something
// this page can suppress or drive) -- picking one there fills the fields
// but fires NO input/change event at all, so there was nothing to react to
// and the member had to tap Login manually even though the values were
// already correct on screen. The :-webkit-autofill CSS trick (see the
// #loginPhone/#loginPassword rules in index.html) is the one reliable way
// to get a real DOM event out of that -- toggling a no-op animation on the
// pseudo-class fires 'animationstart', which normal typing never does.
(function(){
  let debounce = null;
  function maybeAutoSubmit(){
    // Set by doLogout(). A member who just signed out must never be signed
    // back in by Chrome refilling the fields it still has saved.
    if (window._suppressAutofillLogin) return;
    if (window._autofillLoginTried) return;
    const phone = $('loginPhone'), pass = $('loginPassword'), btn = $('loginBtn');
    if (!phone || !pass || !btn || btn.disabled) return;
    if (!cleanPhone(phone.value) || !pass.value || window._loginInProgress || window._logoutPromise) return;
    window._autofillLoginTried = true;
    window.doLogin();
  }
  ['input', 'change'].forEach(type => document.addEventListener(type, e => {
    if (e.target.id !== 'loginPhone' && e.target.id !== 'loginPassword') return;
    clearTimeout(debounce);
    // Only picker-filled fields auto-submit; ordinary typing still uses Login.
    if (!e.target.matches(':-webkit-autofill')) return;
    debounce = setTimeout(maybeAutoSubmit, 160);
  }));
  document.addEventListener('animationstart', (e) => {
    if (e.animationName !== 'onAutoFillStart') return;
    if (e.target.id !== 'loginPhone' && e.target.id !== 'loginPassword') return;
    // Chrome's picker fills both fields together but not always in the same
    // tick -- give the second field a moment to land before checking.
    clearTimeout(debounce);
    debounce = setTimeout(maybeAutoSubmit, 160);
  });
})();

// ── BOOT ──
// Owner: "it takes long to load up, l want everything to be loaded up and
// cached after spin loader, as well as the activity checker, should be
// loaded up too." Before this, boot() ran fire-and-forget from module load
// with nothing ever awaiting it -- both enterApp()'s cache-hit path and
// bootFromNetwork() dropped the loading screen with zero dependency on
// settings/products actually being ready, so the announcement dialog could
// silently no-op (STATE.settings still empty) and the activity ticker
// always did its own separate fetch-after-paint, showing a blank/loading
// strip on Home for a beat. Now the activity feed is prefetched here too,
// and every caller awaits this same promise (capped by withTimeout, see
// below) before the spinner ever comes down, so nothing pops in afterward.
// ── WHAT THE LOADING SCREEN IS ALLOWED TO WAIT FOR ──
// Owner: "l also need faster loading."
//
// MEASURED (test-boot-speed.py, against the real built app): the loader used
// to wait on about 1.3 MB of JSON, and 900 KB of it was /public/snack-images
// -- SEVEN admin-uploaded images, base64'd inside one reply. Of those seven,
// exactly two can appear on the first screen (Home's spin banner and the
// profile GIF); the rest belong to screens nobody has opened yet -- the
// Download backdrop, the manual-payment logos, the announcement picture, the
// Referral banner, the Account logo, the two sign-in backdrops.
//
// So the three heavy replies are fired at the same instant as everything
// else -- they are NOT delayed, and nothing is fetched lazily later -- but
// the app stops BLOCKING on them. They land underneath and repaint what is
// on screen.
//
// _artPromise is that work, exposed so the one thing that genuinely needs a
// picture before it appears (the announcement dialog) can wait for it
// instead of opening blank.
// The loading screen stays for at least LOADER_MIN_MS from the moment the page began (owner: "let it take
// about 3 seconds, then open the page"). Everything that used to hide it immediately goes through here; the
// app is built underneath while it waits, and the pictures start loading straight away.
var LOADER_MIN_MS = 2500, _ldTimer = null, _annAfterLoader = false, PT_LOADED_MS = 650, PT_READY_MS = 150;
function hideLoadingScreen(){
  const ls = $('loadingScreen'); if (!ls) return;
  try { startArtwork(); } catch (_) {}
  const began = Number(window._snackLoaderStart) || 0;
  const minMs = typeof window._snackLoaderMinMs === 'number' ? window._snackLoaderMinMs : LOADER_MIN_MS;
  const wait = began ? Math.max(0, minMs - (Date.now() - began)) : 0;
  if (_ldTimer) { clearTimeout(_ldTimer); _ldTimer = null; }
  const finish = () => {
    if (window._snackLoaderProgress) window._snackLoaderProgress(100);
    const go = () => {
      _ldTimer = null;
      // The OPENING cover goes up first, right under the start-up loader, then the start-up loader fades away over it: one white flows into the next.
      if (_annAfterLoader) { try { snCover(snKind(STATE.page), false); } catch (_) {} }
      ls.style.opacity = '0'; clearTimeout(window._ldHideT);
      window._ldHideT = setTimeout(() => { ls.style.display = 'none'; ls.style.opacity = ''; }, window._snackLoaderReadyMs === 0 ? 0 : 380);
      // Opening the app: Home was built underneath the loader, so its icons popped where nobody could see them. Now that the loader is gone the
      // icons pop in front of the member, and the welcome dialog follows right after them (maybeAnnounceOnEntry).
      if (_annAfterLoader) {
        _annAfterLoader = false;
        // Start-up loader first, then OUR normal loader (the skeleton and the Loading... box; already up under it), then the Home icons pop and the welcome dialog opens.
        setTimeout(() => { if (STATE.page === 'home') replayPageIn(); }, 640);
        maybeAnnounceOnEntry(true);   // the start-up loader is only FADING now (it keeps display:flex for 0.38 s): without `true` it still looked "up", re-armed the flag and the dialog never came
      }
    };
    // "Loading... 100%" shows for a moment, turns to "Ready" for a few hundred milliseconds, and then the page opens.
    if (!window._snackLoaderReady || window._snackLoaderReadyMs === 0) { go(); return; }   // (the tests set _snackLoaderReadyMs = 0, like _snackLoaderMinMs)
    _ldTimer = setTimeout(() => { window._snackLoaderReady(); _ldTimer = setTimeout(go, PT_READY_MS); }, PT_LOADED_MS);
  };
  if (!wait) { finish(); return; }
  _ldTimer = setTimeout(() => { _ldTimer = null; finish(); }, wait);
}
function showLoadingScreen(){
  _annAfterLoader = false;
  if (_ldTimer) { clearTimeout(_ldTimer); _ldTimer = null; }
  const ls = $('loadingScreen'), up = ls.style.display !== 'none';   // the page opens WITH the loader up: when the app's code arrives (late on a slow phone) it asks for the loader again
  clearTimeout(window._ldHideT); ls.style.opacity = ''; ls.style.display = 'flex';
  if (up) { if (window._snackLoaderResume) window._snackLoaderResume(); }   // already on screen: keep its progress, never start it over (that was the second run from 0%)
  else if (window._snackLoaderRestart) window._snackLoaderRestart();
}
var _artPromise = null, _artLanded = false, _annWaiting = false;
var _artTries = 0;
function startArtwork(){
  if (_artPromise) return _artPromise;
  _artPromise = Promise.all([ api('/public/announcement-image'), api('/public/snack-images') ])
    .then(([ai, ci]) => {
      applyBootArtwork(ai, ci);
      // A request that failed (a weak connection) would leave every icon and banner missing until the member reloaded: ask again, a few times.
      if ((ci.status !== 'success' || ai.status !== 'success') && _artTries++ < 4) setTimeout(() => { _artPromise = null; startArtwork(); }, 4000);
    })
    .catch(() => {})
    .then(() => { _artLanded = true; });
  return _artPromise;
}
// Start the pictures the moment the loading screen comes down, wherever that
// happens (a signed-in app, the login screen, an error), instead of at 14 call sites.
(function(){
  const ls = document.getElementById('loadingScreen');
  if (!ls || !window.MutationObserver) return;
  new MutationObserver(() => { if (ls.style.display === 'none') startArtwork(); }).observe(ls, { attributes: true, attributeFilter: ['style'] });
})();
async function boot(){
  // Fired together so Home receives its first activity rows before it paints.
  // The server caches completed activity; this is deliberately not generated
  // client-side so the ticker never invents financial events.
  const pSettings = api('/public/settings'), pProducts = api('/public/products');
  const pBanner = api('/public/banner');
  // The pictures (several megabytes of base64) are fetched only once the
  // loading screen has gone, so they never compete with the account request
  // for a slow mobile connection (see startArtwork()).
  setTimeout(startArtwork, 8000);
  // Only the settings are waited for. The asset list and the Home banner carry
  // pictures (megabytes of base64) and used to hold the loading screen until
  // they had fully downloaded; they now land underneath the app and repaint
  // the pages that show them.
  const s = await pSettings;
  pProducts.then(p => {
    if (p.status === 'success') { STATE.products = p.products; _productsLoadFailed = false; }
    else if (!STATE.products) _productsLoadFailed = true;   // Home then says it could not load, not "no products"
    repaintAfterBootData();
  }).catch(() => {});
  pBanner.then(b => {
    STATE.homeBanner = (b.status === 'success' && b.image) ? b.image : null;
    repaintAfterBootData();
  }).catch(() => {});
  STATE.settings = s.status === 'success' ? s.settings : {};
  // The region that owns this hostname, so the landing screen, Sign Up and
  // the product list already read in the right currency before anybody has
  // signed in. Replaced by the MEMBER's own region the moment /account
  // lands -- see enterApp().
  // regionCount lives on STATE itself, NOT inside STATE.settings: that
  // object is exactly what the server sent, and writing into it threw
  // outright on a reply whose `settings` key was missing (caught by
  // test-cache-quota.py's own fixture, which sends one) -- taking the whole
  // boot down over a number used only to word a login error.
  // regionCount BEFORE applyRegion: applyRegion repaints the sign-in
  // screen's country line, and that line only appears when more than one
  // country exists -- set the other way round it paints with the count still
  // undefined and the line stays hidden on the very load that needed it.
  if (s.status === 'success') { applyRegion(); }
  // The name has just arrived; paint it into the static markup and the tab
  // title. Three call sites in all -- here, the auth-screen prefetch, and the
  // cached instant-boot path -- because each is a way STATE.settings gets
  // filled, and whichever one wins the race has to be the one that applies it.
  applyBrandName();
}
// Home and Income show the asset list and the banner; repaint whichever is
// on screen when either lands after the app has opened.
function repaintAfterBootData(){
  try {
    if (!$('app') || $('app').style.display === 'none') return;
    if (STATE.page === 'home') paintHome();
    else if (STATE.page === 'assets') paintAssets();
  } catch (_) {}
}
// Everything the first screen does not need. Called when the three heavy
// replies land -- which may be before or after the app becomes visible, so
// it repaints whatever is currently on screen rather than assuming.
function applyBootArtwork(ai, ci){
  // `ai` = the announcement picture; `ci` = the other admin images.
  STATE.announcementImage = (ai && ai.status === 'success' && ai.image) ? ai.image : null;
  STATE.brandLogo = (ci.status === 'success' && ci.logo) ? ci.logo : null;
  STATE.profileLogo = (ci.status === 'success' && ci.profilelogo) ? ci.profilelogo : null;
  syncBrandLogoImages();
  // Home's banner carousel, slides 2 and 3 (slide 1 is STATE.homeBanner,
  // fetched separately above -- it predates the carousel). Filtered to
  // whichever are actually set, so 1 or 2 slides render fine too, not only 3.
  STATE.homeSlides2n3 = (ci.status === 'success' ? [ci.banner2, ci.banner3] : []).filter(Boolean);
  STATE.promoBanner = (ci.status === 'success' && ci.promobanner) ? ci.promobanner : null;
  STATE.logo = (ci.status === 'success' && ci.logo) ? ci.logo : null;
  STATE.teamBanner = (ci.status === 'success' && ci.teambanner) ? ci.teambanner : null;
  STATE.myBanner = (ci.status === 'success' && ci.mybanner) ? ci.mybanner : null;
  STATE.aboutBanner = (ci.status === 'success' && ci.aboutbanner) ? ci.aboutbanner : null;
  STATE.aboutLogo = (ci.status === 'success' && ci.aboutlogo) ? ci.aboutlogo : null;
  STATE.downloadBg = (ci.status === 'success' && ci.downloadbg) ? ci.downloadbg : null;
  // The Login / Sign Up backdrop (single full-bleed photo -- see
  // applyAuthBackgrounds()'s own comment on why there is only one now).
  STATE.authHeroImage = (ci.status === 'success' && ci.authhero) ? ci.authhero : null;
  STATE.authLogoImage = (ci.status === 'success' && ci.authlogo) ? ci.authlogo : null;
  // Transparent cut-out icons uploaded in the admin panel (Banners > Icons): { ordergift, downloadapp, ... }, each a PNG data URL or null.
  STATE.icons = (ci.status === 'success' && ci.icons && typeof ci.icons === 'object') ? ci.icons : {};
  applyAuthLogo();
  applyAuthTagline();
  applyAuthBackgrounds();
  // The tab pictures and the two floating pictures arrive here, usually after the app is already showing: paint them now, not on the next tab tap.
  try { updateNavIcons(); } catch (_) {}
  // Repaint Home for the banner and animated profile artwork. The brand-logo
  // nodes are patched in place above; other art consumers render on open.
  try { if (STATE.page === 'home' && $('app') && $('app').style.display !== 'none') paintHome(); } catch (_) {}
}
// The brand logo is fetched with the other large artwork in the background,
// so Auth, Home, or Account may already be visible when it arrives. Patch the
// image elements in place instead of rebuilding a page just for its logo.
function syncBrandLogoImages(){
  const logo = STATE.brandLogo || '';
  const home = document.getElementById('homeBrandLogo');
  if (home) {
    if (logo) {
      if (home.getAttribute('src') !== logo) home.src = logo;
      home.style.display = 'block';
    } else {
      home.removeAttribute('src');
      home.style.display = 'none';
    }
  }
  const account = document.getElementById('accountBrandLogo');
  const fallback = document.getElementById('accountBrandFallback');
  if (account) {
    if (logo) {
      if (account.getAttribute('src') !== logo) account.src = logo;
      account.style.display = 'block';
      if (fallback) fallback.style.display = 'none';
    } else {
      account.removeAttribute('src');
      account.style.display = 'none';
      if (fallback) fallback.style.display = 'flex';
    }
  }
  document.querySelectorAll('[data-auth-brand-logo]').forEach(img => {
    const fallback = document.getElementById(img.getAttribute('data-auth-fallback'));
    if (logo) {
      if (img.getAttribute('src') !== logo) img.src = logo;
      img.style.display = 'block';
      if (fallback) fallback.style.display = 'none';
    } else {
      img.removeAttribute('src');
      img.style.display = 'none';
      if (fallback) fallback.style.display = 'flex';
    }
  });
}
function applyAuthBackgrounds(){
  const root = document.documentElement;
  // An unset slot yields `none`, so the banner falls back to the brand gradient. The quotes matter for a data URL with odd characters.
  root.style.setProperty('--auth-hero-img', STATE.authHeroImage ? 'url("' + String(STATE.authHeroImage).replace(/"/g, '\\"') + '")' : 'none');
  // The banner is shown whole, in its own shape (nothing cropped): the box takes the picture's own proportions.
  if (STATE.authHeroImage) {
    const probe = new Image();
    probe.onload = () => { if (probe.naturalWidth && probe.naturalHeight) root.style.setProperty('--auth-hero-ar', probe.naturalWidth + ' / ' + probe.naturalHeight); };
    probe.src = STATE.authHeroImage;
  } else root.style.removeProperty('--auth-hero-ar');
  // The bottom-of-the-banner fade (.auth-hero::after) is switched on only
  // when there is a banner to fade. Owner: "there should be like whites or
  // color bleeding into the image of banner uploaded from admin panel." With
  // no upload the hero is the plain brand gradient, and fading that to white
  // would restyle a screen he has already signed off on, so the class -- not
  // the CSS -- is what decides.
  const hero = $('authHero');
  if (hero) hero.classList.toggle('has-bg', !!STATE.authHeroImage);
}
// The round picture above the Log In / Sign Up forms: the admin's circle logo, else the app logo, else an empty white circle.
function applyAuthLogo(){
  const el = $('authLogoImg'); if (!el) return;
  const img = STATE.authLogoImage || STATE.brandLogo || (typeof SN_LOGO !== 'undefined' ? SN_LOGO : '');
  el.style.backgroundImage = img ? 'url("' + String(img).replace(/"/g, '\\"') + '")' : 'none';
}
function applyAuthTagline(){
  const el = $('authTagline');
  if (!el) return;
  const tag = (STATE.settings && STATE.settings.brandTagline) || '';
  el.textContent = tag;
  el.style.display = tag ? '' : 'none';
}
// Bounds how long the loading screen will wait on boot() -- a slow/stuck
// settings call must never strand a member on the spinner
// forever; past this cap the app proceeds with whatever boot() has (or
// hasn't) filled in yet, same as before this change.
// The settings may be waited for at several points of a start-up (the opening gate, then entering the app). They share ONE budget measured
// from the moment the page began, so a slow connection waits for them once, not once per step.
function waitForBootSettings(ms){
  const began = Number(window._snackLoaderStart) || Date.now();
  return withTimeout(_bootPromise, Math.max(300, (ms || 6000) - (Date.now() - began)));
}
function withTimeout(promise, ms){
  return Promise.race([ promise, new Promise(resolve => setTimeout(resolve, ms)) ]);
}
function captureReferralFromUrl(){
  try {
    // Referral links are now shared as ".../#pages/register/?ref=CODE"
    // (Round 116) -- everything after "#" is the URL fragment, which
    // browsers never send to the server and never populate
    // location.search with, so that form's ref code has to be pulled out
    // of location.hash by hand. The original plain ".../?ref=CODE" query
    // string (checked first, since it's the cheaper/more common case) still
    // works too, so a link shared before this round keeps working exactly
    // as it always has.
    const search = new URLSearchParams(location.search);
    let ref = search.get('ref');
    if (!ref && location.hash) {
      const qIdx = location.hash.indexOf('?');
      if (qIdx !== -1) {
        const hp = new URLSearchParams(location.hash.slice(qIdx + 1));
        // The older shared form: <random address>/#/inviteRegister?invitecode=<code> (any capital letters in the name are accepted). The current form is the short path <random address>/invitecode=<code>, read further down.
        ref = hp.get('invitecode') || hp.get('inviteCode') || hp.get('ref');
      }
    }
    // <origin>/refCode=<code>, read straight off the path. Checked after the
    // two forms above only because they're cheaper to test, not because
    // either older form is the fallback -- every one of them is kept working
    // on purpose: links already sent to real people are out of our hands and
    // must not start failing.
    if (!ref) {
      const m = /\/(?:refCode|invitecode)=([^/?#]+)/i.exec(location.pathname);   // <origin>/refCode=<code> (old) and <origin>/invitecode=<code> (current, short)
      if (m) { try { ref = decodeURIComponent(m[1]); } catch (_) { ref = m[1]; } }
    }
    // The CURRENT shared form (owner: "l wanted my link to look like
    // .../share.html?v=<timestamp>&code=<code>") -- share.html is a literal
    // copy of this same file (see build-core.js), so it boots the exact same
    // app and reaches this same function; only the query param name differs
    // from the original ".../?ref=" form above. `v` is never read here --
    // it exists purely so every generated link is unique (see paintNetwork()'s
    // own comment on why).
    if (!ref) ref = search.get('code');
    if (!ref) ref = snTgStartParam();   // opened from a Telegram invitation link (t.me/<bot>?startapp=CODE)
    if (!ref) return;
    STATE.refCode = ref;
    // Referral codes are case-sensitive on the server (exact-match lookup,
    // e.g. "QcNBht") -- must NOT be uppercased/lowercased here or a real
    // code silently stops matching.
    $('regReferral').value = ref;
    showAuthTab('register');
  } catch (_) {}
}
// ---- Telegram only (the Uganda copy): outside Telegram the whole app is replaced by ONE screen that sends the person to the bot. (The server refuses sign-up and sign-in without
// Telegram's signed data anyway; this is what a visitor SEES.)
function snInTelegram(){ try { const W = window.Telegram && window.Telegram.WebApp; return !!(W && W.initData); } catch (_) { return false; } }
async function snTgOnlyGate(){
  try {
    if (!((STATE.settings || {}).telegramOnly)) return false;
    if (window.__tgLoad) { try { await window.__tgLoad; } catch (_) {} }
    if (snInTelegram()) return false;
    if (document.getElementById('snTgOnly')) return true;
    const bot = String((STATE.settings || {}).botUsername || '').replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
    const d = document.createElement('div'); d.id = 'snTgOnly';
    d.innerHTML = '<div class="sn-tgo"><span class="sn-tgo-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.4 3.6 2.9 10.8c-1.2.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.1.8.7.8.5 0 .7-.2 1-.5l2.2-2.1 4.6 3.4c.8.5 1.5.2 1.7-.8l3.1-14.6c.3-1.2-.5-1.8-1.1-1.5zM8.5 13.2l9.3-5.9c.4-.3.8-.1.5.2l-7.6 6.9-.3 3.1-1.9-4.3z"/></svg></span><h1 data-brandname></h1><p>Open this app in Telegram</p><small>This app works only inside Telegram. Open it from our Telegram bot.</small>' + (bot ? '<a href="https://t.me/' + bot + '" target="_blank" rel="noopener">Open in Telegram</a>' : '') + '</div>';
    document.body.appendChild(d); document.body.classList.add('sn-tg-only');
    try { applyBrandName(); } catch (_) {}
    return true;
  } catch (_) { return false; }
}
// Pulls the public settings while the member is still on the auth screen (brand name and region for the Sign Up form). Failure is silent.
async function loadAuthSettings(){
  try {
    const s = await api('/public/settings');
    if (s && s.status === 'success') { STATE.settings = s.settings || {}; applyRegion(); applyBrandName(); snTgOnlyGate(); }
  } catch (_) {}
  updateReferralFieldHint();
}
// Registration just drops its OTP step when the toggle is off (a brand-new
// account has no existing identity to protect) -- see doRegister()'s own
// branch. Saving a payout account is also unchanged apart from the code step
// disappearing -- see submitWallet(). Forgot Password is the exception: it
// hands an existing account to whoever asks, so it keeps requesting a code
// whatever the toggle says.
// Says out loud whether the box must be filled, instead of leaving members
// to discover it by being rejected. Runs whenever the auth screen paints.
function updateReferralFieldHint(){
  const input = $('regReferral');
  if (input) input.placeholder = 'Enter Invitation Code';
}



// ── AUTH STATE HANDLER ──
var _memberAuthTask = null, _memberAuthTaskUser = null;
function handleMemberAuth(user){
  if (_memberAuthTask && _memberAuthTaskUser === user) return _memberAuthTask;
  _memberAuthTaskUser = user;
  const task = processMemberAuth(user);
  _memberAuthTask = task;
  task.finally(() => { if (_memberAuthTask === task) _memberAuthTask = null; }).catch(() => {});
  return task;
}
function onMemberAuth(user){
  handleMemberAuth(user).catch(() => {
    notify('Could not open your account. Please try logging in again.');
    hideLoadingScreen();
    $('authScreen').style.display = '';
    setBtnLoading('loginBtn', false, 'Login');
  });
}
window.addEventListener('snow-auth', ev => onMemberAuth(ev.detail));
// The sign-in script announces who is signed in (or nobody) once, as soon as the page is parsed. This code is unpacked a little
// later, and on a slow or busy phone it can be MORE than a little later: then that announcement happened before anyone was listening
// and nothing ever took the loading screen down. If it already fired, take it from the sign-in script directly.
if (window._snackAuthFired && window.fbAuth) onMemberAuth(window.fbAuth.currentUser);
async function processMemberAuth(user){
  // Ignore repeated notifications only after the account is actually open.
  // Failed account setup must remain retryable for the same Firebase uid.
  if (user && STATE.user && user.uid === STATE.user.uid && STATE.account && $('app').style.display !== 'none') return;
  // Also bump here (not just doLogout()) -- this is what actually fires when
  // a DIFFERENT user logs in right after, and it's the guard that matters if
  // Firebase's own token expiry/refresh ever drops us out without doLogout()
  // having run first.
  STATE.authEpoch++;
  STATE.user = user;
  if (user) {
    try {
      const token = await user.getIdTokenResult();
      if (STATE.user !== user) return;
      const started = Number(token.claims.auth_time) * 1000;
      if (!_memberSession.begin(user.uid + ':' + started, started, false)) return;
      try { sessionStorage.removeItem('snack_relogin_required'); } catch (_) {}
    } catch (_) {
      notify('Could not verify your login session. Please try again.');
      await window.doLogout({ auto: true }); return;
    }
  } else { _memberSession.clear(); clearCachedState(); }
  if (STATE.user !== user) return;
  if (!user) {
    window._pendingLoginSuccess = false;
    // Only worth trying once, on the very first "nobody's signed in" we see
    // this page load (a real boot) -- not after an in-session doLogout(),
    // which already called preventSilentAccess() specifically so this
    // wouldn't immediately hand the same member right back in.
    // Returning to login never silently reuses a stored password.
    window._triedAutoSignIn = true;
    hideLoadingScreen();
    $('app').style.display = 'none';
    $('authScreen').style.display = '';
    setBtnLoading('loginBtn', false, 'Login');
    setBtnLoading('regBtn', false, 'Register');
    // Sign Up needs to know whether a referral code is required BEFORE
    // anyone submits, and boot() (which normally loads settings) only runs
    // after sign-in. Without this the screen would fall back to "required"
    // and the very first account could never be created.
    loadAuthSettings();
    return;
  }
  // A sign-up in progress stays on the Sign Up page (its button reads "Signing Up...") until the member lands on Login: the startup loader is
  // only for opening the app, never for registering.
  // A login the member just typed does not show it either: Login stays (button "Logging in...") until the app is ready, then Home opens.
  if (!window._pendingRegPhone && !window._pendingLoginSuccess) {
    $('authScreen').style.display = 'none';
    showLoadingScreen();
  }
  await enterApp();
}
// Real feature: a returning member used to sit through the loading screen
// on EVERY app open, even though nothing about their account usually
// changed since last time. Owner (relaying a friend's advice on instant-
// loading sites): "it loads basic ui features as backend loads user data
// through api... no delays." The app already does this cache-first pattern
// per-sheet (Withdraw, Records); this extends it to the
// boot sequence itself using a small persisted snapshot (localStorage
// survives a full page reload, unlike STATE, which doesn't) -- a RETURNING
// visit paints instantly from last-known data with zero network wait, then
// quietly refreshes in the background. A first-ever login on a device has
// nothing to paint from yet, so it still goes through the one real,
// unavoidable network round trip (bootFromNetwork, unchanged from before).
var CACHED_STATE_KEY = 'snow_state_cache';
try { localStorage.removeItem(CACHED_STATE_KEY); } catch (_) {}
function loadCachedState(uid){
  if (!uid) return null;
  try {
    const raw = sessionStorage.getItem(CACHED_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Never trust a snapshot saved for a DIFFERENT account -- a shared
    // device switching users must never paint one member's cached balance
    // into another's session, same reasoning as STATE.authEpoch's own
    // cross-session guard.
    if (!parsed || parsed.uid !== uid) return null;
    return parsed;
  } catch (_) { return null; }
}
// Product photos are stored as data: URLs inside STATE.products, and at the
// 1200x900 frame the admin now saves them at, twelve of them is a few
// megabytes on its own -- enough to blow localStorage's ~5 MB quota. The
// setItem below is in a try/catch, so that failure is SILENT: the snapshot
// simply stops being written and every boot goes back to a cold network
// wait, with nothing on screen to say why. So build the snapshot once, and
// if it will not fit, save it again with the image bytes stripped out --
// everything else here (balance, plans, team, transactions, minimums) is
// what the instant-boot path actually paints, and the photos refill from
// the live /products fetch a moment later behind the skeleton cards.
function _cachedStateBlob(uid, withImages){
  const products = withImages ? STATE.products
    : (STATE.products || []).map(p => Object.assign({}, p, { image: '' }));
  return JSON.stringify({
    uid, account: STATE.account, investments: STATE.investments, teamStats: STATE.teamStats,
    bankAccounts: STATE.bankAccounts, transactions: STATE.transactions, transactionsTruncated: STATE.transactionsTruncated,
    products, settings: STATE.settings,
  });
}
function saveCachedState(uid){
  try {
    sessionStorage.setItem(CACHED_STATE_KEY, _cachedStateBlob(uid, true));
    return;
  } catch (_) {
    try { sessionStorage.setItem(CACHED_STATE_KEY, _cachedStateBlob(uid, false)); } catch (_2) {}
    return;
  }
}
function clearCachedState(){
  try { sessionStorage.removeItem(CACHED_STATE_KEY); } catch (_) {}
}
async function enterApp(){
  // Belt-and-suspenders alongside the isScrollLockOverlayOpen() fix above:
  // a fresh app entry (a login, or a resumed session on page load) can
  // never legitimately have a real overlay open yet, so there is nothing
  // to lose by unconditionally clearing any scroll lock a PREVIOUS
  // session's SPA-level logout left stuck (the exact "freezes, no
  // scrolling" report this round root-caused).
  unlockBodyScroll();
  const uid = STATE.user && STATE.user.uid;
  const cached = loadCachedState(uid);
  if (!cached) return bootFromNetwork(uid);
  STATE.account = cached.account; STATE.investments = cached.investments;
  STATE.teamStats = cached.teamStats; STATE.bankAccounts = cached.bankAccounts;
  STATE.transactions = cached.transactions; STATE.transactionsTruncated = !!cached.transactionsTruncated;
  // subagent-audit-caught: products/settings used to never be part of this
  // cache-hit restore, so My Products showed "0 plans" and Deposit/
  // Withdraw's min-amount hints showed "UGX 0" until boot()'s own live
  // fetch happened to land. `||` prefers boot() if it already won the race
  // by this point (STATE.products/settings default to null until it
  // resolves) -- never overwrite genuinely fresh live data with the
  // possibly-stale cached copy, only fill the gap while waiting for it.
  STATE.products = STATE.products || cached.products;
  STATE.settings = STATE.settings || cached.settings;
  applyBrandName();
  // subagent-audit-caught real regression: Round 57 added a wait on
  // _bootPromise right here to stop the announcement dialog/activity
  // ticker popping in after the spinner -- but THIS is the cache-hit
  // "instant boot" path, which has no spinner to gate in the first place
  // (Round 46 built it specifically so a returning visit paints with zero
  // network wait). Making it block here reintroduced the exact "takes long
  // to load" complaint for the common case (a returning member) instead of
  // fixing it. The wait now happens narrowly in showPage()'s 'home' branch,
  // just before maybeShowAnnouncement() -- gates only the announcement's
  // own appearance, not this instant paint.
  hideLoadingScreen();
  $('authScreen').style.display = 'none';
  $('app').style.display = '';
  showPage(STATE.page || 'home');
  maybeAnnounceOnEntry();
  setTimeout(() => { try { window.resumeWavePay(); } catch (_) {} }, 1200);   // back on the payment pages where they left off
  if (window._pendingLoginSuccess) { window._pendingLoginSuccess = false; }   // a typed login opens Home with no "Login successful" notice (owner)
  refreshAppDataInBackground(uid);
}
// Shared by both bootFromNetwork() branches below -- retries /register,
// which self-heals a missing profile doc and is a safe no-op if already
// done. A typo'd referral code (now that it's a hand-editable box, not just
// a silent value from ?ref=) must NOT sign the member back out -- their
// Firebase auth account already exists at this point with no profile doc
// yet, so a sign-out here would strand them: retrying register later hits
// "email already in use" and they're locked out for good (the exact
// ghost-account trap Round-something-earlier already fixed once). Retry
// once with the referral dropped instead; everything else (PIN, welcome
// bonus) still goes through.
async function registerCurrentUser(pin, phone){
  let reg = await post('/register', { referralCode: STATE.refCode || '', pin: pin || '', phone: phone || '' });
  // The invitation code is optional: a wrong one is dropped and the registration carries on without an upline.
  if (reg.status === 'error' && reg.code === 'BAD_REFERRAL' && STATE.refCode) {
    notify(reg.message || 'That referral code is invalid. Continuing without it.');
    STATE.refCode = '';
    reg = await post('/register', { referralCode: '', pin: pin || '', phone: phone || '' });
  }
  return reg;
}
// A member signed in to an account whose sign-up never finished (the Firebase
// account exists but the profile was never completed -- classically a mistyped
// referral code, or the app closing mid-sign-up). Login cannot finish it: with
// OTP on it needs a fresh verified code, and the referral code has to be
// right. Before, they were left on the Log In screen with "Please verify your
// phone number first." and no way to tell what to do. Now: say what happened,
// sign them out cleanly, and open Sign Up with their number already filled in.
// Re-submitting it takes doRegister()'s existing "email already in use" path,
// which signs in and finishes this same registration.
var SIGNUP_UNFINISHED_CODES = ['BAD_REFERRAL', 'BAD_REFERRAL_REGION'];
async function abandonUnfinishedSignup(reg){
  hideLoadingScreen();
  if (SIGNUP_UNFINISHED_CODES.indexOf(reg.code) === -1) {
    notify(reg.message || 'Could not complete registration');
    $('authScreen').style.display = '';
    setBtnLoading('regBtn', false, 'Register');
    return;
  }
  const local = localDigits(String((STATE.user && STATE.user.email) || '').split('@')[0]);
  window._pendingLoginSuccess = false;
  await window.fbSignOut();
  $('authScreen').style.display = '';
  showAuthTab('register');
  if (local && $('regPhone')) $('regPhone').value = (keepsLeadZero() ? '' : '0') + local;
  if ($('regReferral') && STATE.refCode) { $('regReferral').value = STATE.refCode; paSyncInvite(); }
  setBtnLoading('regBtn', false, 'Register');
  notify((reg.message || 'Your sign-up was not finished.') + ' Complete your sign-up below.');
}
async function finishSignupToLogin(typedPhone){
  window._pendingLoginSuccess = false;
  window._pendingRegPin = ''; window._pendingRegPhone = '';
  // What was typed is taken BEFORE the boxes are emptied: the browser is offered the new number and password to save (Google Password Manager), so
  // the next Login is one tap on the saved entry.
  const savedPass = ($('regPassword') || {}).value || '';
  await window.doLogout();
  hideLoadingScreen();
  $('authScreen').style.display = '';
  setBtnLoading('regBtn', false, 'Register');
  showAuthTab('login');
  if (savedPass) storeCredentialIfPossible(null, savedPass, typedPhone);
  // The Sign Up boxes are emptied a moment AFTER that pane is hidden, so the browser sees the form leave with its values filled in.
  setTimeout(() => { ['regPhone', 'regPassword', 'regPassword2'].forEach(id => { const el = $(id); if (el) el.value = ''; }); }, 1500);
  const ph = $('loginPhone'), pw = $('loginPassword');
  if (ph) ph.value = typedPhone;
  if (pw) pw.value = '';
  notify('Registration successful!', () => { const el = $('loginPassword'); if (el) { try { el.focus(); } catch (_) {} } });
}
async function bootFromNetwork(uid){
  // _pendingRegPhone identifies a signup started in this tab; it works
  // without an OTP ticket.
  const signupFlow = !!window._pendingRegPhone;
  const regTypedPhone = signupFlow ? (($('regPhone') || {}).value || '') : '';
  let r, earlyInvestments = null;
  // subagent-audit-caught: a brand-new registration always paid for a
  // GUARANTEED-to-fail /account call first (the profile doc genuinely
  // doesn't exist yet the instant after Firebase account creation), THEN
  // /register, THEN a second /account -- three sequential network round
  // trips before the real prefetch even started, on every single signup --
  // owner: "the startup loader should load all data, and should be fast...
  // no taking long." doRegister() sets _pendingRegPin/_pendingRegPhone
  // right before creating the Firebase account, so their presence here
  // reliably means this boot is for a registration that JUST happened in
  // THIS tab -- skip straight to /register instead of wasting a call
  // already known to fail. Captured into locals and cleared immediately so
  // a later re-login in the same tab session (no page reload) never
  // wrongly takes this shortcut again.
  if (window._pendingRegPhone) {
    const pin = window._pendingRegPin, phone = window._pendingRegPhone;
    const reg = await registerCurrentUser(pin, phone);
    // The session changed while /register was in flight (a second sign-in
    // event for the same account, or a logout): whatever replaced it owns the
    // screen now. Treating this as a failure would sign the member out of the
    // very session that is opening.
    if (reg.stale || !STATE.user || STATE.user.uid !== uid) return;
    if (reg.status !== 'success' && reg.status !== 'already_done') {
      hideLoadingScreen();
      notify(reg.message || 'Could not complete registration');
      $('authScreen').style.display = '';
      setBtnLoading('regBtn', false, 'Register');
      return;
    }
    window._pendingRegPin = ''; window._pendingRegPhone = '';
    // A new account goes back to Login (below), so its account is not fetched: that was one more round trip for nothing.
    if (signupFlow) { await finishSignupToLogin(regTypedPhone); return; }
    r = await api('/account');
  } else {
    // The member's purchases are asked for TOGETHER with the account and awaited before Home comes up: Home's BUY buttons (purchase limit reached)
    // and the "owned/limit" bands depend on them, so painting Home first showed every BUY clickable and then turned some off a moment later.
    earlyInvestments = api('/investments', { timeoutMs: 10000 });
    r = await api('/account', { timeoutMs: 10000 });
    if (r.stale || !STATE.user || STATE.user.uid !== uid) return;
    if (r.status === 'error' && (r.code === 'NOT_FOUND' || r.code === 'REGISTRATION_REQUIRED' || r.message === 'User not found')) {
      // Ghost account (Firebase user exists, our profile never finished in
      // an earlier session -- e.g. a crash/reload between account creation
      // and /register finishing) -- self-heal the same way.
      const reg = await registerCurrentUser(window._pendingRegPin || '', window._pendingRegPhone || '');
      if (reg.stale || !STATE.user || STATE.user.uid !== uid) return;
      if (reg.status !== 'success' && reg.status !== 'already_done') {
        await abandonUnfinishedSignup(reg);
        return;
      }
      r = await api('/account');
    }
  }
  // Same reasoning as above for the account fetch itself.
  if (r.stale || !STATE.user || STATE.user.uid !== uid) return;
  if (r.status === 'error' && !window._pendingLoginSuccess && ((!r.code && /timed out|Could not reach|Too many requests/i.test(r.message || '')) || r.code === 'AUTH_UNAVAILABLE' || r.code === 'SERVER_ERROR')) {
    // Re-opening the app on a slow or dropped connection, a busy server (429) or a store outage (503) is not a reason to end
    // the login: show the login screen with the message and keep the session.
    // (A login the member just typed still signs out below, so a retry is clean.)
    hideLoadingScreen();
    $('authScreen').style.display = '';
    notify('Could not reach the server. Check your connection and try again.');
    return;
  }
  if (r.status === 'error') {
    hideLoadingScreen();
    if (r.code === 'BANNED') { notify(r.message); await window.fbSignOut(); return; }
    notify(r.message || 'Could not load your account');
    await window.fbSignOut();
    return;
  }
  // A brand-new account does not go straight into the app: the member lands on Login with the number
  // already filled in, so only the password has to be typed.
  if (signupFlow) { await finishSignupToLogin(regTypedPhone); return; }
  STATE.account = r.account;
  // The member's OWN region wins over the hostname's: somebody who signed
  // up on the Kenyan site and then opens the Ugandan one still sees Kenyan
  // shillings, Kenyan prices and their own number rules, because that is
  // what the server will charge and pay them in.
  applyRegion(r.region);
  // Prefetch everything every tab needs, all in parallel, before the loading
  // screen ever comes down -- so the very first tab switch (and opening
  // Withdraw/Withdrawal Accounts/Records) is already cache-first-instant
  // instead of only becoming fast after a first visit to each one. This adds
  // no real time over the account fetch alone since it's parallel, not
  // sequential -- one network round trip's worth of latency, not four.
  // Only what the shell itself needs is awaited: the account (fetched above)
  // and _bootPromise, which carries settings -- Home cannot paint its
  // announcement or tagline without them. The per-screen datasets are fired
  // here and allowed to land underneath.
  //
  // This is why the skeleton loaders were never seen. Awaiting them all meant
  // that by the time the app became visible, every dataset a skeleton covers
  // was already in memory, so the "nothing cached yet" branch could not fire
  // on any screen.
  await waitForBootSettings(6000);
  if (earlyInvestments) {
    const ir = await withTimeout(earlyInvestments, 4000);
    if (!STATE.user || STATE.user.uid !== uid) return;
    if (ir && ir.status === 'success' && Array.isArray(ir.investments)) STATE.investments = ir.investments;
  }
  hideLoadingScreen();
  $('authScreen').style.display = 'none';
  $('app').style.display = '';
  showPage(STATE.page || 'home');
  maybeAnnounceOnEntry();
  setTimeout(() => { try { window.resumeWavePay(); } catch (_) {} }, 1200);   // back on the payment pages where they left off
  if (signupFlow) { window._pendingLoginSuccess = false; notify('Registration successful ✓'); }
  else if (window._pendingLoginSuccess) { window._pendingLoginSuccess = false; }   // no "Login successful" notice (owner)
  // The invite-address pool, fetched behind the app rather than in front of
  // it, so even the FIRST open of the Referral screen has an address ready
  // and costs no round trip. Tiny (a few hostnames), un-awaited, and a
  // failure is silent -- shareOrigin() falls back to the current origin.
  refreshShareHost().catch(() => {});
  // Still prefetched, just not in front of the member. Each screen's own
  // render() re-fetches what it needs anyway, so whichever tab is open
  // repaints itself when its data arrives -- nothing here has to push to it.
  Promise.all([
    api('/investments'), api('/team/stats'), api('/bank/list'), api('/transactions')
  ]).then(([invR, teamR, bankR, txR]) => {
    // Signed out, or switched account, while these were in flight.
    if (!STATE.user || STATE.user.uid !== uid) return;
    if (invR.status === 'success') STATE.investments = invR.investments;
    if (teamR.status === 'success') STATE.teamStats = teamR;
    if (bankR.status === 'success') STATE.bankAccounts = bankR.accounts;
    if (txR.status === 'success') { STATE.transactions = txR.transactions; STATE.transactionsTruncated = !!txR.truncated; }
    saveCachedState(uid);
  }).catch(() => {});
}
// Runs right after painting instantly from cache -- reconciles with the
// real server state silently, no spinner, no repaint flicker (only patches
// the live numbers already on screen if Home happens to be open, matching
// renderHome()'s own patchHomeBalances() pattern rather than a full
// re-render). Errors here are non-fatal: the member is already looking at
// real (if slightly stale) data, so a failed background refresh just means
// try again on the next open, never a forced sign-out.
async function refreshAppDataInBackground(uid){
  try {
    const shownBefore = homeSignature();
    const [accR, invR, teamR, bankR, txR] = await Promise.all([
      api('/account'), api('/investments'), api('/team/stats'), api('/bank/list'), api('/transactions')
    ]);
    // Signed out, or switched to a different account, while this was in
    // flight -- api()'s own authEpoch guard already turns each response
    // into a discarded {stale:true} error in that case, but bail out
    // explicitly too so a stale snapshot never gets written back to disk.
    if (!STATE.user || STATE.user.uid !== uid) return;
    if (accR.status === 'error' && accR.code === 'BANNED') { notify(accR.message); await window.fbSignOut(); return; }
    if (accR.status === 'success') STATE.account = accR.account;
    if (invR.status === 'success') STATE.investments = invR.investments;
    if (teamR.status === 'success') STATE.teamStats = teamR;
    if (bankR.status === 'success') STATE.bankAccounts = bankR.accounts;
    if (txR.status === 'success') { STATE.transactions = txR.transactions; STATE.transactionsTruncated = !!txR.truncated; }
    saveCachedState(uid);
    if (STATE.page === 'home') {
      patchHomeBalances(); paintMyAssetsInner();
      if (homeSignature() !== shownBefore) paintHome();   // a purchase made elsewhere (limit reached) shows at once
    }
  } catch (_) {}
}

// ── NAV ──
// The six bottom-nav icons are the owner's own artwork (see CLAUDE.md's
// "Icon assets" note), shipped as PNGs in user/ rather than inline SVG --
// the inactive state is greyed with a CSS filter, exactly as the mockups do
// it, so one file covers both states.
// 4 tabs now (owner's mockups), inline SVG (ICONS.*) instead of the raster
// PNGs the other 5 sibling projects' fork all inherited -- 'assets'/
// 'network' are the two NEW consolidated tabs (see renderAssets()/
// renderNetwork()); 'catalog'/'products'/'referral'/'team' stay valid,
// still-dispatchable STATE.page values (Account's own rows still route to
// some of them as an interim measure) even though nothing on the bottom
// bar links to them directly any more.
var MGI = {
  telegram: '<svg viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>',
  plane: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 3 10.4l6.4 2.4L12 20l2.6-5.4L21 3z"/><path d="M9.4 12.8 21 3"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.4 20.6l1.3-4.4A8.6 8.6 0 1 1 8 19.5z"/><path d="M9 8.6c0 3.2 2.6 5.8 5.8 5.8l1-1.4-2-1-.8.8c-.8-.4-1.6-1.2-2-2l.8-.8-1-2z" fill="#fff" stroke="none"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
// The open treasure chest with gold coins (transparent background), used on Home and on the Treasure Chest page.
// Owner: "the icon fades in and out when tapped not static and selector
// doesn't disappear." The selector BOX is pure CSS off .navitem.active and
// needs no help here -- it stays put. This is only for the ICON's tap
// tap signal animation: put the class on when a thumb lands,
// take it off when the animation ends so it can replay.
//
// Bound on the BAR, not on each of the six items -- one listener instead of
// six, and it keeps working no matter how the items are re-rendered.
// pointerdown rather than click, so the box appears the instant a thumb
// lands rather than after the tap completes.
var _navTapHooked = false;
// Owner: "l also want when l tap on the product card it fades in then out,
// but no action just it is animation but no action should be there on
// triggering buy."
//
// One delegated listener on #pageHost rather than a handler per card: the
// catalog re-renders whenever products load or refresh, and per-card
// handlers would have to be re-attached every time.
//
// The card deliberately has NO onclick. Buying stays behind the Buy Now
// button alone, and this listener bails out the moment the tap came from
// that button (or any other control), so the acknowledgement and the
// purchase can never be confused for one another.
function hookNavTapBox(){
  if (_navTapHooked) return;
  const nav = document.querySelector('.bottom-nav');
  if (!nav) return;
  _navTapHooked = true;
  // No tap pulse or ripple on the tab icons (owner's request): they just switch to the active look.
}

// The five tab pictures are the admin's cut-out icons (Banners > Icons); a tab whose picture is not uploaded yet shows just its label.
var NAV_ICON_SLOT = { home: 'navhome', assets: 'navincome', network: 'navteam', promo: 'navshare', account: 'navmy' };
// Built-in thin-line icons (the owner's screenshots); an icon uploaded in the admin panel replaces the one here.
var NAV_SVG = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 11.4 12 3.6l9 7.8V21h-6.1v-6.2H9.1V21H3z" fill="currentColor"/></svg>',
  assets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20.5V14M9 20.5V10.5M14 20.5V13M19 20.5V8"/><path d="M3.5 9.5 9 5.5l4 2.8 6.3-4.6M15.8 3.6h3.5v3.4"/></svg>',
  promo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5.5" r="2.7"/><circle cx="6" cy="12" r="2.7"/><circle cx="18" cy="18.5" r="2.7"/><path d="m8.4 10.6 7.2-3.8M8.4 13.4l7.2 3.8"/></svg>',
  network: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.5" cy="8" r="3.4"/><path d="M3 20.2c0-3.7 2.9-6.2 6.5-6.2s6.5 2.5 6.5 6.2"/><path d="M15.6 4.9a3.3 3.3 0 0 1 0 6.2M18 14.4c2 .8 3.3 2.7 3.3 5.4"/></svg>',
  account: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.5" cy="8" r="3.6"/><path d="M3 20.5c0-3.8 2.9-6.4 6.5-6.4s6.5 2.6 6.5 6.4"/><path d="M17.5 8.5h3.5M17.5 12h3.5M18.5 15.5h2.5"/></svg>'
};
function updateNavIcons(){
  hookNavTapBox();
  document.querySelectorAll('.navitem').forEach(btn => {
    const key = btn.dataset.nav;
    btn.classList.toggle('active', key === STATE.page);
    const slot = btn.querySelector('.nav-ic');
    const src = (STATE.icons && STATE.icons[NAV_ICON_SLOT[key]]) || '';
    if (slot && slot.dataset.src !== src) { slot.innerHTML = src ? '<img src="' + esc(src) + '" alt="" draggable="false">' : (NAV_SVG[key] || ''); slot.dataset.src = src; }
  });
  paintFloats();
}
// The two pictures that float at the right of every signed-in page: Order gifts (chest) over Download app. Each is hidden on its own page.
function paintFloats(){
  const box = $('ptFloats'); if (!box) return;
  const ic = STATE.icons || {};
  const html = (ic.ordergift ? '<button class="pt-fl pt-fl-chest" type="button" onclick="openOrderGiftsPage()" aria-label="Cadeaux de commande">' + ptIconHtml('ordergift', 'gift') + '</button>' : '')
    + (ic.downloadapp ? '<button class="pt-fl pt-fl-app" type="button" onclick="openDownloadPage()" aria-label="Télécharger l\'application">' + ptIconHtml('downloadapp', 'appfloat') + '</button>' : '');
  if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
}
// Keeps balances/team stats quietly current while the app just sits open --
// no navigation needed to see fresh numbers. Started once per page-enter
// (idempotent -- always clears any prior timer first) and checks
// STATE.page on every tick rather than tracking which page started it, so
// it naturally follows the user across tabs without needing to be
// restarted per-page. Only ever patches specific numeric fields in place
// (never a full page rebuild) so it can't disturb the activity ticker, the
// chest-swing animation, plan countdowns, or whichever team level/tab the
// member currently has open.
// ── THE LIVE LOOP ──
//
// Owner: "make sure that the app always listens to every content and updates
// quickly without reloads ... l want every data to be loaded up quickly every
// seconds, no reloads."
//
// A NOTE ON FIREBASE LISTENERS, because he asked for those by name: they are
// not available to this data. Firebase here is Auth only -- who you are. Every
// figure in the app (balances, plans, records, team, messages, settings) lives
// in MongoDB behind snack-server, so there is no Firestore document to attach onSnapshot
// to. The equivalent behaviour without rebuilding the backend is this: a short
// poll that repaints IN PLACE. Nothing reloads, nothing navigates, and the
// member cannot tell the difference. (A genuine server push would be SSE from
// snack-server off a Mongo change stream -- a real option, and a much bigger
// change than this.)
//
// What it does, and the reasons each part is not optional:
//  * ONE timer for the whole app, following STATE.page and the open sheet on
//    every tick rather than being restarted per screen.
//  * setTimeout chained, not setInterval: a fixed interval cannot back off, and
//    a stalled request under setInterval stacks up more of the same request.
//  * PAUSED while the app is hidden. This was the old loop's real fault -- it
//    kept hitting the backend from a phone in a pocket, all night. It kicks
//    immediately on return, so coming back to the app shows fresh figures at
//    once rather than after a wait.
//  * Repaints only when the data ACTUALLY CHANGED (liveChanged below). A list
//    rebuilt on every tick would reset scroll position and restart the reveal
//    animation -- which is precisely the "reload" feeling he does not want.
//  * Reads only. No money endpoint is ever called from here.
// _liveGen invalidates work already in flight. A tick that is sitting on an
// await when the member signs out would otherwise come back, reschedule itself
// and keep polling a session that no longer exists.
var _liveTimer = null, _liveBusy = false, _liveDelay = 0, _liveSigs = {}, _liveGen = 0;
// Database reads are the scarce thing on the hosted database (500 operations a second in all), and a Home tick used to cost
// three reads (balance, then the list of products owned, which is two). The balance still follows the member every second,
// but the heavier lists are re-read only when something that can change them has happened: the balance moved (a payout, a
// deposit, a purchase all move it) or their own short beat has elapsed (an admin giving a product or sending a message does
// not move the balance). Nothing else about what is shown changes.
var LIVE_LIST_MS = 8000, LIVE_FEED_MS = 4000, _liveSeenAt = {}, _liveAccountMoved = false;
function liveDue(key, ms, force){
  const now = Date.now();
  if (force || !_liveSeenAt[key] || now - _liveSeenAt[key] >= ms) { _liveSeenAt[key] = now; return true; }
  return false;
}
// Owner: "let it poll every 1 second, we have a VPS KVM1 and MongoDB flex" --
// was 5000/floored-at-2000. The 2s floor's own reasoning (phone battery/radio
// wake-ups, not server cost) still genuinely applies at 1s -- it is simply a
// tradeoff the owner chose to accept now that the infra behind it is real.
// Team/settings deliberately were NOT sped up to match -- see their own
// comments below; neither needs per-second freshness, and hammering them at
// 1Hz would burn battery for zero perceptible benefit.
var LIVE_MS = 1000, LIVE_MAX_MS = 60000;
// Team stats get their own, slower beat -- see the note at their fetch.
var LIVE_TEAM_MS = 30000, _liveTeamAt = 0;
// Settings get their own slower beat too -- see the note at their fetch.
var LIVE_SETTINGS_MS = 30000, _liveSettingsAt = 0;
// Tunable from the backend without shipping an app build. Floored at 1s:
// below that the phone spends more time on radio wake-ups than on anything a
// member would notice, and server.js's own livePollLimiter/livePollIpLimiter
// (see their comment there) are sized for exactly this floor, not faster.
function livePollMs(){
  const s = Number((STATE.settings || {}).livePollMs);
  const base = Math.max(1000, Number.isFinite(s) && s > 0 ? s : LIVE_MS);
  // While the push stream is alive the server tells the app the instant something changes, so the timer is only a safety net.
  return rtAlive() ? Math.max(base, RT_SAFETY_MS) : base;
}
// ── LIVE PUSH ──
// The server holds a stream open (GET /events) and sends a tiny "something changed" note the moment the database changes: u = this member's own data (balance,
// records, withdrawals, team), g = something everybody sees (texts, pictures, products). A note carries no data: the app fetches fresh data the normal, authenticated way.
var RT_SAFETY_MS = 8000, _rt = { ctl: null, timer: null, retry: 1000, seen: 0 }, _liveAgain = false;
function rtAlive(){ return !!_rt.ctl && Date.now() - _rt.seen < 40000; }
function rtMsg(blk){
  _rt.seen = Date.now();
  var m = /^data: ?(.*)$/m.exec(blk); if (!m) return;
  var j = null; try { j = JSON.parse(m[1]); } catch (_) { return; }
  if (!j || j.hello) { if (j && j.hello) rtKick(true, true); return; }
  if (j.g) _liveSettingsAt = 0;
  if (j.u) { _liveSeenAt = {}; _liveTeamAt = 0; _liveAccountMoved = true; }
  rtKick(false, false);
}
function rtKick(){
  if (!_liveTimer && !_liveBusy) return;     // the live loop is not running (signed out)
  if (_liveBusy) { _liveAgain = true; return; }
  _liveDelay = 0; scheduleLive(_liveGen, 0);
}
function rtOpen(){
  if (_rt.ctl || document.hidden || !(window.fbAuth && window.fbAuth.currentUser)) return;
  var ctl = new AbortController(); _rt.ctl = ctl;
  (async function(){
    var wait = false;
    try {
      var tok = null; try { tok = await window.fbAuth.currentUser.getIdToken(); } catch (_) {}
      if (!tok) throw new Error('no token');
      var r = await fetch(API_BASE + '/events', { headers: { Authorization: 'Bearer ' + tok }, cache: 'no-store', signal: ctl.signal });
      if (!r.ok || !r.body) throw new Error('no stream');
      _rt.retry = 1000; _rt.seen = Date.now();
      var rd = r.body.getReader(), dec = new TextDecoder(), buf = '';
      for (;;) { var x = await rd.read(); if (x.done) break; buf += dec.decode(x.value, { stream: true }); var i; while ((i = buf.indexOf('\n\n')) >= 0) { var blk = buf.slice(0, i); buf = buf.slice(i + 2); rtMsg(blk); } }
    } catch (_) { wait = true; }
    if (_rt.ctl === ctl) { _rt.ctl = null; _rt.seen = 0; clearTimeout(_rt.timer); if (_liveTimer || _liveBusy) { _rt.timer = setTimeout(rtOpen, wait ? _rt.retry : 300); _rt.retry = Math.min(15000, _rt.retry * 2); } }
  })();
}
function rtClose(){ try { if (_rt.ctl) { var c = _rt.ctl; _rt.ctl = null; c.abort(); } } catch (_) {} clearTimeout(_rt.timer); _rt.seen = 0; _rt.retry = 1000; }
window.addEventListener('online', function(){ rtClose(); rtOpen(); });
// True the first time it sees a given payload, and whenever it changes after
// that. Keyed per feed, so one busy feed cannot suppress another.
function liveChanged(key, value){
  const s = JSON.stringify(value);
  if (_liveSigs[key] === s) return false;
  _liveSigs[key] = s;
  return true;
}
function stopLiveRefresh(){
  _liveGen++;
  clearTimeout(_liveTimer); _liveTimer = null; _liveBusy = false;
  _liveDelay = 0; _liveSigs = {}; _liveTeamAt = 0; _liveSettingsAt = 0; _liveSeenAt = {}; _liveAccountMoved = false; _liveAgain = false;
  rtClose();
}
function scheduleLive(gen, ms){
  clearTimeout(_liveTimer);
  _liveTimer = setTimeout(() => liveTick(gen), ms);
}
async function liveTick(gen){
  if (gen !== _liveGen) return;              // stopped, or restarted under us
  if (document.hidden || _liveBusy) { scheduleLive(gen, livePollMs()); return; }
  _liveBusy = true;
  let ok = true;
  try {
    ok = await liveRefreshVisible();
  } catch (_) {
    ok = false;
  }
  _liveBusy = false;
  if (gen !== _liveGen) return;              // signed out while that was in flight
  // Steady cadence while the backend is answering; exponential backoff while it
  // is not, so a sleeping Render instance is not hammered awake by a phone that
  // has been left open on one screen.
  _liveDelay = ok ? livePollMs() : Math.min(LIVE_MAX_MS, Math.max(livePollMs(), _liveDelay || 0) * 2);
  if (_liveAgain) { _liveAgain = false; _liveDelay = 0; }   // the server said something changed while this refresh was running
  scheduleLive(gen, _liveDelay);
}
// Everything the member can currently see, and nothing else. Each branch
// re-checks what is on screen AFTER its await -- a tick that started on Home
// must not paint into Team because the member moved while it was in flight.
async function liveRefreshVisible(){
  const sheet = _openSheetTitle;
  let ok = true;
  // The wallet figure follows the member everywhere, so it is refreshed on
  // every tick regardless of screen -- it is the number they care about most,
  // and it is one small read.
  const acc = await api('/account');
  if (acc.status === 'success') {
    STATE.account = acc.account;
    _liveAccountMoved = false;
    if (liveChanged('account', acc.account)) {
      _liveAccountMoved = true;
      // patchHomeBalances() writes only the specific figures and no-ops on a
      // page that has none, so it is safe on every screen -- and unlike
      // renderAccount() it cannot reset the member's scroll position, which
      // would read as the reload he does not want.
      patchHomeBalances();
    }
  } else ok = false;

  // Owner: "the app still serves the old data, so can't you make when it
  // loads up without even reloading or restarting app." Settings (fees,
  // minimums, brand name, the announcement, support contacts, the OTP
  // toggle, product availability flags, and everything else an admin can
  // change) were never part of this loop at all -- STATE.settings was
  // fetched once at boot and held forever, so an admin change only ever
  // reached an already-open session after a manual reload. Its own slower
  // beat, like team stats right below: these change rarely (an admin
  // action), not every few seconds, and every sheet that actually reads a
  // setting (Deposit, Withdraw, Wallet, ...) already re-reads
  // STATE.settings fresh at the moment it opens -- so simply keeping this
  // object current is enough to fix them, no repaint needed there. Brand
  // name is the one thing shown continuously on screen, so that alone gets
  // a targeted patch, same non-disruptive pattern as patchHomeBalances()
  // above -- never a full re-render, which would reset scroll position and
  // read as the reload he does not want.
  if (Date.now() - _liveSettingsAt >= LIVE_SETTINGS_MS) {
    _liveSettingsAt = Date.now();
    const sr = await api('/public/settings');
    if (sr.status === 'success') {
      const changed = liveChanged('settings', sr.settings);
      STATE.settings = sr.settings || {};
      if (changed) { applyBrandName(); patchAuthRow(); }
    } else { _liveSettingsAt = 0; ok = false; }
  }

  // An open sheet is what the member is actually looking at, so it wins over
  // the page behind it.
  if (sheet === 'Balance Detail') {
    if (!liveDue('tx', LIVE_LIST_MS, _liveAccountMoved)) return ok;
    const r = await api('/transactions');
    if (r.status === 'success' && _openSheetTitle === 'Balance Detail') {
      STATE.transactions = r.transactions;
      STATE.transactionsTruncated = !!r.truncated;
      if (liveChanged('tx', r.transactions)) renderStatement();
    } else if (r.status !== 'success') ok = false;
    return ok;
  }
  if (sheet === 'Messages') {
    if (!liveDue('messages', LIVE_FEED_MS, _liveAccountMoved)) return ok;
    const r = await api('/messages');
    if (r.status === 'success' && _openSheetTitle === 'Messages') {
      STATE.messages = r.messages;
      if (liveChanged('messages', r.messages)) { renderMessagesList(); updateMessageBadge(); }
    } else if (r.status !== 'success') ok = false;
    return ok;
  }

  if (STATE.page === 'home' && !sheet) {
    if (!liveDue('inv', LIVE_LIST_MS, _liveAccountMoved)) return ok;
    const [pr, r] = await Promise.all([api('/public/products'), api('/investments')]);
    if (r.status === 'success' && Array.isArray(r.investments)) {
      STATE.investments = r.investments;
      _investmentsLoadFailed = false;
    } else ok = false;
    // The product list on Home follows the admin's changes (price, order, switched off) without the member reloading.
    if (pr.status === 'success') {
      STATE.products = pr.products;
      const ownedChanged = r.status === 'success' && liveChanged('investments', r.investments);   // bought / given / removed elsewhere: the 0/limit tags and BUY follow
      const productsChanged = liveChanged('products', pr.products);
      if (!_openSheetTitle && STATE.page === 'home' && (productsChanged || ownedChanged) && $('homeProducts')) {
        const list = homeTabProducts();
        $('homeProducts').innerHTML = list.length ? list.map(vProductCardHtml).join('') : homeEmptyHtml();
        startProductCountdowns();
      }
    } else ok = false;
  } else if (STATE.page === 'assets') {
    if (!liveDue('inv', LIVE_LIST_MS, _liveAccountMoved)) return ok;
    const [pr, ir, tr] = await Promise.all([api('/public/products'), api('/investments'), api('/transactions')]);
    if (pr.status === 'success') STATE.products = pr.products; else ok = false;
    if (ir.status === 'success') {
      STATE.investments = ir.investments;
      _investmentsLoadFailed = false;
      const it = $('incomeTotal'); if (it && !it.dataset.counting) it.textContent = ptMoneyPlain(ptProductIncome());   // Total Income = what the products have paid
    } else ok = false;
    // Today's Income is made of the transactions: a payment that lands while the member sits on Orders shows at once.
    if (tr.status === 'success' && Array.isArray(tr.transactions)) {
      STATE.transactions = tr.transactions;
      if (STATE.page === 'assets' && liveChanged('txToday', tr.transactions)) { const td = $('ptToday'); if (td) td.textContent = ptMoneyPlain(ptTodayIncome()); }
    }
    if (!_openSheetTitle && STATE.page === 'assets') {
      const changedProducts = pr.status === 'success' && liveChanged('products', pr.products);
      const changedInvestments = ir.status === 'success' && liveChanged('investments', ir.investments);
      if (changedProducts || changedInvestments) paintAssets();
    }
  } else if (STATE.page === 'promo') {
    if (Date.now() - _liveTeamAt >= LIVE_TEAM_MS) {
      _liveTeamAt = Date.now();
      const r = await api('/team/stats');
      if (r.status === 'success') { STATE.teamStats = r; if (STATE.page === 'promo' && !_openSheetTitle && liveChanged('team', r)) paintPromo(); }
      else { _liveTeamAt = 0; ok = false; }
    }
  } else if (STATE.page === 'network') {
    if (Date.now() - _liveTeamAt >= LIVE_TEAM_MS) {
      _liveTeamAt = Date.now();
      const r = await api('/team/stats');
      if (r.status === 'success' && STATE.page === 'network' && !_openSheetTitle) {
        STATE.teamStats = r;
        if (liveChanged('team', r)) { _teamMembersAt = {}; paintNetwork(); } // someone joined or changed: refetch the lists too
      } else if (r.status !== 'success') { _liveTeamAt = 0; ok = false; }
    }
  }
  return ok;
}
function startLiveRefresh(){
  _liveGen++;
  _liveDelay = livePollMs();
  scheduleLive(_liveGen, _liveDelay);
  rtOpen();
}
// Coming back to the app refreshes it at once. Without this the member stares
// at whatever was on screen when they left until the next tick, which is the
// single most visible way a polled app feels stale.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { rtClose(); return; }
  if (_liveTimer) { rtOpen(); _liveDelay = livePollMs(); scheduleLive(_liveGen, 0); }
});
// The page's appearing animation (see .mg-enter in the MG styles): on every tab change, and again when a sheet is closed (the back arrow, the phone's
// Back button) so the page underneath comes back the same way.
var _popInTimer = null;
var _popStart = 0, _lastHomeHtml = '';
function replayPageIn(){
  const ph = $('pageHost');
  if (ph) { ph.classList.remove('mg-enter'); void ph.offsetWidth; ph.classList.add('mg-enter'); }
  // Home: its four buttons pop in again, for a moment only (a repaint of Home a little later must not pop them again: paintHome() hands the new
  // buttons the time already spent, --pop-skip, so the pop CONTINUES where it was instead of starting over).
  if (ph) {
    ph.classList.remove('pt-popin'); ph.style.removeProperty('--pop-skip');
    if (STATE.page === 'home') {
      void ph.offsetWidth; ph.classList.add('pt-popin'); _popStart = performance.now();
      if (_popInTimer) clearTimeout(_popInTimer);
      _popInTimer = setTimeout(() => { _popInTimer = null; ph.classList.remove('pt-popin'); ph.style.removeProperty('--pop-skip'); }, 900);
    }
  }
}
window.navigatePage = function(name){
  dismissNotify();
  if (STATE.page === name && !document.querySelector('.sheet-bg.show,#msgDetailBg.show')) return;
  return showPage(name);
};
window.showPage = async function(name){
  // The page being left, captured before STATE.page is overwritten below --
  // maybeAnnounceAfterHomeNav() needs to know what tab a member is arriving
  // at Home FROM (Assets/Network/Account), not just that they landed on it.
  const prevPage = STATE.page;
  const prevSheet = _openSheetTitle;   // Deposit / Withdraw open when a tab is tapped: Home then shows its dialog like a Back does
  // The bottom bar now stays visible over sheets (Deposit, Withdraw, Wallet
  // and the rest), so a tab can be tapped while one is open. Close it first,
  // otherwise the new tab paints underneath a sheet that is still covering
  // it and the app looks frozen.
  //
  // The message detail is its OWN overlay, not a sheet, and it is the only
  // other one that stops above the bottom bar (`bottom:var(--nav-h)`, same as
  // .sheet-bg) -- so the nav is tappable through it and the tap did nothing.
  // Owner: "when in this message and you tap nav icons, the message screen
  // still persists to go away unless you click on X mark."
  //
  // Other overlays cover the full viewport too, so a tab change cannot be
  // triggered from underneath them.
  //
  // Both overlays own a history entry, and they must be unwound with ONE
  // history call: two history.back()s in a single tick is the exact race this
  // file has already been bitten by (see openManualPayOverlay's note on a
  // pushState racing a still-pending back). So closeSheet is told to leave
  // history alone and a single go(-n) retires both entries, firing one
  // popstate that finds everything already closed and does nothing.
  const detailOpen = !!($('msgDetailBg') && $('msgDetailBg').classList.contains('show'));
  const sheetOpen = !!document.querySelector('.sheet-bg.show');
  if (detailOpen) $('msgDetailBg').classList.remove('show');
  // Owner: "some notifies take long to go away even when you've clicked in
  // another category, it still keep showing." notify()'s own 3.6s timer only
  // ever gets reset by ANOTHER notify() call -- switching tabs never touched
  // it, so a toast that fired moments before a tab tap rode out its full
  // remaining time floating over whatever screen the member had already
  // moved on to. Torn down here alongside the other overlays this same
  // function already tears down on a tab change. Deliberately NOT routed
  // through closeNotify(): that fires the pending onClose callback (e.g. the
  // insufficient-balance toast's "send them to Deposit"), and a member
  // tapping a different tab is not acknowledging the toast -- it must not
  // ALSO force a navigation neither the toast nor the tap asked for.
  dismissNotify();
  if (sheetOpen && typeof closeSheet === 'function') closeSheet({ navigating: true, keepHistory: true });
  // payOpen is deliberately absent from this count -- it pushes no history
  // entry, so including it would retire someone else's.
  const spent = (detailOpen ? 1 : 0) + (sheetOpen ? 1 : 0);
  if (spent) history.go(-spent);
  if (name === 'products') name = 'home';
  else if (name === 'catalog') name = 'assets';
  else if (name === 'team') name = 'network';
  else if (name === 'referral') name = 'promo';
  STATE.page = name;
  _ptCountOnPaint = (name === 'account' || name === 'assets') ? name : '';
  replayPageIn();
  window.scrollTo(0, 0);   // every tab opens at its top, not wherever the previous one was scrolled
  updateNavIcons();
  if (name === 'home') {
    // Deliberately NOT awaited: renderHome() does its own account/investments
    // refresh (a real network round trip even on a cache-hit repaint), and
    // the announcement decision below depends only on STATE.settings, not on
    // that data at all -- awaiting it first would add a real, needless delay
    // before the dialog could ever show. paintHome()'s synchronous portion
    // still runs in this same tick either way (everything in renderHome()
    // before its own first `await` executes before control returns here), so
    // Home's paint ordering is unaffected -- only the announcement's own
    // timing depends on this not being awaited.
    renderHome();
    maybeAnnounceAfterHomeNav(prevPage, prevSheet);
  }
  else if (name === 'assets') await renderAssets();
  else if (name === 'network') await renderNetwork();
  else if (name === 'promo') await renderPromo();
  else if (name === 'account') await renderAccount();
  startLiveRefresh();
};
// The announcement dialog: one picture (admin) with Join Channel under it and a round X.
window.closeAnnouncement = function(){
  const bg = $('annBg');
  if (bg) { if (bg.classList.contains('show')) dlgClosed(); bg.classList.remove('show'); }
  if (!isScrollLockOverlayOpen()) unlockBodyScroll();
};
// The announcement is one portrait picture (uploaded in the admin panel) with
// Join Channel and Close under it. Join Channel opens the Telegram group link,
// or the WhatsApp group link when no Telegram group is set.
// The welcome dialog belongs to Home and to a signed-in member, nowhere else. Every route to it (a late picture, a timer from an earlier visit, a Back press)
// ends here, so a delayed dialog can never open over another page, the sign-in page or the loader.
function annMayShow(){
  const app = $('app'), auth = $('authScreen'), ls = $('loadingScreen');
  return !!(app && app.style.display !== 'none' && (!auth || auth.style.display === 'none') && (!ls || ls.style.display === 'none') && STATE.page === 'home' && !isAnyOverlayOpen());
}
// Stops a dialog that is waiting (timers, the picture) and closes one that is open: used when the member leaves Home or logs out.
function annCancel(){
  clearTimeout(_annNavTimer); _annAfterLoader = false;
  const bg = $('annBg'); if (bg && bg.classList.contains('show')) { try { window.closeAnnouncement(); } catch (_) {} }
}
function maybeShowAnnouncement(){
  if (!annMayShow()) return;
  const s = STATE.settings || {};
  // The picture is fetched behind the loading screen: wait for it, so the dialog opens once, complete.
  if (!_artLanded && !STATE.announcementImage) {
    if (!_annWaiting) { _annWaiting = true; startArtwork().then(() => { _annWaiting = false; if (!isAnyOverlayOpen()) maybeShowAnnouncement(); }); }
    return;
  }
  if (!STATE.announcementImage) {
    // The pictures are fetched after the loading screen comes down; if they
    // have not landed yet, open the dialog the moment they do.
    if (!_artLanded && !_annWaiting) { _annWaiting = true; startArtwork().then(() => { _annWaiting = false; if (!isAnyOverlayOpen()) maybeShowAnnouncement(); }); }
    return;
  }
  const bg = $('annBg'), sheet = $('annSheet');
  if (!bg || !sheet) return;
  const link = s.telegramGroup || '';
  sheet.innerHTML = `
    <button class="mg-ann-x" type="button" onclick="closeAnnouncement()" aria-label="Close">${MGI.x}</button>
    <div class="mg-ann-body">
      ${STATE.announcementImage ? `<img class="mg-ann-img" src="${esc(STATE.announcementImage)}" alt="">` : ''}
    </div>
    ${link ? `<a class="mg-ann-join" href="${esc(link)}" target="_blank" rel="noopener" onclick="closeAnnouncement()"><svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20"><path fill="#fff" d="M21.5 3.2 2.7 10.5c-.9.4-.9 1.1 0 1.4l4.8 1.5 1.8 5.6c.2.6.8.7 1.2.3l2.6-2.2 4.9 3.6c.9.5 1.6.2 1.8-.9L22.9 4.4c.3-1.3-.5-1.8-1.4-1.2zM9 13.1l9.6-6-7.4 7.2-.3 3.4z"/></svg><span>Join Channel</span></a>` : ''}`;
  bg.classList.add('show');
  lockBodyScroll(); dlgOpened();
  annGrowIn(sheet);
}
// The card appears whole and blank (a short fade and settle), then the picture fades in and then the words (about 0.6 s in all); nothing
// changes size or position while it opens. A picture not yet decoded is waited for (the card stays invisible) so it never lays out late.
function annGrowIn(sheet){
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const img = sheet.querySelector('.mg-ann-img');
  const run = () => {
    sheet.classList.remove('mg-ann-wait');
    if (!$('annBg').classList.contains('show')) return;
    sheet.classList.add('mg-ann-grow');
    setTimeout(() => sheet.classList.remove('mg-ann-grow'), 700);
  };
  if (img && !img.complete) { sheet.classList.add('mg-ann-wait'); img.decode().then(run, run); } else run();
}

// ── HOME ──
// Cache-first: a page revisit paints instantly from whatever STATE already
// holds (no network wait, no loading affordance needed), then a background
// fetch quietly brings it up to date. `patchHomeBalances()` updates just the
// 3 money figures in place afterward (and on a standing timer via
// startLiveRefresh()) without rebuilding the page -- rebuilding would tear
// down and restart the ticker/chest-swing animations every few seconds.
// A list that could not be fetched says so (and a tap tries again) instead of passing itself off as an empty one: "No Orders" after a failed
// load would tell a member their purchases are gone.
var _productsLoadFailed = false, _recordsLoadFailed = false, _messagesLoadFailed = false;
function loadFailHtml(what, cls){ return '<div class="v-empty ' + (cls || '') + '" role="button" onclick="retryLoad(\'' + what + '\')">Could not load. Tap to retry.</div>'; }
window.retryLoad = async function(what){
  if (what === 'account') { const r = await api('/account'); if (r.status === 'success') STATE.account = r.account; return renderAccount(); }
  if (what === 'home') return renderHome();
  if (what === 'assets') return renderAssets();
  if (what === 'records') return openTransactionStatement(_statementCat);
  if (what === 'messages') return openMessagesSheet();
};
async function renderHome(){
  const hadInvestments = Array.isArray(STATE.investments);
  const shownProducts = homeSignature();
  const hadProductList = !!STATE.products;
  paintHome();
  const [accR, invR, prR] = await Promise.all([ api('/account'), api('/investments'), api('/public/products') ]);
  if (accR.status === 'success') STATE.account = accR.account;
  if (prR.status === 'success' && Array.isArray(prR.products)) { STATE.products = prR.products; _productsLoadFailed = false; }
  else if (!STATE.products) _productsLoadFailed = true;   // stays unset so Home says "could not load", not "no products"
  if (invR.status === 'success' && Array.isArray(invR.investments)) {
    STATE.investments = invR.investments;
    _investmentsLoadFailed = false;
  } else if (!hadInvestments) {
    _investmentsLoadFailed = true;
  }
  if (STATE.page !== 'home') return; // navigated away while awaiting
  // Repaint only when the catalog really changed: a rebuild restarts the
  // banner carousel, the ticker and the Buy glow and throws away the scroll position.
  if (homeSignature() !== shownProducts || !hadProductList) paintHome();
  // The envelope button's unread dot. Fetched once per Home entry, AFTER
  // the paint (never blocking it) and patched in place via
  // updateMessageBadge() so it can't tear down the ticker/chest animation.
  const msgR = await api('/messages');
  if (msgR.status === 'success') STATE.messages = msgR.messages;
  if (STATE.page === 'home') updateMessageBadge();
}
// The Home banner has two states: an admin-set still image, or the built-in
// striped fallback with the brand tagline. (The admin-uploadable video
// banner was removed entirely -- owner: "video banner remove it" -- along
// with the preload-during-boot wait it needed, which was costing up to 4s
// of the loading screen on a first open after every upload.)
function homeBannerInnerHtml(st){
  if (STATE.homeBanner) return `<img src="${esc(STATE.homeBanner)}" alt="" onerror="this.style.display='none'">`;
  return `<div class="hb-stripes"></div>`;
}
// ── HOME BANNER CAROUSEL (owner: "those slide images will be uploaded
// from admin panel") ──
// Only kicks in when there is more than one image to actually rotate
// between -- a single image renders exactly as it always has (no dots,
// nothing to cycle). Slide 1 is STATE.homeBanner (the original, pre-
// carousel slot); slides 2/3 are the banner2/banner3 admin uploads.
function homeCarouselSlides(){
  const slides = [STATE.homeBanner].concat(STATE.homeSlides2n3 || []).filter(Boolean);
  return slides.length > 1 ? slides : null;
}
function mgDotsHtml(n, idx){
  let h = '';
  for (let i = 0; i < n; i++) h += '<i' + (i === idx ? ' class="on"' : '') + '></i>';
  return '<div class="mg-dots" id="mgDots">' + h + '</div>';
}
function mgSetDots(idx){
  const box = $('mgDots'); if (!box) return;
  box.querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === idx));
}
function homeBannerBlockHtml(st){
  const slides = homeCarouselSlides();
  if (!slides) return `<div class="home-banner">${homeBannerInnerHtml(st)}</div>`;
  return `<div class="home-banner" id="homeCarouselTrack"><div class="mg-track" id="mgTrack">${slides.map((u, i) => `<img src="${esc(u)}" alt="" draggable="false"${i === 0 ? ' class="on"' : ''}>`).join('')}</div>${mgDotsHtml(slides.length, 0)}</div>`;
}
var _homeCarouselTimer = null;
(function(){   // swipe the banner sideways
  let x0 = null;
  document.addEventListener('touchstart', e => { x0 = e.target.closest && e.target.closest('#homeCarouselTrack') ? e.touches[0].clientX : null; }, { passive: true });
  document.addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) mgGoSlide(_homeCarouselIdx + (dx < 0 ? 1 : -1)); }, { passive: true });
})();
var _homeCarouselIdx = 0;
// The banner changes by itself every 4.5 seconds: the picture leaving fades out while the next one fades in, together. It cannot be swiped.
// Self-terminating on the next tick once Home's own nodes are gone, so navigating away never leaves it ticking.
function mgGoSlide(i, noTimerReset){
  const track = $('mgTrack'), slides = homeCarouselSlides();
  if (!track || !slides) return;
  _homeCarouselIdx = ((i % slides.length) + slides.length) % slides.length;
  track.querySelectorAll('img').forEach((im, k) => im.classList.toggle('on', k === _homeCarouselIdx));
  track.style.transform = 'translateX(' + (-_homeCarouselIdx * 100) + '%)';   // Snack: the banner SLIDES sideways
  mgSetDots(_homeCarouselIdx);
  if (!noTimerReset) startHomeCarousel(true);
}
function startHomeCarousel(keepIdx){
  if (_homeCarouselTimer) { clearInterval(_homeCarouselTimer); _homeCarouselTimer = null; }
  const slides = homeCarouselSlides();
  if (!slides) return;
  if (!keepIdx) _homeCarouselIdx = 0;
  _homeCarouselTimer = setInterval(() => {
    if (!$('mgTrack')) { clearInterval(_homeCarouselTimer); _homeCarouselTimer = null; return; }
    mgGoSlide(_homeCarouselIdx + 1, true);
  }, 4500);
}
// An asset picture is shown whole, in its own shape (nothing cropped). A portrait picture sits in
// the left column; a square or wide one goes across the top of the card with the figures below.
function vNoPicture(img, initial){
  const frame = img.parentNode;
  if (frame && frame.classList) frame.classList.remove('has-img', 'v-fence');
  const card = img.closest('.v-card'); if (card) card.classList.remove('v-flat');
  img.outerHTML = '<span class="v-glyph">' + initial + '</span>';
}
 window.vNoPicture = vNoPicture;
function vOwnedCount(key){ return (STATE.investments || []).filter(i => i.tierKey === key).length; }
function homeSignature(){ return JSON.stringify(STATE.products || []) + '|' + (STATE.investments || []).map(i => i.tierKey).join(','); }
// The picture sits in a fixed column on the left. A grey band across its top says "Coming Soon" while the product cannot be bought yet,
// and a green band across its bottom says how many of the purchase limit the member already holds (owned/limit).
function mgPicture(p){
  const initial = esc(String(p.name || '?').trim()[0] || '?');
  return p.image
    ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" onerror="vNoPicture(this,'${initial}')">`
    : `<span class="v-glyph">${initial}</span>`;
}
function mgProductOpen(p){ return p.isOpen !== false && !p.comingSoon; }
function ptMoneyInt(n){ return cur() + ' ' + Math.round(Number(n) || 0).toLocaleString('en-US'); }
function vProductCardHtml(p){
  const { cycle, daily, expected } = planFigures(p);
  const limit = Number(p.buyLimit) || 0;
  const owned = vOwnedCount(p.key);
  return `
  <article class="pt-card" data-key="${esc(p.key)}">
    <div class="pt-img">${mgPicture(p)}${limit > 0 ? `<span class="pt-tag">${owned}/${limit}</span>` : ''}</div>
    <div class="pt-main">
      <h3>${esc(p.name)}</h3>
      <div class="pt-grid">
        <div><b>Prix</b><i class="pt-fit">${esc(ptMoneyInt(p.price))}</i></div>
        <div><b>Quotidien</b><i class="pt-fit">${esc(ptMoneyInt(daily))}</i></div>
        <div><b>Jours</b><i>${cycle}</i></div>
        <div><b>Total</b><i class="pt-fit">${esc(ptMoneyInt(expected))}</i></div>
      </div>
      ${vBuyHtml(p)}
    </div>
  </article>`;
}
// The Buy button keeps every state productCtaHtml() had (open, coming soon,
// ticking countdown). A product at its purchase limit is a plain disabled button.
var PT_CART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h3l2.6 12.2h11.1L21 7H6.2"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17.5" cy="19.5" r="1.4"/></svg>';
function vBuyHtml(p){
  const limit = Number(p.buyLimit) || 0;
  if (limit > 0 && vOwnedCount(p.key) >= limit) return `<button class="pt-buy off" type="button" disabled>${PT_CART}<span>ACHETER</span></button>`;
  if (mgProductOpen(p)) return `<button class="pt-buy" type="button" onclick="openInvestConfirm('${esc(p.key)}',this)">${PT_CART}<span>ACHETER</span></button>`;
  const at = Number(p.opensAt) || 0;
  // Not `disabled`: a disabled button swallows the tap, and the screen shows the "Coming soon, please wait" dialog when it is tapped.
  if (!at || p.openMode === 'soon' || p.comingSoon) return '<button class="pt-buy soon" type="button" onclick="notify(\'Coming soon, please wait\')"><span>Coming Soon</span></button>';
  return `<button class="pt-buy soon" type="button" onclick="notify('Coming soon, please wait')" data-opens-at="${at}"><span>Coming soon in ${fmtCountdown(at - ptServerNow())}</span></button>`;
}
function vBannerHtml(){
  const st = STATE.settings || {};
  return STATE.homeBanner || homeCarouselSlides()
    ? homeBannerBlockHtml(st)
    : `<div class="home-banner v-banner-empty"></div>`;
}
function mgUnread(){ return (STATE.messages || []).filter(m => !m.read).length; }
// Channel = the Telegram group (or the WhatsApp group when there is none); Service = customer service.
// The AI assistant is the Telegram bot: its @username comes from the server (the bot reads it from Telegram itself).
// The row's name follows the app name set in the admin ("Zesty AI Assistant" / "Assistant IA Zesty"); it is built here in the language, so the word swapper leaves it alone.
function snAiLabel(){ const b = brandName(); return LANG === 'fr' ? 'Assistant IA ' + b : b + ' AI Assistant'; }
window.openAiAssistant = function(){
  const u = String((STATE.settings || {}).botUsername || '').replace(/^@/, '');
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u)) return notify('The AI assistant is not available yet.');
  window.open('https://t.me/' + u, '_blank', 'noopener');
};
window.openContactLink = function(kind){
  const s = STATE.settings || {};
  const url = kind === 'channel' ? (s.telegramGroup || '') : (s.supportTelegram || '');
  if (!/^https?:\/\//i.test(String(url))) return notify(kind === 'channel' ? 'No channel link is set yet.' : 'No service link is set yet.');
  window.open(url, '_blank', 'noopener');
};
// ── Admin-uploaded cut-out icons and the flip clock (motion and look measured from the owner's screen recordings; CSS in index.html, PT-ANIM block) ──
// An icon slot's picture as an <img>, or '' when none has been uploaded (the screen then simply has no picture there). `motion` is 'gift'
// (order gift bounce) or 'appfloat' (download-app float) or '' for a still picture.
function ptIconHtml(key, motion, extraClass){
  const src = STATE.icons && STATE.icons[key];
  if (!src) return '';
  return '<img class="pt-icon' + (motion ? ' pt-' + motion : '') + (extraClass ? ' ' + extraClass : '') + '" src="' + esc(src) + '" alt="" draggable="false">';
}
// "08:47:15" -> the flip clock markup. Every digit is a tile; the colons are red dot pairs.
function ptFlipDigitHtml(ch){ return '<span class="pt-fd" data-v="' + ch + '"><span class="pt-ft"><i>' + ch + '</i></span><span class="pt-fb"><i>' + ch + '</i></span><span class="pt-fl pt-fl-t"><i>' + ch + '</i></span><span class="pt-fl pt-fl-b"><i>' + ch + '</i></span></span>'; }
function ptFlipClockHtml(str){
  const parts = String(str).split(':');
  return '<div class="pt-fc" data-t="' + esc(String(str)) + '">' + parts.map(p => '<span class="pt-fp">' + p.split('').map(ptFlipDigitHtml).join('') + '</span>').join('<span class="pt-fcol"></span>') + '</div>';
}
// Show a new time on an existing clock: only the digits that changed flip (0.55 s each).
function ptFlipClockSet(root, str){
  if (!root) return;
  const digits = root.querySelectorAll('.pt-fd'), chars = String(str).replace(/:/g, '').split('');
  if (digits.length !== chars.length) return;
  digits.forEach((d, i) => {
    const next = chars[i], prev = d.getAttribute('data-v');
    if (next === prev) return;
    if (d._ptT) { clearTimeout(d._ptT); d._ptT = null; ptFlipSettle(d); }
    const q = sel => d.querySelector(sel + ' i');
    q('.pt-fl-t').textContent = prev;      // the old upper half folds away
    q('.pt-ft').textContent = next;        // the new upper half is under it
    q('.pt-fb').textContent = next;        // the lower half shows the new digit at once
    q('.pt-fl-b').textContent = next;      // the new lower half unfolds over it
    d.setAttribute('data-v', next);
    d.classList.remove('pt-go'); void d.offsetWidth; d.classList.add('pt-go');
    d._ptT = setTimeout(() => { d._ptT = null; ptFlipSettle(d); }, 560);
  });
  root.setAttribute('data-t', String(str));
}
function ptFlipSettle(d){ d.classList.remove('pt-go'); const v = d.getAttribute('data-v'); d.querySelectorAll('i').forEach(i => { i.textContent = v; }); }

function homeTabProducts(){ return (STATE.products || []).filter(p => p.active !== false); }
function homeEmptyHtml(){ return '<div class="pt-noprod">No products available</div>'; }
function paintHome(){
  // A product the admin switched off (Active unticked) is not offered on Home; owners still see it on Income.
  const products = (STATE.products || []).filter(p => p.active !== false);
  const quick = (slot, label, fn) => `<button type="button" onclick="${fn}">${ptIconHtml(slot, '', 'pt-qi') || '<span class="pt-qi pt-qi-empty"></span>'}<span>${label}</span></button>`;
  const html = `
<div class="v-page pt-home">
  ${vBannerHtml()}
  <div class="pt-quick">
    ${quick('recharge', 'Recharge', 'openDepositSheet()')}${quick('withdraw', 'Withdraw', 'openWithdrawSheet()')}${quick('service', 'Service', "openContactLink('service')")}${quick('channel', 'Channel', "openContactLink('channel')")}
  </div>
  <div class="pt-list" id="homeProducts">${products.length ? products.map(vProductCardHtml).join('') : (STATE.products ? '<div class="pt-noprod">No products available</div>' : _productsLoadFailed ? '<div class="pt-noprod bad" role="button" onclick="retryLoad(\'home\')">Failed to load products</div>' : '')}</div>
</div>`;
  const host = $('pageHost');
  // The same markup as what is already on screen: nothing to redraw (a redraw restarts the pop, the banner carousel and the Buy glow).
  if (html === _lastHomeHtml && host.firstElementChild && host.firstElementChild.classList.contains('pt-home')) return;
  _lastHomeHtml = html;
  host.innerHTML = html;
  // A repaint while the icons are still popping in carries on from where the pop was (negative animation delay), it does not start it over.
  if (host.classList.contains('pt-popin')) host.style.setProperty('--pop-skip', ((performance.now() - _popStart) / 1000).toFixed(3) + 's');
  startHomeCarousel();
  startProductCountdowns();
  ptFitValues();
}
// A money figure that is too wide for its cell is made smaller until it fits (UGX amounts of millions are long).
var PT_FIT_SEL = '.pt-fit, .pt-grid i, .pt-lvg b, .pt-tstat b, .pt-inc i, .pt-mystat b, .pt-tl b, .pt-rb b, .pt-tier header b';
function ptFitValues(){
  document.querySelectorAll(PT_FIT_SEL).forEach(el => {
    el.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(el).fontSize) || 14, n = 0;
    while (el.scrollWidth > el.clientWidth + 0.5 && fs > 7 && n++ < 16) { fs -= .5; el.style.fontSize = fs + 'px'; }
  });
}
// Every page is painted by replacing its markup, so the figures are fitted after each paint (and after a figure's text changes), never by hand per page.
(function(){
  let q = 0;
  const relevant = recs => recs.some(r => {
    if (r.type === 'characterData') return false;
    for (const n of r.addedNodes) { if (n.nodeType === 1 && (n.matches(PT_FIT_SEL) || n.querySelector(PT_FIT_SEL))) return true; }
    const t = r.target && r.target.nodeType === 1 ? r.target : null;
    return !!(t && r.addedNodes.length && t.matches(PT_FIT_SEL) && !t.dataset.counting);
  });
  const start = () => {
    const h = document.getElementById('pageHost'); if (!h) return false;
    new MutationObserver(recs => { if (q || !relevant(recs)) return; q = requestAnimationFrame(() => { q = 0; try { ptFitValues(); } catch (_) {} }); }).observe(h, { childList: true, subtree: true });
    return true;
  };
  if (!start()) document.addEventListener('DOMContentLoaded', start);
})();
function patchHomeBalances(){
  const account = STATE.account || {};
  for (const [id, key] of [['homeWalletBalance','walletBalance'], ['homeTotalEarned','totalEarned'], ['homeTotalDeposited','totalDeposited'], ['homeTotalWithdrawn','totalWithdrawn']]) {
    const el = $(id);
    if (el) el.textContent = fmtUGX(account[key]);
  }
  // The figures the current screens actually show: My (balance), Income (total earnings) and the Balance Record header.
  for (const [id, key] of [['myBalance','walletBalance'], ['myIncome','totalEarned'], ['recBalance','walletBalance'], ['witBalance','walletBalance']]) {
    const el = $(id);
    if (!el) continue;
    if (id === 'myBalance' || id === 'myIncome') ptSetMoney(el, account[key]);
    else el.textContent = vMoney2(account[key]);
  }
}
// THE single place this app works out what a product pays. /public/products
// already sends resolved expectedReturn/cycle/dailyPayout figures computed
// by the same code that credits the money, so the normal path here is just
// to read them. The fallback exists only for a client running against an
// older build of the server, and it mirrors server.js's
// productExpectedReturn() exactly: the per-product multiplier wins over a
// stored expectedReturn, which wins over the global x30.
// Do not re-derive a payout anywhere else. Three screens each had their own
// slightly different formula before this, and once a multiplier was set on a
// product that still carried an inherited expectedReturn, the card and the
// buy-confirm dialog quoted a total the server was never going to pay.
function planFigures(p){
  const price = Number(p.price) || 0;
  const cycle = Number(p.cycle) || 150;
  const stored = Number(p.expectedReturn);
  const daily = Number(p.dailyPayout);
  // dailyPayout is only ever present on the resolved server view, so its
  // presence is what tells us expectedReturn has already been worked out.
  if (Number.isFinite(daily) && daily > 0 && Number.isFinite(stored) && stored > 0)
    return { price, cycle, expected: Math.round(stored), daily };
  const mult = Number(p.multiplier);
  const expected = (Number.isFinite(mult) && mult > 0) ? Math.round(price * mult)
    : (Number.isFinite(stored) && stored > 0) ? Math.round(stored)
    : Math.round(price * 30);
  return { price, cycle, expected, daily: Math.round(expected / cycle) };
}
// HH:MM:SS, and days folded into the hours rather than shown separately -- a
// product opening in two days reads "48:00:00", which is still a countdown. A
// finished one reads 00:00:00 rather than going negative.
function fmtCountdown(ms){
  let s = Math.max(0, Math.floor(Number(ms) / 1000));
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const pad = n => String(n).padStart(2, '0');
  return pad(h) + ':' + pad(m) + ':' + pad(s);
}
// One timer for every scheduled card on screen. Cleared and restarted by
// whichever screen paints them, the same shape startPlanCountdowns() uses.
// When a card's moment arrives it re-fetches the catalog once, so the button
// becomes Buy Now on its own -- without that the member would sit watching
// 00:00:00 until they navigated away and back.
var _openCountdownTimer = null;
function startProductCountdowns(){
  if (_openCountdownTimer) { clearInterval(_openCountdownTimer); _openCountdownTimer = null; }
  const tick = () => {
    const nodes = document.querySelectorAll('[data-opens-at]');
    if (!nodes.length) { clearInterval(_openCountdownTimer); _openCountdownTimer = null; return; }
    let due = false;
    nodes.forEach(el => {
      const left = Number(el.getAttribute('data-opens-at')) - ptServerNow();   // the SERVER's clock, so a wrong phone clock cannot open or hold a product early
      if (left <= 0) { due = true; el.textContent = 'Opening…'; return; }
      el.textContent = 'Coming soon in ' + fmtCountdown(left);
    });
    if (due) {
      clearInterval(_openCountdownTimer); _openCountdownTimer = null;
      // A phone clock that runs ahead of the server would make this fire again at once after every refresh (the server still says
      // "not open yet"): ask again at most every 30 s.
      const wait = 30000 - (Date.now() - _catalogRefreshedAt);
      if (wait > 0) { if (!_catalogRetryTimer) _catalogRetryTimer = setTimeout(() => { _catalogRetryTimer = null; refreshCatalogNow(); }, wait); }
      else refreshCatalogNow();
    }
  };
  tick();
  _openCountdownTimer = setInterval(tick, 1000);
}
var _catalogRefreshedAt = 0, _catalogRetryTimer = null;
async function refreshCatalogNow(){
  _catalogRefreshedAt = Date.now();
  const r = await api('/public/products');
  if (r.status === 'success') {
    STATE.products = r.products;
    if (STATE.page === 'home') paintHome();
  }
}

async function renderAssets(){
  const hadCache = Array.isArray(STATE.investments);
  if (hadCache) paintAssets();
  else paintAssets(true);   // the countdown card at once, "Loading..." where the list will be
  const [pr, ir, ar, tr] = await Promise.all([api('/public/products'), api('/investments'), api('/account'), api('/transactions')]);
  if (pr.status === 'success' && Array.isArray(pr.products)) STATE.products = pr.products;
  if (ir.status === 'success' && Array.isArray(ir.investments)) { STATE.investments = ir.investments; _investmentsLoadFailed = false; }
  else if (!hadCache) { STATE.investments = []; _investmentsLoadFailed = true; }
  if (ar.status === 'success') STATE.account = ar.account;
  if (tr.status === 'success' && Array.isArray(tr.transactions)) STATE.transactions = tr.transactions;
  if (STATE.page !== 'assets') return; // navigated away while awaiting
  paintAssets();
}
// A product the member owns, as on the owner's Orders picture: the product picture with a green "Earning" label and its name over a dark fade, the name in red,
// four pale lines (Daily, Reward, Amount, Start) and a "Maturity N%" bar with the length of the plan. Amounts are shown as the picture shows them, no thousands commas.
function ptMoneyPlain(n){ return cur() + (/[A-Za-z]$/.test(cur()) ? ' ' : '') + (Number(n) || 0).toFixed(2); }
function ptStartLines(ms){
  const d = new Date(ms), pad = n => String(n).padStart(2, '0');
  return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + '<br>' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function vOwnedCardHtml(inv){
  const st = planStats(inv);
  const p = (STATE.products || []).find(x => x.key === inv.tierKey) || {};
  const name = inv.tierLabel || p.name || 'Product';
  // The last payment falls total x 24 hours after the purchase, so that is where the bar reaches 100.
  const startMs = st.createdMs, endMs = startMs + st.total * 86400000;
  const pct = st.matured ? 100 : Math.max(0, Math.min(100, Math.floor((ptServerNow() - startMs) / Math.max(1, endMs - startMs) * 100)));
  return `
  <article class="pt-run">
    <div class="pt-run-top">
      <div class="pt-run-img">${mgPicture(Object.assign({}, p, { name }))}<span class="pt-run-st${st.matured ? ' done' : ''}">${st.matured ? 'Completed' : 'Earning'}</span><span class="pt-run-cap">${esc(name)}</span></div>
      <div class="pt-run-info">
        <h3>${esc(name)}</h3>
        <div class="pt-run-row"><span>Quotidien</span><b>+${esc(ptMoneyPlain(st.daily))}</b></div>
        <div class="pt-run-row"><span>Récompense</span><b>${esc(ptMoneyPlain(st.earned))}</b></div>
        <div class="pt-run-row"><span>Montant</span><b>${esc(ptMoneyPlain(st.amount))}</b></div>
        <div class="pt-run-row two"><span>Début</span><b>${ptStartLines(startMs)}</b></div>
      </div>
    </div>
    <div class="pt-run-mat"><span>Échéance ${pct}%</span><b>${st.daysLeft} jours restants</b></div>
  </article>`;
}
// "Today's Income": what was paid into the wallet as earnings since 00:00 of the region's own day (Cameroon: UTC+1).
var PT_EARN_TYPES = ['cashback'];   // Orders' Today's / Total Income count ONLY what the products paid (daily earnings), never gift codes, commission, rewards   // every source that adds to Total Income (server EARNING_TX_TYPES)
function ptRegionOffsetMs(){ return (Number(REGION && REGION.utcOffsetMin) || 0) * 60000; }
// Total Income on Orders: what the products have paid so far (the Reward of every product the member owns), not the wallet's all-sources total.
function ptProductIncome(){ return (STATE.investments || []).reduce((n, i) => n + (Number(i.paidOut) || 0), 0); }
function ptTodayIncome(){
  const off = ptRegionOffsetMs(), day = Math.floor((ptServerNow() + off) / 86400000);
  let sum = 0;
  (STATE.transactions || []).forEach(t => {
    if (PT_EARN_TYPES.indexOf(t.type) < 0) return;
    const ms = typeof t.createdAt === 'number' ? t.createdAt : Date.parse(t.createdAt && t.createdAt._seconds ? t.createdAt._seconds * 1000 : t.createdAt);
    if (Number.isFinite(ms) && Math.floor((ms + off) / 86400000) === day) sum += Number(t.amount) || 0;
  });
  return sum;
}
// Time left until the next 00:00 of the region's day, as "HH:MM:SS".
function ptSecondsToMidnight(){ return 86400 - Math.floor(((ptServerNow() + ptRegionOffsetMs()) / 1000) % 86400); }
function ptTimeToMidnight(){
  const s = ptSecondsToMidnight();
  const pad = n => String(n).padStart(2, '0');
  return pad(Math.floor(s / 3600) % 24) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
}
var _ptClockTimer = null, _ptLastLeft = 0;
// The flip clock ticks on the SERVER's whole seconds (each tick is aimed at the next second boundary, so it never drifts a second behind), and the moment it
// passes 00:00:00 the Orders page is read again -- twice, 2 s and 7 s later, because every member's payment is made in the first seconds after midnight.
function ptStartIncomeClock(){
  if (_ptClockTimer) { clearTimeout(_ptClockTimer); _ptClockTimer = null; }
  _ptLastLeft = 0;
  const tick = () => {
    _ptClockTimer = null;
    const root = document.querySelector('.pt-cd .pt-fc');
    if (!root || STATE.page !== 'assets') return;
    ptFlipClockSet(root, ptTimeToMidnight());
    const left = ptSecondsToMidnight();
    if (_ptLastLeft && left > _ptLastLeft + 3600) {
      const td = $('ptToday'); if (td) td.textContent = ptMoneyPlain(ptTodayIncome());   // a new day: Today's Income starts again from 0 at once
      setTimeout(ptRefreshAfterMidnight, 2000); setTimeout(ptRefreshAfterMidnight, 7000);
    }
    _ptLastLeft = left;
    _ptClockTimer = setTimeout(tick, 1000 - (ptServerNow() % 1000) + 8);
  };
  _ptClockTimer = setTimeout(tick, 1000 - (ptServerNow() % 1000) + 8);
}
function ptRefreshAfterMidnight(){ if (STATE.page === 'assets' && !_openSheetTitle) renderAssets(); }
function paintAssets(loading){
  // Running products first, newest first inside each group; the id is the last tie-break so the order never shuffles between refreshes.
  const owned = (STATE.investments || []).filter(i => i.status === 'active' || i.status === 'matured').sort((x, y) =>
    (x.status === 'active' ? 0 : 1) - (y.status === 'active' ? 0 : 1)
    || (new Date(y.createdAt || 0).getTime() || 0) - (new Date(x.createdAt || 0).getTime() || 0)
    || String(x.id || '').localeCompare(String(y.id || '')));
  const a = STATE.account || {};
  const html = `
<div class="pt-head">Commandes</div>
<div class="v-page pt-orders">
  <section class="pt-cd">
    <h2>Compte à rebours des gains</h2>
    <p>Règlement quotidien à 00:00</p>
    ${ptFlipClockHtml(ptTimeToMidnight())}
    <div class="pt-inc"><div><b>Revenu du jour</b><i id="ptToday" data-plain="1">${esc(ptMoneyPlain(ptTodayIncome()))}</i></div><div><b>Revenu total</b><i id="incomeTotal" data-plain="1">${esc(ptMoneyPlain(ptProductIncome()))}</i></div></div>
  </section>
  <div class="mg-orders" id="ownedAssets">${loading ? '<div class="pt-none"><b>Loading...</b></div>' : owned.length ? owned.map(vOwnedCardHtml).join('') : _investmentsLoadFailed ? loadFailHtml('assets') : '<div class="pt-none"><b>No records</b><span>Buy your first product to start earning</span></div>'}</div>
</div>`;
  $('pageHost').innerHTML = html;
  ptStartIncomeClock();
  if (_ptCountOnPaint === 'assets') {
    _ptCountOnPaint = '';
    ptCountUp($('ptToday'), ptTodayIncome(), 1100);
    ptCountUp($('incomeTotal'), ptProductIncome(), 1100);
  } else { const t = $('incomeTotal'); if (t) t.dataset.val = String(ptProductIncome()); }
}
// ── REFERRAL (own tab) ──
// Owner: "introduce a new nav icon just between my products and team, it is
// called referral, so here there will be that banner and referral link and
// instruction, so remove them from team and they come here to this tab."
// The address the member's INVITE LINK should carry -- a random one of his
// own country's short addresses, picked by the server. Asked for on every
// open of this screen, which is the point: owner "not login session changes
// rotation of a link but also clicking back there to that section of copying
// referral code, a server looks for another subdomain of that very country
// randomly." Going back to Referral picks again, so over time every one of
// the country's addresses gets used.
//
// The last pick is kept in STATE so a repeat open paints the rotated link
// immediately instead of flashing the address the member is browsing on.
// And a failure is silent by design: the link falls back to this origin,
// which is always a working invite.
function refreshShareHost(){ STATE.shareHost = ''; return Promise.resolve(); }
// With a wildcard domain set up on the server (deploy/set-wildcard.sh), every invite link is made on a NEW random 4-character address of it, such as
// https://tg9s.yourdomain.com/invitecode=2K3CT : every time the Share page paints and every time Copy is tapped, so a link is never the
// same twice and no one address carries all the sharing. Every such address serves the very same app. Without that setting, or when the app is open on
// some other address (the IP preview), the link keeps the address the app is open on, which always works.
var SHARE_LABEL_RESERVED = ['mail', 'smtp', 'imap', 'pop3', 'ftp1', 'cpan', 'whm1', 'host', 'test', 'demo'];
function shareRand(n){
  try { const a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] % n; } catch (_) { return Math.floor(Math.random() * n); }
}
function shareLabel(){
  const letters = 'abcdefghijklmnopqrstuvwxyz', all = letters + '0123456789';
  let out = letters[shareRand(letters.length)];   // exactly 4 characters, like tg9s, mcqk or once
  for (let i = 1; i < 4; i++) out += all[shareRand(all.length)];
  return SHARE_LABEL_RESERVED.indexOf(out) >= 0 ? shareLabel() : out;
}
function shareOrigin(){
  const d = String((STATE.settings || {}).shareDomain || '').toLowerCase();
  const h = location.hostname.toLowerCase();
  if (!d || location.protocol !== 'https:' || !(h === d || h.endsWith('.' + d))) return location.origin;
  return 'https://' + shareLabel() + '.' + d;
}
// ── MY ASSETS investment helpers ──
var _investmentsLoadFailed = false;
var MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fmtDay(value){
  if (!value) return '—';
  const d = new Date(typeof value === 'number' ? value : String(value));
  if (isNaN(d.getTime())) return '—';
  // Owner: "even bought should carry the time bought at."
  // 24-hour, matching the ledger's own "23:21" and the plan countdown's
  // HH:MM:SS -- one clock across the app, and no am/pm to misread. The
  // getters are LOCAL, so a member in Kampala sees the moment they tapped
  // Buy, not the UTC instant the server wrote down.
  const t = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  return d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()] + ' ' + d.getFullYear() + ' à ' + t;
}
// Every figure this screen shows about one plan, worked out in one place so
// the summary band and the row can never disagree.
function planStats(inv){
  // The CYCLE LENGTH -- the "of 30" in "Day 4 of 30", and what daysLeft counts
  // down from. /invest/create always stamps payoutsTotal onto the investment,
  // so that is the answer for anything bought through the app -- but a document
  // written before that field existed has none, and a bare `|| 150` would then
  // measure a plan against 150 days regardless of the cycle it was actually
  // sold on: a 30-day plan four days in would say "Day 4 of 150" and claim 146
  // days left. Fall back through the product's own cycle and the platform
  // default before resorting to a constant.
  const prod = (STATE.products || []).find(p => p.key === inv.tierKey);
  const total = Number(inv.payoutsTotal)
    || (prod && Number(prod.cycle))
    || 150;
  const made = Math.min(Number(inv.payoutsMade) || 0, total);
  const expected = Number(inv.expectedReturn) || 0;
  const earned = Number(inv.paidOut) || 0;
  const matured = inv.status === 'matured' || made >= total;
  // Earnings come at each local midnight but reach the balance only at maturity: until then the share of the days gone is LOCKED (what an older version already paid is not).
  const locked = matured || inv.status === 'cancelled' ? 0 : Math.max(0, Math.round(expected * made / total) - earned);
  return {
    total, made, expected, earned, matured, locked,
    amount: Number(inv.amount) || 0,
    daily: Number(inv.dailyPayout) || 0,
    // What is still to come. Clamped at zero so a plan that over-paid by a
    // rounding shilling never shows a negative "left to earn".
    remaining: Math.max(0, expected - earned),
    daysLeft: Math.max(0, total - made),
    createdMs: new Date(inv.createdAt || Date.now()).getTime(),
  };
}
function myAssetRowHtml(inv){
  const st = planStats(inv);
  const p = (STATE.products || []).find(x => x.key === inv.tierKey) || {};
  const name = inv.tierLabel || p.name || 'Product';
  const initial = esc(String(name || '?').trim()[0] || '?');
  const thumb = p.image
    ? `<img src="${esc(p.image)}" alt="" onerror="this.outerHTML='&lt;span&gt;${initial}&lt;/span&gt;'">`
    : `<span>${initial}</span>`;
  const progress = st.total > 0 ? Math.max(0, Math.min(100, (st.made / st.total) * 100)) : 0;
  return `
  <div class="my-asset-row ${st.matured ? 'done' : ''}">
    <div class="mar-head">
      <div class="mar-thumb">${thumb}</div>
      <div class="mar-id">
        <div class="mar-name">${esc(name)}</div>
        <div class="mar-date">${esc(fmtDay(inv.createdAt))}</div>
      </div>
      <span class="mar-status">${st.matured ? 'Completed' : 'Earning'}</span>
    </div>
    <div class="mar-values">
      <div><span>Investi</span><b class="mono">${fmtUGXCents(st.amount)}</b></div>
      <div><span>Gagné</span><b class="mono">${fmtUGXCents(st.earned)}</b></div>
      <div><span>${st.matured ? 'Return' : 'Daily'}</span><b class="mono">${fmtUGXCents(st.matured ? st.expected : st.daily)}</b></div>
    </div>
    <div class="mar-progress"><i style="width:${progress}%"></i></div>
    <div class="mar-foot">
      <span>${st.matured ? 'Completed' : `Day ${st.made} of ${st.total}`}</span>
      <span>${st.matured ? fmtUGXCents(st.expected) + ' paid' : fmtUGXCents(st.remaining) + ' restant'}</span>
    </div>
  </div>`;
}
function myAssetsInnerHtml(){
  const investments = (STATE.investments || []).filter(i => i.status === 'active' || i.status === 'matured');
  if (!Array.isArray(STATE.investments) && _investmentsLoadFailed) {
    return '<div class="my-assets-empty">Could not load your products.</div>';
  }
  if (!investments.length) return '<div class="my-assets-empty">No investments yet. Browse Products to get started.</div>';
  return '<div class="my-assets-list">' + investments.map(myAssetRowHtml).join('') + '</div>';
}
function paintMyAssetsInner(){
  const box = document.getElementById('myAssetsInner');
  if (!box) return;
  box.innerHTML = myAssetsInnerHtml();
}
// Live-ticking "Next cashback in HH:MM:SS" on each active plan card. Cleared
// whenever the page changes away from My Products so it never keeps ticking
// (and leaking a timer) in the background.
// ── TEAM ──
// subagent-audit-caught: same stale-deferred-repaint class Round 59 fixed
// for Withdraw/Withdrawal Accounts, here on Team -- tapping
// a not-yet-cached level then quickly tapping back to an already-cached
// one used to let the first tap's slow fetch land later and silently
// replace the visible (different) level's member list.
var _activeTeamLevel = null;
var _teamMembersAt = {};            // when each level's list was last fetched
var _teamMembersFailed = {};        // a level whose last fetch failed (shows a retry line, never "no members")
var TEAM_LIST_FRESH_MS = 15000;
// Shows the level's list at once when one is already held, then (if it is older than a few seconds
// or was never fetched) fetches a fresh one and repaints it. A failed fetch keeps whatever list was
// on screen and is never stored as an empty list: that used to read "No members at this level yet"
// for the rest of the session after one dropped connection.
window.switchTeamLevel = async function(level){
  _activeTeamLevel = level;
  document.querySelectorAll('.pt-lvp').forEach(el => el.classList.toggle('on', Number(el.dataset.level) === level));
  const lvc = $('ptLvCard'); if (lvc) lvc.innerHTML = ptLevelCardHtml(level, false);
  const held = !!STATE.teamMembers[level];
  if (held) renderTeamMembers(level);
  else { const box = $('teamMembersBox'); if (box) box.innerHTML = teamLoadingHtml(); }
  if (held && Date.now() - (_teamMembersAt[level] || 0) < TEAM_LIST_FRESH_MS) return;
  const r = await api('/team/members?level=' + level);
  if (r.status === 'success') { STATE.teamMembers[level] = r.members; _teamMembersAt[level] = Date.now(); _teamMembersFailed[level] = false; }
  else _teamMembersFailed[level] = true;
  if (_activeTeamLevel === level && STATE.page === 'network') renderTeamMembers(level);
};
// The "Loading . . ." word, centred, while a list is in flight.
function teamLoadingHtml(){ return '<div class="list-loading">' + NAV_LOADER + '</div>'; }
// The small "Loading..." word shown inside a page while its data arrives: plain grey text, standing still, as on the owner's screens.
var NAV_LOADER = '<span class="mg-loadtxt">Loading...</span>';
function maskPhone(phone){
  // "769****67": the first three digits, four hidden, the rest, of the local number
  // (country code and leading zero dropped), enough to recognise your own
  // referral and not a usable number.
  let d = String(phone||'').replace(/\D/g,'');
  const dc = dial();
  if (d.slice(0, dc.length) === dc) d = d.slice(dc.length);
  d = d.replace(/^0+/, '');
  if (d.length < 7) return phone || '';
  return d.slice(0, 3) + '****' + d.slice(7);   // 769****67: the four digits after the first three are hidden
}
// The exact date and time a member joined, as his mockup prints it:
// "07/09/2026 01:21" -- day/month/year and a 24-hour clock.
//
// Owner: "l told you removed joined one day ago, l need that exactly what
// you're seeing." This replaced a timeAgo() that answered "1 day ago" /
// "2 weeks ago". Relative wording reads more naturally in most places, but
// not in a downline list: it is the one screen where a member wants to know
// WHEN somebody joined, to line it up against a commission they were paid,
// and "2 weeks ago" cannot be lined up against anything.
//
// Built from the local date parts rather than toLocaleString(): the format
// has to be the one in his mockup on every phone, and a locale string is
// whatever the handset is set to -- an en-US phone would print 9/7/2026 and
// silently swap the day and the month on a screen about money.
function joinedStamp(ts){
  if (!ts) return '';
  const ms = typeof ts === 'object' && ts.seconds ? ts.seconds*1000 : new Date(ts).getTime();
  if (!ms || isNaN(ms)) return '';
  const d = new Date(ms);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function renderTeamMembers(level){
  const members = STATE.teamMembers[level] || [];
  const box = $('teamMembersBox');
  if (!box) return;
  const cnt = $('mgLvCount'); if (cnt) cnt.textContent = String(members.length || (((STATE.teamStats || {}).team || {})['l' + level]) || 0);
  const ttl = $('mgLvTitle'); if (ttl) ttl.textContent = 'Niveau ' + level;
  if (!STATE.teamMembers[level] && _teamMembersFailed[level]) { box.innerHTML = '<div class="mg-nomem" onclick="switchTeamLevel(' + level + ')">Could not load your team</div>'; return; }
  if (!members.length) { box.innerHTML = '<div class="mg-nomem">Aucun membre</div>'; return; }
  // The owner's Team list (his screenshot, design-ref/c27): one white card holding a pale row per member -- the hidden number on the left, "Joined <date time>"
  // in the middle and the amount that member has bought on the right (₦0.00 until a product is purchased) -- and "No More" under it.
  box.innerHTML = '<div class="pt-mlist">' + members.map(m => `
  <article class="mg-mem">
    <b class="mg-mem-ph">${esc(m.phoneMasked || maskPhone(m.phone))}</b>
    <span class="mg-mem-join">Joined ${esc(joinedStamp(m.createdAt))}</span>
    <b class="mg-mem-amt">${esc(vMoney2(m.invested))}</b>
  </article>`).join('') + '</div><div class="pt-nomore">No More</div>';
}
async function renderNetwork(){
  const hadCache = !!STATE.teamStats;
  if (hadCache) paintNetwork();
  else paintNetwork(true);   // the page at once with "..." in the figures and "Loading..." in the list
  const [r, sr] = await Promise.all([api('/team/stats'), api('/salary/status')]);
  if (sr.status === 'success') STATE.salary = sr;
  if (r.status === 'success') { STATE.teamStats = r; liveChanged('team', r); }   // the live loop must not see this same data as "changed" and repaint a second time
  else if (!hadCache) STATE.teamStats = { referralCode:'', commRates:{l1:0,l2:0,l3:0}, team:{l1:0,l2:0,l3:0}, totalTeam:0, teamCommission:0, teamDeposits:0, levelCommission:{l1:0,l2:0,l3:0} };
  if (STATE.page !== 'network') return;
  paintNetwork();
}
function ptTeamData(){ return STATE.teamStats || { referralCode:'', commRates:{}, team:{}, totalTeam:0, teamCommission:0, teamDeposits:0, levelCommission:{}, levelPurchase:{} }; }
// The Level card: the chosen level's four figures.
function ptLevelCardHtml(level, loading){
  const t = ptTeamData(), rates = t.commRates || {}, team = t.team || {}, lc = t.levelCommission || {}, lp = t.levelPurchase || {};
  const tile = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  return `<div class="pt-lvh"><em>Niv${level}</em><h3>Niveau ${level}</h3></div>
    <div class="pt-lvg">${tile(loading ? '...' : (Number(team['l' + level]) || 0), 'Members')}${tile((rates['l' + level] != null ? rates['l' + level] : 0) + '%', 'Rate')}${tile(loading ? '...' : esc(vMoney2(lc['l' + level])), 'Commission')}${tile(loading ? '...' : esc(vMoney2(lp['l' + level])), 'Purchase')}</div>`;
}
function ptTeamBodyHtml(loading){
  if (STATE.teamTab === 'reward') return ptRewardHtml(loading);
  const level = _activeTeamLevel || 1;
  _activeTeamLevel = level;
  return `<section class="pt-lvcard" id="ptLvCard">${ptLevelCardHtml(level, loading)}</section>
  <div class="pt-lvrow">${[1, 2, 3].map(n => `<button type="button" class="pt-lvp${level === n ? ' on' : ''}" data-level="${n}" onclick="switchTeamLevel(${n})">Niveau ${n}</button>`).join('')}</div>
  <div id="teamMembersBox">${loading ? '<div class="mg-nomem">Loading...</div>' : ''}</div>`;
}
function ptRewardHtml(loading){
  const S = STATE.salary;
  if (!S && loading) return '<div class="mg-nomem">Loading...</div>';   // still on its way: not a failure
  if (!S) return '<div class="v-empty" onclick="renderNetwork()">Could not load. Tap to retry.</div>';
  const tiers = S.tiers || [], total = Number(S.total) || 0;
  const money = n => cur() + ' ' + numGroup(n, false);
  return tiers.map((tier, i) => {
    const pct = tier.target > 0 ? Math.min(100, Math.floor(total / tier.target * 100)) : 0;
    // Each tier is claimed ONCE, for good: Share to Unlock -> Claim -> Claimed (it never comes back).
    const btn = !tier.reached ? '<button type="button" class="pt-rbtn" onclick="navigatePage(\'promo\')">Share to Unlock</button>'
      : !tier.claimed ? `<button type="button" class="pt-rbtn go" onclick="claimSalary(this, '${esc(tier.id)}')">Claim</button>`
      : '<button type="button" class="pt-rbtn done" onclick="notify(\'You have already claimed this reward.\')">Claimed</button>';
    return `<section class="pt-tier"><header><span>Palier ${i + 1}</span><b>+${esc(money(tier.reward))}</b></header>
      <div class="pt-tb"><div class="pt-tl"><span>Seuil de consommation</span><b>${esc(money(tier.target))}</b></div>
      <div class="pt-bar"><i style="width:${pct}%"></i></div>
      <div class="pt-tn">${esc(money(Math.min(total, tier.target)))} / ${esc(money(tier.target))}</div>${btn}</div></section>`;
  }).join('') || '<div class="v-empty">No rewards yet.</div>';
}
window.ptTeamTab = function(tab){
  STATE.teamTab = tab === 'reward' ? 'reward' : 'team';
  if (STATE.page !== 'network') return;
  document.querySelectorAll('.pt-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === STATE.teamTab));
  const body = $('ptTeamBody'); if (body) body.innerHTML = ptTeamBodyHtml(false);
  if (STATE.teamTab === 'team') switchTeamLevel(_activeTeamLevel || 1);
};
function paintNetwork(loading){
  const t = ptTeamData();
  const html = `
<div class="v-page pt-team">
  <div class="pt-tb-banner">${STATE.teamBanner ? `<img src="${esc(STATE.teamBanner)}" alt="" onerror="this.style.display='none'">` : ''}
    <div class="pt-tstat"><div><span>Nombre de membres</span><b>${loading ? '...' : Number(t.totalTeam) || 0}</b></div><div><span>Commission totale</span><b>${loading ? '...' : esc(vMoney2(t.teamCommission))}</b></div></div></div>
  <div class="pt-tabs"><button type="button" data-tab="team" class="${STATE.teamTab === 'reward' ? '' : 'on'}" onclick="ptTeamTab('team')">Équipe</button><button type="button" data-tab="reward" class="${STATE.teamTab === 'reward' ? 'on' : ''}" onclick="ptTeamTab('reward')">Récompense</button></div>
  <div id="ptTeamBody">${ptTeamBodyHtml(loading)}</div>
</div>`;
  $('pageHost').innerHTML = html;
  if (!loading && STATE.teamTab !== 'reward') switchTeamLevel(_activeTeamLevel || 1); // shows a held list at once and refreshes it if it is old
}

// ── PROMOTION (own tab): banner, share link, share buttons, invitation reward ──
async function renderPromo(){
  const hadCache = !!STATE.teamStats;
  if (hadCache) paintPromo();
  else $('pageHost').innerHTML = '<div style="min-height:55vh;display:flex;align-items:center;justify-content:center;">' + NAV_LOADER + '</div>';
  const [r, sr] = await Promise.all([api('/team/stats'), api('/salary/status')]);
  if (sr.status === 'success') STATE.salary = sr;
  if (r.status === 'success') { STATE.teamStats = r; liveChanged('team', r); }
  else if (!hadCache) STATE.teamStats = { referralCode:'', commRates:{l1:0,l2:0,l3:0}, team:{l1:0,l2:0,l3:0}, totalTeam:0, teamDeposits:0, levelCommission:{}, levelPurchase:{} };
  if (STATE.page !== 'promo') return;
  paintPromo();
}
function promoLink(){
  const t = STATE.teamStats || {};
  const code = (STATE.account || {}).referralCode || t.referralCode || '';
  if (!code) return '';
  const bot = String((STATE.settings || {}).botUsername || '').replace(/^@/, '');
  if (REGION.gateway === 'marzpay' && bot) return `https://t.me/${bot}?startapp=${encodeURIComponent(String(code).toUpperCase())}`;   // Uganda: the invitation opens the Mini App
  return `${shareOrigin()}/invitecode=${encodeURIComponent(String(code).toUpperCase())}`;
}
var _promoLink = '';
function paintPromo(){
  const t = STATE.teamStats || {};
  const rates = t.commRates || {};
  _promoLink = promoLink();
  const r1 = rates.l1 != null ? rates.l1 : 0, r2 = rates.l2 != null ? rates.l2 : 0, r3 = rates.l3 != null ? rates.l3 : 0;
  const img = STATE.promoBanner || STATE.homeBanner;
  const html = `
<div class="pt-share">
  <div class="pt-shero${img ? '' : ' pt-shero-empty'}">${img ? `<img src="${esc(img)}" alt="" onerror="this.style.display='none'">` : ''}</div>
  <section class="pt-scard">
    <div class="pt-srow"><b>Taux de commission</b><span>Niv1 ${r1}% · Niv2 ${r2}% · Niv3 ${r3}%</span></div>
    <div class="pt-surl"><p><b>Lien de partage :</b> <span class="pt-purl">${esc(_promoLink || '—')}</span></p><button type="button" class="pt-copy" data-copy-group="promo" onclick="copyPromoLink(this)">Copier</button></div>
    <div class="pt-sdesc"><b>Description de la récompense</b><p>Vous pouvez gagner plus en partageant le lien : NIV1=${r1}% NIV2=${r2}% NIV3=${r3}% Invitez vite vos amis à nous rejoindre !</p></div>
    <div class="pt-sbtns"><button type="button" class="wa" onclick="shareTo('whatsapp')">${MGI.whatsapp}<span>WhatsApp</span></button><button type="button" class="tg" onclick="shareTo('telegram')">${MGI.telegram}<span>Telegram</span></button></div>
  </section>
</div>`;
  $('pageHost').innerHTML = html;
}
// Every Copy and every share makes a NEW random address and shows it, so the link on the page is the one that was copied or sent.
function refreshPromoLink(){
  const fresh = promoLink();
  if (!fresh) return;
  _promoLink = fresh;
  const el = document.querySelector('.pt-purl'); if (el) el.textContent = fresh;
}
window.copyPromoLink = function(btn){
  if (!_promoLink) return notify('Your invite link is not ready yet.');
  if (!rapidTapGuardOk('copy:promo')) return;
  refreshPromoLink();
  writeClipboard(_promoLink, btn || null);
};
window.shareTo = function(where){
  if (!_promoLink) return notify('Your invite link is not ready yet.');
  if (!rapidTapGuardOk('share:' + where)) return;
  refreshPromoLink();
  const words = 'Join me on ' + brandName();
  const msg = words + ': ' + _promoLink;
  const u = encodeURIComponent(_promoLink), m = encodeURIComponent(msg);
  const urls = {
    telegram: 'https://t.me/share/url?url=' + u + '&text=' + encodeURIComponent(words),
    whatsapp: 'https://wa.me/?text=' + m,
    facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + u,
    x: 'https://twitter.com/intent/tweet?text=' + m,
    tiktok: 'https://www.tiktok.com/',
  };
  // TikTok has no way to hand it a link, so the link is copied first and TikTok opens for the member to paste it.
  if (where === 'tiktok' && navigator.clipboard) navigator.clipboard.writeText(_promoLink).catch(() => {});
  window.open(urls[where], '_blank', 'noopener');
};

// ── SALARY (the Reward tab of Myteam) ──
var _salaryBusy = false;
window.claimSalary = async function(btn, tierId){
  if (_salaryBusy) return;
  _salaryBusy = true; if (btn) btn.disabled = true;
  const r = await post('/salary/claim', tierId ? { tierId } : {});
  _salaryBusy = false;
  if (r && r.stale) return;
  const fresh = await api('/salary/status');
  if (fresh.status === 'success') STATE.salary = fresh;
  if (STATE.page === 'network') { const body = $('ptTeamBody'); if (body && STATE.teamTab === 'reward') body.innerHTML = ptTeamBodyHtml(false); }
  if (r && r.status === 'success') {
    if (STATE.account) STATE.account.walletBalance = r.walletBalance;
    refreshTransactionsCache().catch(() => {});
    return notify(fmtUGX(r.amount) + ' added to your wallet');
  }
  notify((r && r.message) || 'Could not claim the reward right now');
};
// ── MISSION CENTER — REMOVED ──
// Owner: "remove mission center". The screen, both claim flows and the
// /mission/status fetch that used to run on every boot are gone, and so are
// the three server routes behind them (see server.js) -- two of those
// credited money, so unlinking the button alone would have left a removed
// feature still paying out to anyone who knew the URL.
//
// What deliberately STAYS: the mission_salary / mission_deposit_reward
// labels in TX_TYPE_LABELS. Members who claimed these were really paid, and
// their Records must keep reading properly; dropping the labels would show
// old rows as raw type keys.

// Real bug fixed: these had no guard against firing more than once per tap
// -- unlike every other button in this app (witSubmitBtn, bankSaveBtn,
// etc.) neither disables itself, so a double-registered
// tap (common on touchscreens -- synthetic mouse+touch click events, or an
// actual accidental double-tap) called navigator.share()/clipboard.writeText
// again immediately, which is what the owner saw as "many share requests."
// Keyed by action so tapping copy-code then copy-link a moment apart still
// both work -- only truly rapid repeats of the SAME action are dropped.
const _lastTapAt = {};
function rapidTapGuardOk(key){
  const now = Date.now();
  if (now - (_lastTapAt[key] || 0) < 700) return false;
  _lastTapAt[key] = now;
  return true;
}
// Owner: "think you can see closely how the copied link is, so the copy turns
// to tick."
// Copying confirms ITSELF, on the control that was tapped: the copy icon
// becomes a tick and a labelled button's text becomes "Copied", both reverting
// after a moment. Nothing interrupts.
//
// This is the right answer for copy specifically, and it replaces the alert
// card that copy briefly used. An alert has to be dismissed, and on the
// Referral screen -- where the whole point is to copy and get straight out to
// WhatsApp -- an OK tap between the member and sharing is friction for a result
// they can already see. Every other message in the app still uses the card;
// copy is the one action whose outcome is visible where it happened.
// The owner's own clipboard artwork, replacing the hand-drawn SVG: "l want the
// copy SVG icon to be replaced by that image l made myself." Cut out of the
// JPEG he sent by flood-filling the white PAGE inward from the border -- a
// global white->transparent would have punched holes in the clipboard's own
// white paper, the same trap the spin-wheel cutout hit. Height is set in CSS
// (.url-row .copy-ic img), not here, so the tile and the art stay in step.
var COPY_TICK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
  + 'stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.2 5.2L20 7"/></svg>';
function flashCopiedOne(btn){
  if (!btn) return;
  const isIconBtn = btn.classList.contains('copy-ic') || btn.classList.contains('mp-copybtn');
  // A copy while the flash is STILL RUNNING restarts it rather than being
  // ignored. It used to return early, which was harmless when each control
  // flashed alone but is a real fault now they are grouped: tapping the icon
  // ~1.5s after the button did nothing, and the tick then disappeared 300ms
  // later on the FIRST tap's timer -- so the second tap read as having failed.
  // The original content is kept from the first flash in _copyBefore, so a
  // restart can never capture 'Copied' (or the tick) as the thing to restore
  // and leave the control permanently stuck on it.
  if (btn._copyRevert) clearTimeout(btn._copyRevert);
  else btn._copyBefore = btn.innerHTML;
  btn.innerHTML = isIconBtn ? COPY_TICK : btn.classList.contains('pt-copy') ? 'Copied ✓' : 'Copied';
  btn.classList.add('copied');
  btn._copyRevert = setTimeout(() => {
    btn.innerHTML = btn._copyBefore;
    btn.classList.remove('copied');
    btn._copyRevert = null;
  }, 1800);
}
// Owner: "why when l copy link with the other icon and shows tick, the button
// which says copy invite link doesn't show copied, yet l wanted it to say it in
// all cases whether clicking copy icon or button."
//
// Two controls, ONE action: the icon and the labelled button on Referral copy
// the same link, so whichever is tapped, both have to acknowledge it. Only the
// tapped one used to, which reads as the other one not having worked.
//
// Grouped by an explicit `data-copy-group`, NOT by "flash everything nearby":
// copyText() is shared with the manual-pay screen's own copy buttons (account
// number, account name), which sit in one container and copy DIFFERENT text --
// a proximity rule would tick the account name when someone copied the number.
// Only controls that copy the same thing carry the same group.
function flashCopied(btn){
  const group = btn && btn.getAttribute && btn.getAttribute('data-copy-group');
  if (!group) return flashCopiedOne(btn);
  const all = document.querySelectorAll('[data-copy-group="' + group + '"]');
  for (let i = 0; i < all.length; i++) flashCopiedOne(all[i]);
}
function writeClipboard(text, btn){
  if (!navigator.clipboard) return notify('Could not copy');
  navigator.clipboard.writeText(text)
    .then(() => flashCopied(btn))
    // A failure has nothing visible to show for itself, so it still needs
    // saying -- and that is exactly what the alert card is for.
    .catch(() => notify('Could not copy'));
}
// The button is taken from the event rather than passed in by every call site:
// the markup already routes through onclick, so `this` is the control that was
// tapped, and no template needs editing to opt in.
window.copyText = function(text){
  if (!text || !rapidTapGuardOk('copy:' + text)) return;
  const btn = (typeof event !== 'undefined' && event && event.currentTarget)
    ? event.currentTarget : null;
  writeClipboard(text, btn);
};
// shareReferral() was here and is gone. Owner: "copying invite link just
// copys not sharing" -- the button is labelled COPY INVITE LINK and was
// opening the phone's share sheet instead, so it now goes through copyText()
// like the small copy icon directly above it.
//
// It was also broken in a way the label hid: the button called
// shareReferral() with NO argument, so the shared message read "...sign up
// with my link: undefined". Nobody would have noticed from inside the app --
// the wrong text only appeared after it had already been sent to someone.

// Rebuilt to the owner's Account mockup -- a profile card over a refinery
// photo (the account screen's own 'profilecard' image slot was removed by
// the owner -- see server.js's SNACK_IMAGE_SLOTS comment -- so the card
// falls back to the shared auth-hero photo via .acct-card's own
// --acct-card-image default) and a plain row list with coloured-circle SVG
// icons replacing the old settings list's coloured squares + Snack raster
// PNGs.
//
// Deliberately NOT built into this round: a per-member profile PHOTO upload
// (the mockup's camera badge) and phone-number editing (the mockup's pencil
// icon) -- both are real new backend features (per-member file storage; a
// changed phone re-derives the synthetic auth email, see phoneToEmail()'s
// own "must match server.js exactly" warning), not a visual swap, and
// nothing this session was asked to build them. The avatar here is a plain
// placeholder glyph until that's actually scoped. Same reasoning for the
// mockup's "Membership Level / VIP 1" card -- there is no tier system
// anywhere in this codebase (thresholds, benefits, what "View Benefits"
// would even show), so it is not invented here; flagged in CLAUDE.md.
// The red list icons of the My page, drawn as SVG.
var PT_MENU_IC = {
  bars: '<svg viewBox="-3 -3 30 30" aria-hidden="true"><path fill="currentColor" d="M3 21V9h4.2v12zm6.9 0V3h4.2v18zm6.9 0v-7.5H21V21z"/></svg>',
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2.5 5.5A1.5 1.5 0 0 1 4 4h16a1.5 1.5 0 0 1 1.5 1.5v.7L12 12.4 2.5 6.2z"/><path fill="currentColor" d="M2.5 8.3 12 14.5l9.5-6.2V18.5A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 10V7a5 5 0 0 1 10 0v3h1.2c.9 0 1.8.8 1.8 1.8v8.4c0 1-.9 1.8-1.8 1.8H5.8C4.9 22 4 21.2 4 20.2v-8.4C4 10.8 4.9 10 5.8 10zm2.2 0h5.6V7a2.8 2.8 0 0 0-5.6 0zM12 14.2a1.6 1.6 0 0 0-.8 3v1.6h1.6v-1.6a1.6 1.6 0 0 0-.8-3z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.8 3.6 5v6c0 5.4 3.6 9.7 8.4 11.2 4.8-1.5 8.4-5.8 8.4-11.2V5z"/><path fill="#fff" d="M12 4.7 6.1 7v4H12zM12 11h5.9c-.3 3.6-2.5 6.7-5.9 8.2z"/></svg>',
  card: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.2" y="5.2" width="17.6" height="13.6" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="3.2" y="9.6" width="17.6" height="3.3" fill="currentColor"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.5a1.5 1.5 0 0 1 1.5 1.5v.6c3 .7 4.8 3.2 4.8 6.2v3.6l1.9 2.7v.9H3.8v-.9l1.9-2.7v-3.6c0-3 1.8-5.5 4.8-6.2V4A1.5 1.5 0 0 1 12 2.5zM9.6 19.2h4.8a2.4 2.4 0 0 1-4.8 0z"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10.5 3h3v8.3l3-3 2.1 2.1L12 16.9 5.4 10.4l2.1-2.1 3 3z"/><path fill="currentColor" d="M4 19h16v2.4H4z"/></svg>',
  globe: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 12h18M12 2.8c2.8 2.6 4.2 5.7 4.2 9.2s-1.4 6.6-4.2 9.2c-2.8-2.6-4.2-5.7-4.2-9.2S9.2 5.4 12 2.8z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="7.6" r="1.4" fill="currentColor"/><path d="M12 10.8v6.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  auth: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.2" y="2.2" width="13.6" height="19.6" rx="2.7" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="10.4" r="3.7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8.4v2.2l1.6 1.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="18.1" r="1.2" fill="currentColor"/></svg>',
  tick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.8l4.4 4.4L19 7.4" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
};
function ptMenuRow(icon, label, fn, badge, note){
  return `<button type="button" class="pt-mrow" onclick="${fn}"><span class="ic">${PT_MENU_IC[icon]}</span><b>${label}</b>${note ? `<span class="pt-langnow" data-no-i18n style="margin-left:auto;margin-right:8px;font-size:13px;opacity:.65">${note}</span>` : ''}${badge ? `<em id="msgBadge"${mgUnread() ? '' : ' style="display:none"'}>${mgUnread()}</em>` : ''}<span class="ch">${PT_MENU_IC.chev}</span></button>`;
}
// The My page balances count up from zero to their figure each time the page is shown (a visit, or coming back from Balance Detail, Messages ...).
function ptCountUp(el, target, ms, from){
  if (!el) return;
  const f = Number(from) || 0, token = (el._cu = (el._cu || 0) + 1);
  el._to = Number(target) || 0; el.dataset.val = String(el._to);
  const fmt = el.dataset.plain ? ptMoneyPlain : vMoney2;   // Orders shows its figures without thousands commas
  const done = () => { el.textContent = fmt(el._to); delete el.dataset.counting; ptFitValues(); };
  if (el._to === f || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { done(); return; }
  el.dataset.counting = '1';
  const t0 = performance.now();
  const step = now => {
    if (el._cu !== token || !el.isConnected) return;
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    if (k >= 1) { done(); return; }
    el.textContent = fmt(Math.round((f + (el._to - f) * e) * 100) / 100);
    requestAnimationFrame(step);
  };
  el.textContent = vMoney2(f);
  requestAnimationFrame(step);
}
// A figure that changes while its page is open (a deposit lands, an earning is paid) runs up from what it showed to the new amount.
// A figure that is still counting just takes the new amount as its end point.
function ptSetMoney(el, target){
  if (!el) return;
  const to = Number(target) || 0;
  if (el.dataset.counting) { el._to = to; el.dataset.val = String(to); return; }
  if (el.dataset.val === undefined) { el.textContent = vMoney2(to); el.dataset.val = String(to); return; }
  if (Number(el.dataset.val) !== to) ptCountUp(el, to, 900, Number(el.dataset.val));
}
// The run-up from zero belongs to arriving on a page (a tab tap, or coming back from a page opened from it), not to every repaint of it.
var _ptCountOnPaint = '';
function ptCountMyBalances(){
  if (STATE.page !== 'account') return;
  const a = STATE.account || {};
  ptCountUp($('myBalance'), a.walletBalance, 1100);
  ptCountUp($('myIncome'), a.totalEarned, 1100);
}
async function renderAccount(){
  if (!STATE.account) return paintAccountFailed();
  const a = STATE.account || {};
  const st = STATE.settings || {};
  const op = Number(st.myBannerOpacity), bl = Number(st.myBannerBlur);
  const phone = localDigits(a.phone) ? (keepsLeadZero() ? localDigits(a.phone) : '0' + localDigits(a.phone).replace(/^0+/, '')) : (walletLocalPhone(a.phone) || formatPhoneDisplay(a.phone));
  const avatar = STATE.profileLogo ? `<img src="${esc(STATE.profileLogo)}" alt="" onerror="this.style.display='none'">` : '';
  const html = `
<div class="v-page pt-my">
  <section class="pt-mybanner">
    ${STATE.myBanner ? `<img class="pt-mysize" src="${esc(STATE.myBanner)}" alt="" style="opacity:${Number.isFinite(op) ? Math.min(100, Math.max(0, op)) / 100 : 1};filter:blur(${Number.isFinite(bl) ? Math.min(40, Math.max(0, bl)) : 0}px);transform:scale(${1 + (Number.isFinite(bl) ? Math.min(40, Math.max(0, bl)) : 0) / 160})">` : ''}
    <div class="pt-mid"><span class="pt-av">${avatar}</span><b>${esc(phone)}</b><i>VIP ${Number(a.vipLevel) || 0}</i></div>
    <div class="pt-mystat"><div><span>Solde</span><b id="myBalance" class="pt-fit">${esc(vMoney2(a.walletBalance))}</b></div><div><span>Revenu total</span><b id="myIncome" class="pt-fit">${esc(vMoney2(a.totalEarned))}</b></div></div>
  </section>
  <div class="pt-menu">
    ${ptMenuRow('bars', 'Balance Detail', "openTransactionStatement('all')")}
    ${ptMenuRow('mail', 'Messages', 'openMessagesSheet()', true)}
    ${ptMenuRow('lock', 'Login Password', 'openChangeLoginPasswordSheet()')}
    ${ptMenuRow('shield', 'Trade Password', 'openChangeTradePasswordSheet()')}
    ${gaMenuRowHtml()}
    ${ptMenuRow('card', 'Withdrawal account', 'openWalletSheet()')}
    ${ptMenuRow('bell', 'Gift Code', 'openChestSheet()')}
    ${ptMenuRow('down', 'APP Download', 'openDownloadPage()')}
    ${(REGION.languages || ['en', 'fr']).includes('fr') ? ptMenuRow('globe', 'Language', 'openLangSheet()', false, LANG === 'fr' ? 'Français' : 'English') : ''}
  </div>
  <button type="button" class="pt-logout" onclick="doLogout()">Déconnexion</button>
</div>`;
  $('pageHost').innerHTML = html;
  ptFitValues();
  if (_ptCountOnPaint === 'account') { _ptCountOnPaint = ''; ptCountMyBalances(); }
  else { const b1 = $('myBalance'), b2 = $('myIncome'); if (b1) b1.dataset.val = String(Number(a.walletBalance) || 0); if (b2) b2.dataset.val = String(Number(a.totalEarned) || 0); }
  // The unread count on the Messages row comes from the inbox; ask for it once per visit (never blocks the paint).
  api('/messages').then(r => { if (r.status === 'success') { STATE.messages = r.messages; updateMessageBadge(); } }).catch(() => {});
}
// The My page when the profile could not be read: the banner with its avatar, a dash and VIP0, "Failed to load profile" and a Retry pill (the owner's picture).
function paintAccountFailed(){
  const op = Number((STATE.settings || {}).myBannerOpacity), bl = Number((STATE.settings || {}).myBannerBlur);
  const avatar = STATE.profileLogo ? `<img src="${esc(STATE.profileLogo)}" alt="" onerror="this.style.display='none'">` : '';
  $('pageHost').innerHTML = `
<div class="v-page pt-my">
  <section class="pt-mybanner pt-mybad">
    ${STATE.myBanner ? `<img class="pt-mysize" src="${esc(STATE.myBanner)}" alt="" style="opacity:${Number.isFinite(op) ? Math.min(100, Math.max(0, op)) / 100 : 1};filter:blur(${Number.isFinite(bl) ? Math.min(40, Math.max(0, bl)) : 0}px);transform:scale(${1 + (Number.isFinite(bl) ? Math.min(40, Math.max(0, bl)) : 0) / 160})">` : ''}
    <div class="pt-mid"><span class="pt-av">${avatar}</span><b>–</b><i>VIP0</i></div>
    <div class="pt-myerr"><p>Failed to load profile</p><button type="button" onclick="retryLoad('account')">Retry</button></div>
  </section>
  <button type="button" class="pt-logout" onclick="doLogout()">Déconnexion</button>
</div>`;
}
// "+237 690 000 000" -- from whatever the server stored (690000000 / 237690000000 / +237690000000 all normalise).
// The dialling code is the region's; a 10-digit local number is grouped 2-2-2-2-2, a 9-digit one 3-3-3, anything else is printed whole.
function formatPhoneDisplay(phone){
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  const dc = dial();
  if (d.slice(0, dc.length) === dc && d.length > localLen()) d = d.slice(dc.length);
  if (!keepsLeadZero()) d = d.replace(/^0+/, '');
  const groups = d.length === 9 ? d.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')
    : d.length === 10 ? d.replace(/(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/, '$1 $2 $3 $4 $5') : d;
  return dialPlus() + ' ' + groups;
}

// Withdrawal accounts: a mobile wallet (a phone number): MTN or Orange.
function walShort(n){ return String(n || ''); }
function walProviders(){ return (REGION && Array.isArray(REGION.wallets) && REGION.wallets.length ? REGION.wallets : ['MTN Money', 'Orange Money']).slice(); }
function isMobileMoneyNetwork(network){ return walProviders().includes(network); }
function walFull(label){
  const t = String(label || '').trim().toLowerCase();
  if (!t) return '';
  return walProviders().find(p => p.toLowerCase() === t || walShort(p).toLowerCase() === t) || '';
}
function walNetwork(){ const inp = $('walProvider'); return inp ? (inp.dataset.network || walFull(inp.value)) : ''; }
window.openWalletSheet = async function(){
  openSheet('Bank Cards', '');
  renderWalletSheet();
  const r = await api('/bank/list');
  if (r.status === 'success') STATE.bankAccounts = r.accounts;
  else if (!Array.isArray(STATE.bankAccounts)) STATE.bankAccounts = [];
  if (_openSheetTitle === 'Bank Cards') paintWalletParts();
};
var BANK_CARD_MAX = 5;
// The dark card shows the active card, or the empty message while there is none.
function vWalletCardHtml(w){
  if (!w) return '<div class="pt-bcard empty"><b>No withdrawal accounts yet</b><span>Fill the form below to add one</span></div>';
  return `<div class="pt-bcard"><b class="n">${esc(w.network)}</b><b class="d">${esc(ptCardNumber(w))}</b><span class="h">Titulaire : ${esc(String(w.holder || '').toUpperCase())}</span></div>`;
}
function ptCardNumber(w){ const d = walletDestDisplay(w); return /^\d+$/.test(d) ? d.replace(/(\d{4})(?=\d)/g, '$1 ') : d; }
function ptMaskedCard(w){ const d = String(walletDestDisplay(w)); return d.length > 8 ? d.slice(0, 4) + ' **** ' + d.slice(-4) : d; }
function ptOtherCardsHtml(){
  const list = STATE.bankAccounts || [], cur0 = witSelectedWallet();
  const others = list.filter(a => !cur0 || a.id !== cur0.id);
  if (!others.length) return '';
  return `<h4 class="pt-oth">Autres comptes</h4>` + others.map(a => `<button type="button" class="pt-ocard" onclick="selectBankCard('${esc(a.id)}')"><span class="ic">\ud83d\udcb3</span><b>${esc(ptMaskedCard(a))}</b><i>${esc(a.network)}</i><em>${esc(String(a.holder || '').toUpperCase())}</em></button>`).join('');
}
window.selectBankCard = async function(id){
  if (!rapidTapGuardOk('bankcard:' + id)) return;
  const r = await post('/bank/select', { id });
  if (r.status !== 'success') return notify(r.message || 'Could not change the account');
  const fresh = await api('/bank/list');
  if (fresh.status === 'success') STATE.bankAccounts = fresh.accounts;
  if (_openSheetTitle === 'Bank Cards') paintWalletParts();
};
function walletLocalPhone(phone){
  let d = String(phone || '').replace(/\D/g, '');
  const dc = dial();
  if (d.slice(0, dc.length) === dc && d.length > localLen()) d = d.slice(dc.length);
  if (keepsLeadZero()) return d;
  d = d.replace(/^0+/, '');
  return d ? '0' + d : '';
}
// A wallet card's number is a phone number; any other number is shown exactly as it was saved.
function walletDestDisplay(w){ return w ? (isMobileMoneyNetwork(w.network) ? walletLocalPhone(w.phone) : String(w.phone || '')) : ''; }
function walProviderOptionsHtml(){
  return walProviders().map(p => `<button type="button" class="prov-opt" onclick="pickProvider('${esc(p)}')">${esc(walShort(p))}</button>`).join('');
}
// Only the cards and the counter: the typed fields are never touched.
function paintWalletParts(){
  const n = (STATE.bankAccounts || []).length;
  const box = $('walCardBox'); if (box) box.innerHTML = vWalletCardHtml(witSelectedWallet()) + ptOtherCardsHtml();
  const cnt = $('walCount'); if (cnt) cnt.textContent = n + '/' + BANK_CARD_MAX;
  const hc = $('sheetCount'); if (hc) { hc.textContent = String(n); hc.style.display = n ? 'flex' : 'none'; }
}
function renderWalletSheet(){
  $('sheetBody').innerHTML = `<div class="pt-bk">
    <div id="walCardBox"></div>
    <div class="pt-addh"><i></i><h3>Ajouter un compte de retrait</h3><span id="walCount">0/${BANK_CARD_MAX}</span></div>
    <label class="pt-fl-l" for="walProvider">Fournisseur</label>
    <div class="prov-pick" id="walProviderPick">
      <div class="pt-fbox"><span class="ic">🏦</span><input id="walProvider" type="text" autocomplete="off" placeholder="MTN Money" oninput="filterProviders()" onfocus="openProviderList()" onclick="openProviderList()"></div>
      <div class="prov-list" id="walProviderList">${walProviderOptionsHtml()}</div>
    </div>
    <label class="pt-fl-l" for="walPhone">Numéro de téléphone</label>
    <div class="pt-fbox"><span class="ic hash">#</span><input id="walPhone" type="text" inputmode="numeric" autocomplete="off" placeholder="Enter the wallet number" oninput="handleWalDestInput(this)"></div>
    <label class="pt-fl-l" for="walHolder">Titulaire</label>
    <div class="pt-fbox"><span class="ic">👤</span><input id="walHolder" type="text" maxlength="60" autocomplete="name" enterkeyhint="done" placeholder="Holder name"></div>
    <button class="pt-save" id="walSaveBtn" type="button" onclick="submitWallet()">Enregistrer le compte</button>
  </div>`;
  paintWalletParts();
  pickProvider('MTN Money');
}
window.openProviderList = function(){ const box = $('walProviderPick'); if (box) box.classList.add('open'); };
window.filterProviders = function(){
  const inp = $('walProvider'); if (!inp) return;
  if (inp.dataset.network) inp.dataset.lastNetwork = inp.dataset.network;   // remembered so pickProvider knows what was chosen before
  inp.dataset.network = '';
  const q = inp.value.trim().toLowerCase();
  document.querySelectorAll('#walProviderList .prov-opt').forEach(b => { b.style.display = !q || b.textContent.toLowerCase().includes(q) ? '' : 'none'; });
  openProviderList();
};
window.pickProvider = function(name){
  const inp = $('walProvider');
  const prev = inp ? (inp.dataset.network || inp.dataset.lastNetwork || '') : '';
  if (inp) { inp.value = walShort(name); inp.dataset.network = name; inp.dataset.lastNetwork = name; }
  // A phone number is never a bank account number (and the other way round): crossing between the two clears what was typed, and the box changes
  // between a number pad (Wave) and letters-and-digits.
  const dest = $('walPhone');
  if (dest) {
    const nowWallet = isMobileMoneyNetwork(name);
    dest.inputMode = nowWallet ? 'numeric' : 'text';
    dest.placeholder = 'Enter the wallet number';
    if (prev && isMobileMoneyNetwork(prev) !== nowWallet) dest.value = '';
  }
  const box = $('walProviderPick');
  if (box) box.classList.remove('open');
  document.querySelectorAll('#walProviderList .prov-opt').forEach(b => { b.style.display = ''; });
};
window.handleWalDestInput = function(el){
  if (isMobileMoneyNetwork(walNetwork())) { sanitizePhoneInput(el); return; }
  // A bank account number is letters and digits only (what the server accepts); anything else typed is dropped as it is typed.
  if (/[^A-Za-z0-9]/.test(el.value)) el.value = el.value.replace(/[^A-Za-z0-9]/g, '');
};
// Tapping anywhere else closes it, the way a real picker behaves. Bound once
// on the document rather than per-render so repainting the panel cannot leave
// duplicate listeners behind.
document.addEventListener('click', function(e){
  const box = document.getElementById('walProviderPick');
  if (box && box.classList.contains('open') && !box.contains(e.target)) box.classList.remove('open');
});
window.submitWallet = async function(){
  const network = walNetwork();
  const phone = $('walPhone').value;
  const holder = $('walHolder').value.trim();
  if (!network || !String(phone).trim() || !holder) return notify('Please fill in all fields');
  if ((STATE.bankAccounts || []).length >= BANK_CARD_MAX) return notify('You can save up to ' + BANK_CARD_MAX + ' withdrawal accounts.');
  if (String(phone).replace(/\D/g, '').length < localLen()) return notify('Enter a valid wallet phone number.');
  const btn = $('walSaveBtn');
  btn.disabled = true;
  const r = await post('/bank/save', { holder, network, phone });
  btn.disabled = false;
  if (r.status !== 'success') return notify(r.message || 'Could not save your account.');
  return finishWalletSave();
};
// Tail of a successful /bank/save.
async function finishWalletSave(){
  const fresh = await api('/bank/list');
  STATE.bankAccounts = fresh.status === 'success' ? fresh.accounts : (STATE.bankAccounts || []);
  notify('Saved');
  if (_openSheetTitle === 'Bank Cards') {
    ['walProvider', 'walPhone', 'walHolder'].forEach(id => { const el = $(id); if (el) { el.value = ''; if (el.dataset) { el.dataset.network = ''; el.dataset.lastNetwork = ''; } } });
    pickProvider('MTN Money');
    paintWalletParts();
  }
}
// ── NOTIFY DIALOG (Notify.dc.html) ──
// The app-wide validation alert: dimmed backdrop, amber warning triangle,
// message, one pill OK. Replaces notify() for anything the member must
// acknowledge before continuing (toast is still used for confirmations
// that need no acknowledgement, e.g. "Copied", "Wallet saved").
// `onClose` lets a caller do something once the member has acknowledged the
// dialog -- used by the insufficient-balance path to send them to Deposit.
// It is one-shot and cleared on close, so a later plain notify() can never
// inherit a stale callback.
var PT_NOTICE_BAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10.2"/><path d="M8.7 8.7l6.6 6.6M15.3 8.7l-6.6 6.6"/></svg>';
var PT_NOTICE_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10.2"/><path d="M7.9 12.4l2.9 2.9 5.4-5.8"/></svg>';
var _notifyOnClose = null;
var _notifyTimer = null;
function dismissNotify(){
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  $('notifyBg').classList.remove('show');
  _notifyOnClose = null;
}
window.notify = function(message, onClose){
  $('notifyMsg').textContent = String(message || '');
  // Good news gets the circled tick, everything else the circled cross (the owner's refusal notice).
  const good = /réussi|succès|✓|copié|enregistré|terminé|effectué|envoyé|soumis|modifié|changé|en cours de traitement|mis à jour|réclamé|débloqué|lié|ajouté à votre portefeuille|configuré|échangé|utilisé/i.test(String(message || '')) && !/ pas |n'est pas|n'a pas|échec|échoué|impossible|insuffisant|invalide|incorrect|erroné|déjà|statut modifié|liez|ajoutez|besoin|obligatoire|manquant|trop de/i.test(String(message || ''));
  const ic = $('notifyIc');
  if (ic) { ic.innerHTML = good ? PT_NOTICE_OK : PT_NOTICE_BAD; ic.className = 'notify-ic ' + (good ? 'ok' : 'err'); }
  _notifyOnClose = typeof onClose === 'function' ? onClose : null;
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  $('notifyBg').classList.add('show');
  // The notice goes away by itself (it fades and shrinks out); a tap outside the card closes it sooner.
  const stay = 2500;   // every notice stays 2.5 seconds, whatever its length (owner)
  // A notice that carries a follow-up ("redirecting to deposit...") runs it when it closes, by itself or by a tap outside.
  _notifyTimer = setTimeout(() => { _notifyTimer = null; closeNotify(); }, stay);
};
window.closeNotify = function(){
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  $('notifyBg').classList.remove('show');
  const fn = _notifyOnClose;
  _notifyOnClose = null;
  if (fn) fn();
};

// The Help dialog (Home "Help Me", My "Help Me"): the two contact links the
// admin already sets -- Channel = the Telegram group, Service = Telegram
// customer service -- in a centred dialog.


// ── TRANSACTION STATEMENT ──
// One professional statement surface. Categories stay horizontal at the top;
// no balance hero, avatar discs, record cards or separate deposit/withdraw/
// earnings screens.
var _statementCat = 'all';
var _statementShown = 10;
function statementCategoryMatch(cat, t){
  if (cat === 'withdraw') return t.type === 'withdraw';
  if (cat === 'income') return t.type !== 'withdraw' && recordsRowAmount(t) > 0;
  if (cat === 'expense') return t.type !== 'withdraw' && recordsRowAmount(t) < 0;
  return true;
}
function statementDescription(t){
  if (t.type === 'deposit') return 'Deposit';
  if (t.type === 'withdraw') return 'Withdraw';
  if (t.type === 'cashback') return 'Daily Earnings';
  if (t.type === 'commission') return 'Commission';
  if (t.type === 'promocode') return 'Treasure Chest';
  if (t.type === 'order_gift' || t.type === 'app_claim') return 'Treasure Chest';   // the owner: a received gift is the same record as a Gift Code win
  if (t.type === 'checkin') return 'Daily Check-in';
  if (t.type === 'referral_target') return 'Referral Reward';
  if (t.type === 'welcome_bonus') return 'Welcome Bonus';
  if (t.type === 'team_reward') return 'Team Reward';
  if (t.type === 'mission_salary') return 'Team Reward';
  if (t.type === 'mission_deposit_reward') return 'Mission Reward';
  if (t.type === 'admin_credit') return 'Deposit';
  if (t.type === 'invest' || t.type === 'investment') return 'Purchase';
  if (t.type === 'investment_refund') return 'Refund';
  return 'Transaction';
}
// The pill under a row: orange while it is still moving, green once paid,
// red when it failed. A finished credit shows a plain blue description line
// instead (the screens do the same for "Daily Earnings").
function statementChip(t){
  // A deposit is "Online Deposit" once it is paid and stays "Pending Deposit" in every other case, a failed or abandoned payment included (owner: never "Failed").
  if (t.type === 'deposit') {
    const dep = String(t.status || '').toLowerCase();
    return /pend|process|await|initiating|creating|sending|fail|declin|reject|cancel|error|expire|timeout|unpaid/.test(dep) || !dep ? { text: 'Pending Deposit', cls: 'wait' } : { text: 'Online Deposit', cls: '' };
  }
  // The words in a free-text description only describe a deposit or a withdrawal; on a credit or a gift they are the admin's note.
  const describes = t.type === 'deposit' || t.type === 'withdraw';
  const raw = String(t.status || '').toLowerCase() + (describes ? ' ' + String(t.description || '').toLowerCase() : '');
  if (/fail|declin|reject|cancel|error/.test(raw)) return { text: 'Failed', cls: 'bad' };
  if (/pend|process|await|initiating|creating|sending/.test(raw)) return { text: t.type === 'deposit' ? 'Pending Deposit' : t.type === 'withdraw' ? 'Processing Payment' : 'Pending', cls: 'wait' };
  if (t.type === 'withdraw') return { text: 'Paid', cls: 'ok' };
  return null;
}
function statementAmountText(t){
  const amt = recordsRowAmount(t);
  return (amt < 0 ? '-' : '+') + vMoney2(Math.abs(amt));
}
// The small emoji in front of a record (the owner's Balance Detail shows one for the Treasure Chest row) and the word after the time.
var PT_REC_ICON = { promocode: '\ud83c\udf8f', order_gift: '\ud83c\udf8f', app_claim: '\ud83c\udf8f', deposit: '\ud83d\udce5', admin_credit: '\ud83d\udce5', withdraw: '\ud83d\udce4', cashback: '\ud83d\udcb0', commission: '\ud83e\udd1d', team_reward: '\ud83c\udfc6', mission_salary: '\ud83c\udfc6', invest: '\ud83d\uded2', investment: '\ud83d\uded2' };
var PT_REC_NOKIND = ['invest', 'investment', 'investment_refund', 'cashback'];
var PT_REC_KIND = { deposit: 'Deposit', admin_credit: 'Deposit', withdraw: 'Withdraw', commission: 'Team', team_reward: 'Team', mission_salary: 'Team' };
function statementDayKey(t){
  const pad = n => String(n).padStart(2, '0');
  const ms = t.createdAt ? new Date(t.createdAt).getTime() : NaN;
  if (Number.isFinite(ms)) { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; }
  const m = String(t.date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[2]}/${m[1]}/${m[3]}` : String(t.date || '');
}
function statementClock(t){
  const pad = n => String(n).padStart(2, '0');
  const ms = t.createdAt ? new Date(t.createdAt).getTime() : NaN;
  if (Number.isFinite(ms)) { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  return String(t.time || '').slice(0, 5);
}
function renderStatement(){
  const body = $('statementBody');
  if (!body) return;
  const all = (STATE.transactions || []).filter(t => statementCategoryMatch(_statementCat, t));
  if (!all.length) { body.innerHTML = _recordsLoadFailed && !(STATE.transactions || []).length ? loadFailHtml('records') : '<div class="pt-norec">No records</div>'; return; }
  const groups = []; const idx = {};
  all.forEach(t => { const k = statementDayKey(t); if (!(k in idx)) { idx[k] = groups.length; groups.push({ k, rows: [] }); } groups[idx[k]].rows.push(t); });
  body.innerHTML = groups.map(g => `
    <div class="pt-day"><i></i><b>${esc(g.k)}</b><span>${g.rows.length} ${g.rows.length > 1 ? 'lignes' : 'ligne'}</span></div>
    <article class="pt-rec"><div class="pt-rec-in">${g.rows.map(t => {
      const amt = recordsRowAmount(t);
      const chip = statementChip(t);
      const kind = chip ? chip.text : (PT_REC_KIND[t.type] || (PT_REC_NOKIND.indexOf(t.type) >= 0 ? '' : 'Other'));   // a purchase shows only its time
      return `<div class="pt-rec-row"><span class="ic">${PT_REC_ICON[t.type] || '\ud83e\uddfe'}</span>
        <div class="m"><b>${esc(statementDescription(t))}</b><small>${esc(statementClock(t))}${kind ? ` \u00b7 <em class="${chip ? chip.cls : ''}">${esc(kind)}</em>` : ''}</small></div>
        <span class="a ${amt < 0 ? 'out' : 'in'}">${esc(statementAmountText(t))}</span></div>`;
    }).join('')}</div></article>`).join('');
}
window.switchStatementCategory = function(cat){
  if (!['all','income','expense','withdraw'].includes(cat)) return;
  _statementCat = cat; _statementShown = 10;
  const tabs = $('statementTabs');
  if (tabs) tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.cat === cat));
  renderStatement();
};
window.openTransactionStatement = async function(cat){
  _statementCat = ['all','income','expense','withdraw'].includes(cat) ? cat : 'all';
  _statementShown = 10;
  const hadCache = Array.isArray(STATE.transactions);
  const bal = (STATE.account && STATE.account.walletBalance) || 0;
  openSheet('Balance Detail', `
    <div class="pt-rb"><span>Solde actuel</span><b id="recBalance">${esc(vMoney2(bal))}</b></div>
    <div class="pt-rtabs" id="statementTabs">
      ${[['all','All'],['income','Income'],['expense','Expense'],['withdraw','Withdraw']].map(([k, l]) => `<button data-cat="${k}" class="${_statementCat === k ? 'on' : ''}" onclick="switchStatementCategory('${k}')">${l}</button>`).join('')}
    </div>
    <div id="statementBody"></div>`);
  $('sheetBg').classList.add('v-rec-page');
  if (hadCache) renderStatement();
  else $('statementBody').innerHTML = '<div class="list-loading">' + NAV_LOADER + '</div>';
  const r = await api('/transactions');
  if (r.status === 'success') {
    STATE.transactions = r.transactions;
    STATE.transactionsTruncated = !!r.truncated;
    _recordsLoadFailed = false;
  } else if (!hadCache) {
    STATE.transactions = [];
    _recordsLoadFailed = true;
  }
  if (_openSheetTitle === 'Balance Detail') renderStatement();
};
// Compatibility for post-withdraw flows and any stale call sites.
window.openBalanceRecordSheet = function(tab){
  const cat = tab === 'deposit' ? 'deposit' : tab === 'withdraw' ? 'withdraw' : 'all';
  return openTransactionStatement(cat);
};

// ── MESSAGES (MessagesList.dc.html / Messages.dc.html) ──
// Real inbox, backed by /messages (admin-authored broadcasts) with per-
// member read state. Snow has no equivalent -- see CLAUDE.md.
window.openMessagesSheet = async function(){
  const hadCache = Array.isArray(STATE.messages);
  openSheet('Messages', '<div id="msgBody"></div>');
  $('sheetBg').classList.add('v-rec-page');
  if (hadCache) renderMessagesList();
  else $('msgBody').innerHTML = '<div class="list-loading">' + NAV_LOADER + '</div>';
  const r = await api('/messages');
  if (r.status === 'success') { STATE.messages = r.messages; _messagesLoadFailed = false; }
  else if (!hadCache) { STATE.messages = []; _messagesLoadFailed = true; }
  if (_openSheetTitle === 'Messages') renderMessagesList();
  updateMessageBadge();
};
// Laid out like the Balance Detail records: one striped card per date, the
// date above it, and every message shown in full inside its card -- opening
// Messages is all it takes, there is no second tap on each message.
function renderMessagesList(){
  const box = $('msgBody');
  if (!box) return;
  const list = STATE.messages || [];
  if (!list.length) { box.innerHTML = _messagesLoadFailed ? loadFailHtml('messages') : '<div class="pt-norec">Aucun message</div>'; return; }
  const groups = []; const idx = {};
  list.forEach(m => { const k = statementDayKey(m); if (!(k in idx)) { idx[k] = groups.length; groups.push({ k, rows: [] }); } groups[idx[k]].rows.push(m); });
  box.innerHTML = groups.map(g => `
    <div class="pt-day"><i></i><b>${esc(g.k)}</b><span>${g.rows.length} ${g.rows.length === 1 ? 'message' : 'messages'}</span></div>
    <article class="pt-rec"><div class="pt-rec-in">${g.rows.map(m => `<div class="pt-msg${m.read ? '' : ' new'}">
      <div class="h"><b>${esc(m.title || '')}</b><small>${esc(statementClock(m))}</small></div>
      ${m.body ? `<p>${esc(m.body)}</p>` : ''}
      ${m.hasImage ? `<div class="im"><img src="${esc(API_BASE + '/public/message-image/' + encodeURIComponent(m.id))}" alt="" loading="lazy" onerror="this.parentNode.style.display='none'"></div>` : ''}
    </div>`).join('')}</div></article>`).join('');
  markMessagesShownRead(list);
}
// Everything on the screen has been seen: mark the unread ones read in one call.
function markMessagesShownRead(list){
  const ids = list.filter(m => !m.read && m.id).map(m => m.id);
  if (!ids.length) return;
  list.forEach(m => { m.read = true; });
  updateMessageBadge();
  post('/messages/read', { messageIds: ids.slice(0, 100) }).catch(() => {});
}
window.openMessageDetail = async function(index){
  const m = (STATE.messages || [])[index];
  if (!m) return;
  $('msgDetail').innerHTML = `
    <button class="xbtn" onclick="closeMessageDetail()" aria-label="Close">${MGI.x}</button>
    <div class="head">
      <span class="av"></span>
      <div>
        <h2>${esc(m.title || '')}</h2>
        <div class="date">${esc(m.date || '')} ${esc(m.time || '')}</div>
      </div>
    </div>
    <div class="ln"></div>
    ${m.body ? `<div class="content">${esc(m.body)}</div>` : ''}
    ${m.hasImage ? `<img class="mimg" src="${esc(API_BASE + '/public/message-image/' + encodeURIComponent(m.id))}" alt="" onerror="this.style.display='none'">` : ''}`;
  // Its own history entry, mirroring openSheet(). Without one, the phone Back
  // button consumed the Messages SHEET's entry instead and tore the list down
  // while leaving this popup floating over nothing -- the same "it won't go
  // away" the nav tap showed, by a different route. replaceState when it is
  // somehow already open, for openSheet()'s reason: stacking two entries for
  // one visible popup breaks the NEXT Back press as well.
  const detailWasOpen = $('msgDetailBg').classList.contains('show');
  $('msgDetailBg').classList.add('show');
  if (detailWasOpen) history.replaceState({ msgDetail: true }, '', '');
  else history.pushState({ msgDetail: true }, '', '');
  if (m.read) return;
  m.read = true;
  renderMessagesList();
  updateMessageBadge();
  await post('/messages/read', { messageId: m.id });
};
// The X goes through history too, so the popup has exactly ONE way to close
// and Back and the X cannot drift apart. popstate below does the actual
// hiding; the direct removal is only for a state that is not ours (nothing
// reaches it today, but a missing entry must still close the popup rather
// than trap the member behind it).
window.closeMessageDetail = function(){
  if (history.state && history.state.msgDetail) { history.back(); return; }
  $('msgDetailBg').classList.remove('show');
};
// Deliberate no-op (owner: "remove notification bell ... svgs in top right
// everywhere"). This used to paint an unread dot onto the top bar's bell
// button; that button no longer exists on ANY screen -- Messages is now
// reached from Account's own row list instead (acctRowHtml(ICONS.bell,
// ..., 'Messages', ..., 'openMessagesSheet()')), which has nowhere
// sensible to keep a live badge dot from every screen the way the top bar
// did. Kept as a callable no-op rather than deleted, since every call
// site (5+ spots across deposit/withdraw completion, page renders) would
// otherwise need its own guard -- same precedent as maybeShowAnnouncement()
// elsewhere in this file after its own feature was removed.
function updateMessageBadge(){
  const n = mgUnread();
  const dot = $('msgDot');
  if (dot) { dot.textContent = n > 99 ? '99+' : String(n); dot.style.display = n ? '' : 'none'; }
  const tile = $('msgBadge');
  if (tile) { tile.textContent = n > 99 ? '99+' : String(n); tile.style.display = n ? '' : 'none'; }
}

function vPwBox(id, placeholder, pin){
  return `<div class="pt-pbox"><input id="${id}" type="password" placeholder="${esc(placeholder)}"${pin ? ' inputmode="numeric" maxlength="6" autocomplete="one-time-code"' : ' autocomplete="off"'} oninput="ptPwClear()"></div>`;
}
window.ptPwClear = function(){ const e = $('ptPwErr'); if (e) e.textContent = ''; };
function ptPwError(msg){ const e = $('ptPwErr'); if (e) e.textContent = msg; }
window.openChangeLoginPasswordSheet = function(){
  openSheet('Change Login Password', `<div class="pt-pw">
    <label for="lpOld">Old Password</label>${vPwBox('lpOld', 'Enter old password')}
    <label for="lpNew">Nouveau mot de passe</label>${vPwBox('lpNew', 'Enter new password')}
    <label for="lpNew2">Confirmez le nouveau mot de passe</label>${vPwBox('lpNew2', 'Confirm New Password')}
    <p class="pt-pwerr" id="ptPwErr"></p>
    <div class="pt-pwbtns"><button type="button" class="no" onclick="closeSheet()">Cancel</button><button type="button" id="lpSaveBtn" onclick="submitLoginPasswordChange()">Changer le mot de passe</button></div>
  </div>`);
};
window.submitLoginPasswordChange = async function(){
  const oldPass = $('lpOld').value;
  const newPass = $('lpNew').value;
  const confirm = $('lpNew2').value;
  if (!oldPass || !newPass || !confirm) return ptPwError('Please fill in all fields.');
  if (!newPass || newPass.length < 6) return notify('Your new password must be at least 6 characters.');
  if (newPass !== confirm) return notify('The two new passwords do not match.');
  if (newPass === oldPass) return notify('Your new password must be different from the old one.');
  const btn = $('lpSaveBtn');
  btn.disabled = true;
  try {
    await window.fbChangePassword(phoneToEmail((STATE.account || {}).phone), oldPass, newPass);
    // The member stays signed in (the server keeps this session). If the phone was told to remember the login, the remembered password is
    // replaced by the new one, so the next sign-in fills the right password instead of the old one.
    try { if (localStorage.getItem('snack_remembered') === '1') storeCredentialIfPossible(phoneToEmail((STATE.account || {}).phone), newPass, (STATE.account || {}).phone); } catch (_) {}
    btn.disabled = false;
    // Changing the password signs the member out (every session ends): they sign in again with the new password, their number already filled in.
    const phoneKept = (STATE.account || {}).phone;
    closeSheet({ fromAction: true });
    await window.doLogout();
    try { const pi = $('loginPhone'); const local = localDigits(phoneKept); if (pi && local) pi.value = '0' + local.replace(/^0+/, ''); } catch (_) {}
    notify('Login password changed. Please log in with your new password.');
  } catch (e) {
    btn.disabled = false;
    // fbErrMsg's wrong-credential copy names the phone number, which only
    // makes sense on the login screen -- here the only thing that can be
    // wrong is the old password itself.
    const code = e && e.code || '';
    notify(code === 'auth/invalid-credential' || code === 'auth/wrong-password'
      ? 'That is not your current login password.'
      : fbErrMsg(e));
  }
};

// ── CHANGE TRADE PASSWORD (ChangePassword.dc.html) ──
// The 6-digit PIN that confirms withdrawals. Snack uses 6 digits where Snow
// used 5 -- server.js validates the same length on /account/transaction-pin/change.
window.openChangeTradePasswordSheet = function(){
  // An account with no Trade Password yet is asked only for the new one.
  const first = (STATE.account || {}).hasTradePin === false;
  openSheet('Change Trade Password', `<div class="pt-pw">
    ${first ? '' : `<label for="tpOld">Old Password</label>${vPwBox('tpOld', 'Entrez l\'ancien mot de passe', true)}`}
    <label for="tpNew">Nouveau mot de passe</label>${vPwBox('tpNew', 'Enter new password', true)}
    <label for="tpNew2">Confirmez le nouveau mot de passe</label>${vPwBox('tpNew2', 'Confirm New Password', true)}
    <p class="pt-pwerr" id="ptPwErr"></p>
    <div class="pt-pwbtns one"><button type="button" id="tpSaveBtn" onclick="submitTradePasswordChange()">Changer le mot de passe</button></div>
  </div>`);
};
window.submitTradePasswordChange = async function(){
  const first = (STATE.account || {}).hasTradePin === false;
  const oldPin = first ? '' : $('tpOld').value.trim();
  const newPin = $('tpNew').value.trim();
  const confirm = $('tpNew2').value.trim();
  if ((!first && !oldPin) || !newPin || !confirm) return ptPwError('Please fill in all fields.');
  if (!first && !/^\d{6}$/.test(oldPin)) return notify('Enter your current 6-digit trade password.');
  if (!/^\d{6}$/.test(newPin)) return notify('Your new trade password must be exactly 6 digits.');
  if (newPin !== confirm) return notify('The two new trade passwords do not match.');
  if (!first && newPin === oldPin) return notify('Your new trade password must be different from the old one.');
  const btn = $('tpSaveBtn');
  btn.disabled = true;
  const r = await post('/account/transaction-pin/change', first ? { newPin } : { oldPin, newPin });
  btn.disabled = false;
  if (r.status !== 'success') return notify(r.message || 'Could not change your trade password.');
  if (STATE.account) STATE.account.hasTradePin = true;
  closeSheet({ fromAction: true });
  notify(first ? 'Trade password saved' : 'Trade password changed');
};

// ── GOOGLE AUTHENTICATOR (the second step of every withdrawal; compulsory unless the owner switches the rule off) ──
// Owner: "after the Trade Password, one has to put in the authenticator code; one has to enable it; one downloads Google Authenticator."
// The SERVER decides whether a code is needed (it reads the account); this page only turns it on and off. The secret is made by the server, shown here
// once as a link, a setup key and a picture drawn on this phone (the vendored qrcode-generator): it is never sent to any outside service.
var _ga = { view: 'loading', setup: null, codes: null, status: null, action: '', forWithdraw: false, amount: '' };
// COMPULSORY (owner: "make it compulsory ... if he had not, he has to download and do the process"). The SERVER refuses a withdrawal from a member who has not
// set it up; the app only tells them first and takes them there (their amount is kept for when they come back).
// Admin > Settings is the switch of the WHOLE feature (owner: "if I toggle this off, even the category of Google Authenticator in the user panel should go away"):
// off = no Google Authenticator row on the My page, no code asked at a withdrawal, from anybody. authRequiredToWithdraw() is that switch.
function authRequiredToWithdraw(){ return (STATE.settings || {}).requireTwofaToWithdraw !== false; }
function witNeedsAuthSetup(){ return authRequiredToWithdraw() && !!STATE.account && STATE.account.twofaEnabled !== true; }
// The My page row: drawn only while the feature is on, and added / taken away in place when the setting changes while the page is open (the live settings
// check calls patchAuthRow; it never repaints the page).
function gaMenuRowHtml(){ return authRequiredToWithdraw() ? ptMenuRow('auth', 'Google Authenticator', 'openAuthenticatorSheet()').replace('<button ', '<button data-ga-row="1" ') : ''; }
function patchAuthRow(){
  const menu = document.querySelector('.pt-menu'); if (!menu) return;
  const row = menu.querySelector('[data-ga-row]'), want = authRequiredToWithdraw();
  if (!want && row) row.remove();
  else if (want && !row) {
    const t = document.createElement('div'); t.innerHTML = gaMenuRowHtml(); const el = t.firstElementChild; if (!el) return;
    const after = [...menu.children].find(b => /Mot de passe de transaction/.test(b.textContent || ''));
    if (after) after.after(el); else menu.appendChild(el);
  }
}
var GA_PLAY = 'https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2';
var GA_STORE = 'https://apps.apple.com/app/google-authenticator/id388497605';
// The authenticator reads the phone's own clock: when that is more than 20 seconds away from the server's, its codes cannot match.
function gaClockSecs(){ return Math.round(Math.abs(_ptSkewMs) / 1000); }
function gaClockWarning(){
  const off = gaClockSecs();
  return off > 20 ? `<p class="pt-ga-warn">Your phone's clock is about ${off} seconds away from the real time, so authenticator codes will not match. Turn on automatic date and time in your phone settings.</p>` : '';
}
function gaCodeBox(id, placeholder, any){
  return `<div class="pt-pbox"><input id="${id}" type="text" ${any ? 'maxlength="11" inputmode="text" autocapitalize="characters"' : 'maxlength="6" inputmode="numeric"'} placeholder="${esc(placeholder)}" autocomplete="one-time-code" autocorrect="off" spellcheck="false" data-lpignore="true" data-1p-ignore oninput="ptPwClear()"></div>`;
}
// The setup picture: one SVG path of the dark squares, drawn here with a 4-square white border, so a camera can read it.
function ptQrSvg(text){
  if (typeof qrcode !== 'function') return '';
  const q = qrcode(0, 'L'); q.addData(String(text)); q.make();
  const n = q.getModuleCount(), quiet = 4, size = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) { let c = 0; while (c < n) { if (q.isDark(r, c)) { let e = c; while (e < n && q.isDark(r, e)) e++; d += 'M' + (c + quiet) + ' ' + (r + quiet) + 'h' + (e - c) + 'v1h-' + (e - c) + 'z'; c = e; } else c++; } }
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Image de configuration pour Google Authenticator" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
function gaOffHtml(){
  const hero = `<h2>Google Authenticator is required</h2><p>${_ga.forWithdraw ? 'You need it before you can withdraw. ' : ''}After your Trade Password, every withdrawal also asks for a 6-digit code from Google Authenticator. Setup takes about two minutes.</p>`;
  return `<section class="pt-ga-card pt-ga-hero"><span class="pt-ga-badge">${PT_MENU_IC.auth}</span>${hero}</section>
  <section class="pt-ga-card"><div class="pt-ga-step"><i>1</i><div><b>Download Google Authenticator</b><span>A free app from Google. Install it on your phone first.</span></div></div>
    <div class="pt-ga-stores"><a href="${GA_PLAY}" target="_blank" rel="noopener">Google Play</a><a href="${GA_STORE}" target="_blank" rel="noopener">App Store</a></div></section>
  <section class="pt-ga-card"><div class="pt-ga-step"><i>2</i><div><b>Enter your Trade Password</b><span>This confirms it is really you.</span></div></div>
    <div class="pt-ga-form">${vPwBox('gaPin', 'Enter trade password', true)}<p class="pt-pwerr" id="ptPwErr"></p>
    <button type="button" class="pt-ga-btn" id="gaStartBtn" onclick="gaStart()">Continuer</button></div></section>${gaClockWarning()}`;
}
function gaSetupHtml(){
  const s = _ga.setup || {}, groups = String(s.secret || '').match(/.{1,4}/g) || [], key = groups.slice(0, 4).join(' ') + '<br>' + groups.slice(4).join(' ');   // two tidy lines of four groups (base32 letters and digits only, nothing to escape)
  return `<section class="pt-ga-card"><div class="pt-ga-step"><i>1</i><div><b>Add this account to Google Authenticator</b><span>Choose the method that suits you.</span></div></div>
    <a class="pt-ga-btn" href="${esc(s.otpauth)}">Ouvrir Google Authenticator</a>
    <p class="pt-ga-note">If nothing opens, install the app first (Google Play or App Store), then use the setup key below.</p>
    <p class="pt-ga-or"><span>or type the setup key</span></p>
    <div class="pt-ga-key" id="gaKey">${key}</div>
    <button type="button" class="pt-ga-btn line" onclick="copyText('${esc(s.secret)}')">Copy the key</button>
    <p class="pt-ga-note">In the app, tap <b>+</b>, then <b>Enter a setup key</b>. Account: ${esc(s.issuer)}. Key type: <b>Time-based</b>.</p>
    <p class="pt-ga-or"><span>ou scannez l'image</span></p>
    <div class="pt-ga-qr" id="gaQr"></div>
    <p class="pt-ga-note">Scan it with Google Authenticator on another phone or a tablet.</p></section>
  <section class="pt-ga-card"><div class="pt-ga-step"><i>2</i><div><b>Enter the 6-digit code</b><span>Google Authenticator now shows a 6-digit code for ${esc(s.issuer)}. Enter it here to finish.</span></div></div>
    <div class="pt-ga-form">${gaCodeBox('gaCode', 'Type the 6-digit code')}<p class="pt-pwerr" id="ptPwErr"></p>
    <button type="button" class="pt-ga-btn" id="gaConfirmBtn" onclick="gaConfirm()">Activer</button>
    <button type="button" class="pt-ga-btn line" onclick="gaCancel()">Cancel</button></div></section>${gaClockWarning()}`;
}
function gaCodesHtml(){
  const codes = _ga.codes || [];
  return `<section class="pt-ga-card pt-ga-hero"><span class="pt-ga-badge on">${PT_MENU_IC.tick}</span><h2>Google Authenticator is on</h2><p>Save your backup codes now.</p></section>
  <section class="pt-ga-card"><b class="pt-ga-h">Vos codes de secours</b>
    <p class="pt-ga-note left">If you lose your phone, one of these codes lets you withdraw once. Each code works only once. They are shown only now: write them down or copy them and keep them safe.</p>
    <div class="pt-ga-codes">${codes.map(c => `<span>${esc(c)}</span>`).join('')}</div>
    <button type="button" class="pt-ga-btn line" onclick="copyText('${esc(codes.join('  '))}')">Copier tous les codes</button>
    <button type="button" class="pt-ga-btn" onclick="gaCodesDone()">I have saved them</button></section>`;
}
function gaOnHtml(){
  const st = _ga.status || {}, left = Number(st.backupLeft) || 0;
  return `<section class="pt-ga-card pt-ga-hero"><span class="pt-ga-badge on">${PT_MENU_IC.tick}</span><h2>Google Authenticator is on</h2>${st.enabledAt ? `<p>Turned on ${esc(joinedStamp(st.enabledAt))}</p>` : ''}</section>
  <section class="pt-ga-card"><p class="pt-ga-line">Every withdrawal asks for your Trade Password and a 6-digit code from Google Authenticator.</p>
    <p class="pt-ga-line"><b>Codes de secours restants :</b> ${left} sur 8</p>${left <= 2 ? '<p class="pt-ga-warn">You are running low on backup codes. Make new ones.</p>' : ''}
    <button type="button" class="pt-ga-btn line" onclick="gaManage('codes')">Nouveaux codes de secours</button>
    <button type="button" class="pt-ga-btn" onclick="gaManage('off')">Disable</button></section>${gaClockWarning()}`;
}
function gaManageHtml(){
  const off = _ga.action === 'off';
  return `<section class="pt-ga-card"><b class="pt-ga-h">${off ? 'Turn off Google Authenticator' : 'Make new backup codes'}</b>
    <p class="pt-ga-note left">${off ? 'You will not be able to withdraw until you set Google Authenticator up again.' : 'Your old backup codes stop working as soon as the new ones are made.'}</p>
    <div class="pt-ga-form"><label for="gaPin">Mot de passe de transaction</label>${vPwBox('gaPin', 'Enter trade password', true)}
    <label for="gaCode">Authenticator code</label>${gaCodeBox('gaCode', '6-digit code or backup code', true)}<p class="pt-pwerr" id="ptPwErr"></p>
    <button type="button" class="pt-ga-btn" id="gaDoBtn" onclick="gaDoManage()">${off ? 'Turn Off' : 'Make New Codes'}</button>
    <button type="button" class="pt-ga-btn line" onclick="gaBack()">Cancel</button></div></section>${gaClockWarning()}`;
}
function gaDisabledHtml(){
  return `<section class="pt-ga-card pt-ga-hero"><span class="pt-ga-badge">${PT_MENU_IC.auth}</span><h2>Google Authenticator is switched off</h2><p>It is not needed right now. Withdrawals ask only for your Trade Password.</p></section>`;
}
function gaPaint(){
  const host = $('gaBody'); if (!host) return;
  const v = _ga.view;
  host.innerHTML = v === 'loading' ? '<div class="mg-nomem">Loading...</div>'
    : v === 'error' ? '<div class="v-empty" onclick="gaLoad()">Could not load. Tap to retry.</div>'
    : v === 'disabled' ? gaDisabledHtml()
    : v === 'off' ? gaOffHtml() : v === 'setup' ? gaSetupHtml() : v === 'codes' ? gaCodesHtml() : v === 'manage' ? gaManageHtml() : gaOnHtml();
  if (v === 'setup') { const q = $('gaQr'); if (q) q.innerHTML = ptQrSvg((_ga.setup || {}).otpauth); }
  $('sheetBg').scrollTop = 0;
}
async function gaLoad(){
  _ga.view = 'loading'; gaPaint();
  const r = await api('/account/2fa/status');
  if (r.stale || !$('gaBody')) return;
  if (r.status !== 'success') { _ga.view = 'error'; return gaPaint(); }
  _ga.status = r; if (STATE.account) STATE.account.twofaEnabled = r.enabled === true;
  if (r.available === false) { if (STATE.settings) STATE.settings.requireTwofaToWithdraw = false; patchAuthRow(); _ga.view = 'disabled'; return gaPaint(); }   // the owner switched the feature off
  if (r.enabled && _ga.forWithdraw) return gaReturnToWithdraw();   // it was already on (the app held an old copy of the account): nothing to set up
  _ga.view = r.enabled ? 'on' : 'off'; gaPaint();
}
window.openAuthenticatorSheet = function(opts){
  _ga = { view: 'loading', setup: null, codes: null, status: null, action: '', forWithdraw: !!(opts && opts.forWithdraw), amount: (opts && opts.amount) || '' };
  openSheet('Google Authenticator', '<div class="pt-ga" id="gaBody"></div>');
  gaLoad();
};
window.gaStart = async function(){
  const pin = ($('gaPin').value || '').trim();
  if (!/^\d{6}$/.test(pin)) return ptPwError('Enter your 6-digit Trade Password.');
  const btn = $('gaStartBtn'); btn.disabled = true;
  const r = await post('/account/2fa/start', { pin });
  if (r.stale) return;
  if ($('gaStartBtn')) $('gaStartBtn').disabled = false;
  if (r.status !== 'success') {
    if (r.code === 'TWOFA_ALREADY_ON') return gaLoad();
    return ptPwError(r.message || 'Could not start. Please try again.');
  }
  _ga.setup = r; _ga.view = 'setup'; gaPaint();
};
window.gaConfirm = async function(){
  const code = ($('gaCode').value || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return ptPwError('Enter the 6-digit code from Google Authenticator.');
  const btn = $('gaConfirmBtn'); btn.disabled = true;
  const r = await post('/account/2fa/confirm', { code });
  if (r.stale) return;
  if ($('gaConfirmBtn')) $('gaConfirmBtn').disabled = false;
  if (r.status !== 'success') {
    if (r.code === 'TWOFA_NO_SETUP') { _ga.setup = null; _ga.view = 'off'; gaPaint(); return notify(r.message); }
    return ptPwError((r.message || 'Could not turn it on.') + (r.code === 'TWOFA_INVALID' && gaClockSecs() > 20 ? ` Your phone's clock is about ${gaClockSecs()} seconds off.` : ''));
  }
  if (STATE.account) STATE.account.twofaEnabled = true;
  _ga.setup = null; _ga.codes = r.backupCodes || []; _ga.view = 'codes'; gaPaint();
};
window.gaCodesDone = function(){ _ga.codes = null; if (_ga.forWithdraw) return gaReturnToWithdraw(); gaLoad(); };
// Set up from the Withdraw button: back to the Withdraw page with the amount that was typed, and the member can go on (Trade Password, then the code).
function gaReturnToWithdraw(){
  const amount = _ga.amount || '';
  _ga.forWithdraw = false;
  openWithdrawSheet();
  const f = $('witAmount'); if (f && amount) { f.value = amount; syncWithdrawReceiveAmt(); }
  notify('Google Authenticator setup done. You can withdraw now.');
}
// Tapping Withdraw without it: say why (the usual notice), then open the set-up page, unless the member has already left the Withdraw page.
function gaRequiredNotice(){
  const amount = $('witAmount') ? $('witAmount').value : '';
  notify('Google Authenticator is required to withdraw. Set it up first.', () => {
    if (_openSheetTitle !== 'Withdraw') return;
    openAuthenticatorSheet({ forWithdraw: true, amount });
  });
}
window.gaCancel = function(){ _ga.setup = null; _ga.view = 'off'; gaPaint(); };
window.gaManage = function(action){ _ga.action = action; _ga.view = 'manage'; gaPaint(); };
window.gaBack = function(){ _ga.view = 'on'; gaPaint(); };
window.gaDoManage = async function(){
  const off = _ga.action === 'off';
  const pin = ($('gaPin').value || '').trim(), code = ($('gaCode').value || '').trim();
  if (!/^\d{6}$/.test(pin)) return ptPwError('Enter your 6-digit Trade Password.');
  if (!code) return ptPwError('Enter the 6-digit code from Google Authenticator, or a backup code.');
  const btn = $('gaDoBtn'); btn.disabled = true;
  const r = await post(off ? '/account/2fa/disable' : '/account/2fa/backup-codes', { pin, code });
  if (r.stale) return;
  if ($('gaDoBtn')) $('gaDoBtn').disabled = false;
  if (r.status !== 'success') return ptPwError(r.message || 'Could not finish. Please try again.');
  if (off) { if (STATE.account) STATE.account.twofaEnabled = false; _ga.view = 'off'; gaPaint(); return notify('Google Authenticator is switched off'); }
  _ga.codes = r.backupCodes || []; _ga.view = 'codes'; gaPaint();
};

// ── TREASURE CHEST (Chest.dc.html / ChestSuccess.dc.html) ──
// The bouncing chest on Home opens this full screen: glowing ring, bouncing
// chest artwork, key field, OPEN CHEST. A valid key flashes the green
// full-screen win state with the amount won and the new balance.
window.openChestSheet = function(){
  openSheet('Gift Code', `<div class="pt-gc">
    <section class="pt-gchero"><span class="pt-gcbox" aria-hidden="true">🎁</span><h2>Mystery gift code</h2><p>One free exchange per day</p></section>
    <section class="pt-gcform"><label for="chestKey">Gift code key</label>
      <div class="pt-gcin"><span>🗝️</span><input id="chestKey" type="text" placeholder="${esc(((STATE.settings || {}).giftCodeHint) || 'Saisissez le code cadeau (T-XXXX)')}" maxlength="14" autocapitalize="characters" autocomplete="off" spellcheck="false" oninput="this.value=this.value.toUpperCase()"></div>
      <button class="pt-gcgo" id="chestOpenBtn" type="button" onclick="submitChestKey()">Utiliser un code cadeau</button>
      <p class="pt-gchint">The result animation shows after the exchange</p></section>
    <div class="pt-gcrec"><i></i><h3>Reward history</h3></div>
    <p class="pt-gcnone" id="gcRecords">Plus d'enregistrements</p>
  </div>`);
  $('sheetBg').classList.add('pt-pale-head');
  ptGiftCodeRecords();
};
// The member's own earlier redemptions, from the ledger rows already held (promocode credits).
function ptGiftCodeRecords(){
  const rows = (STATE.transactions || []).filter(t => t.type === 'promocode');
  const box = $('gcRecords'); if (!box) return;
  if (!rows.length) return;
  box.className = 'pt-gcl';   // the same box (it keeps its id), so the next win can fill it again
  box.innerHTML = rows.slice(0, 20).map(t => `<div><span>${esc(statementDayKey(t))} ${esc(statementClock(t))}</span><b>+${esc(vMoney2(t.amount))}</b></div>`).join('');
}
window.submitChestKey = async function(){
  // No case-forcing here -- /redeem matches case-insensitively via
  // codeLower now, so whatever case the member typed or pasted reaches
  // the server unchanged and still resolves to the same code.
  const raw = ($('chestKey').value || '').trim();
  if (!raw) return notify('Please enter the gift code');
  const btn = $('chestOpenBtn');
  btn.disabled = true; btn.textContent = 'Opening...';
  const r = await post('/redeem', { code: raw });
  btn.disabled = false; btn.textContent = 'Redeem Gift Code';
  if (r.status !== 'success') return notify(r.message || 'Wrong gift code');
  // Owner: "why does the congratulations card delay to appear when one has
  // claimed treasure code." Because it used to wait on TWO more round trips
  // after the redeem itself -- /account and the transactions cache -- purely
  // to print "New Balance". On a phone on mobile data with the backend cold,
  // that is seconds of nothing happening after a successful claim, which
  // reads as a failure.
  //
  // The credit is already confirmed by the time we are here, and the new
  // balance is simple arithmetic on a figure the app already holds, so the
  // card can open NOW. `walletBalance` comes back from /redeem itself where
  // the deployed backend sends it; the sum is the fallback for a backend
  // that has not been redeployed yet.
  const before = Number((STATE.account || {}).walletBalance) || 0;
  const reward = Number(r.reward) || 0;
  const after = Number.isFinite(Number(r.walletBalance)) && r.walletBalance !== null
    ? Number(r.walletBalance) : before + reward;
  if (STATE.account) STATE.account.walletBalance = after;
  // The win card from the owner's screenshot: Congratulations!, You won, the
  // amount, the new balance and COLLECT, over the blurred Treasure Chest page.
  $('chestKey').value = '';
  ptWinDialog(reward, after);
  // Now catch the app up in the background.
  refreshAfterWin().then(() => { if (_openSheetTitle === 'Gift Code') ptGiftCodeRecords(); });
};
// The two network refreshes a win needs. Deliberately not awaited by its
// caller -- the toast above already told the member it worked, so nothing
// on screen is waiting on either result.
async function refreshAfterWin(){
  try {
    const acc = await api('/account');
    if (acc.status === 'success') STATE.account = acc.account;
    await refreshTransactionsCache();
    if (STATE.page === 'home') renderHome();
    if (STATE.page === 'account') renderAccount();
  } catch (_) { /* STATE.account is already correct from the redeem response */ }
}

// Shared by every full-screen overlay (sheets, the announcement dialog, the
// gift-code modal, confirm dialogs) that needs to stop the page behind it
// from moving while it's open. Locking body.style.overflow alone isn't
// enough -- <html> (document.documentElement), not <body>, is the actual
// CSSOM "scrolling element" in standards mode, so a forceful drag/overscroll
// could still shift the whole layout viewport with only body locked,
// letting the fixed bottom-nav bar peek in at the edge during the bounce
// (owner: "when l scroll or force scroll the withdrawal screen it shows
// some bits of bottom navigation"). Locking both closes that gap.
function lockBodyScroll(){
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
}
function unlockBodyScroll(){
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
}

// ── SHEETS ──
// Tracks which sheet's content is currently showing in the one shared
// #sheetBody -- every deferred (post-await) repaint in a sheet's own open*
// function should check this, not merely "does #sheetBody exist" (it
// always does, it's a static element whose innerHTML just gets replaced).
// See openWithdrawSheet/openWalletSheet.
var _openSheetTitle = null;
// Used by showPage()'s deferred maybeShowAnnouncement() call to check whether
// the member has since opened a sheet or a confirm dialog on top of Home
// while the announcement's own wait was still in flight -- none of those
// are page navigations (STATE.page stays 'home' throughout), so
// _openSheetTitle alone isn't enough on its own.
// 30000 -> 30,000 (thousands separators for whole amounts printed inside a sentence); anything that is not a plain number is left as it is.
function isAnyOverlayOpen(){
  return !!(_openSheetTitle
    || ($('msgDetailBg') && $('msgDetailBg').classList.contains('show'))
    || ($('notifyBg') && $('notifyBg').classList.contains('show'))
    || ($('confirmBg') && $('confirmBg').classList.contains('show'))
    // The announcement dialog itself, now that it's real again -- so a
    // second trigger (e.g. Withdraw closing right after Deposit already
    // opened it) can't stack a second announcement on top of the first.
    || ($('annBg') && $('annBg').classList.contains('show')));
}
// Owner: "when you logout and login again, the system freezes and no
// scrolling... only if you go back to homescreen and scroll so other pages
// scroll too" -- root-caused, not guessed at: maybeAnnounceOnEntry() fires
// the announcement dialog on every login (see its own comment below), which
// calls lockBodyScroll(); right around the same moment, bootFromNetwork()
// also fires a "Login successful" notify() toast. If the member closes the
// announcement WHILE that toast is still in its ~1.4s auto-dismiss window,
// closeAnnouncement() (and closeConfirm(), the same shape of bug) checked
// isAnyOverlayOpen() -- which counts a visible toast as "something is still
// in front" -- and skipped unlockBodyScroll() entirely. Nothing ever
// retries the unlock afterward, so document.documentElement/body stay
// permanently stuck at overflow:hidden (the app's real scroll mechanism --
// #pageHost/#app have no scroller of their own) for the rest of that
// session, on every page, until something else happens to call
// unlockBodyScroll() unconditionally (e.g. actually opening and closing a
// sheet, which is why visiting a page that involves one can look like it
// "fixes" things). Confirmed live: reproduced the exact toast-still-
// showing race against a real lockBodyScroll()/closeAnnouncement() pair and
// watched the unlock get silently skipped.
//
// The actual bug is isAnyOverlayOpen() answering two different questions
// with one check: "is there something else visible I shouldn't stack a new
// dialog on top of" (notifyBg/msgDetailBg are legitimately relevant there)
// vs. "is a REAL scroll lock still legitimately held" (notifyBg/msgDetailBg
// never call lockBodyScroll() at all, so a toast merely being visible must
// never be a reason to withhold unlockBodyScroll()). This narrower check
// answers only the second question.
function isScrollLockOverlayOpen(){
  return !!(_openSheetTitle
    || ($('confirmBg') && $('confirmBg').classList.contains('show'))
    || ($('annBg') && $('annBg').classList.contains('show')));
}

// Owner, superseding the earlier "fires when closing Deposit/Withdraw/Wallet
// back to Home" rule: "the dialog should appear when one also clicks back to
// home ie from assets to home, from network to home, and account to home, so
// remove those existing of from withdrawal, from deposit to home." The
// trigger is now a bottom-nav PAGE transition, not a sheet closing -- fires
// only when the tab just left is Assets, Network or Account and the tab just
// entered is Home. Deposit/Withdraw/Wallet are sheets, not STATE.page values
// (STATE.page stays 'home' the whole time one is open), so they were never
// part of this rule to begin with once the old sheet-based mechanism was
// removed -- nothing extra needed excluding them.
// Back on Home it waits for the page to appear first, briefly (as Cookie's does while its page loads), so the dialog never jumps in on top of a half-drawn page.
var _annNavTimer = null;
// The last Home icon finishes popping at 0.195 s delay + 0.36 s = 0.555 s; the dialog opens right then, never before.
var PT_ANN_AFTER_ICONS = 720;   // Snack: the loader (about 0.65 s) comes first, then the welcome dialog
function maybeAnnounceAfterHomeNav(prevPage, prevSheet){
  const fromSheet = prevSheet === 'Deposit' || prevSheet === 'Withdraw';   // the Home icon tapped while Deposit / Withdraw is open
  if (!fromSheet && ['assets', 'promo', 'network', 'salary', 'account'].indexOf(prevPage) === -1) return;
  if (isAnyOverlayOpen()) return;         // something else is already in front
  clearTimeout(_annNavTimer);
  _annNavTimer = setTimeout(() => {
    if (STATE.page !== 'home' || isAnyOverlayOpen()) return;   // left Home again, or something opened meanwhile
    maybeShowAnnouncement();
  }, PT_ANN_AFTER_ICONS);   // the Home icons pop first, then the dialog opens over them (a visit from another tab as much as a return from Deposit / Withdraw)
}
// Owner: the dialog also comes when Back is pressed on Deposit or Withdraw (the arrow in the page's header or the phone's Back button), like Cookie's.
// Only a plain Back: a sheet that closes itself after a submitted deposit/withdrawal, or because a tab was tapped, does not call this.
function maybeAnnounceAfterSheetBack(title){
  if (title !== 'Deposit' && title !== 'Withdraw') return;
  clearTimeout(_annNavTimer);
  // The Home icons pop in first (about 0.6 s), then the dialog opens over them.
  _annNavTimer = setTimeout(() => { if (!isAnyOverlayOpen()) maybeShowAnnouncement(); }, PT_ANN_AFTER_ICONS);
}
// Owner: "l also wanted the dialog to show when on every visit ie logging in
// again, registration like that." A second, independent trigger alongside
// the bottom-nav one above -- fires once, right after the loading screen
// comes down on login OR a fresh registration, from both places that ever
// happens (enterApp()'s cache-hit instant-boot path and bootFromNetwork()'s
// full-boot path). Not folded into maybeAnnounceAfterHomeNav() itself: that
// one deliberately requires a REAL prevPage of assets/network/account, which
// is never true on a fresh app entry (STATE.page is unset at that point), so
// this needed its own call rather than trying to make the nav-check pass.
function maybeAnnounceOnEntry(loaderGoing){
  if (isAnyOverlayOpen()) return;
  // The loader is still up (it stays 2.5 s): do nothing yet -- when it comes down, hideLoadingScreen() replays the Home icons and calls this again, so the
  // icons animate first and the dialog opens right after them, never under the loader.
  const ls = $('loadingScreen');
  if (!loaderGoing && ls && ls.style.display !== 'none') { _annAfterLoader = true; clearTimeout(_annNavTimer); return; }
  // Opening the app: the Home icons pop in first, then the dialog opens over them. The opening cover (our normal loader) is up for about 0.65 s and fades out over ~0.3 s,
  // so the dialog waits for that too (start-up loader, then OUR loader, then the dialog).
  clearTimeout(_annNavTimer);
  _annNavTimer = setTimeout(() => { if (!isAnyOverlayOpen()) maybeShowAnnouncement(); }, PT_ANN_AFTER_ICONS + 240);
}
// A sheet's `title` is also its IDENTITY (the live refresh asks "is the Bank Cards sheet still open?"), so the callers keep passing the short internal name and only
// what is PRINTED in the header is French.
var SHEET_LABELS = {
  'About Us': 'About Us', 'Balance Detail': 'Balance Detail', 'Bank Cards': 'Withdrawal accounts', 'Change Login Password': 'Change login password',
  'Change Trade Password': 'Change Trade Password', 'Deposit': 'Deposit', 'Download App': "Download app", 'Gift Code': 'Gift Code',
  'Google Authenticator': 'Google Authenticator', 'Messages': 'Messages', 'Order Gifts': 'Order gifts', 'Withdraw': 'Withdraw'
};
function sheetLabel(title){ const s = String(title == null ? '' : title); return SHEET_LABELS[s] || s; }
function openSheet(title, bodyHtml){
  dismissNotify();
  $('sheetBg').classList.remove('v-rec-page', 'mg-nohead', 'mg-chest-page', 'pt-pale-head');
  document.body.dataset.sheet = ({ 'Order Gifts': 'gifts', 'Download App': 'download', 'About Us': 'about', 'Deposit': 'deposit', 'Withdraw': 'withdraw' })[title] || '';
  $('sheetTitle').textContent = sheetLabel(title);
  const hc = $('sheetCount'); if (hc) hc.style.display = 'none';
  $('sheetBody').innerHTML = bodyHtml;
  // Withdraw's empty-state "Add withdrawal account" link opens Withdrawal
  // Accounts FROM WITHIN the already-open Withdraw sheet -- both render into
  // this same shared overlay, so without this check a second history entry
  // stacks on top of the first for what looks like one continuously-open
  // sheet. A single Back tap (or the X button) then only unwound the newest
  // entry, closing the whole overlay in one tap instead of returning to
  // Withdraw, and left a stale extra entry behind that broke the NEXT Back
  // press too. Replacing the entry in place when a sheet is already open
  // keeps stack depth at 1 regardless of how many sheets got chained, so
  // one Back/X tap always does exactly one consistent thing: close.
  const alreadyOpen = $('sheetBg').classList.contains('show');
  // A page opens at its top, not wherever the previous page was scrolled to (they share this one overlay).
  if (!alreadyOpen) $('sheetBg').scrollTop = 0;
  $('sheetBg').classList.add('show');
  document.body.classList.add('sheet-open');
  _openSheetTitle = title;
  if (alreadyOpen) history.replaceState({ sheet: title }, '', '');
  else history.pushState({ sheet: title }, '', '');
  lockBodyScroll();
}
// opts.fromAction/opts.navigating used to gate whether closing a sheet could
// trigger the announcement dialog (a submitted withdrawal, a recharge
// handing over to its result modal, or a tab tap all had to suppress it).
// The announcement no longer fires from a sheet closing at all -- see
// maybeAnnounceAfterHomeNav() -- so both flags are now inert; left on their
// call sites rather than stripped out of several submit-button paths for a
// purely cosmetic cleanup. opts.keepHistory is the one flag this function
// still reads.
window.closeSheet = function(opts){
  const wasOpen = $('sheetBg').classList.contains('show');
  const wasTitle = _openSheetTitle;
  $('sheetBg').classList.remove('show');
  document.body.classList.remove('sheet-open'); document.body.dataset.sheet = '';
  unlockBodyScroll();
  _openSheetTitle = null;
  if (_aboutScrollObserver) { _aboutScrollObserver.disconnect(); _aboutScrollObserver = null; }
  // opts.keepHistory: the caller is retiring several overlay entries itself
  // with one history.go(-n) -- see showPage(). Only that caller sets it.
  if (!(opts && opts.keepHistory) && history.state && history.state.sheet) history.back();
  if (wasOpen && !(opts && opts.navigating)) replayPageIn();   // coming back to the page underneath: it appears again, like a tab change
  if (wasOpen && !(opts && opts.navigating)) ptCountMyBalances();   // back on My: the balances count up again
  if (wasOpen && !opts) maybeAnnounceAfterSheetBack(wasTitle);
};
// ── The Back button and pop-up dialogs ──
// Sheets and the message popup own a history entry, so Back closes them. The other dialogs (Buy confirm, Help, the
// announcement, the win card, the Download card) used not to, and Back with one of them open walked the member out
// of the app. Now each pushes ONE entry when it opens; Back closes the dialog and stays. When a dialog is closed
// with its own button its entry is removed a moment later (not at once: a page opened right after the close pushes
// its own entry, and a back() queued before that push would remove the wrong one); an entry that outlives its
// dialog is skipped over by the popstate handler below, so Back never "does nothing".
var _dlgIgnorePop = false, _dlgFromPop = false, _dlgCleanTimer = null;
function anyDialogOpen(){
  return !!(($('confirmBg') && $('confirmBg').classList.contains('show'))
    || ($('annBg') && $('annBg').classList.contains('show')));
}
function _dlgIgnore(){ _dlgIgnorePop = true; setTimeout(() => { _dlgIgnorePop = false; }, 700); }
function resetOverlayState(){
  document.body.classList.remove('sheet-open');
  // A session that ends (or a logout) takes every popup with it: the Buy confirm, Help, announcement, download and the win card used to stay
  // on top of the Login screen (the win card even showed the previous member's New Balance).
  ['confirmBg', 'annBg'].forEach(id => { const el = $(id); if (el) el.classList.remove('show'); });
  const win = $('ptClaimBg'); if (win) win.remove();
  const gw = $('ptWinBg'); if (gw) gw.remove();            // the Gift Code win card (it shows the New Balance)
  const pin = $('pinBg'); if (pin) pin.classList.remove('show');   // the Trade Password dialog
  const tp = $('totpBg'); if (tp) tp.classList.remove('show');     // the authenticator code dialog
  _openSheetTitle = null; _withdrawSubmitting = false;
  try { if (_mp.stage) { const k = localStorage.getItem(WV_RESUME_KEY); mpCloseRoot(); _mp.pushed = 0; if (k) localStorage.setItem(WV_RESUME_KEY, k); } } catch (_) {}   // the payment pages go with the session; where the member was is kept for the next sign-in
}
function dlgOpened(){
  if (_dlgCleanTimer) { clearTimeout(_dlgCleanTimer); _dlgCleanTimer = null; }
  if (history.state && history.state.dlg) history.replaceState({ dlg: 1 }, '', '');
  else history.pushState({ dlg: 1 }, '', '');
}
function dlgClosed(){
  if (_dlgFromPop) return;   // Back already took its entry away
  if (_dlgCleanTimer) clearTimeout(_dlgCleanTimer);
  _dlgCleanTimer = setTimeout(() => {
    _dlgCleanTimer = null;
    if (!anyDialogOpen() && history.state && history.state.dlg) { _dlgIgnore(); history.back(); }
  }, 400);
}
function closeTopDialog(){
  _dlgFromPop = true;
  try {
    if ($('confirmBg') && $('confirmBg').classList.contains('show')) closeConfirm();
    else if ($('annBg') && $('annBg').classList.contains('show')) closeAnnouncement();
  } finally { _dlgFromPop = false; }
}
// A tap on the edge of a text box (its padding or the currency sign beside the figure) focuses the box's input too.
document.addEventListener('click', (e) => {
  const box = e.target.closest && e.target.closest('.v-pbox,.v-pin,.v-amtrow,.v-uline');
  if (!box || e.target.closest('button,a,input,select,textarea')) return;
  const inp = box.querySelector('input'); if (inp) inp.focus();
});
window.addEventListener('popstate', (ev) => {
  if (_dlgIgnorePop) { _dlgIgnorePop = false; return; }       // the removal of a leftover dialog entry: nothing to close
  if (anyDialogOpen()) { closeTopDialog(); return; }            // Back closes the dialog and stays where it is
  // The message detail sits ON TOP of the Messages sheet and carries its own
  // history entry, so unwinding it closes just the popup and lands back on
  // the sheet's entry -- the list is still open behind it, which is what
  // Back should do from a popup opened out of a list. Returning here is what
  // keeps the teardown below from taking the list with it.
  if ($('msgDetailBg') && $('msgDetailBg').classList.contains('show')) {
    $('msgDetailBg').classList.remove('show');
    try { snCover('list', true); } catch (_) {}   // back to the list: the loader shows, like every page change
    return;
  }
  // The phone's own Back button, which never goes through closeSheet()
  // directly.
  const _backTitle = $('sheetBg').classList.contains('show') ? _openSheetTitle : null;
  $('sheetBg').classList.remove('show');
  document.body.classList.remove('sheet-open'); document.body.dataset.sheet = '';
  unlockBodyScroll();
  _openSheetTitle = null;
  maybeAnnounceAfterSheetBack(_backTitle);
  if (_backTitle) { replayPageIn(); ptCountMyBalances(); try { snCover(snKind(STATE.page), false); } catch (_) {} }   // the phone's Back button brings the page back the same way the arrow does
  if (_aboutScrollObserver) { _aboutScrollObserver.disconnect(); _aboutScrollObserver = null; }
  // Landed on an entry whose dialog is already closed: step over it so one Back is one visible step.
  if (ev && ev.state && ev.state.dlg) { _dlgIgnore(); history.back(); }
});

// About page: an admin-authored ordered list of text/image blocks (see
// /public/about-content), rendered as an article and revealed block-by-
// block as the member scrolls (owner: "whenever one scrolls down, images
// and words I placed show animation").
let _aboutScrollObserver = null;


// Owner: "make daily checkin to reset at 00:00 not 24hrs" -- reverts back to
// a calendar-midnight (EAT, UTC+3) daily reset instead of Round 87's rolling
// 24h cooldown. STATE.account.lastCheckinAt is still the real epoch-ms
// timestamp server.js already returns -- only the "when does the cooldown
// lift" math changes, from "+24h" to "the next EAT midnight after
// lastCheckinAt's own calendar day." The live "Available in HH:MM:SS"
// countdown (same startCheckinCountdown() ticking pattern
// startPlanCountdowns() already uses on My Products) is kept -- it now
// counts down to that real midnight instant instead of a moving +24h target.
// The region's own clock offset, not Kampala's -- "resets at midnight" has
// to mean midnight where the member lives. Mirrors tzOffMs() in server.js.

// Self-terminating, same idiom as startPlanCountdowns(): the tick just stops
// itself once #checkinBtn's countdown attribute is gone (sheet closed or
// re-rendered), no separate close-hook needed. Once the cooldown genuinely
// reaches zero, flips the button live to its claimable state -- no manual
// refresh/reopen needed to see the app catch up.
var _checkinCountdownTimer = null;


function recordsRowAmount(t){
  if (t.displayAmount !== undefined && t.displayAmount !== null) return Number(t.displayAmount) || 0;
  if ((Number(t.amount) || 0) === 0 && t.description && (t.type === 'deposit' || t.type === 'withdraw')) {
    // The currency label the SERVER wrote into this description, which is
    // the member's own region's -- "UGX" for Uganda, "KES" for Kenya. Any
    // 2-to-6-letter label is accepted rather than only the region's current
    // one, so a row written before an admin relabelled the currency still
    // reads. Fixed "UGX" here would have made every non-Ugandan row show 0.
    const m = String(t.description).match(/\b[A-Z]{2,6}\s*([\d,]+(?:\.\d+)?)/);
    if (m) {
      const parsed = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(parsed)) return t.type === 'withdraw' ? -parsed : parsed;
    }
  }
  return Number(t.amount) || 0;
}

// Recharge: the amount goes to the Wave payment pages (see the WAVE PAYMENT PAGES section below).
window.openDepositSheet = function(){
  const s = STATE.settings || {};
  if (s.depositAvailable === false) return notify('Deposits are not available right now.');
  openDepositFormSheet();
};
var _depChosenAmount = 0;
function openDepositFormSheet(){
  const s = STATE.settings || {};
  const min = Number(s.minDeposit) || 0;
  const chipAmts = Array.from(new Set((STATE.products || []).map(p => Number(p.price) || 0).filter(p => p >= min && p > 0))).sort((a, b) => a - b).slice(0, 6);
  _depChosenAmount = chipAmts.length ? chipAmts[0] : 0;
  const note = t => `<div class="pt-note">${t}</div>`;
  openSheet('Deposit', `<div class="pt-dep">
    <div class="pt-chips" id="depChips">${chipAmts.map(a => `<button type="button" class="dep-chip pt-chip${a === _depChosenAmount ? ' sel' : ''}" data-amt="${a}" onclick="pickDepositAmount(${a})">${a}</button>`).join('')}</div>
    <div class="pt-avail">Disponible :<b>${esc(vMoney2((STATE.account || {}).walletBalance))}</b></div>
    <div class="pt-amt"><span>${esc(cur())}</span><input id="depAmount" type="text" inputmode="numeric" maxlength="9" value="${_depChosenAmount || ''}" placeholder="${min || ''}" oninput="this.value=this.value.replace(/[^0-9]/g,'');syncDepositQuickAmt()" name="pt_amount" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-lpignore="true" data-1p-ignore></div>
    <button class="pt-pay" id="depSubmitBtn" type="button" onclick="submitDeposit()">Payer <b id="depPayAmt">${esc(numGroup(_depChosenAmount, true))}</b></button>
    <div class="pt-notes">
      ${note('Minimum deposit amount: ' + esc(cur()) + ' ' + esc(numGroup(min, false)))}
      ${note('Funds are usually credited within 1-10 minutes after payment')}
      ${note('Please complete your payment in time to avoid order expiration')}
      ${note('Please do not transfer to any account not designated by the platform')}
    </div>
  </div>`);
  ptCountPay();
}
// The Pay button's amount always RUNS to its new figure (live, like Cookie's): from 0 when Deposit opens, and from what it shows to the new amount whenever one is
// typed or picked. A new amount while it is still running continues from the figure on screen.
function ptPayTo(to, ms){
  const el = $('depPayAmt'); if (!el) return;
  to = Number(to) || 0;
  const shown = Number.isFinite(el._cv) ? el._cv : (parseMoneyInput(el.textContent) || 0), token = (el._cp = (el._cp || 0) + 1);
  if (shown === to || !ms || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { el._cv = to; el.textContent = numGroup(to, true); return; }
  const t0 = performance.now();
  const step = now => {
    if (el._cp !== token || !el.isConnected) return;
    const k = Math.min(1, (now - t0) / ms), v = k >= 1 ? to : Math.round(shown + (to - shown) * (1 - Math.pow(1 - k, 3)));
    el._cv = v; el.textContent = numGroup(v, true);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function ptCountPay(){
  const el = $('depPayAmt'); if (!el) return;
  el._cv = 0; el.textContent = numGroup(0, true);
  ptPayTo(_depChosenAmount, 1000);
}
window.pickDepositAmount = function(amt){
  const el = $('depAmount');
  if (el) el.value = amt;
  syncDepositQuickAmt();
};
function syncDepositQuickAmt(){
  // Deposit.dc.html's own chip grid (#depChips/.dep-chip) is the only chip
  // row left. The second branch here highlighted the older .quick-amt row on
  // the two "Recharge" screens, and both of those screens are gone.
  const val = parseMoneyInput(($('depAmount') || {}).value);
  _depChosenAmount = val;
  ptPayTo(val || 0, 450);
  const chips = $('depChips');
  if (chips) chips.querySelectorAll('.dep-chip').forEach(btn => btn.classList.toggle('sel', Number(btn.dataset.amt) === val));
}
function ptProcessing(on){
  let el = $('ptProcBg');
  if (on && !el) { el = document.createElement('div'); el.id = 'ptProcBg'; el.className = 'mg-redirect'; el.innerHTML = '<span class="spin"></span><p>Processing payment...</p>'; document.body.appendChild(el); }
  if (el) el.classList.toggle('show', !!on);
}
// ── Shared by the Wave pages: the page root, the small toast, the clock timer and the Back key ──
// (The old manual "copy the account, paste the SMS" pages are gone: Wave is the only way to recharge.)
var _mp = { amount: 0, channels: [], order: null, stage: '', pushed: 0, timer: 0, ignorePop: false, busy: false, toastT: 0 };
function mpRoot(){
  let el = $('mpFlow');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mpFlow';
    document.body.appendChild(el);
  }
  return el;
}
function mpToast(msg){
  let el = $('mpToast');
  if (!el) { el = document.createElement('div'); el.id = 'mpToast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_mp.toastT);
  _mp.toastT = setTimeout(() => el.classList.remove('show'), 1800);
}
function mpStopTimer(){ if (_mp.timer) { clearInterval(_mp.timer); _mp.timer = 0; } }
function mpCloseRoot(){
  mpStopTimer();
  const el = $('mpFlow');
  if (el) { el.classList.remove('show'); el.innerHTML = ''; }
  document.body.classList.remove('mp-open');
  _mp.stage = ''; _mp.order = null;
  wvForget();
}
// Closes the pages and unwinds the history entries this flow pushed.
window.mpClose = function(){
  const n = _mp.pushed; _mp.pushed = 0;
  mpCloseRoot();
  if (n > 0) { _mp.ignorePop = true; try { history.go(-n); } catch(_){} setTimeout(() => { _mp.ignorePop = false; }, 400); }
};
window.addEventListener('popstate', () => {
  if (_mp.ignorePop || !_mp.stage) return;
  if (_mp.stage === 'wres') { _mp.pushed = Math.max(0, _mp.pushed - 1); wvSheetClose(true); wvPayPage(); return; }
  _mp.pushed = 0; mpCloseRoot();
});
// The recharge form calls this: the Wave pages are the only recharge pages.
window.openManualPayFlow = function(amount){ return window.openWavePayFlow(amount); };
// ── WAVE PAYMENT PAGES (Côte d'Ivoire) ──
// Owner's screenshots and two screen recordings of the payment pages (411 css px wide, 2.625 device px per css px): a ring loader,
// then three dots, then the pay page (30 minute clock, amount, the Wave row, the wallet number, Soumettre), a "Traitement en cours..."
// card, and the result page with two tabs -- Ouvrir l'application (Wave's own link) and Scanner le code QR (the QR the admin
// uploaded, the member's transaction number). English or French (the pill at the top, the choice is remembered). Nothing is
// credited here: the claim goes to the admin Recharges tab (same as the SMS flow).
var WV_IMG_ICON = 'data:image/png;base64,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';
var WV_IMG_PAYWITH = 'data:image/png;base64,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';
// ── Coming back: the page the member was on is remembered (not the link or QR, those are fetched again) and, when the app is opened
// again while the same order is still open, the pages load and put them back exactly there. Cleared on close, on sending, on expiry.
var WV_RESUME_KEY = 'wv_resume';
function wvForget(){ try { localStorage.removeItem(WV_RESUME_KEY); } catch (_) {} }
function wvSave(){
  try {
    const o = _wv.order; if (!o || (_mp.stage !== 'wpay' && _mp.stage !== 'wres')) return;
    localStorage.setItem(WV_RESUME_KEY, JSON.stringify({ u: STATE.user && STATE.user.uid || '', amount: _wv.amount, depositId: o.depositId, exp: Number(o.expiresAt),
      stage: _mp.stage, tab: _wv.tab, wallet: _wv.wallet, txId: _wv.txId, opened: !!_wv.opened, chId: _wv.ch && _wv.ch.id, at: Date.now() }));
  } catch (_) {}
}
var _wvResuming = false;
window.resumeWavePay = async function(){
  if (_wvResuming || _mp.stage) return;
  let st = null; try { st = JSON.parse(localStorage.getItem(WV_RESUME_KEY) || 'null'); } catch (_) {}
  if (!st || !st.depositId) return;
  const me = STATE.user && STATE.user.uid || '';
  if (!me || (st.u && st.u !== me) || !(Number(st.exp) > Date.now() + 5000) || Date.now() - Number(st.at || 0) > 40 * 60 * 1000) return wvForget();
  _wvResuming = true;
  try {
    _wv = Object.assign(_wv, { amount: Number(st.amount) || 0, channels: [], ch: null, wallet: String(st.wallet || ''), order: null, tab: st.tab === 'qr' ? 'qr' : 'app', opened: !!st.opened, busy: false, txId: String(st.txId || '') });
    _mp.amount = _wv.amount; _mp.order = null;
    history.pushState({ mp: 'wv' }, '', ''); _mp.pushed = 1;
    wvRing();
    const t0 = Date.now();
    const r = await api('/public/pay-channels');
    const wait = 650 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
    if (_mp.stage !== 'wload') return;
    const chs = (r && r.status === 'success' && Array.isArray(r.channels)) ? r.channels.filter(c => c.kind === 'wave') : [];
    if (!chs.length) { window.mpClose(); return; }
    _wv.channels = chs; _wv.ch = chs.find(c => c.id === st.chId) || chs[0];
    wvDots();
    const t1 = Date.now();
    const o = await wvOrder({ resume: true, depositId: st.depositId, wallet: _wv.wallet.length === ((REGION && REGION.localLength) || 10) ? _wv.wallet : undefined });
    const wait2 = 500 - (Date.now() - t1); if (wait2 > 0) await wvWait(wait2);
    if (_mp.stage !== 'wload') return;
    if (!o) { window.mpClose(); return; }
    if (st.stage === 'wres' && (o.payLink || o.qrImage)) { history.pushState({ mp: 'wres' }, '', ''); _mp.pushed++; wvResultPage(true); }
    else wvPayPage(true);
  } finally { _wvResuming = false; }
};
var _wv = { amount: 0, channels: [], ch: null, wallet: '', order: null, tab: 'app', opened: false, busy: false, txId: '', lang: LANG, toastT: 0 };
var WV_T = {
  fr: {
    closeA: 'Fermer', langA: 'Langue', badLink: 'Lien de paiement non valide',
    loading: 'Chargement', payAmount: 'Montant du paiement', walletPh: 'Numéro de portefeuille',
    hint: 'Veuillez saisir correctement votre numéro de portefeuille de paiement à 10 chiffres pour que votre paiement arrive avec précision',
    submit: 'Soumettre', secT: 'Paiement Sécurisé Protégé', secP: 'Vos informations de paiement sont entièrement cryptées. Veuillez vérifier attentivement les détails.',
    toast: 'Veuillez saisir le numéro de portefeuille correct', close: 'FERMER', proc: 'Traitement en cours...',
    tabApp: 'Ouvrir l\'application', tabQr: 'Scanner le code QR', amount: 'Montant',
    howApp: 'Comment ouvrir l\'application de paiement? Cliquez ici pour voir!', card: 'Cliquez sur le bouton ci-dessous pour ouvrir l\'application de paiement et compléter votre transaction.',
    openPay: 'Ouvrir l\'application pour payer', after: 'Après avoir cliqué, vous serez redirigé vers l\'application de paiement',
    warn: 'Si vous avez terminé le transfert, veuillez cliquer sur le bouton ci-dessous pour obtenir le résultat du paiement dans la plateforme', getRes: 'Obtenir le résultat du paiement',
    howQr: 'Comment scanner? Cliquez ici pour voir', qrInfo: 'Si vous avez terminé le paiement, veuillez remplir le numéro de transaction et cliquer pour vérifier le résultat du paiement',
    txLabel: 'Numéro de transaction', txPh: 'Entrez le numéro de transaction du relevé de transfert de l\'application', txHint: 'Veuillez entrer le numéro de transaction du relevé de transfert de votre application',
    txReq: 'Le numéro de transaction est requis', checkRes: 'Vérifier le résultat du paiement', saveQr: 'Enregistrer le code QR', saveHint: 'Enregistrez le code QR sur votre appareil et scannez-le plus tard',
    qrSaved: 'Code QR enregistré', pillTo: 'ENGLISH',
    qrTitle: 'Comment scanner le code QR ?', qrSteps: ['Ouvrez votre application de paiement Wave', 'Touchez la fonction de scan de code QR', 'Pointez votre caméra vers le code QR ci-dessus', 'Confirmez le montant du paiement et terminez la transaction'], sheetClose: 'FERMER',
    gTitle: 'Guide de configuration du téléphone Android (une seule fois)', gIntro: 'Si l\'application Wave ne s\'ouvre pas directement après avoir cliqué, veuillez suivre ces étapes :',
    g1: 'Appuyez longuement sur l\'icône de l\'application Wave', g1b: '→ Touchez « Infos sur l\'appli » ou « Afficher les infos »', g2: 'Touchez « Ouvrir par défaut » ou « Applications par défaut »',
    g3: 'Touchez « Ajouter un lien » ou « Liens pris en charge »', g3b: 'Ajoutez les domaines suivants dans les liens pris en charge :', g4: 'Retournez sur la page et cliquez de nouveau sur « Ouvrir l\'application »', g4b: 'L\'application Wave s\'ouvrira directement.',
  },
  en: {
    closeA: 'Close', langA: 'Language', badLink: 'Invalid payment link',
    loading: 'Loading', payAmount: 'Payment amount', walletPh: 'Please enter wallet number',
    hint: 'Please enter your 10-digit payment wallet number correctly to help your payment arrive accurately',
    submit: 'Submit', secT: 'Secure Payment Protected', secP: 'Your payment information is fully encrypted. Please confirm payment details carefully.',
    toast: 'Please enter the correct wallet number', close: 'CLOSE', proc: 'Processing...',
    tabApp: 'Open App', tabQr: 'Scan QR Code', amount: 'Amount',
    howApp: 'How to jump app? Click here to view!', card: 'Click the button below to open the payment app and complete your transaction.',
    openPay: 'Open App to Pay', after: 'After clicking, you will be redirected to the payment app',
    warn: 'If you have completed the transfer, please click the button below to get the payment result in the platform', getRes: 'Get Payment Result',
    howQr: 'How to scan? Click here to view', qrInfo: 'If you have completed the payment, please enter the transaction ID and click to check the payment result',
    txLabel: 'Transaction ID', txPh: 'Enter transaction ID from app transfer record', txHint: 'Please enter the transaction ID from your app transfer record',
    txReq: 'Transaction ID is required', checkRes: 'Check Payment Result', saveQr: 'Save QR Code', saveHint: 'Save the QR code to your device and scan it later',
    qrSaved: 'QR code saved', pillTo: 'FRANÇAIS',
    qrTitle: 'How to scan QR code?', qrSteps: ['Open your payment app Wave', 'Tap the scan QR code feature', 'Point your camera at the QR code above', 'Confirm the payment amount and complete the transaction'], sheetClose: 'CLOSE',
    gTitle: 'Android Phone Setup Guide (One-time only)', gIntro: 'If the Wave App does not open directly after clicking, please follow these steps:',
    g1: 'Long press the Wave App icon', g1b: '→ Tap "App info" or "View info"', g2: 'Tap "Open by default" or "Default apps"',
    g3: 'Tap "Add link" or "Supported links"', g3b: 'Add the following domains in Supported links:', g4: 'Return to the page and click "Open App" again', g4b: 'The Wave App will open directly.',
  },
};
function wvt(k){ return (WV_T[_wv.lang] || WV_T.fr)[k]; }
_wv.lang = LANG;
function wvMoney(n){ return cur() + ' ' + (Number(n) || 0).toLocaleString('en-US'); }
var WV_SVG = {
  x: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12"/></svg>',
  // Traced from the owner's screenshot of the language pill: the blue Americas globe (ring + continents, white sea).
  globe: '<svg width="21.4" height="21.4" viewBox="0 0 100 100" aria-hidden="true"><path fill="#27afdb" fill-rule="evenodd" d="M41.7 0.5 L30.8 3.4 L22.0 8.3 L15.0 13.7 L8.6 21.4 L3.2 30.8 L0.3 42.3 L0.5 57.3 L3.4 69.3 L7.7 77.0 L13.6 84.8 L21.7 91.4 L30.4 96.3 L40.4 99.2 L49.7 100.0 L58.9 99.5 L68.4 96.8 L75.6 93.1 L85.0 85.9 L93.0 75.7 L96.6 68.5 L99.2 59.9 L99.2 40.3 L96.5 31.0 L93.1 24.8 L85.8 14.7 L76.7 7.8 L68.5 3.5 L57.0 0.3Z M11.8 45.7 L14.1 44.9 L16.6 45.4 L21.4 57.2 L34.7 67.9 L38.5 76.5 L43.8 83.5 L43.9 85.9 L42.7 88.0 L40.7 88.3 L35.5 86.9 L29.2 83.9 L22.5 78.8 L17.9 73.6 L12.8 63.9 L10.5 57.5 L10.2 50.0Z M61.2 12.9 L64.5 13.4 L74.1 18.7 L81.0 25.7 L82.3 29.2 L81.5 32.6 L72.8 46.5 L71.6 50.3 L72.2 56.5 L81.9 70.0 L81.8 72.4 L79.7 75.9 L74.3 81.2 L64.9 85.9 L62.9 85.6 L61.8 84.2 L62.0 81.5 L64.4 75.2 L62.9 70.6 L49.5 59.4 L40.4 55.6 L39.0 53.2 L39.5 50.2 L42.5 48.1 L51.3 50.2 L54.5 48.1 L59.1 34.2 L58.3 30.8 L55.0 27.2 L56.1 19.5 L58.8 14.4Z"/></svg>',
  open: '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5.5"/><path d="M15 3h6v6M10 14 21 3"/></svg>',
  qr: '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM19 19h2v2h-2z" fill="currentColor"/></svg>',
  check: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"/><path d="M6.5 12.4l3.6 3.6 7.3-7.6" fill="none" stroke="#ccc" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  receipt: '<svg width="19" height="21" viewBox="5 2 14 20" preserveAspectRatio="none" fill="#666" aria-hidden="true"><path d="M5 2h14v20l-2.3-1.6L14.4 22 12 20.4 9.6 22l-2.3-1.6L5 22V2zm3 5v2h8V7H8zm0 4v2h8v-2H8zm0 4v2h8v-2H8z"/></svg>',
  download: '<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10.5l5 5 5-5M4 20h16"/></svg>',
  ok: '<svg width="25" height="25" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#4caf50"/><path d="M6.8 12.4l3.5 3.5 7-7.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  shield: '<svg width="19.8" height="19.8" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 4.5 5.6v5.6c0 4.6 3.1 8.4 7.5 10.3 4.4-1.9 7.5-5.7 7.5-10.3V5.6L12 2.5z" fill="#fff" fill-opacity=".92"/><path d="M12 4.5 6.4 6.9v4.5c0 3.6 2.3 6.6 5.6 8.2 3.3-1.6 5.6-4.6 5.6-8.2V6.9L12 4.5z" fill="#2f7fe0"/><path d="M8.8 11.9l2.2 2.2 4.1-4.3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lock: '<svg width="16.4" height="16.4" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7.5a5 5 0 0 1 10 0V10" fill="none" stroke="#e0a23a" stroke-width="2.2"/><rect x="4.5" y="10" width="15" height="11" rx="2.2" fill="#f7c948"/><circle cx="12" cy="15.3" r="1.7" fill="#a86f12"/></svg>',
  warn: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 1.8 20.5h20.4L12 3z" fill="#fff"/><path d="M12 9.4v5.2M12 16.6v1.7" stroke="#f98a00" stroke-width="2.3" stroke-linecap="round"/></svg>',
};
function wvRoot(){ return mpRoot(); }
function wvMode(cls){ const el = wvRoot(); el.className = 'show wv ' + (cls || ''); document.body.classList.add('mp-open'); wvFit(); return el; }
// Sizes follow the phone: the pages are drawn for a 411 px wide screen and scaled to the real width, so a 360 px phone and a 430 px phone
// show the same page in the same proportions (owner: "font sizes vary per phone ... check yours and see do they use phone sizes").
function wvFit(){
  const el = $('mpFlow'); if (!el) return;
  const k = Math.max(.75, Math.min(1.5, (window.innerWidth || 411) / 411));
  el.style.zoom = Math.abs(k - 1) < .01 ? '' : String(k);
  // zoom scales the box itself: a plain 100% height would stop short of the screen bottom (k < 1) or run past it (k > 1), showing the page underneath.
  el.style.height = Math.abs(k - 1) < .01 ? '' : ((window.innerHeight || 800) / k) + 'px';
}
window.addEventListener('resize', wvFit);
function wvCloseBtn(){ return '<button type="button" class="wv-x" aria-label="' + wvt('closeA') + '" onclick="mpClose()">' + WV_SVG.x + '</button>'; }
function wvPill(){ return '<button type="button" class="wv-lang wv-rip" onclick="wvLang()" aria-label="' + wvt('langA') + '">' + WV_SVG.globe + '<span>' + wvt('pillTo') + '</span></button>'; }
// ── loaders: a grey veil with the ring and its word, then three dots; the veil fades away when the page is ready ──
function wvRing(){
  _mp.stage = 'wload';
  wvMode('').innerHTML = wvCloseBtn() + '<div class="wv-veil"><div class="wv-ring"></div><div class="wv-ringtxt">' + wvt('loading') + '</div></div>';
}
function wvDots(){
  const el = wvRoot();
  const v = el.querySelector('.wv-veil');
  if (v) v.insertAdjacentHTML('afterbegin', '<div class="wv-dots"><i></i><i></i><i></i></div>');
  else el.insertAdjacentHTML('beforeend', '<div class="wv-veil"><div class="wv-dots"><i></i><i></i><i></i></div></div>');
}
function wvVeilOut(){
  const v = wvRoot().querySelector('.wv-veil'); if (!v) return;
  v.classList.add('out'); setTimeout(() => { if (v.parentNode) v.remove(); }, 380);
}
// ── processing card: the page goes dark, the card grows in; both fade out when the next page is up ──
function wvProc(on){
  const el = wvRoot();
  if (!on) {
    el.querySelectorAll('.wv-proc,.wv-pveil').forEach(n => { n.classList.add('out'); setTimeout(() => { if (n.parentNode) n.remove(); }, 300); });
    return;
  }
  el.querySelectorAll('.wv-proc,.wv-pveil').forEach(n => n.remove());
  el.insertAdjacentHTML('beforeend', '<div class="wv-pveil"></div><div class="wv-proc" role="status"><div class="wv-pring"><svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke-width="4.3" aria-hidden="true"><path d="M7 30a21 21 0 0 0 21 21" stroke="#ff8000"/><path d="M36 8.3A21 21 0 0 0 11.6 19" stroke="#ffb52e"/><path d="M45.6 20.5a21 21 0 0 1 2.3 14" stroke="#00a550"/></svg></div><b>' + wvt('proc') + '</b><div class="wv-pdots"><i></i><i></i><i></i></div></div>');
}
// ── a warning bar over the wallet box: fades in, waits, then slides up off the top ──
function wvToast(msg){
  clearTimeout(_wv.toastT);
  const el = wvRoot();
  el.querySelectorAll('.wv-toast').forEach(n => n.remove());
  el.insertAdjacentHTML('beforeend', '<div class="wv-toast" role="alert"><span class="wv-ti">' + WV_SVG.warn + '</span><span class="wv-tt">' + msg + '</span><button type="button" class="wv-tc wv-rip" onclick="wvToastOut()">' + wvt('close') + '</button></div>');
  _wv.toastT = setTimeout(wvToastOut, 2000);
}
window.wvToastOut = function(){
  clearTimeout(_wv.toastT);
  const n = wvRoot().querySelector('.wv-toast'); if (!n || n.classList.contains('out')) return;
  n.classList.add('out'); setTimeout(() => { if (n.parentNode) n.remove(); }, 420);
};
// material-style ripple on every button marked wv-rip
document.addEventListener('pointerdown', function(ev){
  const b = ev.target && ev.target.closest ? ev.target.closest('.wv-rip') : null;
  if (!b || b.classList.contains('off')) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2;
  const s = document.createElement('span'); s.className = 'wv-rp';
  s.style.cssText = 'width:' + d + 'px;height:' + d + 'px;left:' + (ev.clientX - r.left - d / 2) + 'px;top:' + (ev.clientY - r.top - d / 2) + 'px';
  b.appendChild(s); setTimeout(() => { if (s.parentNode) s.remove(); }, 650);
}, true);
function wvWait(ms){ return new Promise(r => setTimeout(r, ms)); }
// The first call: ring, then dots, then the pay page. The order is opened (30 minute clock) while the dots show.
window.openWavePayFlow = async function(amount){
  _wv = Object.assign(_wv, { amount: Number(amount) || 0, channels: [], ch: null, wallet: '', order: null, tab: 'app', opened: false, busy: false, txId: '' });
  _mp.amount = _wv.amount; _mp.order = null;
  history.pushState({ mp: 'wv' }, '', ''); _mp.pushed = 1;
  wvRing();
  const t0 = Date.now();
  const r = await api('/public/pay-channels');
  const wait = 650 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
  if (_mp.stage !== 'wload') return;
  const chs = (r && r.status === 'success' && Array.isArray(r.channels)) ? r.channels.filter(c => c.kind === 'wave') : [];
  if (!chs.length) { window.mpClose(); return notify('Recharges are not available right now.'); }
  _wv.channels = chs; _wv.ch = chs[0];
  wvDots();
  const t1 = Date.now();
  const o = await wvOrder();
  const wait2 = 500 - (Date.now() - t1); if (wait2 > 0) await wvWait(wait2);
  if (_mp.stage !== 'wload') return;
  if (!o) { window.mpClose(); return; }
  wvPayPage(true);
};
// Creates (or re-points) the one open order. Returns the server answer, or null after showing why not.
async function wvOrder(extra){
  const body = Object.assign({ amount: _wv.amount, channelId: _wv.ch.id, depositId: _wv.order ? _wv.order.depositId : undefined }, extra || {});
  const r = await post('/deposit/manual/order', body);
  if (!r || r.stale) return null;
  if (r.status !== 'success') { mpToast(r.message || 'Could not start recharge'); return null; }
  _wv.order = r; _mp.order = r;
  return r;
}
function wvPayPage(fromLoader){
  _mp.stage = 'wpay'; mpStopTimer();
  const o = _wv.order; if (!o) return window.mpClose();
  const keep = fromLoader ? wvRoot().querySelector('.wv-veil') : null;
  const el = wvMode('');
  const rows = _wv.channels.map((c, i) => '<button type="button" class="wv-row wv-rip' + (c.id === _wv.ch.id ? ' on' : '') + '" onclick="wvSelect(' + i + ')" data-no-i18n>' + esc(c.name) + '<span class="wv-chk"><svg width="13.2" height="14.3" viewBox="0 0 92.5 100" fill="#ffb52e" aria-hidden="true"><path d="M90.5 1.5 L82.8 1.7 L77.9 0.0 L68.9 6.7 L56.2 19.9 L27.1 59.7 L24.9 60.2 L19.7 55.0 L14.4 54.0 L8.7 54.7 L1.2 59.5 L0.0 63.2 L1.0 73.4 L8.2 92.0 L12.9 98.0 L17.7 100.0 L23.4 99.8 L27.9 97.5 L33.8 91.0 L46.8 69.4 L63.4 45.8 L90.0 13.9 L92.5 8.7 L92.3 3.7Z"/></svg></span></button>').join('');
  const has = _wv.wallet ? ' has' : '';
  el.innerHTML = wvCloseBtn() + '<div class="wv-card' + (fromLoader ? ' wv-in' : '') + '"><div class="wv-head"><div class="wv-timer" id="wvTimer">30:00</div>' + wvPill() + '</div>'
    + '<div class="wv-amt"><span>' + wvt('payAmount') + '</span><b data-no-i18n>' + esc(wvMoney(_wv.amount)) + '</b></div>'
    + '<img class="wv-logo" alt="" src="' + esc(_wv.ch.logo || WV_IMG_ICON) + '">'
    + '<div class="wv-rows">' + rows + '</div>'
    + '<div class="wv-field' + has + '" id="wvField"><span class="wv-cc" data-no-i18n>+' + esc((REGION && REGION.dialCode) || '225') + '</span><div class="wv-fin"><label for="wvWallet">' + wvt('walletPh') + '</label><input id="wvWallet" type="tel" inputmode="numeric" autocomplete="off" value="' + esc(_wv.wallet) + '" oninput="wvWalletIn(this)" onfocus="wvFocus(1)" onblur="wvFocus(0)"></div></div>'
    + '<p class="wv-hint">' + wvt('hint') + '</p>'
    + '<button type="button" class="wv-go wv-rip" onclick="wvSubmit()">' + wvt('submit') + '</button>'
    + '<div class="wv-sec"><span class="wv-shield">' + WV_SVG.shield + '</span><b>' + WV_SVG.lock + wvt('secT') + '</b><p>' + wvt('secP') + '</p></div></div>';
  if (keep) { el.appendChild(keep); wvVeilOut(); }
  mpTickWv(); _mp.timer = setInterval(mpTickWv, 1000);
  wvSave();
}
function mpTickWv(){
  const o = _wv.order; if (!o || (_mp.stage !== 'wpay' && _mp.stage !== 'wres')) return mpStopTimer();
  const left = Math.max(0, Math.floor((Number(o.expiresAt) - Date.now()) / 1000));
  const e = $('wvTimer'); if (e) e.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
  if (left <= 0) { mpStopTimer(); mpToast('This order has expired. Please start again.'); setTimeout(() => window.mpClose(), 900); }
}
// English <-> French: the page text dips and comes back in the other language; what was typed stays.
window.wvLang = function(){ window.setLang(LANG === 'fr' ? 'en' : 'fr'); };
window.wvSelect = async function(i){
  const c = _wv.channels[i]; if (!c || c.id === _wv.ch.id || _wv.busy) return;
  _wv.ch = c; _wv.busy = true;
  await wvOrder(); _wv.busy = false;
  wvPayPage(false);
};
window.wvWalletIn = function(inp){
  const d = String(inp.value).replace(/\D/g, '').slice(0, 10);
  if (inp.value !== d) inp.value = d;
  _wv.wallet = d; wvSave();
  const f = $('wvField'); if (f) { f.classList.toggle('has', !!d); f.classList.remove('err'); }
};
window.wvFocus = function(on){
  const f = $('wvField'); if (!f) return;
  f.classList.toggle('f', !!on);
};
window.wvSubmit = async function(){
  if (_wv.busy) return;
  const need = (REGION && REGION.localLength) || 10;
  if (_wv.wallet.length !== need) { wvToast(wvt('toast')); return; }
  _wv.busy = true; wvProc(true);
  const t0 = Date.now();
  const o = await wvOrder({ wallet: _wv.wallet });
  const wait = 1500 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
  _wv.busy = false;
  if (!o || (_mp.stage !== 'wpay')) { wvProc(false); return; }
  _wv.tab = 'app'; _wv.opened = false;
  history.pushState({ mp: 'wres' }, '', ''); _mp.pushed++;
  wvResultPage(true);
  wvProc(false);
};
// Defence in depth (the server checks too): the link is opened only if it is https on wave.com, and the QR is shown only if it is a PNG/JPEG picture.
function wvSafeLink(v){
  try {
    const u = new URL(String(v || '')), h = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !(h === 'wave.com' || h.endsWith('.wave.com'))) return '';
    return u.toString();
  } catch (_) { return ''; }
}
function wvSafeQr(v){ return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/]+={0,2}$/.test(String(v || '')) ? String(v) : ''; }
function wvTabsHtml(){
  // Both ways to pay need something from the admin (a link, a QR picture). With only one of them there is nothing to choose between.
  const o = _wv.order; if (!(o && wvSafeQr(o.qrImage) && wvSafeLink(o.payLink))) return '';
  return '<div class="wv-tabs" id="wvTabs"><button type="button" class="wv-tab' + (_wv.tab === 'app' ? ' on' : '') + '" onclick="wvTab(\'app\')">' + WV_SVG.open + '<span>' + wvt('tabApp') + '</span></button>'
    + '<button type="button" class="wv-tab' + (_wv.tab === 'qr' ? ' on' : '') + '" onclick="wvTab(\'qr\')">' + WV_SVG.qr + '<span>' + wvt('tabQr') + '</span></button></div>';
}
function wvBodyHtml(){
  const o = _wv.order;
  if (_wv.tab === 'app') {
    return '<div class="wv-info" onclick="wvSheet(\'app\')"><span class="wv-i">i</span><span>' + wvt('howApp') + '</span></div>'
      + '<div class="wv-oc"><img alt="" src="' + WV_IMG_PAYWITH + '"><p>' + wvt('card') + '</p></div>'
      + '<button type="button" class="wv-pay wv-rip" onclick="wvOpenApp()">' + WV_SVG.open + '<span>' + wvt('openPay') + '</span></button>'
      + '<p class="wv-after">' + wvt('after') + '</p>'
      + '<div class="wv-warn"><span class="wv-i">i</span><span>' + wvt('warn') + '</span></div>'
      + '<button type="button" class="wv-res wv-rip' + (_wv.opened ? ' on' : ' off') + '" id="wvRes" onclick="wvGetResult()">' + WV_SVG.check + '<span>' + wvt('getRes') + '</span></button>';
  }
  const tx = _wv.txId;
  return '<div class="wv-info" onclick="wvSheet(\'qr\')"><span class="wv-i">i</span><span>' + wvt('howQr') + '</span></div>'
    + '<img class="wv-qr" alt="" src="' + esc(wvSafeQr(o.qrImage)) + '">'
    + '<div class="wv-info wv-info2" style="cursor:default"><span class="wv-i">i</span><span>' + wvt('qrInfo') + '</span></div>'
    + '<div class="wv-tx' + (tx ? ' has' : '') + '" id="wvTx">' + WV_SVG.receipt + '<div class="wv-fin"><label for="wvTxIn">' + wvt('txLabel') + '</label><input id="wvTxIn" type="text" autocomplete="off" maxlength="60" value="' + esc(tx) + '" oninput="wvTxIn(this)" onfocus="wvTxFocus(1)" onblur="wvTxFocus(0)"></div><span class="wv-bang">!</span></div>'
    + '<div id="wvTxMsg">' + wvTxHint() + '</div>'
    + '<button type="button" class="wv-res wv-rip' + (tx.trim() ? ' on' : ' off') + '" id="wvRes" onclick="wvCheckTx()">' + WV_SVG.check + '<span>' + wvt('checkRes') + '</span></button>'
    + '<button type="button" class="wv-save wv-rip" onclick="wvSaveQr()">' + WV_SVG.download + '<span>' + wvt('saveQr') + '</span></button>'
    + '<p class="wv-savet">' + wvt('saveHint') + '</p>';
}
function wvTxHint(){ return '<div class="wv-txh"><span class="wv-i">i</span><span>' + wvt('txHint') + '</span></div>'; }
function wvAmtHtml(){ return '<div class="wv-ar"><span>' + wvt('amount') + '</span><b data-no-i18n>' + esc(String(Math.round(_wv.amount))) + '<small>' + esc(cur()) + '</small></b></div>'; }
function wvResultPage(enter){
  _mp.stage = 'wres';
  const o = _wv.order; if (!o) return window.mpClose();
  const hasQr = !!wvSafeQr(o.qrImage), hasLink = !!wvSafeLink(o.payLink);
  if (_wv.tab === 'qr' && !hasQr) _wv.tab = 'app';
  if (_wv.tab === 'app' && !hasLink && hasQr) _wv.tab = 'qr';
  const el = wvMode('wvg');
  wvSave();
  el.innerHTML = wvCloseBtn() + '<div class="wv-pg' + (enter ? ' wv-in' : '') + '"><div class="wv-lrow">' + wvPill() + '</div>' + wvTabsHtml() + wvAmtHtml() + '<div class="wv-body" id="wvBody">' + wvBodyHtml() + '</div></div>';
}
// A tab: the buttons change at once, the part below the amount fades out, is replaced and fades back in.
window.wvTab = function(t){
  if (_wv.tab === t || _wv.busy) return;
  _wv.tab = t; wvSave();
  const tabs = $('wvTabs'), body = $('wvBody');
  if (!tabs || !body) return wvResultPage(false);
  tabs.outerHTML = wvTabsHtml();
  const nt = $('wvTabs'); if (nt) { nt.classList.add('wv-tp'); setTimeout(() => nt.classList.remove('wv-tp'), 320); }
  body.classList.add('wv-fo');
  setTimeout(() => { const b = $('wvBody'); if (!b) return; b.innerHTML = wvBodyHtml(); b.classList.remove('wv-fo'); b.classList.add('wv-fi'); setTimeout(() => b.classList.remove('wv-fi'), 340); }, 140);
};
window.wvOpenApp = function(){
  const o = _wv.order; if (!o || !o.payLink) return;
  const safe = wvSafeLink(o.payLink); if (!safe) return mpToast(wvt('badLink'));
  _wv.opened = true; wvSave();
  const b = $('wvRes'); if (b) { b.classList.add('on'); b.classList.remove('off'); }
  // Wave's own payment page asks for the amount; hand it over so the member only has to press Pay (an amount already in the link is kept).
  let url = safe;
  try { const u = new URL(safe); if (!u.searchParams.has('amount') && Number(_wv.amount) > 0) u.searchParams.set('amount', String(Math.round(Number(_wv.amount)))); url = u.toString(); } catch (_) {}
  try { window.open(url, '_blank', 'noopener,noreferrer'); } catch (_) { try { location.href = url; } catch (__) {} }
};
window.wvTxIn = function(inp){
  const had = !!_wv.txId;
  _wv.txId = String(inp.value).replace(/[^\w\-]/g, '').slice(0, 60); wvSave();
  if (inp.value !== _wv.txId) inp.value = _wv.txId;
  const f = $('wvTx'); if (f) { f.classList.toggle('has', !!_wv.txId); f.classList.remove('err'); }
  // Rubbing the whole ID out turns the box red at once, shows the "required" line and shakes the word sideways.
  if (had && !_wv.txId) wvTxEmpty();
  else { const m0 = $('wvTxMsg'); if (m0 && m0.querySelector('.wv-txe')) m0.innerHTML = wvTxHint(); }
  const b = $('wvRes'); if (b) { const on = !!_wv.txId.trim(); b.classList.toggle('on', on); b.classList.toggle('off', !on); }
  const m = $('wvTxMsg'); if (m && !m.firstChild) m.innerHTML = wvTxHint();
};
window.wvTxFocus = function(on){
  const f = $('wvTx'); if (f) f.classList.toggle('f', !!on);
  const i = $('wvTxIn'); if (i) i.placeholder = on ? wvt('txPh') : '';
};
window.wvSaveQr = function(){
  const o = _wv.order; const qr = o && wvSafeQr(o.qrImage); if (!qr) return;
  const a = document.createElement('a'); a.href = qr; a.download = 'wave-qr.png';
  document.body.appendChild(a); a.click(); a.remove();
  mpToast(wvt('qrSaved'));
};
async function wvSend(body){
  if (_wv.busy) return;
  _wv.busy = true; wvProc(true);
  const t0 = Date.now();
  const r = await post('/deposit/manual/submit', Object.assign({ depositId: _wv.order.depositId }, body));
  const wait = 1500 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
  _wv.busy = false; wvProc(false);
  if (!r || r.stale) return;
  if (r.status !== 'success') return mpToast(r.message || 'Could not submit your recharge. Please try again.');
  refreshTransactionsCache().catch(() => {});
  window.mpClose();
  try { if (_openSheetTitle === 'Recharge') closeSheet({ fromAction: true }); } catch (_) {}
  notify(r.message || 'Submitted. Our team is checking your payment.');
}
window.wvGetResult = function(){
  if (!_wv.opened) return;
  wvSend({ wallet: _wv.wallet });
};
function wvTxEmpty(){
  const f = $('wvTx'); if (f) { f.classList.add('err'); f.classList.remove('shk'); void f.offsetWidth; f.classList.add('shk'); }
  const m = $('wvTxMsg'); if (m) m.innerHTML = '<div class="wv-txe">' + wvt('txReq') + '</div>';
}
window.wvCheckTx = function(){
  const id = _wv.txId.trim();
  if (!id) { wvTxEmpty(); return; }
  wvSend({ txId: id, wallet: _wv.wallet });
};
// ── bottom sheets: slide up over a darkening page ──
window.wvSheet = function(kind){
  wvSheetClose(true);
  let inner;
  if (kind === 'qr') {
    inner = '<h3>' + wvt('qrTitle') + '</h3><div class="wv-sl">' + wvt('qrSteps').map(s => '<div>' + WV_SVG.ok + '<span>' + s + '</span></div>').join('') + '</div>';
  } else {
    inner = '<h3 class="wv-gt">' + wvt('gTitle') + '</h3><p class="wv-gi">' + wvt('gIntro') + '</p><div class="wv-gb">'
      + '<div class="wv-gs"><i>1</i><div><b>' + wvt('g1') + '</b><em>' + wvt('g1b') + '</em></div></div>'
      + '<div class="wv-gs"><i>2</i><div><b>' + wvt('g2') + '</b></div></div>'
      + '<div class="wv-gs"><i>3</i><div><b>' + wvt('g3') + '</b><span>' + wvt('g3b') + '</span><u><s>pay.wave.com</s><s>www.wave.com</s><s>*.confirm.wave.com</s><s>promo.wave.com</s></u></div></div>'
      + '<div class="wv-gs"><i>4</i><div><b>' + wvt('g4') + '</b><span>' + wvt('g4b') + '</span></div></div></div>';
  }
  wvRoot().insertAdjacentHTML('beforeend', '<div class="wv-sbg" id="wvSbg" onclick="wvSheetClose()"></div><div class="wv-sheet' + (kind === 'qr' ? '' : ' wv-big') + '" id="wvSheet">' + inner + '<div class="wv-sf"><button type="button" class="wv-sc wv-rip" onclick="wvSheetClose()">' + wvt('sheetClose') + '</button></div></div>');
};
window.wvSheetClose = function(now){
  ['wvSbg', 'wvSheet'].forEach(id => {
    const e = $(id); if (!e) return;
    if (now === true) return e.remove();
    e.classList.add('out'); setTimeout(() => { if (e.parentNode) e.remove(); }, 320);
  });
};
window.submitDeposit = async function(){
  const submitBtn = $('depSubmitBtn');
  if (!submitBtn || submitBtn.disabled || !$('depAmount')) return;
  const amount = parseMoneyInput($('depAmount').value);
  // Wave recharge (the payment link / QR the owner added in the admin panel): the amount goes straight to the payment pages.
  if ((STATE.settings || {}).manualPay === true) {
    if (!amount || amount <= 0) return notify('Enter a valid amount');
    if (amount < (Number((STATE.settings || {}).minDeposit) || 0)) return notify('The minimum amount is ' + fmtUGX((STATE.settings || {}).minDeposit));
    return openManualPayFlow(amount);
  }
  if (!amount || amount <= 0) return notify('Enter a valid amount');
  notify('Recharge is not available right now.');
};

// Cache-first: STATE.bankAccounts is prefetched at login. Deliberately does
// NOT quietly repaint once the background re-fetch lands (unlike Home/Team/
// Products) -- this sheet has live input fields (amount, PIN) and silently
// replacing them out from under someone mid-entry would be a much worse bug
// than a slightly-stale account list. The background fetch still keeps
// STATE.bankAccounts current for the NEXT time this sheet opens.
// Which saved wallet THIS withdrawal goes to, now that more than one can
// exist. null means "no explicit pick yet" -- witSelectedWallet() then
// falls back to the first saved one, so a member with only one wallet (the
// common case) never sees a picker or has to choose anything.
// The card a withdrawal goes to: the member's active card (the one marked isDefault; the first saved one when none is marked).
function witSelectedWallet(){ const l = STATE.bankAccounts || []; return l.find(a => a.isDefault === true) || l[0] || null; }
window.openWithdrawSheet = async function(){
  const s = STATE.settings || {};
  openSheet('Withdraw', '');
  // Paint the actual withdrawal page immediately. Waiting for /bank/list
  // left a transparent-looking empty sheet over Home on a cold open.
  paintWithdrawSheet(s);
  const amountField = $('witAmount');
  const r = await api('/bank/list');
  if (_openSheetTitle !== 'Withdraw' || $('witAmount') !== amountField) return;
  if (r.status === 'success' && Array.isArray(r.accounts)) {
    STATE.bankAccounts = r.accounts;
    // Only the wallet block -- never #witAmount or anything else on the
    // page, per this function's own standing rule (see the comment above
    // it): a member may already be mid-typing an amount by the time this
    // background fetch lands.
    const block = $('witWalletBlock');
    if (block) block.innerHTML = witWalletBlockHtml(s);
    const submitBtn = $('witSubmitBtn');
    if (submitBtn) submitBtn.disabled = _withdrawSubmitting;
  }
};
function tzOffMs(){ const m = REGION && REGION.utcOffsetMin; return (m == null ? 0 : Number(m)) * 60000; }
// The withdrawal hours (admin Settings): 24-hour, in the region's own clock, and the window may run past midnight (18:00 to 17:00).
function witMinutes(v){
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? '' : v).trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return (h > 23 || mi > 59) ? null : h * 60 + mi;
}
function witClock(v){
  const t = witMinutes(v);
  if (t == null) return '';
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
function withdrawWindow(s){
  const from = witMinutes(s && s.withdrawOpenFrom), to = witMinutes(s && s.withdrawOpenTo);
  if (!(s && s.withdrawWindowEnabled) || from == null || to == null || from === to)
    return { enabled: false, open: true, from: '', to: '' };
  const d = new Date(ptServerNow() + tzOffMs());   // the region's clock, as the server judges it
  const now = d.getUTCHours() * 60 + d.getUTCMinutes();
  const open = from < to ? (now >= from && now < to) : (now >= from || now < to);
  return { enabled: true, open, from: witClock(s.withdrawOpenFrom), to: witClock(s.withdrawOpenTo) };
}
// The one wallet card and the Bind Wallet button (one wallet per member; the
// Wallet page edits it in place). Isolated so openWithdrawSheet()'s post-fetch
// update can repaint only this block, never #witAmount.
function witWalletBlockHtml(s){
  const w = witSelectedWallet();
  const row = (label, value) => `<div class="pt-wrow"><span>${label}</span><b>${value ? esc(value) : ''}</b></div>`;
  return `${row('Real Name', w && w.holder)}${row('Provider', w && w.network)}${row('Wallet number', w && walletDestDisplay(w))}
    <button id="witBindBtn" class="pt-bind" type="button" onclick="openWalletSheet()"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2l2.3 3.2 3.9-.8.3 4 3.6 1.7-2 3.5 2 3.5-3.6 1.7-.3 4-3.9-.8L12 22l-2.3-3.2-3.9.8-.3-4-3.6-1.7 2-3.5-2-3.5 3.6-1.7.3-4 3.9.8z"/></svg><span>Lier un compte de retrait</span></button>`;
}
// Withdraw.dc.html. Replaces the form inherited from Snow: a tinted balance
// card, a UGX-prefixed amount field, the bound wallet shown as the same
// bank-card tile the Wallet screen uses (not a <select> of several), the
// trade-password field, the fee line, and the instruction card.
function paintWithdrawSheet(s){
  const balance = (STATE.account && STATE.account.walletBalance) || 0;
  const fee = withdrawalFeePct(s);
  $('sheetBody').innerHTML = `<div class="pt-wit">
    <section class="pt-wcard"><h3>Montant</h3>
      <div class="pt-wamt"><span>${esc(cur())}</span><input id="witAmount" type="text" inputmode="numeric" maxlength="9" placeholder="Enter Amount" oninput="this.value=this.value.replace(/[^0-9]/g,'');syncWithdrawReceiveAmt()" autocomplete="off"></div>
      <p class="pt-wbal">Solde :<span id="witBalance">${esc(vMoney2(balance))}</span></p>
    </section>
    <section class="pt-wfee"><h3>Fee: ${fee}%</h3><p>Withdrawals are processed within 30 minutes to 24 hours; you will receive <span id="witReceive">${esc(vMoney2(0))}</span>.</p></section>
    <button class="pt-wgo" id="witSubmitBtn" type="button" ${_withdrawSubmitting ? 'disabled' : ''} onclick="submitWithdraw()">Retrait <b id="witGoAmt">0.00</b></button>
    <section class="pt-wacct" id="witWalletBlock">${witWalletBlockHtml(s)}</section>
  </div>`;
}
function withdrawalFeePct(s){
  const value = Number(s && s.withdrawFeePct);
  return s && s.withdrawFeePct != null && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 15;
}
window.syncWithdrawReceiveAmt = function(){
  const amount = parseMoneyInput(($('witAmount') || {}).value);
  const pct = withdrawalFeePct(STATE.settings || {});
  const net = amount > 0 ? amount - Math.round(amount * pct / 100) : 0;
  const rc = $('witReceive'); if (rc) rc.textContent = vMoney2(net);
  const ga = $('witGoAmt'); if (ga) ga.textContent = numGroup(amount > 0 ? amount : 0, true);
};
// The Trade Password dialog: resolves with the typed text, or null when cancelled.
function askTradePin(){
  return new Promise(resolve => {
    const bg = $('pinBg'); if (!bg) return resolve('');
    const input = $('pinInput'); input.value = '';
    bg.classList.add('show');
    setTimeout(() => { try { input.focus(); } catch (_) {} }, 60);
    const done = v => { bg.classList.remove('show'); $('pinOk').onclick = $('pinNo').onclick = null; bg.onclick = null; input.onkeydown = null; resolve(v); };
    $('pinOk').onclick = () => done(input.value.trim());
    $('pinNo').onclick = () => done(null);
    bg.onclick = e => { if (e.target === bg) done(null); };
    input.onkeydown = e => { if (e.key === 'Enter') done(input.value.trim()); };
  });
}
// The second step of a withdrawal, only for a member who turned Google Authenticator on: the 6-digit code (or one backup code). Resolves with the typed text, or null when cancelled.
function askAuthCode(){
  return new Promise(resolve => {
    const bg = $('totpBg'); if (!bg) return resolve('');
    const input = $('totpInput'); let backup = false;
    const setMode = b => {
      backup = b; input.value = ''; input.maxLength = b ? 11 : 6; input.setAttribute('inputmode', b ? 'text' : 'numeric'); input.placeholder = b ? 'Enter a backup code' : 'Type the 6-digit code';
      $('totpAlt').textContent = b ? 'Use the 6-digit code instead' : 'Use a backup code instead';
      $('totpHelp').textContent = b ? 'Type one of the backup codes you saved. Each one works only once.' : 'Open Google Authenticator and type the code it shows now.';
    };
    setMode(false);
    const warn = $('totpWarn'); if (warn) { const off = gaClockSecs(); warn.textContent = off > 20 ? `Your phone's clock is about ${off} seconds away from the real time, so the code will not match. Turn on automatic date and time.` : ''; }
    bg.classList.add('show');
    setTimeout(() => { try { input.focus(); } catch (_) {} }, 60);
    const done = v => { bg.classList.remove('show'); $('totpOk').onclick = $('totpNo').onclick = $('totpAlt').onclick = null; bg.onclick = null; input.onkeydown = null; resolve(v); };
    $('totpOk').onclick = () => done(input.value.trim());
    $('totpNo').onclick = () => done(null);
    $('totpAlt').onclick = () => { setMode(!backup); try { input.focus(); } catch (_) {} };
    bg.onclick = e => { if (e.target === bg) done(null); };
    input.onkeydown = e => { if (e.key === 'Enter') done(input.value.trim()); };
  });
}
// Transaction Statement (openBalanceRecordSheet()) is cache-first: it paints from
// whatever STATE.transactions already holds, and per Round 55's own fix,
// deliberately does NOT repaint once its own background refetch lands (that
// was to stop a sheet that's already open from silently reloading itself
// mid-view). The side effect nobody had hit until now: nothing ever
// refreshed STATE.transactions the moment a NEW ledger row was actually
// created server-side (withdraw/deposit both write one immediately, see
// server.js's own /withdraw/request and /deposit/marzpay) -- so opening
// Records right after submitting a withdrawal painted the STALE cached
// list, missing the just-created "Processing" row entirely, and even a
// second open could still miss it depending on exactly when the FIRST
// open's own background refetch happened to land. Owner: "a pending
// withdrawal order is not created... l want it to be created" -- it WAS
// being created server-side the whole time, the client just never told
// itself to look again. Same "refresh the relevant STATE slice right after
// a successful money action" pattern submitCheckin() already uses for
// STATE.account.
async function refreshTransactionsCache(){
  const r = await api('/transactions');
  if (r.status === 'success') { STATE.transactions = r.transactions; STATE.transactionsTruncated = !!r.truncated; _recordsLoadFailed = false; }
}
var _withdrawSubmitting = false;
window.submitWithdraw = async function(){
  const submitBtn = $('witSubmitBtn');
  if (!submitBtn || submitBtn.disabled || _withdrawSubmitting || !$('witAmount')) return;
  const amount = parseMoneyInput($('witAmount').value);
  // Whichever saved wallet is currently selected on screen -- may be one of
  // several now that Snack allows saving more than one (see
  // witSelectedWallet()'s own comment).
  const acct = witSelectedWallet();
  if (!amount || amount <= 0) return notify('Enter a valid amount.');
  // Mirrors the server's rule so the member is told BEFORE a round trip.
  // The server checks it again -- this is a courtesy, not the enforcement.
  const wMult = Math.max(0, Math.floor(Number((STATE.settings || {}).withdrawMultiple) || 0));
  const wMin = Number((STATE.settings || {}).minWithdraw) || 0;
  // The minimum is checked first, as the server does, so the suggestions below can never be amounts under it.
  if (wMin > 0 && amount < wMin) return notify(`The minimum withdrawal is ${fmtUGX(wMin)}.`);
  if (wMult > 0 && amount % wMult !== 0) {
    const low = Math.floor(amount / wMult) * wMult, high = low + wMult;
    return notify(`The withdrawal must be a multiple of ${fmtUGX(wMult)}. Try ${fmtUGX(low || high)} or ${fmtUGX(high)}.`);
  }
  // Owner: "I want a notify to appear when one tries to press confirm
  // cashout but when he hasn't saved a bank." Confirm Cash Out used to be a
  // plain HTML `disabled` button whenever there was no wallet -- a disabled
  // button swallows a tap with zero feedback, so the member saw nothing at
  // all. It's tappable unconditionally now (see paintWithdrawSheet()); this
  // check is what actually tells them why nothing happened.
  if (!acct) return notify('Please add a payout wallet before withdrawing.');
  // Told here so the member is not asked to wait on a request the server will refuse anyway.
  const win = withdrawWindow(STATE.settings || {});
  if (win.enabled && !win.open && !(STATE.account && STATE.account.withdrawAnytime))
    return notify(`Withdrawals are open from ${win.from} to ${win.to}. Please come back then.`);
  // COMPULSORY Google Authenticator: no set-up yet -> the member is told and taken to the set-up page BEFORE any Trade Password is asked (the server refuses
  // the withdrawal as well, so a changed app gains nothing).
  if (witNeedsAuthSetup()) return gaRequiredNotice();
  // Snack has no Trade Password: the member taps Withdraw and the request goes straight through.
  // Google Authenticator, when the member turned it on: the code is asked right after the Trade Password. The SERVER enforces it either way.
  let witCode = '';
  if (authRequiredToWithdraw() && STATE.account && STATE.account.twofaEnabled) {
    witCode = await askAuthCode();
    if (witCode === null) return;
    if (!witCode) return notify('Enter the 6-digit code from Google Authenticator.');
  }
  _withdrawSubmitting = true;
  submitBtn.disabled = true;
  let r;
  try { r = await post('/withdraw/request', Object.assign({ amount, network: acct.network, phone: acct.phone }, witCode ? { totp: witCode } : {})); }
  finally {
    _withdrawSubmitting = false;
    submitBtn.disabled = false;
    // A background /bank/list landing mid-request can have repainted the
    // wallet block (see openWithdrawSheet()) and left a DIFFERENT button
    // element in the DOM -- disabled state is only ever about an in-flight
    // request now, not wallet presence, so the new one is simply enabled.
    const current = $('witSubmitBtn');
    if (current && current !== submitBtn) current.disabled = false;
  }
  if (r.stale) return;
  if (r.status !== 'success') {
    // Whatever the server says about the rule wins over the app's copy of it (settings are refreshed every 30 seconds): any Google Authenticator refusal means it is ON.
    if (/^TWOFA_/.test(r.code || '') && STATE.settings) STATE.settings.requireTwofaToWithdraw = true;
    if (r.code === 'TWOFA_REQUIRED' && STATE.account) STATE.account.twofaEnabled = true;   // the account says it is on: the next tap asks for the code
    if (r.code === 'TWOFA_SETUP_REQUIRED') {   // the server says it is compulsory and not set up (the app held an old copy of the account or of the rule)
      if (STATE.account) STATE.account.twofaEnabled = false;
      if (STATE.settings) STATE.settings.requireTwofaToWithdraw = true;
      return gaRequiredNotice();
    }
    return notify(r.message || 'Could not request withdrawal.');
  }
  // Owner: "why when l withdrawal the value still remains???"
  // Because nothing here refreshed it. The SERVER debits immediately --
  // /withdraw/request does walletBalance: increment(-amt) before it answers --
  // so the money really had left, but STATE.account still held the figure from
  // before the request and every screen kept painting it. Subtract it here so
  // the balance drops the moment the sheet closes, then let the live /account
  // fetch below confirm it.
  if (STATE.account) {
    STATE.account.walletBalance = Math.max(0, (Number(STATE.account.walletBalance) || 0) - amount);
  }
  // Owner: "on withdrawal submission, just that notify should say that withdrawal submitted successfully".
  // OK then opens the withdrawal records, where the request shows as processing.
  notify('Withdrawal submitted successfully' + (r.usedBackupCode ? `. You have ${Number(r.backupLeft) || 0} code${Number(r.backupLeft) === 1 ? '' : 's'} de secours.` : ''), () => openBalanceRecordSheet('withdraw'));
  if (_openSheetTitle === 'Withdraw' && $('witSubmitBtn') === submitBtn) closeSheet({ fromAction: true });
  refreshAfterWithdraw();
};
// The catch-up after a withdrawal, off the path between the server saying yes and
// the member being told. Not awaited: the balance above is already correct, and
// nothing on the dialog depends on either of these landing.
async function refreshAfterWithdraw(){
  try {
    const acc = await api('/account');
    if (acc.status === 'success') STATE.account = acc.account;
    await refreshTransactionsCache();
    if (STATE.page === 'home') renderHome();
    if (STATE.page === 'account') renderAccount();
  } catch (_) { /* the figure on screen is already the post-debit one */ }
}

// Owner: "investment confirmation dialog should be removed completely."
// Buy Now now purchases straight away. The card the button sits on is the
// only place the price and payout are shown before the money moves, which is
// why productCardHtml() must keep showing both.
// The button is disabled while the request is in flight -- with no dialog in
// the way, a double tap would otherwise fire two purchases, and /invest/create
// has no client-side retry guard of its own.
// Buy Now buys at once -- there is no confirmation pop-up (owner). A second tap while the purchase is on its way does nothing, so a double tap can never buy twice
// (the server also holds the per-member limit and the price the member was shown).
var _buyBusy = false;
window.openInvestConfirm = async function(tierKey, btn){
  const p = (STATE.products||[]).find(x => x.key === tierKey);
  if (!p || (btn && btn.disabled) || _buyBusy) return;
  _buyBusy = true;
  const label = btn ? btn.innerHTML : '';   // the whole button (cart icon + word), put back as it was
  if (btn) btn.textContent = 'Buying…';
  let result;
  try { result = await api('/invest/create', { method:'POST', body:JSON.stringify({ tierKey, expectedPrice: Number(p.price) || 0, expectedReturn: Number(p.expectedReturn) || undefined, cycle: Number(p.cycle) || undefined }) }); }   // the price, payout and length the card showed
  finally { _buyBusy = false; if (btn && btn.isConnected) btn.innerHTML = label || 'Buy Now'; }
  if (result.stale) return;
  if (result.status === 'error' && result.code === 'PRICE_CHANGED') { try { refreshCatalogNow(); } catch (_) {} }
  if (result.status !== 'success') {
    const short = result.code === 'INSUFFICIENT_BALANCE' || /^Need .*, have /.test(String(result.message || ''));
    if (short) {
      notify('Insufficient balance, redirecting to deposit...', () => openDepositSheet());
      setTimeout(() => { if (_notifyOnClose) closeNotify(); }, 1800);
      return;
    }
    notify(result.message || 'Could not complete investment');
    return;
  }
  // A bought product: the notice "Purchase successful", then the member is taken to the Income page (where the running product shows) by itself (owner).
  notify('Purchase successful', () => showPage('assets'));
  setTimeout(() => { if (_notifyOnClose) closeNotify(); }, 1500);
};

// The Cancel button and backdrop both call this by name from inline markup.
// It must be a window property; a missing global here leaves confirmBg up and
// keeps the document's scroll lock active, which traps the member on screen.
window.closeConfirm = function(){
  $('confirmBg').classList.remove('show'); dlgClosed();
  $('confirmSheet').innerHTML = '';
  if (!isScrollLockOverlayOpen()) unlockBodyScroll();
};

// ── PWA: install prompt + service worker auto-update ──
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window._installPrompt = e;
});
window.addEventListener('appinstalled', () => { window._installPrompt = null; });
// Owner, originally: "make when one taps download, it opens and middle
// there is a button download, and in background there is image uploaded
// from admin panel" -- built as its own full screen (openDownloadSheet(),
// with an admin-uploadable 'downloadbg' backdrop). Later reversed: "remove
// that stuff of download app background, here, one just taps on and it
// stimulates downloading, no going inside, so remove download app back
// image input." The Account row below now calls promptInstallApp()
// directly -- no screen in between -- and the 'downloadbg' image slot, its
// admin upload UI, and this function are gone, not just unlinked.
window.promptInstallApp = async function(){
  if (!window._installPrompt) { notify('Already installed, or your browser doesn\'t support installing ' + brandName() + '.'); return; }
  window._installPrompt.prompt();
  await window._installPrompt.userChoice.catch(() => null);
  window._installPrompt = null;
};
// ── CLAIM DIALOG: "Claim successful +amount" with one OK (Order gifts, Gift Code, app claim) ──
window.ptClaimDialog = function(amount){
  const old = $('ptClaimBg'); if (old) old.remove();
  const bg = document.createElement('div');
  bg.id = 'ptClaimBg'; bg.className = 'pt-claim-bg';
  bg.innerHTML = `<div class="pt-claim" role="dialog" aria-modal="true"><span class="tick"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12.6l4 4 8-8.6"/></svg></span><h3>Claim successful</h3><b>+${esc(vMoney2(amount))}</b><button type="button" onclick="closeClaimDialog()">OK</button></div>`;
  bg.onclick = e => { if (e.target === bg) closeClaimDialog(); };
  document.body.appendChild(bg);
  requestAnimationFrame(() => bg.classList.add('show'));
};
// ── GIFT CODE WIN CARD (owner's recording): gift picture, "Congratulations!", "You won", the amount big in red, "New Balance: ..." and Collect, over the page
// dimmed red and blurred with soft red bubbles. Only the Gift Code uses it; Order Gifts and the app reward keep the "Claim successful" card above.
window.ptWinDialog = function(amount, balance){
  const old = $('ptWinBg'); if (old) old.remove();
  const bg = document.createElement('div');
  bg.id = 'ptWinBg'; bg.className = 'pt-win-bg sn-win-bg';
  // Rose petals drift down from the top of the screen, behind the card, for as long as the card is open (the owner's screenshot).
  let petals = '';
  for (let i = 0; i < 16; i++) {
    const w = 14 + shareRand(16), left = 2 + shareRand(94), dur = 5 + shareRand(40) / 10, delay = -shareRand(60) / 10, dx = shareRand(90) - 45, rot = 220 + shareRand(260), hue = shareRand(3);
    petals += '<i class="p' + hue + '" style="width:' + w + 'px;height:' + Math.round(w * 1.35) + 'px;left:' + left + '%;--dx:' + dx + 'px;--rot:' + rot + 'deg;animation-duration:' + dur + 's;animation-delay:' + delay + 's"></i>';
  }
  bg.innerHTML = '<div class="pt-win-fx" aria-hidden="true">' + petals + '</div><div class="pt-win sn-win" role="dialog" aria-modal="true">'
    + '<button type="button" class="sn-winx" onclick="closeWinDialog()" aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6L6 18" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg></button>'
    + '<h3>Congratulations!</h3><p class="w">You won</p><b class="amt" id="ptWinAmt"><span>' + esc(vMoney2(amount)) + '</span></b>'
    + '<p class="nb"><span>New Balance:</span> ' + esc(vMoney2(balance)) + '</p><button type="button" class="sn-winok" onclick="closeWinDialog()">Collect</button></div>';
  bg.onclick = e => { if (e.target === bg) closeWinDialog(); };
  document.body.appendChild(bg);
  const a = $('ptWinAmt'); if (a) { const t = a.firstChild, box = a.parentNode.clientWidth - 40; let fs = 36; while (t.getBoundingClientRect().width > box && fs > 20) { fs -= 1; a.style.fontSize = fs + 'px'; } }
  requestAnimationFrame(() => bg.classList.add('show'));
};
window.closeWinDialog = function(){ const bg = $('ptWinBg'); if (bg) { bg.classList.remove('show'); setTimeout(() => bg.remove(), 200); } };
window.closeClaimDialog = function(){ const bg = $('ptClaimBg'); if (bg) { bg.classList.remove('show'); setTimeout(() => bg.remove(), 200); } };

// ── ORDER GIFTS: one card per product that carries a gift; "receive" is live once the member has bought it ──
window.openOrderGiftsPage = async function(){
  openSheet('Order Gifts', '<div class="pt-og"><div class="pt-ogload">Loading...</div></div>');
  const r = await api('/gifts/list');
  if (_openSheetTitle !== 'Order Gifts') return;
  STATE.gifts = r.status === 'success' ? r.gifts : null;
  paintOrderGifts(r.status === 'success');
};
function paintOrderGifts(ok){
  const box = document.querySelector('.pt-og'); if (!box) return;
  if (!ok) { box.innerHTML = '<div class="pt-ogload" onclick="openOrderGiftsPage()">Could not load. Tap to retry.</div>'; return; }
  const list = STATE.gifts || [];
  if (!list.length) { box.innerHTML = '<div class="pt-ogload">No gifts yet</div>'; return; }
  box.innerHTML = list.map(g => `<div class="pt-og-card"><div class="t"><b>${esc(g.name)}</b><span>Cadeau : <i>${esc(cur() + ' ' + (Number(g.amount) || 0).toFixed(2))}</i></span></div>
    <button type="button" class="${g.owned && !g.claimed ? 'on' : ''}" ${g.owned && !g.claimed ? `onclick="claimOrderGift('${esc(g.key)}',this)"` : 'disabled'}>${g.claimed ? 'received' : 'receive'}</button></div>`).join('');
}
window.claimOrderGift = async function(key, btn){
  if (!rapidTapGuardOk('gift:' + key)) return;
  if (btn) btn.disabled = true;
  const r = await post('/gifts/claim', { key });
  if (r.stale) return;
  if (r.status !== 'success') {
    if (r.code === 'ALREADY_CLAIMED') { const done = (STATE.gifts || []).find(x => x.key === key); if (done) { done.claimed = true; paintOrderGifts(true); } }   // received on another phone: the card must say so
    else if (btn) btn.disabled = false;
    return notify(r.message || 'Could not receive this gift');
  }
  const g = (STATE.gifts || []).find(x => x.key === key); if (g) g.claimed = true;
  if (STATE.account && r.walletBalance != null) STATE.account.walletBalance = r.walletBalance;
  paintOrderGifts(true);
  ptClaimDialog(r.amount);
  refreshTransactionsCache().catch(() => {});
};

// ── DOWNLOAD APP ──
var PT_DL_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
var PT_DL_GIFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v8h14v-8M12 8H8a2.5 2.5 0 1 1 0-5c2.5 0 4 3 4 5zm0 0h4a2.5 2.5 0 1 0 0-5c-2.5 0-4 3-4 5z"/></svg>';
var PT_DL_TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.6l4.4 4.4L19 7.4"/></svg>';
// The Claim button, or "Reward claimed" (pale, not tappable) once this member has taken it.
function ptClaimButtonHtml(claim){
  if (STATE.account && STATE.account.appClaimed === true) return `<button type="button" class="pt-dlbtn claim claimed" id="ptAppClaimBtn" disabled>${PT_DL_TICK}<span>Reward claimed</span></button>`;
  return claim > 0 ? `<button type="button" class="pt-dlbtn claim" id="ptAppClaimBtn" onclick="claimAppReward(this)">${PT_DL_GIFT}<span>Claim ${esc(numGroup(claim, true))}</span></button>` : '';
}
window.openDownloadPage = function(){
  const claim = 0;   // Snack has no Claim button on the Download page (the admin control is gone too)
  const faq = [['Installation is blocked by my phone', 'Open Settings, find "Special app access" or "Install unknown apps", and allow your browser to install apps. Then run the APK file again from your browser\'s downloads.'],
    ['The download does not start', 'Make sure you are opening this page in a normal mobile browser. In-app browsers (for example inside social apps) may block APK downloads - tap the menu at the top right and choose "Open in browser".'],
    ['Can I use this app on iPhone?', 'The app is currently available for Android only. Please open this page on an Android phone to download and install it.']];
  const step = (n, t, d) => `<div class="pt-step"><span>${n}</span><div><b>${t}</b><p>${d}</p></div></div>`;
  openSheet('Download App', `<div class="pt-dl">
    <section class="pt-dlhero">
      <button type="button" class="pt-dlback" onclick="closeSheet()" aria-label="Return"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
      <span class="pt-dllogo">${STATE.logo ? `<img src="${esc(STATE.logo)}" alt="">` : ''}</span>
      <h2>${esc(brandName())}</h2>
      <p class="sub">Application officielle · Rapide &amp; Sécurisée</p>
      <div class="chips"><span>Android 7.0+</span><span>3,4 Mo</span><span>Officielle</span></div>
      <button type="button" class="pt-dlbtn" onclick="promptInstallApp()">${PT_DL_DOWN}<span>Télécharger l'APK</span></button>
      ${ptClaimButtonHtml(claim)}
      <p class="cap">Téléchargement gratuit · Touchez le bouton ci-dessus pour installer</p>
    </section>
    <section class="pt-dlcard"><h3><i></i>Installer en 3 étapes</h3>
      ${step(1, 'Download the APK', 'Tap the download button and wait for the file to finish downloading.')}${step(2, 'Allow installation', 'If prompted, enable "Install unknown apps" for your browser in settings.')}${step(3, 'Open and sign in', 'Install the app, open it and sign in with your existing account.')}
    </section>
    <div class="pt-dltiles"><div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l7 2.5V11c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V5.5z"/></svg><b>Sécurisée</b><span>Données chiffrées</span></div><div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/></svg><b>Rapide</b><span>Application légère</span></div><div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg><b>Officielle</b><span>Téléchargement direct</span></div></div>
    <section class="pt-dlcard faq"><h3><i></i>FAQ</h3>${faq.map((f, i) => `<div class="pt-faq"><button type="button" onclick="ptFaq(this)"><b>${f[0]}</b><em>+</em></button><p>${f[1]}</p></div>`).join('')}</section>
    <p class="pt-dlfoot">${esc(brandName())} Client officiel<br>© ${new Date().getFullYear()} Tous droits réservés</p>
  </div>`);
};
window.ptFaq = function(btn){
  const row = btn.closest('.pt-faq'); const open = row.classList.toggle('open');
  btn.querySelector('em').textContent = open ? '-' : '+';
};
window.claimAppReward = async function(btn){
  if (!rapidTapGuardOk('appclaim')) return;
  if (btn) btn.disabled = true;
  const r = await post('/app/claim', {});
  if (r.stale) return;
  if (btn) btn.disabled = false;
  if (r.code === 'ALREADY_CLAIMED') { if (STATE.account) STATE.account.appClaimed = true; const cb0 = $('ptAppClaimBtn'); if (cb0) cb0.outerHTML = ptClaimButtonHtml(0); return notify(r.message || 'You have already claimed this.'); }
  if (r.status !== 'success') return notify(r.message || 'Could not claim right now');
  if (STATE.account && r.walletBalance != null) STATE.account.walletBalance = r.walletBalance;
  if (STATE.account) STATE.account.appClaimed = true;
  const cb = $('ptAppClaimBtn'); if (cb) cb.outerHTML = ptClaimButtonHtml(0);
  ptClaimDialog(r.amount);
  refreshTransactionsCache().catch(() => {});
};

// ── ABOUT US: the admin's two banners, then the admin's own HTML (cleaned) ──
// Everything below the banners is ONE piece of HTML pasted in Admin > Banners > About page. The server cleans it when it is saved and this
// function cleans it again: no scripts, frames, forms, styles that load things, event handlers or javascript: links.
function ptCleanHtml(html){
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  const kill = 'script,iframe,object,embed,link,meta,base,form,noscript,frame,frameset,applet,input,button,textarea,select';
  tpl.content.querySelectorAll(kill).forEach(n => n.remove());
  tpl.content.querySelectorAll('*').forEach(el => {
    [...el.attributes].forEach(a => {
      const n = a.name.toLowerCase(), v = String(a.value).replace(/[\s\u0000-\u001f]/g, '').toLowerCase();
      if (n.startsWith('on')) el.removeAttribute(a.name);
      else if (['href', 'src', 'xlink:href', 'action', 'formaction', 'srcset', 'poster'].includes(n) && /^(javascript|vbscript|data:text)/.test(v)) el.removeAttribute(a.name);
      else if (n === 'style' && /expression\(|javascript:|url\(\s*['"]?\s*(javascript|data:text)/i.test(a.value)) el.removeAttribute(a.name);
    });
    if (el.tagName === 'A') { el.setAttribute('rel', 'noopener noreferrer'); if (el.getAttribute('target')) el.setAttribute('target', '_blank'); }
    if (el.tagName === 'STYLE') el.textContent = String(el.textContent).replace(/@import[^;]*;?|expression\([^)]*\)|javascript:/gi, '');
  });
  return tpl.innerHTML;
}

// Owner: "remove double loading of startup loader or system it's self it
// can loading the again it reloads automatically without touching it so
// remove it, the system should launch once per user's request." This app
// ships a new build almost every round (sw.js's own cache version bumps
// nearly every commit) -- checkForUpdate() below runs hourly AND on every
// tab focus/visibility change, so a member who simply switches back to
// this tab after using another app for a few minutes was very likely to
// have a new service worker already waiting, take control
// (controllerchange), and get bounced straight back to the loading
// screen via an UNPROMPTED location.reload() -- exactly "reloads
// automatically without touching it." Genuine auto-update behavior, not
// a bug in the sense of doing the wrong thing, but the owner explicitly
// doesn't want the app ever reloading itself outside of the member's own
// action of launching it. Fixed by dropping the forced reload entirely --
// the new service worker still activates and takes over in the
// background exactly as before (clients.claim() is unchanged, sw.js
// itself untouched), so the NEXT genuine launch (closing and reopening
// the app, or a manual browser refresh) already serves the fresh shell
// via sw.js's own network-first navigation strategy, with zero silent
// interruption of whatever the member is doing right now.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      // register() normally resolves WITH a registration, but it can resolve
      // with nothing where service workers are blocked by policy or by the
      // browser. Unguarded, the first visibilitychange after that threw
      // "Cannot read properties of undefined (reading 'update')" -- harmless
      // to the member, but a real uncaught error on every return to the app.
      if (!reg) return;
      const checkForUpdate = () => reg.update().catch(() => {});
      setInterval(checkForUpdate, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
      window.addEventListener('focus', checkForUpdate);
    }).catch(() => {});
  });
}

// ── MOVING THIS SESSION ONTO A DIFFERENT ADDRESS ──
// ── START ──
captureReferralFromUrl();
// Asked alongside boot() rather than before it: one extra round trip in
// front of the loading screen would slow down every single arrival to buy a
// decision that, most of the time, is "stay where you are". If the answer is
// "move", the page navigates and whatever boot() had started is discarded
// with it.
// The dialling-code chips are static "+256" in the markup; a returning
// device already knows its region from localStorage (restoreRegion above),
// so paint them from it before the first network reply lands rather than
// showing Uganda's code to a Kenyan for a beat.
paintRegionChrome();
// Same reasoning for the language: the country's allowed list came back with
// the region and was cached with it, so a returning device opens straight
// into the language it was left in instead of showing English until
// /public/settings lands. The observer is started first so anything the boot
// path renders is translated as it appears, not after a visible flash.
var _bootPromise = boot();


// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
// SNACK PAGES: the structure of the owner's screenshots (Potato's operating code underneath: STATE, api(), products, buy, wallet ...).
// Each page below REPLACES Potato's own page of the same name (a later function declaration wins).
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
var SN_ICO = {
  mail: '<svg viewBox="0 0 20 16" width="20" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="1" y="1" width="18" height="14" rx="3.2"/><path d="M2.2 4.2 10 9.8l7.8-5.6"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#035797" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="6" width="17" height="13" rx="2.8"/><path d="M3.5 10.5h17M7.5 3.5l3 2.5M15.8 14.3h2"/><path d="M8 14.6l1.8-1.8M8 14.6l1.8 1.8M8 14.6h4.4" /></svg>',
  plane: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M21 3 3 10.4l6.3 2.5L11 20l3-4.6 4.4 3.4z"/><path d="M9.3 12.9 21 3"/></svg>',
  headset: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 13.5v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="3" y="12.5" width="3.6" height="5.6" rx="1.6"/><rect x="17.4" y="12.5" width="3.6" height="5.6" rx="1.6"/><path d="M19.2 18.3c0 1.8-1.7 2.7-4.2 2.7"/><circle cx="12" cy="9" r="2"/></svg>',
  cart: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3 4h2.4l.5 2H21l-2.2 8.2H8.3L6.5 4.9 6 3.6 3 3.5zM9 17.2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zm8 0a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="30" height="30" fill="#fff"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h1.2c.9 0 1.6.7 1.6 1.6v8c0 .9-.7 1.6-1.6 1.6H5.8c-.9 0-1.6-.7-1.6-1.6v-8c0-.9.7-1.6 1.6-1.6zm2.2 0h5.6V7.5a2.8 2.8 0 0 0-5.6 0z"/></svg>'
};
function snMoney(n){ return cur() + ' ' + (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function snTopBar(){
  return '<header class="sn-top"><button class="sn-mail" type="button" onclick="openMessagesSheet()" aria-label="Messages">' + SN_ICO.mail + '<i class="sn-mdot" id="msgDot" style="display:none"></i></button><h1 data-brandname></h1><button class="sn-en" type="button" data-no-i18n onclick="openLangSheet(event)">' + SN_ICO.globe + '<b>' + LANG.toUpperCase() + '</b></button></header>';
}
function snProductHtml(p){
  const { cycle, daily, expected } = planFigures(p);
  const limit = Number(p.buyLimit) || 0, owned = vOwnedCount(p.key), open = mgProductOpen(p);
  const pic = p.image ? '<img src="' + esc(p.image) + '" alt="" draggable="false" onerror="this.style.display=\'none\'">' : '<span class="sn-glyph">' + esc(String(p.name || '?').trim()[0] || '?') + '</span>';
  const locked = !open && !(limit > 0 && owned >= limit);
  let btn;
  if (limit > 0 && owned >= limit) btn = '<button class="sn-buy off" type="button" disabled>' + SN_ICO.cart + '<span>Buy now</span></button>';
  else if (open) btn = '<button class="sn-buy" type="button" onclick="openInvestConfirm(\'' + esc(p.key) + '\',this)">' + SN_ICO.cart + '<span>Buy now</span></button>';
  else btn = '<button class="sn-buy soon" type="button" onclick="notify(\'Coming soon, please wait\')"><span>Coming Soon</span></button>';
  return '<section class="sn-vip" data-key="' + esc(p.key) + '">' + snOrnament() + '<div class="sn-vip-h">' + esc(p.name) + '</div><div class="sn-vip-b">'
    + '<div class="sn-pic' + (locked ? ' locked' : '') + '">' + pic + (limit > 0 ? '<span class="sn-tag">' + owned + '/' + limit + '</span>' : '') + (locked ? '<div class="sn-lockbox">' + SN_ICO.lock + '<b>Coming Soon</b></div>' : '') + '</div>'
    + '<div class="sn-grid"><div><b>' + esc(snMoney(p.price)) + '</b><i>Price</i></div><div><b>' + esc(snMoney(daily)) + '</b><i>Daily profit</i></div><div><b>' + cycle + '</b><i>Lock period</i></div><div><b>' + esc(snMoney(expected)) + '</b><i>Total profit</i></div></div>'
    + btn + '</div></section>';
}
// ---- Christmas ornament: a red "Christmas SALE" / "Soldes de Noël" bauble that hangs from a gold string on every product card and swings.
// The picture is drawn once (SN_ORN_SYM, placed at the top of Home); each card only carries its two lines of words. Admin > Settings switches it off.
var SN_ORN_SYM = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs><linearGradient id="red" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0343a"/><stop offset=".55" stop-color="#d4141c"/><stop offset="1" stop-color="#a50d15"/></linearGradient><linearGradient id="gld" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".5" stop-color="#f2b705"/><stop offset="1" stop-color="#b57d00"/></linearGradient></defs><symbol id="snOrnSym" viewBox="0 0 132 118"><line x1="66" y1="0" x2="66" y2="24" stroke="#d9a400" stroke-width="1.6"/><g><path d="M66 27c-9-14-19-5-9 0M66 27c9-14 19-5 9 0" fill="none" stroke="#d9a400" stroke-width="1.3" stroke-linecap="round"/><rect x="58" y="23" width="16" height="13" rx="2.2" fill="url(#gld)"/><rect x="56.5" y="22" width="19" height="4" rx="1.6" fill="#f7cf3a"/><rect x="60" y="25" width="3" height="10" rx="1.2" fill="#fff" opacity=".35"/></g><polygon points="14,69 114,60 109,66 120,78 112,84 120,94 26,102 31,92 18,88 24,80 14,74" fill="#7d0b12" opacity=".55"/><polygon points="11,64 112,53 108,62 118,74 110,80 118,90 24,98 30,88 15,84 22,76 11,70" fill="url(#red)" stroke="#fff" stroke-opacity=".35" stroke-width=".8"/><path d="M22 71.6L22.672 73.328 24.4 74 22.672 74.672 22 76.4 21.328 74.672 19.6 74 21.328 73.328Z" fill="#fff" opacity=".9"/><path d="M108 67.8L108.616 69.384 110.2 70 108.616 70.616 108 72.2 107.384 70.616 105.8 70 107.384 69.384Z" fill="#fff" opacity=".9"/><path d="M34 90.2L34.504 91.496 35.8 92 34.504 92.504 34 93.8 33.496 92.504 32.2 92 33.496 91.496Z" fill="#fff" opacity=".9"/><path d="M98 90.2L98.504 91.496 99.8 92 98.504 92.504 98 93.8 97.496 92.504 96.2 92 97.496 91.496Z" fill="#fff" opacity=".9"/><path d="M80 58.4L80.448 59.552 81.6 60 80.448 60.448 80 61.6 79.552 60.448 78.4 60 79.552 59.552Z" fill="#fff" opacity=".9"/><path d="M40 60.4L40.448 61.552 41.6 62 40.448 62.448 40 63.6 39.552 62.448 38.4 62 39.552 61.552Z" fill="#fff" opacity=".9"/><ellipse cx="28.4" cy="101.0" rx="2.375" ry="6.84" transform="rotate(141 28.4 101.0)" fill="#1f7a2e"/><ellipse cx="27.0" cy="102.6" rx="2.375" ry="7.98" transform="rotate(167 27.0 102.6)" fill="#2e9a3a"/><ellipse cx="24.1" cy="103.4" rx="2.375" ry="8.74" transform="rotate(199 24.1 103.4)" fill="#3fae48"/><ellipse cx="22.3" cy="101.0" rx="2.375" ry="7.98" transform="rotate(231 22.3 101.0)" fill="#2e9a3a"/><ellipse cx="22.3" cy="98.8" rx="2.375" ry="6.84" transform="rotate(257 22.3 98.8)" fill="#17692a"/><ellipse cx="38.6" cy="103.8" rx="2.375" ry="6.84" transform="rotate(137 38.6 103.8)" fill="#1f7a2e"/><ellipse cx="37.4" cy="105.6" rx="2.375" ry="7.98" transform="rotate(163 37.4 105.6)" fill="#2e9a3a"/><ellipse cx="34.6" cy="106.6" rx="2.375" ry="8.74" transform="rotate(195 34.6 106.6)" fill="#3fae48"/><ellipse cx="32.5" cy="104.3" rx="2.375" ry="7.98" transform="rotate(227 32.5 104.3)" fill="#2e9a3a"/><ellipse cx="32.4" cy="102.2" rx="2.375" ry="6.84" transform="rotate(253 32.4 102.2)" fill="#17692a"/><ellipse cx="48.8" cy="105.8" rx="2.375" ry="6.84" transform="rotate(132 48.8 105.8)" fill="#1f7a2e"/><ellipse cx="47.8" cy="107.7" rx="2.375" ry="7.98" transform="rotate(158 47.8 107.7)" fill="#2e9a3a"/><ellipse cx="45.0" cy="108.9" rx="2.375" ry="8.74" transform="rotate(190 45.0 108.9)" fill="#3fae48"/><ellipse cx="42.8" cy="106.8" rx="2.375" ry="7.98" transform="rotate(222 42.8 106.8)" fill="#2e9a3a"/><ellipse cx="42.5" cy="104.7" rx="2.375" ry="6.84" transform="rotate(248 42.5 104.7)" fill="#17692a"/><ellipse cx="59.0" cy="106.8" rx="2.375" ry="6.84" transform="rotate(127 59.0 106.8)" fill="#1f7a2e"/><ellipse cx="58.2" cy="108.8" rx="2.375" ry="7.98" transform="rotate(153 58.2 108.8)" fill="#2e9a3a"/><ellipse cx="55.5" cy="110.2" rx="2.375" ry="8.74" transform="rotate(185 55.5 110.2)" fill="#3fae48"/><ellipse cx="53.1" cy="108.4" rx="2.375" ry="7.98" transform="rotate(217 53.1 108.4)" fill="#2e9a3a"/><ellipse cx="52.6" cy="106.3" rx="2.375" ry="6.84" transform="rotate(243 52.6 106.3)" fill="#17692a"/><ellipse cx="69.2" cy="107.0" rx="2.375" ry="6.84" transform="rotate(122 69.2 107.0)" fill="#1f7a2e"/><ellipse cx="68.5" cy="109.0" rx="2.375" ry="7.98" transform="rotate(148 68.5 109.0)" fill="#2e9a3a"/><ellipse cx="66.0" cy="110.7" rx="2.375" ry="8.74" transform="rotate(180 66.0 110.7)" fill="#3fae48"/><ellipse cx="63.5" cy="109.0" rx="2.375" ry="7.98" transform="rotate(212 63.5 109.0)" fill="#2e9a3a"/><ellipse cx="62.8" cy="107.0" rx="2.375" ry="6.84" transform="rotate(238 62.8 107.0)" fill="#17692a"/><ellipse cx="79.4" cy="106.3" rx="2.375" ry="6.84" transform="rotate(117 79.4 106.3)" fill="#1f7a2e"/><ellipse cx="78.9" cy="108.4" rx="2.375" ry="7.98" transform="rotate(143 78.9 108.4)" fill="#2e9a3a"/><ellipse cx="76.5" cy="110.2" rx="2.375" ry="8.74" transform="rotate(175 76.5 110.2)" fill="#3fae48"/><ellipse cx="73.8" cy="108.8" rx="2.375" ry="7.98" transform="rotate(207 73.8 108.8)" fill="#2e9a3a"/><ellipse cx="73.0" cy="106.8" rx="2.375" ry="6.84" transform="rotate(233 73.0 106.8)" fill="#17692a"/><ellipse cx="89.5" cy="104.7" rx="2.375" ry="6.84" transform="rotate(112 89.5 104.7)" fill="#1f7a2e"/><ellipse cx="89.2" cy="106.8" rx="2.375" ry="7.98" transform="rotate(138 89.2 106.8)" fill="#2e9a3a"/><ellipse cx="87.0" cy="108.9" rx="2.375" ry="8.74" transform="rotate(170 87.0 108.9)" fill="#3fae48"/><ellipse cx="84.2" cy="107.7" rx="2.375" ry="7.98" transform="rotate(202 84.2 107.7)" fill="#2e9a3a"/><ellipse cx="83.2" cy="105.8" rx="2.375" ry="6.84" transform="rotate(228 83.2 105.8)" fill="#17692a"/><ellipse cx="99.6" cy="102.2" rx="2.375" ry="6.84" transform="rotate(107 99.6 102.2)" fill="#1f7a2e"/><ellipse cx="99.5" cy="104.3" rx="2.375" ry="7.98" transform="rotate(133 99.5 104.3)" fill="#2e9a3a"/><ellipse cx="97.4" cy="106.6" rx="2.375" ry="8.74" transform="rotate(165 97.4 106.6)" fill="#3fae48"/><ellipse cx="94.6" cy="105.6" rx="2.375" ry="7.98" transform="rotate(197 94.6 105.6)" fill="#2e9a3a"/><ellipse cx="93.4" cy="103.8" rx="2.375" ry="6.84" transform="rotate(223 93.4 103.8)" fill="#17692a"/><ellipse cx="109.7" cy="98.8" rx="2.375" ry="6.84" transform="rotate(103 109.7 98.8)" fill="#1f7a2e"/><ellipse cx="109.7" cy="101.0" rx="2.375" ry="7.98" transform="rotate(129 109.7 101.0)" fill="#2e9a3a"/><ellipse cx="107.9" cy="103.4" rx="2.375" ry="8.74" transform="rotate(161 107.9 103.4)" fill="#3fae48"/><ellipse cx="105.0" cy="102.6" rx="2.375" ry="7.98" transform="rotate(193 105.0 102.6)" fill="#2e9a3a"/><ellipse cx="103.6" cy="101.0" rx="2.375" ry="6.84" transform="rotate(219 103.6 101.0)" fill="#17692a"/><circle cx="30" cy="100" r="4.2" fill="url(#gld)"/><circle cx="28.5" cy="98.5" r="1.2" fill="#fff" opacity=".8"/><circle cx="104" cy="100" r="4.2" fill="url(#gld)"/><circle cx="102.5" cy="98.5" r="1.2" fill="#fff" opacity=".8"/><circle cx="46" cy="106" r="2.3" fill="#c4202a"/><circle cx="45.3" cy="105.3" r=".7" fill="#fff" opacity=".8"/><circle cx="86" cy="108" r="2.3" fill="#c4202a"/><circle cx="85.3" cy="107.3" r=".7" fill="#fff" opacity=".8"/><circle cx="60" cy="111" r="2.3" fill="#c4202a"/><circle cx="59.3" cy="110.3" r=".7" fill="#fff" opacity=".8"/><ellipse cx="10.0" cy="62.0" rx="2.5" ry="7.2" transform="rotate(-90 10.0 62.0)" fill="#1f7a2e"/><ellipse cx="9.5" cy="59.8" rx="2.5" ry="8.4" transform="rotate(-64 9.5 59.8)" fill="#2e9a3a"/><ellipse cx="10.9" cy="56.9" rx="2.5" ry="9.200000000000001" transform="rotate(-32 10.9 56.9)" fill="#3fae48"/><ellipse cx="14.0" cy="57.0" rx="2.5" ry="8.4" transform="rotate(0 14.0 57.0)" fill="#2e9a3a"/><ellipse cx="15.8" cy="58.4" rx="2.5" ry="7.2" transform="rotate(26 15.8 58.4)" fill="#17692a"/><ellipse cx="20.4" cy="55.8" rx="2.5" ry="7.2" transform="rotate(-85 20.4 55.8)" fill="#1f7a2e"/><ellipse cx="20.1" cy="53.6" rx="2.5" ry="8.4" transform="rotate(-59 20.1 53.6)" fill="#2e9a3a"/><ellipse cx="21.7" cy="50.8" rx="2.5" ry="9.200000000000001" transform="rotate(-27 21.7 50.8)" fill="#3fae48"/><ellipse cx="24.9" cy="51.2" rx="2.5" ry="8.4" transform="rotate(5 24.9 51.2)" fill="#2e9a3a"/><ellipse cx="26.5" cy="52.8" rx="2.5" ry="7.2" transform="rotate(31 26.5 52.8)" fill="#17692a"/><ellipse cx="30.9" cy="50.8" rx="2.5" ry="7.2" transform="rotate(-79 30.9 50.8)" fill="#1f7a2e"/><ellipse cx="30.8" cy="48.6" rx="2.5" ry="8.4" transform="rotate(-53 30.8 48.6)" fill="#2e9a3a"/><ellipse cx="32.6" cy="46.0" rx="2.5" ry="9.200000000000001" transform="rotate(-21 32.6 46.0)" fill="#3fae48"/><ellipse cx="35.8" cy="46.7" rx="2.5" ry="8.4" transform="rotate(11 35.8 46.7)" fill="#2e9a3a"/><ellipse cx="37.2" cy="48.4" rx="2.5" ry="7.2" transform="rotate(37 37.2 48.4)" fill="#17692a"/><ellipse cx="41.4" cy="47.0" rx="2.5" ry="7.2" transform="rotate(-73 41.4 47.0)" fill="#1f7a2e"/><ellipse cx="41.5" cy="44.8" rx="2.5" ry="8.4" transform="rotate(-47 41.5 44.8)" fill="#2e9a3a"/><ellipse cx="43.6" cy="42.4" rx="2.5" ry="9.200000000000001" transform="rotate(-15 43.6 42.4)" fill="#3fae48"/><ellipse cx="46.7" cy="43.4" rx="2.5" ry="8.4" transform="rotate(17 46.7 43.4)" fill="#2e9a3a"/><ellipse cx="47.9" cy="45.3" rx="2.5" ry="7.2" transform="rotate(43 47.9 45.3)" fill="#17692a"/><ellipse cx="51.9" cy="44.4" rx="2.5" ry="7.2" transform="rotate(-67 51.9 44.4)" fill="#1f7a2e"/><ellipse cx="52.3" cy="42.2" rx="2.5" ry="8.4" transform="rotate(-41 52.3 42.2)" fill="#2e9a3a"/><ellipse cx="54.7" cy="40.1" rx="2.5" ry="9.200000000000001" transform="rotate(-9 54.7 40.1)" fill="#3fae48"/><ellipse cx="57.6" cy="41.4" rx="2.5" ry="8.4" transform="rotate(23 57.6 41.4)" fill="#2e9a3a"/><ellipse cx="58.6" cy="43.4" rx="2.5" ry="7.2" transform="rotate(49 58.6 43.4)" fill="#17692a"/><ellipse cx="62.5" cy="43.0" rx="2.5" ry="7.2" transform="rotate(-60 62.5 43.0)" fill="#1f7a2e"/><ellipse cx="63.2" cy="40.9" rx="2.5" ry="8.4" transform="rotate(-34 63.2 40.9)" fill="#2e9a3a"/><ellipse cx="65.8" cy="39.0" rx="2.5" ry="9.200000000000001" transform="rotate(-2 65.8 39.0)" fill="#3fae48"/><ellipse cx="68.5" cy="40.7" rx="2.5" ry="8.4" transform="rotate(30 68.5 40.7)" fill="#2e9a3a"/><ellipse cx="69.3" cy="42.8" rx="2.5" ry="7.2" transform="rotate(56 69.3 42.8)" fill="#17692a"/><ellipse cx="73.2" cy="42.8" rx="2.5" ry="7.2" transform="rotate(-54 73.2 42.8)" fill="#1f7a2e"/><ellipse cx="74.1" cy="40.8" rx="2.5" ry="8.4" transform="rotate(-28 74.1 40.8)" fill="#2e9a3a"/><ellipse cx="76.9" cy="39.2" rx="2.5" ry="9.200000000000001" transform="rotate(4 76.9 39.2)" fill="#3fae48"/><ellipse cx="79.4" cy="41.2" rx="2.5" ry="8.4" transform="rotate(36 79.4 41.2)" fill="#2e9a3a"/><ellipse cx="79.9" cy="43.3" rx="2.5" ry="7.2" transform="rotate(62 79.9 43.3)" fill="#17692a"/><ellipse cx="83.9" cy="43.9" rx="2.5" ry="7.2" transform="rotate(-47 83.9 43.9)" fill="#1f7a2e"/><ellipse cx="85.0" cy="41.9" rx="2.5" ry="8.4" transform="rotate(-21 85.0 41.9)" fill="#2e9a3a"/><ellipse cx="87.9" cy="40.7" rx="2.5" ry="9.200000000000001" transform="rotate(11 87.9 40.7)" fill="#3fae48"/><ellipse cx="90.2" cy="42.9" rx="2.5" ry="8.4" transform="rotate(43 90.2 42.9)" fill="#2e9a3a"/><ellipse cx="90.5" cy="45.2" rx="2.5" ry="7.2" transform="rotate(69 90.5 45.2)" fill="#17692a"/><ellipse cx="94.6" cy="46.2" rx="2.5" ry="7.2" transform="rotate(-41 94.6 46.2)" fill="#1f7a2e"/><ellipse cx="95.9" cy="44.4" rx="2.5" ry="8.4" transform="rotate(-15 95.9 44.4)" fill="#2e9a3a"/><ellipse cx="99.0" cy="43.5" rx="2.5" ry="9.200000000000001" transform="rotate(17 99.0 43.5)" fill="#3fae48"/><ellipse cx="101.0" cy="45.9" rx="2.5" ry="8.4" transform="rotate(49 101.0 45.9)" fill="#2e9a3a"/><ellipse cx="101.1" cy="48.2" rx="2.5" ry="7.2" transform="rotate(75 101.1 48.2)" fill="#17692a"/><ellipse cx="105.3" cy="49.7" rx="2.5" ry="7.2" transform="rotate(-35 105.3 49.7)" fill="#1f7a2e"/><ellipse cx="106.8" cy="48.1" rx="2.5" ry="8.4" transform="rotate(-9 106.8 48.1)" fill="#2e9a3a"/><ellipse cx="109.9" cy="47.5" rx="2.5" ry="9.200000000000001" transform="rotate(23 109.9 47.5)" fill="#3fae48"/><ellipse cx="111.7" cy="50.1" rx="2.5" ry="8.4" transform="rotate(55 111.7 50.1)" fill="#2e9a3a"/><ellipse cx="111.6" cy="52.4" rx="2.5" ry="7.2" transform="rotate(81 111.6 52.4)" fill="#17692a"/><ellipse cx="116.0" cy="54.5" rx="2.5" ry="7.2" transform="rotate(-30 116.0 54.5)" fill="#1f7a2e"/><ellipse cx="117.7" cy="53.0" rx="2.5" ry="8.4" transform="rotate(-4 117.7 53.0)" fill="#2e9a3a"/><ellipse cx="120.8" cy="52.7" rx="2.5" ry="9.200000000000001" transform="rotate(28 120.8 52.7)" fill="#3fae48"/><ellipse cx="122.3" cy="55.5" rx="2.5" ry="8.4" transform="rotate(60 122.3 55.5)" fill="#2e9a3a"/><ellipse cx="122.0" cy="57.7" rx="2.5" ry="7.2" transform="rotate(86 122.0 57.7)" fill="#17692a"/><circle cx="107" cy="59" r="4.2" fill="url(#gld)"/><circle cx="105.5" cy="57.5" r="1.2" fill="#fff" opacity=".8"/><circle cx="20" cy="60" r="2.3" fill="#c4202a"/><circle cx="19.3" cy="59.3" r=".7" fill="#fff" opacity=".8"/><circle cx="26" cy="57" r="2.3" fill="#c4202a"/><circle cx="25.3" cy="56.3" r=".7" fill="#fff" opacity=".8"/><circle cx="112" cy="53" r="2.3" fill="#c4202a"/><circle cx="111.3" cy="52.3" r=".7" fill="#fff" opacity=".8"/><g><path d="M66 41C50 25 36 31 40 44 44 53 58 50 66 45Z" fill="#d51f26"/><path d="M66 41C82 25 96 31 92 44 88 53 74 50 66 45Z" fill="#d51f26"/><path d="M66 41C52 31 42 35 44 43 46 48 56 47 66 44Z" fill="#ef3a40"/><path d="M66 41C80 31 90 35 88 43 86 48 76 47 66 44Z" fill="#ef3a40"/><path d="M62 45L55 58 63 54 66 60 69 54 77 58 70 45Z" fill="#b8141b"/><rect x="60" y="38" width="12" height="11" rx="3" fill="#c6161d"/><path d="M62 40h8" stroke="#ff7a7e" stroke-width="1.2" stroke-linecap="round"/></g></symbol></svg>';
function snOrnament(){
  if (STATE && STATE.settings && STATE.settings.christmasSale === false) return '';
  const fr = LANG === 'fr', a = fr ? 'Soldes de' : 'Christmas', b = fr ? 'NOËL' : 'SALE';
  const label = fr ? 'Soldes de Noël' : 'Christmas SALE';
  return '<span class="sn-orn" data-no-i18n role="img" aria-label="' + esc(label) + '"><svg class="sn-orn-svg" viewBox="0 0 132 118" focusable="false"><use href="#snOrnSym"/>'
    + '<text class="sn-orn-a" x="64" y="' + (fr ? 71.5 : 76) + '" text-anchor="middle" style="font-size:' + (fr ? 21 : 19) + 'px">' + esc(a) + '</text>'
    + '<text class="sn-orn-b" x="64" y="' + (fr ? 94 : 93) + '" text-anchor="middle" textLength="62" lengthAdjust="spacingAndGlyphs" style="font-size:' + (fr ? 24 : 27) + 'px">' + esc(b) + '</text></svg></span>';
}
// The words are chosen when Home is drawn, so a language change redraws every ornament in place (both ways, English <-> French).
function snOrnRefresh(){
  document.querySelectorAll('.sn-orn').forEach(o => { const box = document.createElement('div'); box.innerHTML = snOrnament(); const n = box.firstElementChild; if (n) o.replaceWith(n); });
}
function paintHome(){
  const products = (STATE.products || []).filter(p => p.active !== false);
  const q = (cls, label, fn, inner) => '<button type="button" class="sn-q" onclick="' + fn + '"><span class="sn-qc ' + cls + '">' + inner + '</span><em>' + label + '</em></button>';
  const html = '<div class="sn-home">' + SN_ORN_SYM + snTopBar() + '<div class="sn-ban">' + (vBannerHtml().replace('home-banner', 'home-banner sn-bn')) + '</div>'
    + '<div class="sn-quick">' + q('g', 'Recharge', 'openDepositSheet()', SN_ICO.qBr) + q('o', 'Withdraw', 'openWithdrawSheet()', SN_ICO.wallet) + q('p', 'Channel', "openContactLink('channel')", SN_ICO.plane) + q('b', 'Service', "openContactLink('service')", SN_ICO.headset) + '</div>'
    + '<div class="sn-list" id="homeProducts">' + (products.length ? products.map(snProductHtml).join('') : (STATE.products ? '<div class="sn-none">No product available</div>' : '')) + '</div></div>';
  const host = $('pageHost');
  if (html === _lastHomeHtml && host.firstElementChild && host.firstElementChild.classList.contains('sn-home')) return;
  _lastHomeHtml = html; host.innerHTML = html;
  startHomeCarousel(); applyBrandName && applyBrandName();
  try { updateMessageBadge(); } catch (_) {}
}
// The floating treasure chest (right side, over every page): opens the Treasure Chest page. The picture is the admin's (icon "ordergift") or the built-in chest.
function paintFloats(){
  const box = $('ptFloats'); if (!box) return;
  const src = (STATE.icons && STATE.icons.ordergift) || '/assets/chest.webp';
  const html = '<button class="sn-chest" type="button" onclick="openChestSheet()" aria-label="Treasure Chest"><img src="' + esc(src) + '" alt="" draggable="false"></button>';
  if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
}
function vProductCardHtml(p){ return snProductHtml(p); }

// ─────────────────────────── SNACK PAGES, part 2: My, Income, Share, Team, Messages, Records, Wallet, Withdraw, Recharge, Chest, passwords, Download ───────────────────────────
SN_ICO.back = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
SN_ICO.chev = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#9aa3b0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>';
SN_ICO.tray = '<svg viewBox="0 0 80 80" width="92" height="92" fill="none" stroke="#c9aea0" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 36 28 48M64 36 52 48"/><rect x="26" y="46" width="28" height="14" rx="4" fill="#fff"/><circle cx="40" cy="24" r="2.6" fill="#c9aea0"/><circle cx="31" cy="30" r="2" fill="#c9aea0"/><circle cx="49" cy="30" r="2" fill="#c9aea0"/></svg>';
SN_ICO.msg = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#ffb300" stroke-width="2.4" stroke-linecap="round"><path d="M5.5 14.5a7 7 0 0 1 13 0"/><path d="M4 14.6h3v4H4zM17 14.6h3v4h-3z" fill="#ffb300"/></svg>';
SN_ICO.wal = '<svg viewBox="0 0 24 24" width="24" height="24" fill="#ffc400"><path d="M4 8h13v2H4zM4 12h16v2H4zM8 16h5v2H8z"/></svg>';
SN_ICO.rec = '<svg viewBox="0 0 24 24" width="24" height="24" fill="#ffc400"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v11A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M12 8.2 8.6 11.6 12 15v-2.4h3.4v-2.4H12z" fill="#fff"/></svg>';
SN_ICO.dl = '<svg viewBox="0 0 24 24" width="24" height="24" fill="#ffc400"><path d="M10.6 3h2.8v9h3.1L12 17.4 7.5 12h3.1zM5 19h14v2H5z"/></svg>';
SN_ICO.pw = '<svg viewBox="0 0 24 24" width="24" height="24" fill="#0b2a4a"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h1.2c.9 0 1.6.7 1.6 1.6v8c0 .9-.7 1.6-1.6 1.6H5.8c-.9 0-1.6-.7-1.6-1.6v-8c0-.9.7-1.6 1.6-1.6zm2.2 0h5.6V7.5a2.8 2.8 0 0 0-5.6 0z"/></svg>';
SN_ICO.out = '<svg viewBox="0 0 24 24" width="24" height="24" fill="#d90f1a"><path d="M5 5l4-2 11 11-2 4z"/></svg>';
// The AI assistant row's icon: a rounded square holding A and I, drawn as an outline in the same yellow as its neighbours.
SN_ICO.ai = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#ffc400" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.9" y="2.9" width="18.2" height="18.2" rx="5.4" stroke-width="2.3"/><path d="M6.7 16.4l2.6-7.2 2.6 7.2M7.8 13.9h3" stroke-width="1.9"/><path d="M15.2 9.2v7.2" stroke-width="1.9"/></svg>';
SN_ICO.clock = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#035797" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
function snPlain(n){ return cur() + ' ' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function snHead(title, back){ return '<div class="sn-ph">' + (back ? '<button type="button" class="sn-pb" onclick="' + back + '" aria-label="Back">' + SN_ICO.back + '</button>' : '') + '<h2>' + esc(title) + '</h2></div>'; }
function snEmpty(text){ return '<div class="sn-empty"><span class="sn-ec">' + SN_ICO.tray + '</span><b>' + esc(text) + '</b></div>'; }
function snStamp(t){ const d = new Date(typeof t === 'number' ? t : (t && t.seconds ? t.seconds * 1000 : Date.parse(t) || Date.now())); const z = n => String(n).padStart(2, '0'); const o = (REGION.utcOffsetMin || 0) * 60000 + d.getTimezoneOffset() * 0; const e = new Date(d.getTime() + o + d.getTimezoneOffset() * 60000); return z(e.getDate()) + '/' + z(e.getMonth() + 1) + '/' + e.getFullYear() + ' ' + z(e.getHours()) + ':' + z(e.getMinutes()); }
// ---- toast: a blue pill that slides in from the right and out to the right (the recording); "Registration successful!" is the dark tick box
var _snToastT = null;
window.notify = function(message, onClose){
  const msg = String(message == null ? '' : message);
  let el = $('snToast'); if (!el) { el = document.createElement('div'); el.id = 'snToast'; document.body.appendChild(el); }
  const ok = /^registration successful/i.test(msg);
  el.className = ok ? 'sn-toast-ok' : 'sn-toast'; el.innerHTML = ok ? '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 10 18 20 6.5"/></svg><b>' + esc(t(msg)) + '</b>' : '<b>' + esc(t(msg)) + '</b>';
  clearTimeout(_snToastT); el._cb = onClose || null;
  void el.offsetWidth; el.classList.add('show');
  _snToastT = setTimeout(() => { el.classList.remove('show'); const cb = el._cb; el._cb = null; if (cb) setTimeout(() => { try { cb(); } catch (_) {} }, 280); }, ok ? 1800 : 2200);
};
function dismissNotify(){ const el = $('snToast'); if (el) { el.classList.remove('show'); el._cb = null; } clearTimeout(_snToastT); }
window.closeNotify = function(){ const el = $('snToast'); if (!el) return; clearTimeout(_snToastT); el.classList.remove('show'); const cb = el._cb; el._cb = null; if (cb) try { cb(); } catch (_) {} };
// ---- loading box + skeleton placeholders on every navigation
function snSkel(kind){
  const row = '<div class="sk-row"><i class="sk-c"></i><div><u></u><u class="w"></u><u class="s"></u></div></div>';
  if (kind === 'team') return '<div class="sn-skel"><div class="sk-tiles"><i></i><i></i><i></i></div><div class="sk-bar"></div><div class="sk-card"><u></u><u></u></div>' + row.repeat(5) + '</div>';
  if (kind === 'share') return '<div class="sn-skel sk-share"><div class="sk-card"><u class="w"></u></div><div class="sk-card tall"></div><div class="sk-tiles"><i class="t"></i><i class="t"></i><i class="t"></i></div><div class="sk-card"><u class="w"></u></div></div>';
  if (kind === 'my') return '<div class="sn-skel"><div class="sk-hero"><i class="sk-av"></i><u></u><div class="sk-two"><i></i><i></i></div></div>' + row.repeat(5) + '</div>';
  if (kind === 'home') return '<div class="sn-skel"><div class="sk-ban"></div><div class="sk-quick"><i></i><i></i><i></i><i></i></div><div class="sk-card tall"></div></div>';
  return '<div class="sn-skel">' + row.repeat(6) + '</div>';
}
var _snLoadT = null;
function snLoading(on, ms){
  let el = $('snLoad'); if (!el) { el = document.createElement('div'); el.id = 'snLoad'; el.innerHTML = '<div class="sn-lbox"><i class="sn-spin"></i><b>Loading...</b></div>'; document.body.appendChild(el); }
  clearTimeout(_snLoadT);
  if (on) { el.classList.add('show'); if (ms) _snLoadT = setTimeout(() => el.classList.remove('show'), ms); } else el.classList.remove('show');
}
// Changing the language shows the loader too: over the page when the member is inside the app (the bar stays), over the whole screen on Login / Create Account.
function snLangLoader(){
  const au = $('authScreen'), onAuth = !!au && getComputedStyle(au).display !== 'none' && au.getClientRects().length > 0;
  if (!onAuth) { snCover(snKind(STATE.page), false); return; }
  let c = $('snLangCover'); if (!c) { c = document.createElement('div'); c.id = 'snLangCover'; c.innerHTML = '<div class="sn-lbox"><i class="sn-spin"></i><b>Loading...</b></div>'; document.body.appendChild(c); }
  c.classList.add('show'); clearTimeout(window._snLangCoverT); window._snLangCoverT = setTimeout(() => c.classList.remove('show'), 700);
}
var _snCoverT = null;
function snCover(kind, sheet){
  let c = $('snCover'); if (!c) { c = document.createElement('div'); c.id = 'snCover'; document.body.appendChild(c); }
  c.className = 'show' + (sheet ? ' sheet' : '') + (kind === 'share' ? ' orange' : '') + (kind === 'my' && !sheet ? ' full' : '');
  window._snCoverEnd = Date.now() + 650;
  { const ph0 = $('pageHost'); clearTimeout(window._snEnterT); if (ph0) ph0.classList.remove('sn-enter'); }   // a previous page's entrance class must not run under this loader
  c.innerHTML = '<div class="sn-covin">' + snSkel(kind) + '</div><div class="sn-lbox"><i class="sn-spin"></i><b>Loading...</b></div>';
  clearTimeout(_snCoverT); clearTimeout(window._snCoverOutT); _snCoverT = setTimeout(() => {
    c.classList.add('out');   // the white lifts away smoothly (a fade), it does not vanish in one frame
    clearTimeout(window._snCoverOutT); window._snCoverOutT = setTimeout(() => { c.classList.remove('show', 'out'); }, 330);
    // the page's contents appear one after another as the cover lifts (Share: banner, then each card; Income: the settlement card, then its bar runs)
    if (!sheet) { const ph = $('pageHost'); if (ph) { ph.classList.remove('sn-enter'); void ph.offsetWidth; ph.classList.add('sn-enter'); clearTimeout(window._snEnterT); window._snEnterT = setTimeout(() => ph.classList.remove('sn-enter'), 1500); } }
  }, 650);
}
snLoading = function(on){ const el = $('snLoad'); if (el) el.classList.remove('show'); };
// Our own loader (the skeleton and the box), held up until the work is done and saying what is happening ("Processing..." for a payment) instead of a separate popup.
function snHold(on, label){
  if (on) {
    snCover('list', true);
    clearTimeout(_snCoverT); clearTimeout(window._snCoverOutT);   // it stays until snHold(false)
    window._snCoverEnd = Date.now() + 25000;                       // the freeze safety net only lets go of it long after
    const c = $('snCover'), t = c && c.querySelector('.sn-lbox b'); if (t) t.textContent = label || 'Loading...';
    return;
  }
  const c = $('snCover'); if (!c || !c.classList.contains('show') || c.classList.contains('out')) return;
  window._snCoverEnd = 0; c.classList.add('out');
  clearTimeout(window._snCoverOutT); window._snCoverOutT = setTimeout(() => { c.classList.remove('show', 'out'); }, 330);
}
// Which skeleton belongs to a page (shared by every page change and every Back).
function snKind(name){ return ({ network: 'team', promo: 'share', account: 'my', home: 'home' })[name] || 'list'; }
// Back from a My page (Messages, Wallet, Balance Record, Download, the password pages) shows the loader again, like a tab change.
(function(){
  const cs = window.closeSheet;
  window.closeSheet = function(opts){
    const was = $('sheetBg') && $('sheetBg').classList.contains('show');
    const r = cs.apply(this, arguments);
    if (was && !(opts && (opts.navigating || opts.fromAction))) snCover(snKind(STATE.page), false);
    return r;
  };
  const cm = window.closeMessageDetail;
  window.closeMessageDetail = function(){
    const was = $('msgDetailBg') && $('msgDetailBg').classList.contains('show');
    const r = cm.apply(this, arguments);
    if (was && !(history.state && history.state.msgDetail)) snCover('list', true);
    return r;
  };
})();
(function(){
  const _show = window.showPage;
  window.showPage = async function(name){
    if (name !== 'home') { try { annCancel(); } catch (_) {} }   // the welcome dialog stays on Home: a waiting one is dropped, an open one closes
    const kind = snKind(name);
    const first = !(name === 'home' ? STATE.products : name === 'account' ? STATE.account : name === 'network' || name === 'promo' ? STATE.teamStats : STATE.investments);
    if (name !== 'home' && first && $('pageHost')) $('pageHost').innerHTML = snSkel(kind);
    _snNavSeq++;
    snCover(kind, false);
    const r = await _show.call(this, name);
    setTimeout(() => snLoading(false), 260);
    return r;
  };
  const _open = window.openSheet || openSheet;
})();
var _snOpenSheet = openSheet;
openSheet = function(title, html){ _snOpenSheet(title, html && html.length ? html : snSkel('list')); snCover('list', true); };
// ---- My
async function renderAccount(){
  if (!STATE.account) return paintAccountFailed();
  const a = STATE.account || {};
  const phone = localDigits(a.phone) || a.phone || '';
  const row = (ic, label, fn, badge, red) => '<button type="button" class="sn-mrow' + (red ? ' red' : '') + '" onclick="' + fn + '"><span class="sn-mi">' + ic + (badge ? '<i class="sn-mb" id="msgBadge" style="display:none"></i>' : '') + '</span><b>' + label + '</b>' + SN_ICO.chev + '</button>';
  $('pageHost').innerHTML = '<div class="sn-my"><section class="sn-myh' + (STATE.myBanner ? ' has-img' : '') + '"' + (STATE.myBanner ? ' style="background-image:linear-gradient(180deg,rgba(0,0,0,.28),rgba(0,0,0,.12) 45%,rgba(0,0,0,.30)),url(' + "'" + esc(STATE.myBanner) + "'" + ');background-size:cover;background-position:center"' : '') + '><span class="sn-avw"><span class="sn-av">' + (STATE.profileLogo ? '<img src="' + esc(STATE.profileLogo) + '" alt="">' : '<img src="' + (STATE.logo || '') + '" alt="" onerror="this.style.display=\'none\'">') + '</span>' + snAvatarHat() + '</span><h2>' + esc(phone) + '</h2><span class="sn-id">ID: ' + esc(a.publicId || '') + '</span>'
    + '<div class="sn-two"><div><b>' + esc(snPlain(a.walletBalance)) + '</b><i>Balance</i></div><div><b>' + esc(snPlain(a.totalDeposited)) + '</b><i>Recharge</i></div></div>'
    + '<div class="sn-two sn-btns"><button type="button" onclick="openDepositSheet()">Recharge</button><button type="button" onclick="openWithdrawSheet()">Withdraw</button></div></section>'
    + '<div class="sn-menu">' + row(SN_ICO.msg, 'Messages', 'openMessagesSheet()', true) + row(SN_ICO.wal, 'Wallet', 'openWalletSheet()') + row(SN_ICO.rec, 'Balance Record', "openBalanceRecordSheet('all')") + row(SN_ICO.dl, 'Download APP', 'openDownloadPage()')
    + row(SN_ICO.pw, 'Change Login Password', 'openChangeLoginPasswordSheet()') + row(SN_ICO.ai, '<span data-no-i18n>' + esc(snAiLabel()) + '</span>', 'openAiAssistant()') + '</div>'
    + '<div class="sn-menu sn-out">' + row(SN_ICO.out, 'Sign out', 'doLogout()', false, true) + '</div></div>';
  api('/messages').then(r => { if (r.status === 'success') { STATE.messages = r.messages; updateMessageBadge(); } }).catch(() => {});
}
// ---- Income: next settlement countdown + total earnings
var _snIncT = null;
async function renderAssets(){
  const [ir, ar] = await Promise.all([api('/investments'), api('/account')]);
  if (ir.status === 'success' && Array.isArray(ir.investments)) STATE.investments = ir.investments;
  if (ar.status === 'success') STATE.account = ar.account;
  if (ir.status === 'success') liveChanged('investments', ir.investments);
  if (STATE.page !== 'assets') return;
  snPaintIncome();
}
// A repaint over a page that is already showing must not replay the page's entrance animation (that made Share, Team and Income appear twice).
function snStill(sel){ const h = $('pageHost'); if (h && h.querySelector(sel)) h.classList.remove('sn-enter'); }
function paintAssets(){ if (STATE.page === 'assets') snPaintIncome(); }
function snPaintIncome(){
  snStill('.sn-inc');
  const inv = (STATE.investments || []).filter(i => i && i.status !== 'cancelled');
  const cards = inv.map(i => { const p = (STATE.products || []).find(x => x.key === i.tierKey || x.key === i.key) || {}; const f = p.key ? planFigures(p) : { daily: i.dailyReturn || 0, cycle: i.cycle || 0, expected: i.expectedReturn || 0 };
    const n2 = v => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), st = planStats(i), gift = !!i.granted, running = i.status === 'active' && !st.matured;
    const cycle = st.total || f.cycle || 0, startMs = st.createdMs, endMs = startMs + cycle * 86400000;
    const pic = p.image ? '<img src="' + esc(p.image) + '" alt="" draggable="false" onerror="this.style.display=\'none\'">' : '<span class="sn-glyph">' + esc(String(i.tierLabel || p.name || '?').trim()[0] || '?') + '</span>';
    // A product the admin gave shows a yellow "Gift" tag and a price of 0: nobody paid for it.
    return '<article class="sn-ord"><div class="sn-oh">' + pic + (gift ? '<em class="sn-tg gift">Gift</em>' : '') + '<em class="sn-tg ' + (running ? 'on' : 'done') + '">' + (running ? 'Earning' : 'Finished') + '</em></div>'
      + '<b class="sn-on">' + esc(i.tierLabel || i.tierName || p.name || 'Order') + '</b>'
      + '<div class="sn-og"><div><b>' + esc(n2(gift ? 0 : (i.amount || p.price))) + '</b><i>Price</i></div><div><b>' + cycle + '</b><i>DAYS</i></div><div><b>' + esc(n2(st.daily || f.daily)) + '</b><i>Daily</i></div><div><b>' + esc(n2(st.earned + st.locked)) + '</b><i>Total</i></div></div>'
      + '<div class="sn-od"><span>Purchase: ' + esc(snStamp(startMs)) + '</span><span>Expire: ' + esc(snStamp(endMs)) + '</span></div></article>'; }).join('');
  $('pageHost').innerHTML = '<div class="sn-inc">' + snHead('Income') + '<section class="sn-set"><span class="sn-clk">' + SN_ICO.clock + '</span><div class="sn-st"><b>Next settlement</b><i>Earnings added at midnight</i></div><div class="sn-tiles" id="snTiles"><u>00</u><s>:</s><u>00</u><s>:</s><u>00</u></div>'
    + '<div class="sn-pbar"><i id="snPfill"></i></div><div class="sn-pl"><span>Credited to your balance at maturity</span><span id="snPpct">0%</span></div></section>'
    + '<div class="sn-tot" id="snLocked">Total locked earnings: ' + esc(cur() + ' ' + snMoney2(snLockedTotal())) + '</div>'
    + '<div class="sn-tot sn-tot2" id="snOther">Other earnings: ' + esc(cur() + ' ' + snMoney2(snOtherEarnings())) + '</div>' + (cards || snEmpty('No Orders')) + '</div>';
  if (_snIncSeq !== _snNavSeq) { _snIncSeq = _snNavSeq; snRiseBar(); }
  snTick(); clearInterval(_snIncT); _snIncT = setInterval(() => { if (STATE.page !== 'assets' || !$('snTiles')) { clearInterval(_snIncT); return; } snTick(); }, 1000);
}
var _snNavSeq = 0, _snIncSeq = -1, _snRiseUntil = 0;
// Total locked earnings: the daily earnings recorded so far on the products still running, which reach the balance when each one matures.
function snMoney2(v){ return (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function snLockedTotal(){ return (STATE.investments || []).reduce((n, i) => n + (i && i.status !== 'cancelled' ? planStats(i).locked : 0), 0); }
// Other earnings: everything the member earned apart from their products (referrals, check-in, gift codes, rewards, commissions ...) = the wallet's total earned minus what the products have paid.
function snOtherEarnings(){
  const paid = (STATE.investments || []).reduce((n, i) => n + (i && i.status !== 'cancelled' ? (Number(i.paidOut) || 0) : 0), 0);
  return Math.max(0, Math.round(((Number((STATE.account || {}).totalEarned) || 0) - paid) * 100) / 100);
}
// Opening Income: the settlement bar starts empty and RISES to where the day is now, the percent counting up with it (starts as the loader goes away).
// Earnings are recorded at each local midnight (the first one at the first midnight after the purchase) and credited to the balance when the product matures: the Income
// clock counts down to the earliest next midnight among the member's running orders, and the bar shows how much of the day has gone.
function snCycle(){
  const day = 86400000, now = ptServerNow(); let next = null;
  (STATE.investments || []).forEach(i => { if (!i || i.status !== 'active') return; const st = planStats(i); if (st.matured || !st.createdMs) return; const off = tzOffMs(), nx = Math.floor((st.createdMs + off) / day) * day - off + (st.made + 1) * day; if (next === null || nx < next) next = nx; });
  if (next === null) return { has: false, left: 0, pct: 0 };
  const left = Math.max(0, next - now);
  return { has: true, left, pct: Math.min(100, Math.max(0, (day - left) / day * 100)) };
}
function snRiseBar(){
  const f = $('snPfill'), p = $('snPpct'); if (!f) return;
  const day = 86400000, target = snCycle().pct;
  const wait = Math.max(0, (window._snCoverEnd || 0) - Date.now()) + 420, dur = 1100;   // the settlement card appears first, then the bar runs
  f.style.transition = 'none'; f.style.width = '0%'; if (p) p.textContent = '0%';
  _snRiseUntil = Date.now() + wait + dur + 60;
  setTimeout(() => {
    const bar = $('snPfill'); if (!bar || STATE.page !== 'assets') return;
    bar.style.transition = 'width ' + dur + 'ms cubic-bezier(.22,.8,.3,1)'; void bar.offsetWidth; bar.style.width = target + '%';
    const t0 = performance.now(), step = t => { const el = $('snPpct'); if (!el || STATE.page !== 'assets') return; const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.floor(target * e) + '%'; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }, wait);
}
var _snDueAt = 0;
function snTick(){
  const c = snCycle(), left = c.left;
  const h = Math.floor(left / 3600000), m = Math.floor(left % 3600000 / 60000), s = Math.floor(left % 60000 / 1000), z = n => String(n).padStart(2, '0');
  const t = $('snTiles'); if (t) { const u = t.querySelectorAll('u'); u[0].textContent = z(h); u[1].textContent = z(m); u[2].textContent = z(s); }
  // The clock reached zero: the server pays within a second, so the orders are read again (twice, 2 s and 7 s later) to move to the next payout; never more often than every 15 s.
  if (c.has && left <= 0 && Date.now() - _snDueAt > 15000) { _snDueAt = Date.now(); setTimeout(snAfterPay, 2000); setTimeout(snAfterPay, 7000); }
  if (Date.now() < _snRiseUntil) return;   // the bar is rising right now
  const f = $('snPfill'), p = $('snPpct'); if (f) { f.style.transition = ''; f.style.width = c.pct + '%'; } if (p) p.textContent = Math.floor(c.pct) + '%';
}
function snAfterPay(){ if (STATE.page === 'assets' && !_openSheetTitle) renderAssets(); }
// ---- Share
async function renderPromo(){
  const r = await api('/team/stats'); if (r.status === 'success') { STATE.teamStats = r; liveChanged('team', r); }
  if (STATE.page !== 'promo') return;
  snPaintShare();
}
function paintPromo(){ if (STATE.page === 'promo') snPaintShare(); }
function paintNetwork(){ if (STATE.page === 'network') paintTeam(); }
function snPaintShare(){
  snStill('.sn-shr');
  const t = STATE.teamStats || {}, rt = t.commRates || {}, code = String(t.referralCode || '').toUpperCase(), link = promoLink(), img = STATE.promoBanner || STATE.homeBanner;
  const l1 = rt.l1 != null ? rt.l1 : 25, l2 = rt.l2 != null ? rt.l2 : 3, l3 = rt.l3 != null ? rt.l3 : 2;
  const cp = (v, id) => '<div class="sn-cp"><span id="' + id + '">' + esc(v) + '</span><button type="button" onclick="snCopy(\'' + id + '\')">Copy</button></div>';
  $('pageHost').innerHTML = '<div class="sn-shr">' + snHead('Share') + '<div class="sn-sh">' + (img ? '<img src="' + esc(img) + '" alt="">' : '') + '</div><section class="sn-sc">' + cp(link, 'snLink')
    + '<div class="sn-stx"><p>Share your link and build your own team to easily earn 10,000 ' + esc(cur()) + ' every day.</p><p>Share the link with friends around you, build your own team, and easily earn 10,000 ' + esc(cur()) + ' every day. Level 1 = ' + l1 + '% Level 2 = ' + l2 + '% Level 3 = ' + l3 + '%</p></div>'
    + '<div class="sn-lv"><div><i>Lv1</i><b>' + l1 + '%</b></div><div><i>Lv2</i><b>' + l2 + '%</b></div><div><i>Lv3</i><b>' + l3 + '%</b></div></div>' + cp(code, 'snCode') + '</section></div>';
}
window.snCopy = function(id){ const el = $(id); const v = el ? el.textContent : ''; if (!v) return; const done = () => { notify('Copy success'); const p = document.createElement('div'); p.className = 'sn-copied'; p.textContent = 'Copied.'; document.body.appendChild(p); setTimeout(() => p.classList.add('show'), 10); setTimeout(() => p.remove(), 1500); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(v).then(done, () => { try { const ta = document.createElement('textarea'); ta.value = v; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch (_) {} }); else { try { const ta = document.createElement('textarea'); ta.value = v; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch (_) {} } };
// ---- Team
var _snLv = 1;
async function renderNetwork(){
  const r = await api('/team/stats'); if (r.status === 'success') { STATE.teamStats = r; liveChanged('team', r); }
  if (STATE.page !== 'network') return;
  paintTeam();
  snLoadMembers(_snLv);
}
// One subordinate, as in the owner's screenshot: round picture (the same picture as the My page), name, Active pill, Deposit / Purchase, joined date, masked number.
function snMemberCard(m){
  const pic = STATE.profileLogo || STATE.logo || SN_LOGO, on = (Number(m.invested) || 0) > 0;
  return '<article class="sn-mc2"><span class="sn-mav"><img src="' + esc(pic) + '" alt=""></span><div class="sn-mbd"><div class="sn-mtp"><b>User</b><em class="' + (on ? 'on' : 'off') + '">' + (on ? 'Active' : 'Inactive') + '</em></div>'
    + '<div class="sn-mmn"><span class="g">Deposit: ' + esc(snPlain(m.deposited)) + '</span><span class="r">Purchase: ' + esc(snPlain(m.invested)) + '</span></div>'
    + '<div class="sn-mjn">Joined ' + esc(joinedStamp(m.createdAt)) + '</div><div class="sn-mph">' + esc(m.phoneMasked || maskPhone(m.phone)) + '</div></div></article>';
}
function paintTeam(){
  snStill('.sn-team');
  const t = STATE.teamStats || {}, rt = t.commRates || {}, tm = t.team || {}, lc = t.levelCommission || {}, lv = _snLv, k = 'l' + lv;
  const img = STATE.teamBanner || STATE.homeBanner, tab = n => '<button type="button" class="' + (lv === n ? 'on' : '') + '" onclick="snTeamLv(' + n + ')"><b>LV:' + n + '</b><i>Income ' + (rt['l' + n] != null ? rt['l' + n] : 0) + '%</i></button>';
  const members = (STATE.teamMembers || {})[lv];
  const list = members && members.length ? '<div class="sn-mem">' + members.map(m => snMemberCard(m)).join('') + '</div>' : snEmpty('No Members');
  $('pageHost').innerHTML = '<div class="sn-team">' + snHead('Team LV.' + lv, "showPage('home')") + '<div class="sn-tb">' + (img ? '<img src="' + esc(img) + '" alt="">' : '') + '</div>'
    + '<div class="sn-t3"><div><b>Invest</b><i>' + esc(snPlain((t.levelPurchase || {})[k])) + '</i></div><div><b>Recharge</b><i>' + esc(snPlain(lv === 1 ? t.teamDeposits : 0)) + '</i></div><div><b>Team size</b><i>' + (Number(tm[k]) || 0) + '</i></div></div>'
    + '<div class="sn-seg">' + tab(1) + tab(2) + tab(3) + '</div><section class="sn-sub"><div><span>Subordinates <em>LV.' + lv + '</em></span><b>' + (Number(tm[k]) || 0) + '</b></div><div><span>Total Commission <em>LV.' + lv + '</em></span><b>' + esc(snPlain(lc[k])) + '</b></div></section>' + list + '</div>';
}
window.snTeamLv = function(n){ _snLv = n; paintTeam(); snLoadMembers(n); };
async function snLoadMembers(n){ STATE.teamMembers = STATE.teamMembers || {}; const r = await api('/team/members?level=' + n); if (r.status === 'success' && Array.isArray(r.members)) { const had = (STATE.teamMembers[n] || []).length; STATE.teamMembers[n] = r.members; if (STATE.page === 'network' && _snLv === n && (r.members.length || had)) paintTeam(); } }
// ---- Messages
function renderMessagesList(){
  const box = $('msgBody'); if (!box) return; const list = STATE.messages || [];
  if (!list.length) { box.innerHTML = snEmpty('No messages'); return; }
  box.innerHTML = '<div class="sn-msgs">' + list.map((m, i) => '<article onclick="openMessageDetail(' + i + ')"><div class="h"><b>' + esc(m.title || '') + '</b><small>' + esc(snStamp(m.createdAt || m.ts || Date.parse((m.date || '') + ' ' + (m.time || '')))) + '</small>' + (m.read ? '' : '<i class="d"></i>') + '</div><p>' + esc(m.body || '') + '</p></article>').join('') + '</div>';
}
window.openMessageDetail = async function(index){
  const m = (STATE.messages || [])[index]; if (!m) return;
  $('msgDetail').innerHTML = '<div class="sn-md"><div class="sn-mh"><button type="button" onclick="closeMessageDetail()" aria-label="Back">' + SN_ICO.back + '</button><h2>' + esc(m.title || '') + '</h2></div><div class="sn-mt">' + esc(m.title || '') + '</div><div class="sn-mc"><small>' + esc(snStamp(m.createdAt || m.ts || Date.parse((m.date || '') + ' ' + (m.time || '')))) + '</small><p>' + esc(m.body || '') + '</p>'
    + (m.hasImage ? '<img src="' + esc(API_BASE + '/public/message-image/' + encodeURIComponent(m.id)) + '" alt="" onerror="this.style.display=\'none\'">' : '') + '</div></div>';
  const was = $('msgDetailBg').classList.contains('show'); $('msgDetailBg').classList.add('show');
  if (was) history.replaceState({ msgDetail: true }, '', ''); else history.pushState({ msgDetail: true }, '', '');
  if (m.read) return; m.read = true; renderMessagesList(); updateMessageBadge(); await post('/messages/read', { messageId: m.id });
};
// ---- Balance Record: All / Recharge / Withdraw
var _snRecTab = 'all';
window.openBalanceRecordSheet = function(tab){
  _snRecTab = tab === 'deposit' || tab === 'recharge' ? 'recharge' : tab === 'withdraw' ? 'withdraw' : 'all';
  openSheet('All', '<div id="snRec"></div>'); snPaintRec();
  api('/transactions').then(r => { if (r.status === 'success' && Array.isArray(r.transactions)) { STATE.transactions = r.transactions; if (_openSheetTitle === 'All' || $('snRec')) snPaintRec(); } });
};
function snPaintRec(){
  const box = $('snRec'); if (!box) return; const tab = _snRecTab, all = (STATE.transactions || []).slice().sort((a, b) => (b.createdAt && b.createdAt.seconds || 0) - (a.createdAt && a.createdAt.seconds || 0));
  const rows = all.filter(x => tab === 'all' ? (x.type === 'deposit' || x.type === 'withdraw' || x.type === 'admin_credit') : tab === 'recharge' ? (x.type === 'deposit' || x.type === 'admin_credit') : x.type === 'withdraw');
  const tabs = [['all', 'All'], ['recharge', 'Recharge'], ['withdraw', 'Withdraw']].map(([k, l]) => '<button type="button" class="' + (tab === k ? 'on' : '') + '" onclick="_snRecTab=\'' + k + '\';snPaintRec()">' + l + '</button>').join('');
  const card = x => { const wd = x.type === 'withdraw', amt = Math.abs(Number(x.displayAmount != null ? x.displayAmount : x.amount) || 0), st = String(x.status || ''), ok = /success|processed|paid|matched|completed/i.test(st), bad = /declin|reject|fail/i.test(st);
    const label = wd ? (ok ? 'Paid' : bad ? 'Failed' : 'Pending') : (ok ? 'Success' : bad ? 'Failed' : 'Pending Deposit');
    return '<article class="sn-rc"><span class="sn-rl">' + (wd ? 'W' : 'D') + '</span><div><b>' + (wd ? 'Withdraw' : 'Deposit') + '</b><em class="' + (wd ? '-' : '+') + '">' + (wd ? '-' : '+') + esc(snPlain(amt)) + '</em><small>' + esc(snStamp(x.createdAt)) + '</small><span class="' + (ok ? 'ok' : bad ? 'bad' : 'pend') + '">' + label + '</span></div></article>'; };
  box.innerHTML = '<div class="sn-rtabs">' + tabs + '</div>' + (rows.length ? '<div class="sn-rl2">' + rows.map(card).join('') + '</div>' : '<div class="sn-rcard">' + snEmpty('No Records') + '</div>');
}
// ---- Wallet ("Bind Bank Address")
var SN_PROVIDERS = walProviders();
window.openWalletSheet = async function(){
  openSheet('Bind Bank Address', '');
  const r = await api('/bank/list'); STATE.bankAccounts = r.status === 'success' && Array.isArray(r.accounts) ? r.accounts : (STATE.bankAccounts || []);
  snPaintWallet(false);
};
function snPaintWallet(form){
  const list = STATE.bankAccounts || [], w = list.find(a => a.isDefault === true) || list[0], mask = v => '****' + String(v || '').slice(-4);
  const card = '<div class="sn-bc"><span class="sn-chip">'+SN_ICO.chip+'</span><b>' + esc(w ? w.network : 'Bank') + '</b>' + (w ? '<em>' + esc(w.phone) + '</em>' : '') + '<strong>' + esc(w ? w.holder : 'Real Name') + '</strong></div>';
  const f = form ? '<div class="sn-wf"><label>Wallet Provider</label><div class="sn-sel"><input id="walProv" type="text" autocomplete="off" placeholder="Type wallet provider to search" oninput="snProv()" onfocus="snProv()"><div class="sn-dd" id="walDd"></div></div><label>Wallet Account</label><input id="walAcc" class="sn-in" type="text" inputmode="numeric" maxlength="34" placeholder="Enter wallet account"><label>Account Holder Name</label><input id="walName" class="sn-in" type="text" maxlength="60" placeholder="Enter account holder name"><div class="sn-wb"><button type="button" class="c" onclick="snPaintWallet(false)">Cancel</button><button type="button" class="o" id="walOk" onclick="snSaveWallet()">Confirm</button></div></div>' : '';
  const mine = list.length ? '<h3 class="sn-yw">Your Wallet</h3>' + list.map(a => '<div class="sn-wr" onclick="snPickWallet(\'' + esc(a.id) + '\')"><b>' + esc(a.network) + '</b><span>' + mask(a.phone) + '</span><em>' + esc(a.holder) + '</em></div>').join('') : '';
  $('sheetBody').innerHTML = '<div class="sn-wal">' + card + (form ? '' : '<button type="button" class="sn-add" onclick="snPaintWallet(true)">' + (list.length ? 'Edit Wallet' : 'Add Wallet') + '</button>') + f + (form || list.length ? mine : '') + '</div>';
}
window.snProv = function(){ const v = ($('walProv').value || '').trim().toLowerCase(), dd = $('walDd'); const hit = SN_PROVIDERS.filter(p => p.toLowerCase().includes(v)); dd.innerHTML = hit.map(p => '<button type="button" onclick="snSetProv(this.textContent)">' + esc(p) + '</button>').join(''); dd.classList.toggle('open', !!hit.length); };
window.snSetProv = function(v){ $('walProv').value = v; $('walDd').classList.remove('open'); };
window.snPickWallet = async function(id){ const r = await post('/bank/select', { id }); if (r.status === 'success') { const l = await api('/bank/list'); if (l.status === 'success') STATE.bankAccounts = l.accounts; snPaintWallet(false); } };
window.snSaveWallet = async function(){
  const network = ($('walProv').value || '').trim(), phone = ($('walAcc').value || '').trim(), holder = ($('walName').value || '').trim();
  if (!network || !phone || !holder || !SN_PROVIDERS.includes(network)) return notify('Please fill in all required fields');
  const b = $('walOk'); b.disabled = true; const r = await post('/bank/save', { network, phone, holder }); b.disabled = false;
  if (r.status !== 'success') return notify(r.message || 'Could not save');
  const l = await api('/bank/list'); if (l.status === 'success') STATE.bankAccounts = l.accounts; notify('Saved'); snPaintWallet(false);
};
// ---- Withdraw
function paintWithdrawSheet(s){
  const balance = (STATE.account && STATE.account.walletBalance) || 0, fee = withdrawalFeePct(s), min = Number(s.withdrawMin || s.minWithdraw) || 0;
  $('sheetBody').innerHTML = '<div class="sn-wd"><section class="sn-wc"><h3>Amount</h3><div class="sn-wa"><b>' + esc(cur()) + '</b><input id="witAmount" type="text" inputmode="numeric" maxlength="9" placeholder="Enter Amount" oninput="this.value=this.value.replace(/[^0-9]/g,\'\');syncWithdrawReceiveAmt();snWdBtn()" autocomplete="off"></div><p class="sn-wbal">Balance: <b id="witBalance">' + esc(Number(balance).toLocaleString('en-US', { minimumFractionDigits: 2 })) + '</b></p>'
    + '<div class="sn-wsum"><p><span>Withdraw Amount</span><b id="witAmt2">' + esc(snPlain(0)) + '</b></p><p><span>Fee (' + fee + '%)</span><b id="witFee">- ' + esc(snPlain(0)) + '</b></p><hr><p class="t"><span>You will receive</span><b id="witReceive">' + esc(snPlain(0)) + '</b></p></div>'
    + '<button class="sn-wgo off" id="witSubmitBtn" type="button" onclick="submitWithdraw()">Withdraw <b id="witGoAmt">0</b></button></section><section class="sn-wacct" id="witWalletBlock">' + witWalletBlockHtml(s) + '</section>'
    + '<ul class="sn-notes"><li>Minimum withdrawal amount is ' + esc(cur()) + ' ' + (min || 140) + '.</li><li>A ' + fee + '% service tax is deducted from every transaction.</li><li>Withdrawal time: ' + esc(((s.withdrawWindow || {}).from) || '08:00:00') + ' - ' + esc(((s.withdrawWindow || {}).to) || '17:00:00') + '.</li><li>Funds usually arrive within 30 minutes (max 24 hours).</li><li>Ensure your bank details are correct to avoid failed payments.</li><li>There is no limit to the number of withdrawals.</li></ul></div>';
}
window.snWdBtn = function(){ const v = Number(($('witAmount') || {}).value) || 0, b = $('witSubmitBtn'); if (b) b.classList.toggle('off', !v); const g = $('witGoAmt'); if (g) g.textContent = v || 0; };
function witWalletBlockHtml(s){
  const w = witSelectedWallet(), row = (l, v) => '<div class="sn-wrow"><span>' + l + '</span><b>' + (v ? esc(v) : '') + '</b></div>';
  return row('Real Name', w && w.holder) + row('Bank', w && w.network) + row('Bank Account', w && walletDestDisplay(w)) + '<button id="witBindBtn" class="sn-bind" type="button" onclick="openWalletSheet()">Bind Bank Card</button>';
}
// ---- Recharge: six amount pills, "Available", amount box, one channel (BankPay), Pay
var _snRech = { amt: 0, ch: 3 };
function openDepositFormSheet(){
  const st = STATE.settings || {}, min = Number(st.minDeposit || st.depositMin) || 780, prices = (STATE.products || []).filter(p => p.active !== false).map(p => Number(p.price) || 0).filter(Boolean).sort((a, b) => a - b);
  // Six DIFFERENT quick amounts, never below the minimum recharge (a pill under it would only be refused): the first row is the minimum or the cheapest product, doubled and tripled;
  // the second row starts from the next product price that is not already in the first row.
  const lo = Math.max(prices[0] || min, min), row1 = [lo, lo * 2, lo * 3].map(v => Math.round(v));
  let mid = prices.find(v => v > lo && !row1.includes(Math.round(v))) || lo * 5; while (row1.includes(Math.round(mid)) || row1.includes(Math.round(mid * 2)) || row1.includes(Math.round(mid * 3))) mid += lo;
  const pills = row1.concat([mid, mid * 2, mid * 3].map(v => Math.round(v))); _snRech.amt = _snRech.amt >= min ? _snRech.amt : pills[0];
  openSheet('Recharge', '');
  $('sheetBody').innerHTML = '<div class="sn-rch"><section class="sn-rc1"><div class="sn-pills">' + pills.map(v => '<button type="button" class="' + (_snRech.amt === v ? 'on' : '') + '" onclick="snRechAmt(' + v + ')">' + v.toLocaleString('en-US') + '</button>').join('') + '</div></section>'
    + '<section class="sn-rc1"><p class="sn-av2">Available: ' + esc(snPlain((STATE.account || {}).walletBalance)) + '</p><div class="sn-ab"><b>' + esc(cur()) + '</b><input id="depAmount" type="text" inputmode="numeric" maxlength="9" value="' + _snRech.amt + '" oninput="this.value=this.value.replace(/[^0-9]/g,\'\');snRechAmt(Number(this.value)||0,true)" placeholder="Please enter the Recharge amount"></div></section>'
    + '<section class="sn-rc1"><div class="sn-chs one"><button type="button" class="on">' + ((STATE.settings || {}).marzpayOn ? 'Mobile Money' : 'BankPay') + '</button></div></section>'
    + ((STATE.settings || {}).marzpayOn ? '<section class="sn-rc1"><div class="sn-ab"><b>+' + esc(REGION.dialCode || '256') + '</b><input id="depPhone" type="tel" inputmode="numeric" maxlength="12" autocomplete="off" oninput="this.value=this.value.replace(/[^0-9]/g,\'\')" placeholder="Pay from this number (optional)"></div></section>' : '')
    + '<button type="button" class="sn-pay" id="depSubmitBtn" onclick="snPay()">Pay ' + (_snRech.amt || '') + '</button>'
    + '<ul class="sn-notes"><li>Minimum deposit amount is ' + esc(cur()) + ' ' + esc(Number(min).toLocaleString('en-US')) + '.</li><li>Recharge time: 7*24 hours.</li><li>Please do not save old account recharge.</li></ul></div>';
  snLoading(true, 420);
}
window.snRechAmt = function(v, typing){ _snRech.amt = v; if (!typing) { const i = $('depAmount'); if (i) i.value = v; document.querySelectorAll('.sn-pills button').forEach(b => b.classList.toggle('on', Number(b.textContent.replace(/,/g, '')) === v)); } const b = $('depSubmitBtn'); if (b) b.textContent = 'Pay ' + (v || ''); };
window.snRechCh = function(){};
window.snPay = function(){ const st = STATE.settings || {}, min = Number(st.minDeposit || st.depositMin) || 780, a = Number(_snRech.amt) || 0; if (!a) return notify('Please enter the Recharge amount'); if (a < min) return notify('Minimum deposit amount is ' + cur() + ' ' + Number(min).toLocaleString('en-US') + '.');
  const go = () => {
    if (st.marzpayOn) return snMzStart(a);   // Uganda: a prompt goes to the member's phone, the app waits for the approval
    if (st.bankpayOn) return snBpStart(a);   // BankPay is connected: the payment page opens from here
    snHold(true, 'Processing...');
    setTimeout(() => { snHold(false); notify('Recharges are not available right now.'); }, 650); };
  if (st.depositNotice !== false) return snDepNotice(go);   // the red maintenance popup first (Admin > Settings switch), then the payment goes on
  go(); };
// ---- the red "deposits under maintenance" popup: shown when Pay is tapped, the member taps OK and the payment goes on (processing, then BankPay's page)
var _snDepCb = null;
function snDepNotice(cb){
  if ($('snMnt')) return;   // already showing: a second tap on Pay does nothing
  _snDepCb = cb;
  const el = document.createElement('div'); el.id = 'snMnt'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = '<div class="m-card"><svg viewBox="0 0 24 24" width="46" height="46" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18.2a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17.6" r="0.6" fill="#fff"/></svg>'
    + '<p>Deposits via MTN Money are under maintenance.</p><button type="button" onclick="snDepNoticeOk()">OK</button></div>';
  document.body.appendChild(el); void el.offsetWidth; el.classList.add('show');
  try { translateTree(el); } catch (_) {}
}
window.snDepNoticeOk = function(){
  const el = $('snMnt'); if (!el) return;
  const cb = _snDepCb; _snDepCb = null; el.classList.remove('show');
  setTimeout(() => { try { el.remove(); } catch (_) {} if (cb) try { cb(); } catch (_) {} }, 180);
};   // no gateway is connected: nothing else to open (Snack has no other payment pages)
// ---- BankPay: Pay shows the loader, then goes straight to BankPay's payment page (no card in between); the app checks the order in the background and says when the wallet is credited
var _snBp = { id: '', amount: 0, timer: null, busy: false, open: false, tries: 0, seq: 0 };
function snBpProc(on){ snHold(!!on, 'Processing...'); }   // OUR loader (skeleton + box) saying Processing..., not a separate popup
// The order is remembered on this phone, so the app picks it up again when the member comes back from the payment page.
function snBpSave(on){ try { if (on) localStorage.setItem('snack_bp_pending', JSON.stringify({ id: _snBp.id, amount: _snBp.amount, at: Date.now() })); else localStorage.removeItem('snack_bp_pending'); } catch (_) {} }
function snBpStop(){ clearTimeout(_snBp.timer); _snBp.open = false; snBpSave(false); }
async function snBpStart(amount){
  if (_snBp.busy) return; _snBp.busy = true;
  snBpProc(true);   // the loader first ...
  let r; try { r = await post('/deposit/bankpay/order', { amount: amount }); } catch (_) { r = null; }
  if (r && r.stale) { snBpProc(false); _snBp.busy = false; return; }
  if (!r || r.status !== 'success' || !r.payUrl) { snBpProc(false); _snBp.busy = false; return notify((r && r.message) || 'Could not start the payment'); }
  _snBp.id = r.depositId; _snBp.amount = r.amount; _snBp.tries = 0; _snBp.open = true; snBpSave(true); snBpSchedule();
  // ... then straight to BankPay's page in this same tab (nothing for a browser to block); the loader stays up until the page changes.
  // The order is remembered on this phone, so when the member comes back the app picks it up and credits the wallet by itself.
  window.location.assign(r.payUrl);
  setTimeout(() => { snBpProc(false); _snBp.busy = false; }, 4000);
}
function snBpSchedule(){ clearTimeout(_snBp.timer); if (!_snBp.open) return; _snBp.timer = setTimeout(snBpCheck, 3000); }
async function snBpCheck(){
  if (!_snBp.id || !_snBp.open) return;
  if (!STATE.account) return snBpSchedule();   // not signed in yet (the app was just reopened): wait
  const id = _snBp.id, seq = ++_snBp.seq; let r;
  try { r = await post('/deposit/bankpay/status', { depositId: id }); } catch (_) { r = null; }
  if (!_snBp.open || id !== _snBp.id || seq !== _snBp.seq) return;
  if (r && r.status === 'success') {
    if (r.state === 'matched') return snBpFinish(r.amountPaid || _snBp.amount);
    if (r.state === 'failed' || r.state === 'expired') return snBpFailed();
  }
  if (++_snBp.tries < 400) snBpSchedule(); else snBpStop();
}
function snBpFailed(){ snBpStop(); notify('Payment not completed. Please try again.'); }
function snBpFinish(amount){
  snBpStop();
  if ($('depAmount')) { try { closeSheet({ keepHistory: false }); } catch (_) {} }   // only the Recharge page is closed, never another page the member moved on to
  try { refreshAfterWithdraw(); } catch (_) {}
  notify(cur() + ' ' + Number(amount).toLocaleString('en-US') + ' added to your wallet');
}
function snBpResume(){
  try { const p = JSON.parse(localStorage.getItem('snack_bp_pending') || 'null'); if (!p || !p.id || Date.now() - Number(p.at) > 3 * 3600 * 1000) { snBpSave(false); return; } if (_snBp.open) return; _snBp.id = p.id; _snBp.amount = p.amount; _snBp.open = true; _snBp.tries = 0; snBpSchedule(); } catch (_) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && _snBp.open) snBpCheck(); });
window.addEventListener('focus', () => { if (_snBp.open) snBpCheck(); });
window.addEventListener('pageshow', e => { if (e.persisted) { snBpProc(false); _snBp.busy = false; if (_snBp.open) snBpCheck(); } });   // back from the payment page without a reload
setTimeout(snBpResume, 2500);
// ---- MarzPay (Uganda): Pay shows the loader, a prompt goes to the member's phone, and a waiting screen says "Approve payment on your phone" until MarzPay confirms (the app asks every 2.5 seconds)
var _snMz = { id: '', amount: 0, phone: '', expiresAt: 0, skew: 0, timer: null, tick: null, busy: false, open: false, tries: 0, seq: 0, done: false };
function snMzSave(on){ try { if (on) localStorage.setItem('snack_mz_pending', JSON.stringify({ id: _snMz.id, amount: _snMz.amount, phone: _snMz.phone, expiresAt: _snMz.expiresAt, skew: _snMz.skew, at: Date.now() })); else localStorage.removeItem('snack_mz_pending'); } catch (_) {} }
function snMzHint(){
  const m = String(_snMz.phone || '').replace(/^0/, '');
  const airtel = /^(70|74|75)/.test(m), net = airtel ? 'Airtel' : 'MTN', code = airtel ? '*185#' : '*165#';
  return 'Keep your phone on and enter your PIN when the request appears. If you do not see it, dial ' + code + ', open My Account, then My Approvals, choose the pending payment and enter your PIN (' + net + ').';
}
function snMzScreen(){
  let el = $('snMz'); if (el) return el;
  el = document.createElement('div'); el.id = 'snMz'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = '<div class="z-top"><button type="button" class="z-x" aria-label="Close" onclick="snMzClose()"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button><b>Mobile Money</b></div>'
    + '<div class="z-body"><div class="z-ring"><i></i><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg></div>'
    + '<h2 id="snMzT">Approve payment on your phone</h2><p class="z-amt" id="snMzA"></p><p class="z-ph" id="snMzP"></p><p class="z-time" id="snMzC"></p><p class="z-hint" id="snMzH"></p>'
    + '<button type="button" class="z-btn" id="snMzR" onclick="snMzRefresh()">Refresh</button><p class="z-msg" id="snMzM"></p></div>';
  document.body.appendChild(el); return el;
}
function snMzPaint(){
  const el = $('snMz'); if (!el) return;
  $('snMzA').textContent = cur() + ' ' + Number(_snMz.amount).toLocaleString('en-US'); $('snMzP').textContent = 'Request sent to ' + _snMz.phone; $('snMzH').textContent = snMzHint();
  const left = Math.max(0, Math.round((Number(_snMz.expiresAt) - (Date.now() + (Number(_snMz.skew) || 0))) / 1000)), mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, '0');
  $('snMzC').textContent = left > 0 ? 'Time left ' + mm + ':' + ss : 'Waiting for confirmation...';
  try { translateTree(el); } catch (_) {}
}
function snMzOpen(){
  const el = snMzScreen(); snMzPaint(); void el.offsetWidth; el.classList.add('show'); $('snMzM').textContent = '';
  clearInterval(_snMz.tick); _snMz.tick = setInterval(snMzPaint, 1000);
}
function snMzStop(){ clearTimeout(_snMz.timer); clearInterval(_snMz.tick); _snMz.open = false; snMzSave(false); const el = $('snMz'); if (el) { el.classList.remove('show'); setTimeout(() => { try { if (!_snMz.open) el.remove(); } catch (_) {} }, 220); } }
// The X only hides the screen: the request stays open on the phone, so the app keeps asking MarzPay in the background and the wallet updates by itself when it is approved.
window.snMzClose = function(){ clearInterval(_snMz.tick); const el = $('snMz'); if (el) { el.classList.remove('show'); setTimeout(() => { try { if (!$('snMz') || !$('snMz').classList.contains('show')) el.remove(); } catch (_) {} }, 220); } snMzSchedule(4000); notify('The request stays open for a few minutes. If you approve it, your wallet updates by itself.'); };
function snMzSchedule(d){ clearTimeout(_snMz.timer); if (!_snMz.open) return; _snMz.timer = setTimeout(snMzCheck, d || 2500); }
async function snMzCheck(manual){
  if (!_snMz.id || !_snMz.open) return;
  if (!STATE.account) return snMzSchedule();
  const id = _snMz.id, seq = ++_snMz.seq; let r;
  try { r = await post('/deposit/marzpay/status', { depositId: id }); } catch (_) { r = null; }
  if (!_snMz.open || id !== _snMz.id || seq !== _snMz.seq) return;
  if (r && r.status === 'success') {
    if (r.state === 'matched') return snMzFinish(r.amountPaid || _snMz.amount);
    if (r.state === 'failed') return snMzFailed(r.message);
    if (r.state === 'expired') return snMzFailed('The payment was not approved in time. Please try again.');
    if (manual === true) { const m = $('snMzM'); if (m) { m.textContent = 'Not received yet. Approve the request on your phone, then tap Refresh.'; try { translateTree(m); } catch (_) {} } }
  }
  if (++_snMz.tries < 500) snMzSchedule(); else snMzStop();
}
window.snMzRefresh = function(){ const m = $('snMzM'); if (m) m.textContent = ''; snMzCheck(true); };
function snMzFailed(msg){ snMzStop(); notify(msg || 'Payment not completed. Please try again.'); }
function snMzFinish(amount){
  snMzStop();
  if ($('depAmount')) { try { closeSheet({ keepHistory: false }); } catch (_) {} }
  try { refreshAfterWithdraw(); } catch (_) {}
  notify(cur() + ' ' + Number(amount).toLocaleString('en-US') + ' added to your wallet');
}
async function snMzStart(amount){
  if (_snMz.busy) return; _snMz.busy = true;
  snHold(true, 'Processing...');
  const typed = ($('depPhone') || {}).value || '';
  let r; try { r = await post('/deposit/marzpay/order', typed ? { amount: amount, phone: typed } : { amount: amount }); } catch (_) { r = null; }
  snHold(false); _snMz.busy = false;
  if (r && r.stale) return;
  if (!r || r.status !== 'success' || !r.depositId) return notify((r && r.message) || 'Could not start the payment');
  _snMz.id = r.depositId; _snMz.amount = r.amount; _snMz.phone = r.phone || ''; _snMz.skew = (Number(r.serverNow) || Date.now()) - Date.now(); _snMz.expiresAt = Number(r.expiresAt) || (Date.now() + _snMz.skew + 15 * 60 * 1000); _snMz.tries = 0; _snMz.open = true; snMzSave(true);
  snMzOpen(); snMzSchedule(2500);
}
function snMzResume(){
  try {
    const p = JSON.parse(localStorage.getItem('snack_mz_pending') || 'null');
    if (!p || !p.id || Date.now() - Number(p.at) > 3 * 3600 * 1000) { snMzSave(false); return; }
    if (_snMz.open) return; _snMz.id = p.id; _snMz.amount = p.amount; _snMz.phone = p.phone || ''; _snMz.expiresAt = p.expiresAt || 0; _snMz.skew = p.skew || 0; _snMz.open = true; _snMz.tries = 0; snMzSchedule(1500);   // quietly: no screen, the wallet just updates
  } catch (_) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && _snMz.open) snMzCheck(); });
window.addEventListener('focus', () => { if (_snMz.open) snMzCheck(); });
setTimeout(snMzResume, 2500);
// ---- Inside Telegram (the Mini App): fill the screen, Telegram's own header colour, the Back button closes the open page, links open the Telegram way, and the app code in the start parameter is the invitation code.
function snTgStartParam(){
  try { const W = window.Telegram && window.Telegram.WebApp; const sp = (W && W.initDataUnsafe && W.initDataUnsafe.start_param) || new URLSearchParams(String(location.hash || '').replace(/^#/, '')).get('tgWebAppStartParam') || ''; return String(sp).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32); } catch (_) { return ''; }
}
function snTgInit(){
  const W = window.Telegram && window.Telegram.WebApp;
  if (!W || !W.initData || window._snTg) return; window._snTg = W;
  document.documentElement.classList.add('sn-in-tg');
  try { W.ready(); } catch (_) {} try { W.expand(); } catch (_) {}
  try { W.setHeaderColor('#ff9500'); } catch (_) {} try { W.setBackgroundColor('#ffffff'); } catch (_) {}
  try { if (W.disableVerticalSwipes) W.disableVerticalSwipes(); } catch (_) {}
  // Back: Telegram's own Back button is shown while a page or sheet is open (the app keeps one history entry for each) and closes it.
  try {
    const BB = W.BackButton; let shown = false;
    const sync = () => { const want = !!history.state; if (want !== shown) { shown = want; try { want ? BB.show() : BB.hide(); } catch (_) {} } };
    BB.onClick(() => { try { history.back(); } catch (_) {} });
    setInterval(sync, 300); window.addEventListener('popstate', () => setTimeout(sync, 30));
  } catch (_) {}
  // Links: t.me links open inside Telegram, others in Telegram's browser; the app's own pages stay as they are.
  const rawOpen = window.open.bind(window);
  window.open = function (url, t, f) {
    try { if (typeof url === 'string' && /^https?:\/\//i.test(url)) { if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(url) && W.openTelegramLink) { W.openTelegramLink(url); return null; } if (W.openLink) { W.openLink(url); return null; } } } catch (_) {}
    return rawOpen(url, t, f);
  };
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a || !/^https?:\/\//i.test(a.href) || a.origin === location.origin) return;
    try { e.preventDefault(); window.open(a.href); } catch (_) {}
  }, true);
}
if (window.__tgLoad) window.__tgLoad.then(snTgInit); else snTgInit();
// ---- Treasure Chest
window.openChestSheet = function(){
  const src = (STATE.icons && STATE.icons.ordergift) || '/assets/chest.webp';
  openSheet('Treasure Chest', '<div class="sn-tc"><section><span class="sn-glow"><img src="' + esc(src) + '" alt=""></span><h2>Mystery Treasure</h2><p>Enter your key to unlock the reward</p><input id="chestKey" type="text" placeholder="' + esc(((STATE.settings || {}).giftCodeHint) || 'Enter treasure chest key') + '" maxlength="40" autocomplete="off"><button type="button" id="chestOpenBtn" class="sn-open" onclick="snOpenChest(event)">Open Chest</button></section></div>');
};
window.snOpenChest = function(e){
  const b = e.currentTarget, rp = document.createElement('i'); rp.className = 'sn-rip'; const r = b.getBoundingClientRect(); rp.style.left = (e.clientX - r.left) + 'px'; rp.style.top = (e.clientY - r.top) + 'px'; b.appendChild(rp); setTimeout(() => rp.remove(), 650);
  if (!($('chestKey').value || '').trim()) return notify('Please enter the treasure chest key');
  return window.submitChestKey();
};
// ---- Change passwords
window.openChangeLoginPasswordSheet = function(){
  openSheet('Change Login Password', '<div class="sn-pw"><label>Enter old password</label><input id="lpOld" type="password" placeholder="Enter old password" autocomplete="off"><label>New Password</label><input id="lpNew" type="password" placeholder="Enter new password (at least 6 characters)" autocomplete="off"><label>Confirm New Password</label><input id="lpNew2" type="password" placeholder="Confirm Password" autocomplete="off"><p class="sn-pwe" id="ptPwErr"></p><button type="button" class="sn-pwb" id="lpSaveBtn" onclick="submitLoginPasswordChange()">Confirm</button></div>');
};
window.openChangeTradePasswordSheet = function(){
  const first = (STATE.account || {}).hasTradePin === false;
  openSheet('Change Trade Password', '<div class="sn-pw">' + (first ? '' : '<label>Enter old password</label><input id="tpOld" type="password" inputmode="numeric" maxlength="6" placeholder="Enter old password" autocomplete="off">') + '<label>New Password</label><input id="tpNew" type="password" inputmode="numeric" maxlength="6" placeholder="Enter new 6-digit password" autocomplete="off"><label>Confirm New Password</label><input id="tpNew2" type="password" inputmode="numeric" maxlength="6" placeholder="Confirm Password" autocomplete="off"><p class="sn-pwe" id="ptPwErr"></p><button type="button" class="sn-pwb" id="tpSaveBtn" onclick="submitTradePasswordChange()">Confirm</button></div>');
};
// ---- Download APP
window.openDownloadPage = function(){
  const img = STATE.downloadBg;
  openSheet('Download APP', '<div class="sn-dl">' + (img ? '<img src="' + esc(img) + '" alt="">' : '<span class="sn-dlbg"></span>') + '<button type="button" class="sn-dlb" onclick="promptInstallApp()">Download Now</button></div>');
};

// ---- Create Account: the OTP button loads the code into the box (and shows it as a small picture)
window.snGetOtp = async function(){
  const phone = cleanPhone(($('regPhone') || {}).value || '');
  if (!phone) return notify('Please enter a ' + phoneLenWords() + ' digit phone number');
  const b = $('regOtpBtn'); if (b) b.disabled = true;
  const r = await api('/auth/otp');
  if (b) b.disabled = false;
  if (r.status !== 'success') return notify(r.message || 'Could not send OTP');
  // The code is only SHOWN (the small picture on the button); the member reads it and types it into the box himself -- nothing is filled in for him.
  window._snOtpId = r.id; window._snOtp = ''; const ob = $('regOtp'); if (ob) { ob.value = ''; try { ob.focus(); } catch (_) {} }
  if (b) { b.className = 'pa-otpbtn img'; b.innerHTML = '<img alt="OTP" src="' + esc(r.image) + '">'; }
  notify('OTP sent');
};
(function(){ const prev = window.doRegister; window.doRegister = async function(){
  const phone = cleanPhone(($('regPhone') || {}).value || '');
  if (!phone) return notify('Please enter a ' + phoneLenWords() + ' digit phone number');
  const pass = ($('regPassword') || {}).value || '', pass2 = ($('regPassword2') || {}).value || '', ref = (($('regReferral') || {}).value || '').trim();
  if (pass.length < 6) return notify('Password must be at least 6 characters');
  if (pass !== pass2) return notify('The two passwords do not match');
  const otp = (($('regOtp') || {}).value || '').trim(); if (!otp) return notify('Please enter the OTP');
  window._snOtp = otp;
  return prev.apply(this, arguments);
}; })();

// ---- default pictures until the owner uploads his own in Admin
var SN_LOGO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a00"/><stop offset="1" stop-color="#ffb52e"/></linearGradient></defs><circle cx="48" cy="48" r="46" fill="url(#g)"/><path d="M62 31c-3-4-8-6-14-6-8 0-13 4-13 10 0 14 27 7 27 22 0 6-6 10-14 10-7 0-12-3-15-7" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/></svg>');
function snBannerFor(tag){ return 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9500"/><stop offset="1" stop-color="#ffc46b"/></linearGradient></defs><rect width="640" height="300" fill="url(#g)"/><circle cx="540" cy="70" r="120" fill="#fff" opacity=".12"/><circle cx="90" cy="270" r="140" fill="#fff" opacity=".1"/><text x="48" y="150" font-family="Poppins,Arial,sans-serif" font-size="74" font-weight="700" fill="#fff">Snack</text><text x="50" y="200" font-family="Poppins,Arial,sans-serif" font-size="26" font-weight="500" fill="#0b2a4a">' + tag + '</text></svg>'); }
var SN_BANNER = snBannerFor('Invest. Earn. Every day.');
function snIsDefaultBanner(u){ return typeof u === 'string' && u.indexOf('data:image/svg+xml;utf8,') === 0 && u.indexOf(encodeURIComponent('font-size="74"')) > -1; }
function snBannerNow(){ return snBannerFor(LANG === 'fr' ? 'Investissez. Gagnez. Chaque jour.' : 'Invest. Earn. Every day.'); }
(function(){
  const orig = window.updateNavIcons;
  const fix = () => { try { if (!STATE.homeBanner || snIsDefaultBanner(STATE.homeBanner)) STATE.homeBanner = snBannerNow(); if (!STATE.profileLogo && !STATE.logo) STATE.profileLogo = SN_LOGO; } catch (_) {} };
  const w = window.showPage; window.showPage = async function(){ fix(); return w.apply(this, arguments); };
  fix();
})();

// ---- Welcome popup: white card, red round X, a picture, the owner's lines (Admin > Settings > Welcome popup) and a Join group button
var SN_WELCOME_ART = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9500"/><stop offset="1" stop-color="#ffc46b"/></linearGradient></defs><rect width="600" height="300" fill="url(#g)"/><circle cx="480" cy="60" r="110" fill="#fff" opacity=".14"/><circle cx="80" cy="280" r="130" fill="#fff" opacity=".12"/><g transform="translate(300 150)"><circle r="78" fill="#fff"/><path d="M26-44c-9-12-24-17-40-17-24 0-39 12-39 30 0 40 80 20 80 62 0 18-17 30-42 30-21 0-36-9-45-21" fill="none" stroke="#ff9500" stroke-width="22" stroke-linecap="round"/></g></svg>');
window.maybeShowAnnouncement = maybeShowAnnouncement = function(){
  const s = STATE.settings || {}, bg = $('annBg'), sheet = $('annSheet');
  if (!bg || !sheet) return;
  const title = String(s.welcomeTitle && s.welcomeTitle !== 'Welcome to {app}' ? s.welcomeTitle : '{app}').replace(/\{app\}/gi, brandName());
  const lines = String(s.welcomeLines != null ? s.welcomeLines : '').split('\n').map(x => x.trim()).filter(Boolean);
  const link = s.telegramGroup || '';
  const tick = SN_ICO.tick;
  sheet.className = 'ann-sheet sn-pop';
  sheet.innerHTML = '<button class="sn-popx" type="button" onclick="closeAnnouncement()" aria-label="Close"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M5 5l14 14M19 5L5 19" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg></button>'
    + '<div class="sn-pop-t">' + snHatHtml(title) + '</div>'
    + '<img class="sn-pop-img" src="' + esc(STATE.announcementImage || SN_WELCOME_ART) + '" alt="">'
    + (lines.length ? '<ul>' + lines.map(l => '<li>' + tick + esc(l) + '</li>').join('') + '</ul>' : '')
    + (link ? '<a class="sn-pop-join" href="' + esc(link) + '" target="_blank" rel="noopener" onclick="closeAnnouncement()">' + SN_ICO.planeW + '<span>Join group</span></a>' : '');
  bg.classList.add('show'); lockBodyScroll(); dlgOpened();
};

// the floating chest belongs to Home only (the owner's screenshots show it nowhere else) and hides under any sheet
(function(){
  const sync = () => { try { document.body.classList.toggle('sn-onhome', STATE.page === 'home'); const sb = document.getElementById('sheetBg'); document.body.classList.toggle('sn-sheetopen', !!(sb && sb.classList.contains('show'))); } catch (_) {} };
  const w = window.showPage; window.showPage = async function(){ const r = await w.apply(this, arguments); sync(); return r; };
  const os = window.openSheet; if (os) window.openSheet = function(){ const r = os.apply(this, arguments); setTimeout(sync, 30); return r; };
  const cs = window.closeSheet; if (cs) window.closeSheet = function(){ const r = cs.apply(this, arguments); setTimeout(sync, 30); return r; };
  setInterval(sync, 500); sync();
})();

// Safety net against a page that seems frozen: a cover left up, a scroll lock nobody holds, a loader that never lifted, or the welcome dialog sitting on a page that is
// not Home. Each is cleared by itself within a few seconds, whatever left it behind (a slow phone, a tap at the wrong moment, a tab put to sleep and woken).
(function(){
  let lockHits = 0;
  const unfreeze = () => { try {
    const c = $('snCover');
    if (c && c.classList.contains('show') && Date.now() > (window._snCoverEnd || 0) + 2500) c.classList.remove('show', 'out');
    const held = isScrollLockOverlayOpen() || document.querySelector('.sheet-bg.show,.pay-page.show,#msgDetailBg.show,#notifyBg.show,.pin-bg.show,.sn-win-bg.show');
    if (!held && (document.body.style.overflow === 'hidden' || document.documentElement.style.overflow === 'hidden')) { if (++lockHits >= 2) { unlockBodyScroll(); lockHits = 0; } } else lockHits = 0;
    const ls = $('loadingScreen');
    if (ls && ls.style.display !== 'none' && STATE.account && window._snackLoaderStart && Date.now() - window._snackLoaderStart > 20000) hideLoadingScreen();
    const ann = $('annBg'), app = $('app'), auth = $('authScreen');
    if (ann && ann.classList.contains('show') && (STATE.page !== 'home' || !app || app.style.display === 'none' || (auth && auth.style.display !== 'none'))) annCancel();
  } catch (_) {} };
  setInterval(unfreeze, 1000); document.addEventListener('visibilitychange', unfreeze); window.addEventListener('pageshow', unfreeze);
})();

// ==== SNACK TRACED ICONS (generated from the owner's screenshots with potrace; do not edit by hand) ====
var SN_TRACED = {"q_recharge": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"1.84 -0.50 52.66 52.66\" width=\"52.7\" height=\"52.7\"><circle cx=\"28.17\" cy=\"25.83\" r=\"26.33\" fill=\"#21b35e\"/><path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M16.74 34.45C16.62 34.30 16.51 19.04 16.63 17.78C16.72 16.78 16.27 16.88 21.06 16.88C25.52 16.88 26.07 16.91 27.24 17.31C28.33 17.67 29.02 18.20 29.72 19.21C30.37 20.15 30.44 22.13 29.86 23.33C29.60 23.87 28.60 24.88 28.04 25.18C27.54 25.44 27.56 25.52 28.30 25.92C29.01 26.32 29.78 26.98 29.96 27.37C30.03 27.51 30.21 27.85 30.35 28.12C30.71 28.82 30.75 30.56 30.42 31.38C29.75 33.06 28.70 33.94 26.78 34.41C25.82 34.65 16.93 34.68 16.74 34.45ZM32.85 34.48C32.72 34.35 32.70 21.16 32.84 20.91C32.92 20.76 33.03 20.75 34.88 20.75C37.15 20.75 36.95 20.66 37.04 21.77C37.08 22.17 37.13 22.52 37.16 22.54C37.19 22.56 37.50 22.35 37.84 22.07C39.00 21.12 39.70 20.77 40.63 20.69C41.48 20.62 41.45 20.54 41.43 22.86C41.41 25.00 41.41 25.00 40.86 25.00C39.46 25.00 38.01 25.50 37.56 26.13C37.09 26.81 37.06 27.05 37.02 30.87C37.00 33.13 36.96 34.41 36.90 34.48C36.78 34.63 33.00 34.63 32.85 34.48ZM24.83 31.08C26.66 30.74 26.88 28.29 25.17 27.40C24.64 27.13 21.35 27.05 21.08 27.30C20.85 27.50 20.83 30.76 21.05 31.01C21.18 31.15 21.35 31.17 22.79 31.17C23.67 31.17 24.59 31.13 24.83 31.08ZM24.88 23.81C26.32 23.07 26.26 21.19 24.77 20.48C24.40 20.31 24.26 20.29 22.78 20.29C21.56 20.29 21.16 20.32 21.05 20.41C20.87 20.56 20.84 23.75 21.02 23.90C21.19 24.04 21.56 24.07 23.04 24.05C24.37 24.03 24.48 24.01 24.88 23.81Z\" /></svg>", "q_withdraw": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"1.50 -0.33 52.66 52.66\" width=\"52.7\" height=\"52.7\"><circle cx=\"27.83\" cy=\"26.0\" r=\"26.33\" fill=\"#f5a623\"/><path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M20.77 33.76C19.23 33.23 18.78 32.34 18.81 29.90C18.83 28.60 18.89 28.25 19.12 28.25C19.38 28.25 19.45 28.51 19.52 29.98C19.60 31.78 19.80 32.33 20.53 32.80C21.07 33.15 21.28 33.17 27.21 33.21C34.57 33.26 34.75 33.23 35.47 31.96C35.71 31.54 35.71 31.54 35.71 30.07C35.71 28.76 35.69 28.57 35.56 28.44C35.43 28.31 35.18 28.29 33.36 28.25L31.32 28.21L31.11 27.96C30.73 27.50 30.67 27.24 30.67 26.07C30.67 24.83 30.75 24.44 31.10 24.11L31.34 23.88L33.38 23.83C35.18 23.80 35.43 23.78 35.56 23.64C35.69 23.52 35.71 23.31 35.74 22.14C35.78 20.17 35.59 19.45 34.93 18.93C34.24 18.38 34.21 18.38 27.50 18.38C20.68 18.38 20.82 18.36 20.24 18.98C19.62 19.64 19.58 19.77 19.51 21.68C19.45 23.16 19.39 23.42 19.12 23.42C18.80 23.42 18.68 22.23 18.83 20.64C18.94 19.46 19.07 19.06 19.52 18.60C20.45 17.64 20.35 17.66 27.57 17.66C34.14 17.66 34.54 17.68 35.18 18.09C35.57 18.34 36.25 19.10 36.25 19.28C36.25 19.33 36.29 19.62 36.33 19.92C36.37 20.21 36.43 21.11 36.46 21.92C36.53 23.50 36.55 23.64 36.92 24.05C37.19 24.36 37.28 24.70 37.23 25.25C37.20 25.61 37.20 25.62 37.13 25.38C37.02 25.00 36.68 24.59 36.30 24.39C35.98 24.22 35.85 24.21 33.94 24.21C31.67 24.21 31.66 24.21 31.27 24.88C31.00 25.34 31.03 26.65 31.32 27.06C31.77 27.70 31.82 27.71 33.96 27.71C36.40 27.71 36.69 27.59 37.09 26.39L37.23 25.99L37.28 26.56C37.35 27.23 37.25 27.57 36.86 28.03C36.54 28.42 36.53 28.44 36.43 30.29C36.33 31.94 36.27 32.30 35.97 32.75C35.70 33.16 35.28 33.45 34.54 33.71L33.98 33.92L27.59 33.91C21.67 33.91 21.18 33.90 20.77 33.76ZM22.74 27.56C22.69 27.47 22.66 27.19 22.69 26.95C22.74 26.30 22.75 26.30 20.78 26.25C19.08 26.20 18.98 26.18 18.89 25.88C18.76 25.45 19.16 25.35 21.00 25.33C22.60 25.31 22.63 25.30 22.60 24.81C22.58 24.43 22.76 23.83 22.90 23.83C23.15 23.83 24.28 24.94 24.70 25.60C24.90 25.90 24.74 26.16 23.85 27.02C23.12 27.71 22.88 27.83 22.74 27.56ZM32.47 26.19C32.37 26.09 32.42 25.69 32.55 25.58C32.76 25.40 33.06 25.76 32.93 26.04C32.84 26.24 32.60 26.32 32.47 26.19Z\" /></svg>", "q_channel": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"1.84 -0.50 52.66 52.66\" width=\"52.7\" height=\"52.7\"><circle cx=\"28.17\" cy=\"25.83\" r=\"26.33\" fill=\"#7a5cf0\"/><path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M25.98 35.99C25.90 35.95 25.69 35.60 25.51 35.22C25.33 34.85 25.10 34.47 25.00 34.38C24.91 34.29 24.61 33.77 24.34 33.21C23.65 31.81 23.23 31.46 21.48 30.87C21.15 30.76 20.80 30.61 20.69 30.54C20.58 30.47 20.25 30.33 19.94 30.24C19.32 30.05 18.47 29.63 18.19 29.39C17.92 29.15 17.95 28.86 18.28 28.55C18.80 28.07 19.34 27.67 19.46 27.67C19.52 27.67 19.75 27.52 19.96 27.33C20.17 27.15 20.40 27.00 20.46 27.00C20.52 27.00 20.75 26.85 20.96 26.67C21.17 26.48 21.40 26.33 21.46 26.33C21.52 26.33 21.75 26.18 21.96 26.00C22.17 25.82 22.40 25.67 22.46 25.67C22.52 25.67 22.75 25.52 22.96 25.33C23.17 25.15 23.40 25.00 23.46 25.00C23.52 25.00 23.75 24.85 23.96 24.67C24.17 24.48 24.40 24.33 24.46 24.33C24.52 24.33 24.75 24.18 24.96 24.00C25.17 23.82 25.40 23.67 25.46 23.67C25.52 23.67 25.75 23.52 25.96 23.33C26.17 23.15 26.40 23.00 26.46 23.00C26.52 23.00 26.75 22.85 26.96 22.67C27.17 22.48 27.40 22.33 27.46 22.33C27.52 22.33 27.75 22.18 27.96 22.00C28.17 21.82 28.40 21.67 28.46 21.67C28.52 21.67 28.75 21.52 28.96 21.33C29.17 21.15 29.40 21.00 29.46 21.00C29.52 21.00 29.75 20.85 29.96 20.67C30.17 20.48 30.40 20.33 30.46 20.33C30.52 20.33 30.75 20.18 30.96 20.00C31.17 19.82 31.40 19.67 31.46 19.67C31.52 19.67 31.75 19.52 31.96 19.33C32.17 19.15 32.40 19.00 32.46 19.00C32.52 19.00 32.75 18.85 32.96 18.67C33.17 18.48 33.40 18.33 33.46 18.33C33.52 18.33 33.75 18.18 33.96 18.00C34.17 17.82 34.40 17.67 34.46 17.67C34.52 17.67 34.75 17.52 34.96 17.33C35.17 17.15 35.40 17.00 35.46 17.00C35.52 17.00 35.75 16.85 35.96 16.67C36.17 16.48 36.40 16.33 36.46 16.33C36.53 16.33 36.72 16.21 36.90 16.05C37.40 15.60 37.86 15.44 38.21 15.61C38.56 15.77 38.69 16.17 38.57 16.64C38.52 16.82 38.45 17.28 38.40 17.67C38.36 18.06 38.27 18.58 38.20 18.83C38.13 19.09 38.05 19.62 38.00 20.02C37.96 20.42 37.89 20.81 37.84 20.90C37.80 20.98 37.74 21.36 37.71 21.75C37.68 22.14 37.60 22.63 37.54 22.83C37.48 23.04 37.39 23.55 37.34 23.98C37.30 24.40 37.22 24.81 37.18 24.89C37.13 24.98 37.07 25.36 37.04 25.75C37.01 26.14 36.94 26.63 36.87 26.83C36.81 27.04 36.74 27.47 36.71 27.79C36.68 28.11 36.60 28.56 36.54 28.79C36.48 29.02 36.40 29.47 36.37 29.79C36.34 30.11 36.27 30.56 36.21 30.79C36.15 31.02 36.07 31.47 36.04 31.79C36.01 32.11 35.93 32.57 35.87 32.81C35.80 33.04 35.72 33.53 35.70 33.89C35.67 34.25 35.59 34.69 35.53 34.86C35.47 35.04 35.42 35.28 35.42 35.39C35.42 35.90 34.51 36.21 34.02 35.87C33.92 35.80 33.59 35.67 33.28 35.57C32.96 35.48 32.58 35.33 32.42 35.23C32.26 35.14 31.88 34.99 31.58 34.90C31.29 34.81 30.91 34.66 30.75 34.57C30.59 34.47 30.22 34.32 29.92 34.23C29.62 34.14 29.20 33.97 28.98 33.86C28.43 33.57 28.25 33.63 27.88 34.27C26.89 35.96 26.51 36.30 25.98 35.99ZM34.23 34.32C34.29 34.26 34.33 34.06 34.33 33.87C34.33 33.68 34.39 33.36 34.46 33.16C34.52 32.96 34.61 32.45 34.66 32.02C34.70 31.60 34.78 31.19 34.82 31.11C34.87 31.02 34.93 30.64 34.96 30.25C34.99 29.86 35.06 29.37 35.13 29.17C35.19 28.96 35.28 28.45 35.33 28.02C35.37 27.60 35.44 27.19 35.49 27.10C35.54 27.02 35.60 26.61 35.63 26.20C35.66 25.79 35.74 25.32 35.80 25.15C35.86 24.98 35.93 24.57 35.96 24.23C35.99 23.90 36.06 23.44 36.13 23.21C36.19 22.98 36.28 22.43 36.32 21.98C36.37 21.54 36.44 21.11 36.49 21.03C36.61 20.79 36.64 19.90 36.53 19.86C36.44 19.83 35.85 20.64 35.20 21.67C35.06 21.90 34.89 22.15 34.81 22.23C34.74 22.31 34.58 22.57 34.45 22.80C34.32 23.03 34.10 23.39 33.96 23.59C33.83 23.79 33.63 24.13 33.52 24.33C33.41 24.53 33.24 24.80 33.14 24.92C33.04 25.04 32.85 25.32 32.71 25.54C32.15 26.43 31.94 26.75 31.81 26.89C31.74 26.98 31.58 27.23 31.45 27.47C31.32 27.70 31.09 28.07 30.94 28.29C30.79 28.50 30.67 28.71 30.67 28.74C30.67 28.78 30.61 28.86 30.54 28.92C30.47 28.98 30.35 29.14 30.29 29.29C30.22 29.43 30.02 29.77 29.83 30.04C29.65 30.32 29.40 30.71 29.27 30.91C29.14 31.11 28.96 31.38 28.85 31.50C28.49 31.95 28.52 32.18 28.99 32.44C29.21 32.56 29.48 32.67 29.57 32.67C29.66 32.67 30.03 32.82 30.39 33.00C30.75 33.18 31.12 33.33 31.22 33.33C31.31 33.33 31.69 33.48 32.05 33.67C32.41 33.85 32.80 34.00 32.92 34.00C33.03 34.00 33.20 34.05 33.29 34.11C33.67 34.37 34.09 34.46 34.23 34.32ZM26.65 33.63C26.70 33.52 26.85 33.27 26.98 33.08C27.10 32.88 27.35 32.52 27.52 32.26C27.69 32.00 27.94 31.63 28.06 31.43C28.19 31.22 28.37 30.96 28.47 30.84C28.57 30.72 28.75 30.44 28.86 30.23C28.97 30.03 29.15 29.73 29.27 29.57C29.39 29.42 29.60 29.07 29.75 28.79C29.90 28.52 30.10 28.19 30.20 28.07C30.30 27.95 30.48 27.69 30.60 27.49C30.73 27.29 30.98 26.90 31.16 26.62C31.35 26.35 31.58 25.98 31.69 25.80C31.79 25.62 31.92 25.41 31.97 25.32C32.02 25.24 32.11 25.10 32.18 25.02C32.25 24.94 32.35 24.78 32.40 24.67C32.46 24.55 32.65 24.23 32.83 23.96C33.02 23.68 33.27 23.29 33.40 23.09C33.52 22.89 33.71 22.63 33.81 22.50C33.91 22.38 34.08 22.11 34.19 21.91C34.30 21.70 34.51 21.36 34.65 21.15C34.80 20.94 34.95 20.68 34.99 20.57C35.03 20.46 35.20 20.19 35.37 19.96C35.67 19.53 35.74 19.33 35.57 19.33C35.45 19.33 34.88 19.88 34.57 20.29C34.43 20.47 33.35 21.64 32.15 22.89C30.96 24.14 29.91 25.25 29.83 25.38C29.75 25.50 28.64 26.68 27.37 28.01C24.80 30.69 24.59 30.96 24.78 31.31C24.85 31.44 24.99 31.70 25.08 31.88C25.17 32.07 25.31 32.28 25.39 32.34C25.46 32.40 25.59 32.61 25.67 32.80C25.75 32.99 25.86 33.17 25.91 33.20C25.96 33.23 26.00 33.32 26.00 33.39C26.00 33.78 26.50 33.96 26.65 33.63ZM25.04 29.49C25.50 28.99 26.39 28.02 27.02 27.35C27.65 26.68 28.68 25.58 29.31 24.90C29.94 24.23 30.66 23.45 30.92 23.16C31.17 22.87 31.97 22.03 32.69 21.28C33.41 20.54 34.00 19.89 34.00 19.84C34.00 19.66 33.66 19.76 33.35 20.03C33.18 20.18 32.96 20.34 32.86 20.37C32.75 20.40 32.52 20.56 32.33 20.71C32.14 20.87 31.93 21.00 31.87 21.00C31.81 21.00 31.59 21.15 31.38 21.33C31.16 21.52 30.94 21.67 30.88 21.67C30.81 21.67 30.59 21.82 30.38 22.00C30.16 22.18 29.94 22.33 29.88 22.33C29.81 22.33 29.59 22.48 29.38 22.67C29.16 22.85 28.94 23.00 28.88 23.00C28.81 23.00 28.59 23.15 28.38 23.33C28.16 23.52 27.94 23.67 27.88 23.67C27.81 23.67 27.59 23.82 27.38 24.00C27.16 24.18 26.94 24.33 26.88 24.33C26.81 24.33 26.59 24.48 26.38 24.67C26.16 24.85 25.94 25.00 25.88 25.00C25.81 25.00 25.59 25.15 25.38 25.33C25.16 25.52 24.94 25.67 24.88 25.67C24.81 25.67 24.59 25.82 24.38 26.00C24.16 26.18 23.94 26.33 23.88 26.33C23.81 26.33 23.59 26.48 23.38 26.67C23.16 26.85 22.94 27.00 22.88 27.00C22.81 27.00 22.59 27.15 22.38 27.33C22.16 27.52 21.94 27.67 21.88 27.67C21.81 27.67 21.59 27.82 21.38 28.00C21.16 28.18 20.94 28.33 20.88 28.33C20.75 28.33 20.33 28.71 20.33 28.83C20.33 28.94 21.02 29.33 21.23 29.33C21.33 29.33 21.70 29.48 22.06 29.67C22.42 29.85 22.80 30.00 22.92 30.00C23.03 30.00 23.20 30.05 23.29 30.11C23.49 30.24 23.90 30.40 24.09 30.41C24.16 30.41 24.59 30.00 25.04 29.49Z\" /></svg>", "q_service": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"1.50 -0.34 52.34 52.34\" width=\"52.3\" height=\"52.3\"><circle cx=\"27.67\" cy=\"25.83\" r=\"26.17\" fill=\"#3b82f6\"/><path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M26.71 35.92C26.17 35.70 25.89 34.99 26.04 34.21C26.13 33.70 26.99 33.26 27.59 33.42C27.86 33.49 28.01 33.58 28.62 34.03C29.18 34.44 31.90 33.55 33.18 32.53C34.27 31.66 35.41 30.15 35.42 29.56C35.42 29.48 35.47 29.30 35.54 29.17C35.71 28.84 35.65 28.73 35.12 28.46C34.60 28.20 34.58 28.21 34.28 28.83C33.80 29.85 32.62 31.24 31.82 31.76C31.25 32.12 31.21 32.04 31.63 31.42C31.83 31.12 32.02 30.77 32.05 30.64C32.08 30.51 32.17 30.23 32.26 30.03C32.61 29.25 32.52 26.29 32.13 25.54C32.06 25.40 32.00 25.21 32.00 25.12C32.00 24.92 31.33 23.56 31.13 23.34C31.06 23.26 31.00 23.16 31.00 23.11C31.00 23.07 30.90 22.94 30.79 22.83C30.54 22.60 30.34 22.67 30.24 23.01C30.00 23.86 29.94 23.99 29.52 24.43C29.23 24.74 28.97 24.93 28.80 24.96C28.66 24.99 28.46 25.07 28.36 25.13C28.26 25.20 27.93 25.28 27.62 25.33C27.32 25.37 27.03 25.44 26.97 25.49C26.92 25.53 26.59 25.59 26.25 25.63C25.91 25.66 25.49 25.74 25.33 25.79C25.17 25.85 24.74 25.95 24.37 26.00C22.93 26.21 22.30 27.14 22.59 28.60C22.84 29.85 23.18 30.61 23.93 31.60C24.20 31.96 24.42 32.29 24.42 32.33C24.42 32.44 24.19 32.44 24.12 32.33C24.09 32.28 23.86 32.14 23.61 32.02C22.94 31.71 21.47 30.23 21.10 29.50C20.95 29.20 20.75 28.86 20.67 28.75L20.51 28.54L20.15 28.73C19.19 29.22 18.49 29.01 17.91 28.04C17.72 27.72 17.71 27.63 17.68 26.04C17.64 23.61 17.61 23.68 18.93 22.45C19.05 22.34 19.17 22.17 19.19 22.06C19.40 21.08 20.01 19.67 20.34 19.37C20.44 19.28 20.64 19.02 20.79 18.79C21.12 18.27 22.90 16.67 23.13 16.67C23.17 16.67 23.51 16.52 23.88 16.33C24.26 16.15 24.62 16.00 24.67 16.00C24.72 16.00 24.87 15.95 24.99 15.88C25.20 15.76 26.23 15.60 27.29 15.52C27.88 15.48 29.17 15.67 30.14 15.94C30.69 16.10 32.12 16.81 32.31 17.02C32.39 17.11 32.59 17.25 32.75 17.34C33.05 17.49 34.25 18.68 34.25 18.83C34.25 18.87 34.34 19.01 34.45 19.14C34.73 19.48 35.57 21.15 35.63 21.50C35.72 21.96 36.02 22.30 36.39 22.36C36.61 22.40 36.81 22.51 37.01 22.73C37.58 23.32 37.61 23.44 37.65 25.28C37.69 27.29 37.62 27.63 36.98 28.30C36.72 28.57 36.54 28.85 36.49 29.05C36.44 29.23 36.37 29.51 36.33 29.67C36.05 30.74 34.96 32.23 33.84 33.11C32.74 33.97 32.30 34.21 31.33 34.50C30.99 34.60 30.60 34.72 30.46 34.77C30.32 34.81 29.90 34.90 29.52 34.96C28.88 35.05 28.80 35.08 28.48 35.39C27.90 35.95 27.25 36.15 26.71 35.92ZM27.00 31.55C26.89 31.48 26.71 31.42 26.61 31.42C26.41 31.42 25.71 30.64 25.79 30.51C25.82 30.46 25.98 30.49 26.19 30.59C26.90 30.90 28.87 30.69 29.51 30.24C29.73 30.09 30.04 30.02 29.98 30.15C29.69 30.76 29.26 31.23 28.78 31.46C28.35 31.67 27.29 31.72 27.00 31.55ZM20.62 22.76C20.62 22.61 20.46 22.64 20.43 22.80C20.41 22.88 20.44 22.92 20.51 22.90C20.57 22.88 20.62 22.82 20.62 22.76ZM34.58 22.69C34.58 22.61 34.52 22.45 34.46 22.33C34.39 22.22 34.34 22.03 34.34 21.91C34.33 21.64 33.92 20.81 33.40 20.01C33.02 19.44 32.07 18.42 31.92 18.42C31.88 18.42 31.69 18.29 31.50 18.12C31.31 17.96 31.09 17.83 31.01 17.83C30.92 17.83 30.79 17.76 30.71 17.67C30.63 17.57 30.49 17.50 30.41 17.50C30.34 17.50 30.09 17.43 29.87 17.34C28.96 16.99 28.73 16.96 27.33 16.96C26.16 16.96 25.91 16.99 25.73 17.11C25.60 17.19 25.42 17.25 25.31 17.25C25.07 17.25 23.75 17.91 23.40 18.21C23.27 18.32 23.12 18.42 23.08 18.42C22.83 18.42 21.17 20.40 21.17 20.69C21.17 20.76 21.09 20.91 21.00 21.02C20.91 21.14 20.83 21.29 20.83 21.36C20.83 21.42 20.78 21.61 20.71 21.78C20.53 22.19 20.55 22.42 20.74 22.42C20.84 22.42 20.93 22.33 20.98 22.17C21.03 22.04 21.20 21.78 21.37 21.60C21.53 21.42 21.67 21.23 21.67 21.18C21.67 20.70 24.58 18.67 25.27 18.67C25.39 18.67 25.66 18.60 25.85 18.52C26.44 18.29 28.61 18.31 29.38 18.57C30.01 18.77 31.20 19.35 31.90 19.79C32.50 20.16 34.00 21.82 34.00 22.12C34.00 22.24 34.43 22.83 34.51 22.83C34.55 22.83 34.58 22.77 34.58 22.69Z\" /></svg>", "msg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24.67 19.67\" width=\"24.67\" height=\"19.67\"><path fill=\"#ff9500\" fill-rule=\"evenodd\" d=\"M0.96 19.46C0.22 19.21 -0.00 18.97 0.00 18.42C0.00 17.93 0.11 17.60 0.30 17.53C0.37 17.50 0.87 17.56 1.40 17.67C2.04 17.80 2.63 17.86 3.10 17.85C4.16 17.83 4.62 18.07 4.72 18.69C4.79 19.13 4.66 19.29 4.02 19.49C3.20 19.75 1.78 19.73 0.96 19.46ZM7.08 19.51C5.81 19.19 4.90 18.57 4.78 17.92C4.67 17.34 4.71 16.47 4.85 16.20C5.03 15.88 5.14 15.83 5.88 15.77C6.58 15.72 6.64 15.77 6.75 16.51C7.01 18.22 7.55 18.74 9.17 18.89C9.62 18.94 10.58 18.76 10.93 18.58C11.42 18.32 11.93 16.55 11.76 15.68C11.71 15.42 11.65 15.03 11.63 14.81C11.54 14.04 11.03 13.32 10.37 13.04C9.30 12.60 4.69 12.55 3.58 12.97C3.01 13.19 2.79 13.38 2.52 13.85C2.19 14.43 1.99 14.60 1.69 14.57C1.50 14.55 1.45 14.49 1.38 14.24C1.30 13.89 1.50 13.09 1.72 12.91C1.79 12.85 1.90 12.68 1.96 12.52C2.15 12.08 3.48 10.83 4.22 10.40C6.31 9.20 9.29 9.31 11.12 10.66C11.64 11.05 11.65 11.04 11.42 10.44C11.19 9.83 11.21 9.73 11.46 10.21C11.79 10.83 12.16 11.33 12.70 11.91C13.21 12.45 13.17 12.46 12.55 11.94C11.99 11.48 11.98 11.54 12.41 12.56C12.68 13.22 12.92 14.60 12.98 15.87C13.06 17.65 11.88 19.33 10.56 19.33C10.36 19.33 10.01 19.39 9.78 19.46C9.13 19.67 7.82 19.69 7.08 19.51Z\" /></svg>", "wal": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 14.42 10.17\" width=\"14.42\" height=\"10.17\"><path fill=\"#ff9500\" fill-rule=\"evenodd\" d=\"M9.46 10.05C8.26 9.71 8.29 8.08 9.51 7.75C10.09 7.59 12.63 7.67 12.98 7.86C13.82 8.30 13.75 9.60 12.88 9.97C12.43 10.17 10.08 10.22 9.46 10.05ZM0.67 5.49C0.17 5.39 0.06 5.26 0.02 4.69C-0.03 4.04 0.24 3.66 0.73 3.69L1.04 3.71L1.02 3.17C0.98 2.06 1.30 1.73 2.69 1.49C3.16 1.41 3.95 1.27 4.46 1.17C4.96 1.07 5.68 0.94 6.06 0.88C7.04 0.72 7.79 0.58 8.46 0.44C9.44 0.24 11.02 0.00 11.43 0.00C12.12 -0.00 12.46 0.54 12.36 1.48C12.31 1.91 12.11 1.98 10.20 2.33C9.70 2.42 8.88 2.57 8.38 2.67C7.87 2.76 7.08 2.90 6.62 2.97C6.17 3.04 5.59 3.14 5.33 3.20C5.08 3.27 4.68 3.34 4.44 3.37C3.98 3.42 3.00 3.86 3.14 3.94C3.42 4.11 4.68 4.17 8.50 4.17C13.63 4.17 14.78 4.26 14.31 4.60C14.23 4.66 14.13 4.82 14.10 4.95C14.06 5.09 13.93 5.27 13.80 5.37C13.57 5.54 13.50 5.54 7.31 5.56C3.86 5.56 0.87 5.54 0.67 5.49Z\" /></svg>", "rec": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16.5 13.58\" width=\"16.5\" height=\"13.58\"><path fill=\"#ff9500\" fill-rule=\"evenodd\" d=\"M0.09 13.21C-0.03 12.71 -0.04 1.93 0.09 1.34C0.21 0.79 0.47 0.41 0.88 0.21C1.20 0.05 1.37 0.04 7.50 0.04C14.64 0.04 14.34 0.02 14.80 0.68L15.04 1.03L15.04 2.87C15.03 5.00 14.99 5.21 14.56 5.14C14.41 5.12 14.03 5.02 13.71 4.92C13.27 4.78 12.81 4.72 11.88 4.68L10.62 4.62L10.58 4.18C10.53 3.71 10.31 3.42 10.00 3.42C9.79 3.42 9.29 3.81 8.62 4.51C7.64 5.53 7.66 5.77 8.82 6.93C9.69 7.80 9.95 7.94 10.29 7.72C10.54 7.55 10.56 7.25 10.37 6.75C10.13 6.16 10.26 5.98 11.12 5.75C11.74 5.59 13.16 5.77 13.73 6.07C15.72 7.14 16.70 8.93 16.42 11.03C16.33 11.75 16.11 12.22 15.49 13.07L15.12 13.57L7.66 13.58L0.19 13.58L0.09 13.21Z\" /></svg>", "dl": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 8.25 11.75\" width=\"8.25\" height=\"11.75\"><path fill=\"#ff9500\" fill-rule=\"evenodd\" d=\"M3.76 11.63C3.44 11.46 0.31 8.29 0.13 7.97C-0.16 7.41 0.29 7.02 1.35 6.92C2.09 6.86 2.35 6.76 2.47 6.52C2.51 6.44 2.56 5.13 2.58 3.61L2.62 0.85L2.88 0.49C3.12 0.13 3.15 0.12 3.74 0.05C4.43 -0.03 5.13 0.08 5.43 0.33C5.62 0.48 5.63 0.50 5.67 3.35C5.71 5.19 5.76 6.29 5.82 6.44C5.93 6.72 6.20 6.83 6.78 6.84C7.92 6.85 8.25 7.02 8.25 7.60C8.25 7.88 8.17 8.00 7.53 8.69C7.13 9.11 6.69 9.58 6.55 9.74C4.94 11.51 4.30 11.94 3.76 11.63Z\" /></svg>", "pw": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24.67 13.67\" width=\"24.67\" height=\"13.67\"><path fill=\"#142639\" fill-rule=\"evenodd\" d=\"M0.14 13.54C0.11 13.47 0.08 11.99 0.08 10.25C0.07 7.50 0.09 7.06 0.20 6.90C0.27 6.80 0.33 6.65 0.33 6.58C0.33 6.20 1.40 5.51 2.06 5.46C2.19 5.45 2.38 5.44 2.48 5.43C2.69 5.41 2.72 5.28 2.55 4.97C2.39 4.65 2.38 2.96 2.54 2.72C2.61 2.63 2.67 2.46 2.67 2.35C2.67 2.24 2.74 2.06 2.83 1.94C2.92 1.82 3.00 1.68 3.00 1.63C3.00 1.48 3.74 0.76 4.03 0.62C4.18 0.56 4.35 0.47 4.42 0.43C4.96 0.11 5.19 0.06 5.92 0.06C6.90 0.07 7.65 0.42 8.45 1.25C9.21 2.04 9.37 2.57 9.32 4.20L9.28 5.40L9.87 5.51C10.54 5.63 11.02 5.94 11.45 6.53L11.71 6.88L11.74 9.83C11.75 11.46 11.74 12.98 11.71 13.23L11.65 13.67L5.92 13.67C0.89 13.67 0.18 13.65 0.14 13.54ZM24.41 9.19C24.36 9.06 24.26 8.85 24.18 8.71C23.96 8.29 23.93 6.20 24.15 5.73C24.24 5.54 24.36 5.27 24.41 5.15C24.62 4.60 24.67 4.94 24.67 7.17C24.67 9.39 24.62 9.74 24.41 9.19ZM8.01 5.45L8.31 5.40L8.27 4.30C8.23 2.98 7.94 2.25 7.25 1.67C6.90 1.37 6.04 1.08 5.86 1.19C5.82 1.22 5.59 1.26 5.34 1.28C4.87 1.34 4.16 1.85 3.96 2.30C3.91 2.39 3.83 2.53 3.77 2.61C3.69 2.69 3.65 3.11 3.62 3.89C3.60 4.52 3.56 5.11 3.53 5.19C3.50 5.29 3.55 5.36 3.68 5.41C3.89 5.50 7.53 5.53 8.01 5.45Z\" /></svg>", "out": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 26.0 14.83\" width=\"26.0\" height=\"14.83\"><path fill=\"#e10815\" fill-rule=\"evenodd\" d=\"M12.09 14.36C12.41 14.01 13.34 13.09 13.75 12.72C13.96 12.54 13.64 12.88 13.04 13.48C12.05 14.49 11.59 14.91 12.09 14.36ZM5.37 9.40L0.29 4.29L5.40 9.37C10.14 14.10 10.54 14.50 10.48 14.50C10.47 14.50 8.17 12.20 5.37 9.40ZM10.74 14.25C10.35 13.99 0.81 4.47 0.56 4.10C0.48 3.96 0.42 3.71 0.42 3.48C0.42 3.19 0.38 3.08 0.30 3.08C0.20 3.08 0.20 3.04 0.28 2.88C0.37 2.68 0.38 2.68 0.44 2.84C0.52 3.08 0.61 3.00 0.91 2.40C1.05 2.11 1.21 1.81 1.27 1.73C1.41 1.53 1.28 1.45 1.08 1.62C0.81 1.87 0.81 1.72 1.08 1.46C1.22 1.33 1.33 1.16 1.33 1.10C1.33 1.00 1.36 1.00 1.46 1.09C1.57 1.18 1.61 1.18 1.67 1.08C1.81 0.86 1.77 0.73 1.58 0.83C1.42 0.92 1.42 0.92 1.56 0.64C1.70 0.38 1.71 0.37 1.77 0.52C1.84 0.69 1.85 0.69 2.09 0.45C2.31 0.25 2.42 0.21 2.92 0.18C4.13 0.11 4.24 0.17 5.74 1.68C5.86 1.81 6.45 2.41 7.05 3.02C7.65 3.63 8.25 4.23 8.39 4.35C8.64 4.59 9.08 5.03 9.19 5.14C9.23 5.18 10.22 6.18 11.40 7.38C12.58 8.57 13.59 9.64 13.65 9.74C13.84 10.07 14.02 11.63 13.91 11.96C13.81 12.28 12.14 14.03 11.66 14.32C11.28 14.55 11.18 14.55 10.74 14.25ZM13.66 9.35C12.96 8.72 4.76 0.50 4.59 0.25C4.48 0.09 6.55 2.11 9.20 4.75C11.84 7.38 14.00 9.55 14.00 9.56C14.00 9.63 13.89 9.56 13.66 9.35ZM25.65 7.31C25.63 7.07 25.63 6.69 25.67 6.46C25.72 6.11 25.73 6.18 25.74 6.90C25.75 7.83 25.71 8.00 25.65 7.31Z\" /></svg>", "chev": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 5.75 10.17\" width=\"5.75\" height=\"10.17\"><path fill=\"#bdbdbd\" fill-rule=\"evenodd\" d=\"M0.41 9.98C0.18 9.82 0.12 9.73 0.10 9.46C0.08 9.13 0.09 9.12 2.04 7.17C3.12 6.09 4.00 5.15 4.00 5.09C4.00 5.02 3.10 4.06 2.00 2.96C-0.22 0.73 -0.24 0.70 0.26 0.24C0.75 -0.21 0.66 -0.27 3.48 2.53C5.59 4.63 5.75 4.81 5.75 5.08C5.75 5.36 5.58 5.54 3.35 7.77C2.04 9.09 0.90 10.17 0.82 10.17C0.75 10.17 0.56 10.08 0.41 9.98Z\" /></svg>", "plane_w": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 20.33 17.0\" width=\"20.33\" height=\"17.0\"><path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M15.70 16.76C15.24 16.47 14.67 16.05 14.05 15.55C13.77 15.33 13.16 14.89 12.70 14.57C12.23 14.26 11.82 13.97 11.79 13.92C11.70 13.76 11.16 13.58 10.79 13.58C10.33 13.58 9.96 13.74 9.42 14.18C8.00 15.33 8.00 15.32 8.10 13.33C8.17 11.92 8.21 11.85 9.36 10.86C9.83 10.46 10.64 9.72 11.17 9.21C11.70 8.71 12.49 8.00 12.92 7.65C13.36 7.30 14.00 6.73 14.35 6.40C14.70 6.07 15.47 5.36 16.07 4.83C17.24 3.80 17.52 3.41 17.52 2.81C17.52 2.20 16.98 2.01 16.08 2.28C15.74 2.39 15.47 2.54 14.42 3.20C14.26 3.31 13.86 3.55 13.54 3.75C13.22 3.95 12.55 4.38 12.04 4.71C11.54 5.03 10.88 5.44 10.58 5.62C9.67 6.14 9.43 6.29 9.28 6.43C9.19 6.50 8.94 6.67 8.71 6.79C8.48 6.92 8.22 7.09 8.12 7.17C8.03 7.25 7.73 7.44 7.46 7.58C7.19 7.73 6.87 7.92 6.75 8.01C6.64 8.10 6.13 8.42 5.63 8.71C4.40 9.43 4.53 9.43 2.00 8.66C1.43 8.48 0.80 8.30 0.61 8.25C0.23 8.16 -0.03 7.96 0.02 7.80C0.08 7.63 0.59 7.34 1.07 7.21C1.33 7.13 1.62 7.02 1.71 6.97C1.80 6.91 2.17 6.76 2.54 6.63C2.91 6.50 3.45 6.28 3.74 6.15C4.03 6.02 4.33 5.92 4.41 5.92C4.48 5.92 4.70 5.84 4.88 5.74C5.06 5.65 5.47 5.48 5.79 5.37C6.11 5.27 6.62 5.07 6.92 4.93C7.22 4.79 7.68 4.62 7.95 4.54C8.22 4.46 8.67 4.29 8.95 4.16C9.23 4.02 9.54 3.92 9.63 3.92C9.73 3.92 10.02 3.81 10.27 3.67C10.52 3.54 11.00 3.33 11.34 3.22C12.11 2.96 13.57 2.41 14.12 2.18C15.12 1.76 15.68 1.55 16.49 1.29C16.96 1.14 17.43 0.96 17.54 0.89C17.64 0.82 17.95 0.70 18.22 0.62C18.49 0.54 18.84 0.41 19.00 0.33C20.23 -0.31 20.59 0.12 20.17 1.75C20.08 2.09 19.96 2.69 19.91 3.07C19.83 3.77 19.68 4.42 19.51 4.86C19.46 4.99 19.36 5.46 19.29 5.90C19.22 6.33 19.05 7.15 18.92 7.70C18.79 8.25 18.64 8.97 18.59 9.29C18.53 9.61 18.41 10.17 18.32 10.54C18.06 11.55 17.94 12.16 17.87 12.71C17.82 13.20 17.56 14.25 17.46 14.42C17.43 14.46 17.34 14.90 17.25 15.40C17.07 16.46 16.99 16.69 16.74 16.87C16.46 17.06 16.09 17.02 15.70 16.76Z\" /></svg>", "tick": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 14.42 10.83\" width=\"14.42\" height=\"10.83\"><path fill=\"#1d1d1d\" fill-rule=\"evenodd\" d=\"M4.01 10.60C3.91 10.46 3.83 10.32 3.83 10.29C3.83 10.26 3.47 9.59 3.03 8.81C2.16 7.29 1.64 6.54 0.64 5.42C-0.00 4.70 -0.14 4.38 0.11 4.18C0.28 4.04 1.87 3.82 2.11 3.91C2.63 4.11 3.93 5.59 4.52 6.67C4.91 7.37 4.90 7.38 5.81 6.00C7.71 3.11 10.81 0.54 12.98 0.08C14.18 -0.18 14.84 0.17 14.03 0.63C13.59 0.89 13.58 0.89 12.42 1.77C10.93 2.89 8.95 5.06 8.28 6.30C7.61 7.55 7.07 8.72 6.83 9.46C6.68 9.92 6.51 10.35 6.44 10.42C6.28 10.62 5.79 10.74 4.94 10.80L4.19 10.86L4.01 10.60Z\" /></svg>", "chip": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 37.0 27.0\" width=\"37.0\" height=\"27.0\"><path fill=\"#b8923a\" fill-rule=\"evenodd\" d=\"M11.58 26.50C11.47 26.46 10.00 26.43 8.32 26.42C4.99 26.42 4.87 26.40 3.59 25.82C2.67 25.40 1.50 23.89 1.25 22.80C1.13 22.25 1.10 5.51 1.22 4.83C1.36 4.08 1.88 3.15 2.52 2.49C3.74 1.25 4.17 1.18 9.92 1.17C21.43 1.15 31.72 1.22 32.24 1.32C32.82 1.43 33.58 1.73 33.58 1.84C33.58 1.88 33.81 2.06 34.08 2.25C34.35 2.43 34.65 2.70 34.76 2.85C34.86 3.00 35.03 3.22 35.13 3.33C35.33 3.55 35.53 4.16 35.63 4.88C35.76 5.74 35.68 22.21 35.54 22.85C35.20 24.48 34.27 25.51 32.55 26.14C31.96 26.35 31.96 26.35 28.79 26.38C26.76 26.40 25.50 26.45 25.26 26.51C24.99 26.59 24.63 26.58 23.72 26.51C22.60 26.41 14.79 26.43 12.58 26.53C12.15 26.55 11.70 26.54 11.58 26.50Z\" /><path fill=\"#e8cd85\" fill-rule=\"evenodd\" d=\"M5.31 23.28C5.28 23.25 5.25 23.10 5.25 22.94C5.25 22.79 5.21 22.67 5.17 22.67C5.12 22.67 5.08 22.54 5.08 22.38C5.08 22.11 5.10 22.08 5.33 22.08C5.58 22.08 5.58 22.09 5.60 22.54C5.60 22.79 5.61 23.07 5.62 23.14C5.63 23.29 5.41 23.39 5.31 23.28ZM3.08 22.83C3.08 22.79 3.20 22.75 3.33 22.75C3.47 22.75 3.58 22.79 3.58 22.83C3.58 22.88 3.47 22.92 3.33 22.92C3.20 22.92 3.08 22.88 3.08 22.83ZM32.42 21.00C32.42 20.78 32.44 20.75 32.67 20.75C32.89 20.75 32.92 20.78 32.92 21.00C32.92 21.22 32.89 21.25 32.67 21.25C32.44 21.25 32.42 21.22 32.42 21.00ZM2.58 20.29C2.58 19.98 2.59 19.97 2.78 20.05C2.99 20.13 2.96 20.58 2.75 20.58C2.62 20.58 2.58 20.53 2.58 20.29ZM26.42 16.33C26.42 16.11 26.44 16.08 26.67 16.08C26.97 16.08 26.97 16.12 26.71 16.38C26.45 16.64 26.42 16.64 26.42 16.33ZM33.08 16.33C33.08 16.11 33.11 16.08 33.33 16.08C33.64 16.08 33.64 16.12 33.38 16.38C33.12 16.64 33.08 16.64 33.08 16.33ZM3.08 15.67C3.08 15.44 3.11 15.42 3.33 15.42C3.56 15.42 3.58 15.44 3.58 15.67C3.58 15.89 3.56 15.92 3.33 15.92C3.11 15.92 3.08 15.89 3.08 15.67ZM3.08 14.33C3.08 14.11 3.11 14.08 3.33 14.08C3.56 14.08 3.58 14.11 3.58 14.33C3.58 14.56 3.56 14.58 3.33 14.58C3.11 14.58 3.08 14.56 3.08 14.33ZM26.42 14.33C26.42 14.11 26.44 14.08 26.67 14.08C26.89 14.08 26.92 14.11 26.92 14.33C26.92 14.56 26.89 14.58 26.67 14.58C26.44 14.58 26.42 14.56 26.42 14.33ZM32.42 14.33L32.42 14.08L33.17 14.08L33.92 14.08L33.92 14.33L33.92 14.58L33.17 14.58L32.42 14.58L32.42 14.33ZM25.33 13.00C25.33 12.83 25.38 12.75 25.46 12.75C25.54 12.75 25.58 12.83 25.58 13.00C25.58 13.17 25.54 13.25 25.46 13.25C25.38 13.25 25.33 13.17 25.33 13.00ZM26.42 12.67L26.42 12.08L26.67 12.08L26.92 12.08L26.92 12.67L26.92 13.25L26.67 13.25L26.42 13.25L26.42 12.67ZM32.42 13.00C32.42 12.70 32.45 12.69 32.71 12.95C32.97 13.22 32.97 13.25 32.67 13.25C32.44 13.25 32.42 13.22 32.42 13.00ZM5.08 12.83C5.08 12.79 5.20 12.75 5.33 12.75C5.47 12.75 5.58 12.79 5.58 12.83C5.58 12.88 5.47 12.92 5.33 12.92C5.20 12.92 5.08 12.88 5.08 12.83ZM3.08 12.17C3.08 12.12 3.20 12.08 3.33 12.08C3.47 12.08 3.58 12.12 3.58 12.17C3.58 12.21 3.47 12.25 3.33 12.25C3.20 12.25 3.08 12.21 3.08 12.17ZM33.08 11.22C33.08 11.16 33.20 11.08 33.33 11.05C33.50 11.02 33.61 10.93 33.67 10.79C33.76 10.53 34.03 10.54 34.06 10.79C34.09 11.06 33.90 11.22 33.48 11.28C33.18 11.32 33.08 11.30 33.08 11.22ZM26.52 7.79C26.33 7.58 26.40 7.42 26.67 7.42C26.89 7.42 26.92 7.44 26.92 7.67C26.92 7.94 26.71 8.01 26.52 7.79ZM3.00 7.54C3.00 7.47 3.06 7.42 3.12 7.42C3.19 7.42 3.25 7.47 3.25 7.54C3.25 7.61 3.19 7.67 3.12 7.67C3.06 7.67 3.00 7.61 3.00 7.54ZM33.08 7.00C33.08 6.78 33.11 6.75 33.33 6.75C33.61 6.75 33.67 6.93 33.46 7.13C33.26 7.34 33.08 7.28 33.08 7.00ZM3.08 6.33C3.08 6.11 3.11 6.08 3.33 6.08C3.56 6.08 3.58 6.11 3.58 6.33C3.58 6.56 3.56 6.58 3.33 6.58C3.11 6.58 3.08 6.56 3.08 6.33ZM25.72 4.40C25.64 4.10 25.66 4.00 25.79 4.00C25.86 4.00 25.92 4.06 25.92 4.12C25.92 4.19 25.99 4.30 26.08 4.35C26.32 4.50 26.29 4.58 26.01 4.58C25.83 4.58 25.76 4.54 25.72 4.40ZM32.52 3.79C32.42 3.67 32.38 3.42 32.46 3.42C32.52 3.42 32.92 3.81 32.92 3.87C32.92 3.96 32.62 3.91 32.52 3.79ZM4.38 3.25C4.29 3.11 4.42 3.00 4.67 3.00C4.83 3.00 4.92 3.04 4.92 3.12C4.92 3.31 4.48 3.42 4.38 3.25ZM21.75 3.10C21.75 2.97 21.82 2.95 22.17 2.95C22.51 2.95 22.58 2.97 22.58 3.10C22.58 3.22 22.51 3.25 22.17 3.25C21.82 3.25 21.75 3.22 21.75 3.10Z\" /><path fill=\"#deb865\" fill-rule=\"evenodd\" d=\"M4.75 25.30C3.59 25.04 2.61 24.05 2.29 22.83C2.10 22.11 2.11 18.79 2.30 18.72C2.57 18.61 11.46 18.66 11.57 18.77C11.71 18.91 11.71 25.17 11.57 25.32C11.42 25.46 5.39 25.44 4.75 25.30ZM13.02 25.32C12.86 25.16 12.87 18.81 13.03 18.67C13.12 18.60 14.49 18.57 18.34 18.57C23.23 18.57 23.54 18.58 23.64 18.72C23.79 18.92 23.80 25.17 23.65 25.32C23.51 25.46 13.16 25.46 13.02 25.32ZM25.10 25.32C24.95 25.17 24.96 18.76 25.11 18.55C25.21 18.42 25.23 18.41 25.33 18.53C25.43 18.65 25.93 18.67 30.00 18.67C34.05 18.67 34.59 18.68 34.70 18.80C34.86 18.96 34.89 21.32 34.75 22.39C34.55 23.87 33.44 25.07 32.04 25.33C31.33 25.46 25.23 25.45 25.10 25.32ZM5.62 23.14C5.61 23.07 5.60 22.79 5.60 22.54C5.58 22.09 5.58 22.08 5.33 22.08C5.10 22.08 5.08 22.11 5.08 22.38C5.08 22.54 5.12 22.67 5.17 22.67C5.21 22.67 5.25 22.79 5.25 22.94C5.25 23.10 5.28 23.25 5.31 23.28C5.41 23.39 5.63 23.29 5.62 23.14ZM3.58 22.83C3.58 22.79 3.47 22.75 3.33 22.75C3.20 22.75 3.08 22.79 3.08 22.83C3.08 22.88 3.20 22.92 3.33 22.92C3.47 22.92 3.58 22.88 3.58 22.83ZM32.92 21.00C32.92 20.78 32.89 20.75 32.67 20.75C32.44 20.75 32.42 20.78 32.42 21.00C32.42 21.22 32.44 21.25 32.67 21.25C32.89 21.25 32.92 21.22 32.92 21.00ZM2.92 20.34C2.92 20.20 2.86 20.08 2.78 20.05C2.59 19.97 2.58 19.98 2.58 20.29C2.58 20.53 2.62 20.58 2.75 20.58C2.88 20.58 2.92 20.53 2.92 20.34ZM25.05 17.37C24.96 17.12 24.99 10.02 25.09 9.95C25.14 9.92 25.26 9.98 25.37 10.07C25.55 10.25 25.59 10.25 30.11 10.25C34.52 10.25 34.66 10.25 34.75 10.41C34.86 10.62 34.86 16.99 34.75 17.17C34.68 17.27 34.04 17.30 30.07 17.34C27.53 17.36 25.38 17.41 25.28 17.45C25.15 17.50 25.09 17.48 25.05 17.37ZM2.27 17.27C2.13 17.17 2.11 10.54 2.26 10.37C2.34 10.27 3.10 10.25 6.92 10.25C11.36 10.25 11.50 10.25 11.58 10.41C11.71 10.65 11.70 17.10 11.57 17.23C11.45 17.35 2.45 17.38 2.27 17.27ZM14.49 17.11L14.18 17.07L14.13 15.97C14.10 15.37 14.08 13.90 14.10 12.71L14.12 10.54L18.48 10.52L22.83 10.50L22.83 13.74C22.83 16.25 22.81 17.01 22.73 17.06C22.63 17.12 15.09 17.17 14.49 17.11ZM26.71 16.38C26.97 16.12 26.97 16.08 26.67 16.08C26.44 16.08 26.42 16.11 26.42 16.33C26.42 16.64 26.45 16.64 26.71 16.38ZM33.38 16.38C33.64 16.12 33.64 16.08 33.33 16.08C33.11 16.08 33.08 16.11 33.08 16.33C33.08 16.64 33.12 16.64 33.38 16.38ZM3.58 15.67C3.58 15.44 3.56 15.42 3.33 15.42C3.11 15.42 3.08 15.44 3.08 15.67C3.08 15.89 3.11 15.92 3.33 15.92C3.56 15.92 3.58 15.89 3.58 15.67ZM3.58 14.33C3.58 14.11 3.56 14.08 3.33 14.08C3.11 14.08 3.08 14.11 3.08 14.33C3.08 14.56 3.11 14.58 3.33 14.58C3.56 14.58 3.58 14.56 3.58 14.33ZM26.92 14.33C26.92 14.11 26.89 14.08 26.67 14.08C26.44 14.08 26.42 14.11 26.42 14.33C26.42 14.56 26.44 14.58 26.67 14.58C26.89 14.58 26.92 14.56 26.92 14.33ZM33.92 14.33L33.92 14.08L33.17 14.08L32.42 14.08L32.42 14.33L32.42 14.58L33.17 14.58L33.92 14.58L33.92 14.33ZM25.58 13.00C25.58 12.83 25.54 12.75 25.46 12.75C25.38 12.75 25.33 12.83 25.33 13.00C25.33 13.17 25.38 13.25 25.46 13.25C25.54 13.25 25.58 13.17 25.58 13.00ZM26.92 12.67L26.92 12.08L26.67 12.08L26.42 12.08L26.42 12.67L26.42 13.25L26.67 13.25L26.92 13.25L26.92 12.67ZM32.92 13.20C32.92 13.15 32.52 12.75 32.46 12.75C32.44 12.75 32.42 12.86 32.42 13.00C32.42 13.22 32.44 13.25 32.67 13.25C32.80 13.25 32.92 13.23 32.92 13.20ZM5.58 12.83C5.58 12.79 5.47 12.75 5.33 12.75C5.20 12.75 5.08 12.79 5.08 12.83C5.08 12.88 5.20 12.92 5.33 12.92C5.47 12.92 5.58 12.88 5.58 12.83ZM3.58 12.17C3.58 12.12 3.47 12.08 3.33 12.08C3.20 12.08 3.08 12.12 3.08 12.17C3.08 12.21 3.20 12.25 3.33 12.25C3.47 12.25 3.58 12.21 3.58 12.17ZM33.98 11.09C34.12 10.91 34.07 10.63 33.90 10.60C33.80 10.58 33.72 10.65 33.67 10.79C33.61 10.93 33.50 11.02 33.33 11.05C33.20 11.08 33.08 11.16 33.08 11.22C33.08 11.38 33.84 11.27 33.98 11.09ZM25.06 9.03C24.94 8.91 24.99 2.36 25.11 2.26C25.29 2.11 31.49 2.12 32.15 2.28C33.50 2.60 34.47 3.62 34.72 4.99C34.88 5.93 34.88 8.69 34.71 8.83C34.61 8.92 33.54 8.94 30.02 8.96C27.51 8.97 25.38 9.00 25.29 9.03C25.20 9.07 25.09 9.07 25.06 9.03ZM3.33 8.92L2.21 8.88L2.19 7.01C2.16 4.91 2.22 4.55 2.70 3.80C3.19 3.04 3.82 2.58 4.74 2.30C5.33 2.13 11.40 2.10 11.57 2.27C11.69 2.39 11.71 8.80 11.59 8.87C11.49 8.93 4.78 8.97 3.33 8.92ZM13.02 8.90C12.87 8.76 12.87 2.41 13.02 2.27C13.16 2.12 23.51 2.12 23.65 2.27C23.79 2.41 23.79 8.76 23.65 8.90C23.51 9.04 13.16 9.04 13.02 8.90ZM26.92 7.67C26.92 7.44 26.89 7.42 26.67 7.42C26.40 7.42 26.33 7.58 26.52 7.79C26.71 8.01 26.92 7.94 26.92 7.67ZM3.25 7.54C3.25 7.47 3.19 7.42 3.12 7.42C3.06 7.42 3.00 7.47 3.00 7.54C3.00 7.61 3.06 7.67 3.12 7.67C3.19 7.67 3.25 7.61 3.25 7.54ZM33.46 7.13C33.67 6.93 33.61 6.75 33.33 6.75C33.11 6.75 33.08 6.78 33.08 7.00C33.08 7.28 33.26 7.34 33.46 7.13ZM3.58 6.33C3.58 6.11 3.56 6.08 3.33 6.08C3.11 6.08 3.08 6.11 3.08 6.33C3.08 6.56 3.11 6.58 3.33 6.58C3.56 6.58 3.58 6.56 3.58 6.33ZM26.25 4.52C26.25 4.49 26.18 4.41 26.08 4.35C25.99 4.30 25.92 4.19 25.92 4.12C25.92 4.06 25.86 4.00 25.79 4.00C25.66 4.00 25.64 4.10 25.72 4.40C25.77 4.58 26.25 4.69 26.25 4.52ZM32.92 3.87C32.92 3.81 32.52 3.42 32.46 3.42C32.38 3.42 32.42 3.67 32.52 3.79C32.62 3.91 32.92 3.96 32.92 3.87ZM4.78 3.28C5.01 3.19 4.94 3.00 4.67 3.00C4.42 3.00 4.29 3.11 4.38 3.25C4.43 3.34 4.59 3.36 4.78 3.28ZM22.58 3.10C22.58 2.97 22.51 2.95 22.17 2.95C21.82 2.95 21.75 2.97 21.75 3.10C21.75 3.22 21.82 3.25 22.17 3.25C22.51 3.25 22.58 3.22 22.58 3.10Z\" /></svg>", "eye_off": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 17.08 15.58\" width=\"17.08\" height=\"15.58\"><path fill=\"#9ea7b4\" fill-rule=\"evenodd\" d=\"M14.18 14.31C13.46 13.61 12.85 12.99 12.81 12.94C12.70 12.77 12.25 12.82 11.79 13.04C11.56 13.16 11.29 13.25 11.19 13.25C11.08 13.25 10.78 13.32 10.52 13.42C9.44 13.79 7.25 13.77 6.49 13.37C6.36 13.30 6.17 13.25 6.07 13.25C5.96 13.25 5.76 13.18 5.62 13.10C5.49 13.01 5.21 12.92 5.00 12.88C4.35 12.78 3.09 11.94 2.01 10.90C1.57 10.46 0.91 9.57 0.50 8.83C-0.00 7.94 -0.07 7.47 0.24 6.98C0.33 6.83 0.58 6.36 0.79 5.93C1.13 5.27 1.32 5.03 2.11 4.25L3.02 3.34L2.87 3.11C2.79 2.98 2.38 2.53 1.97 2.11C1.12 1.24 1.05 1.14 1.12 0.89C1.20 0.57 1.77 -0.00 2.01 -0.00C2.19 -0.00 3.53 1.31 9.13 6.91C17.53 15.30 16.54 14.26 16.42 14.60C16.33 14.87 15.70 15.58 15.56 15.58C15.51 15.58 14.89 15.01 14.18 14.31ZM15.20 10.42C15.10 10.38 14.88 10.18 14.71 9.97C14.33 9.50 14.34 9.41 14.92 8.58C15.42 7.84 15.44 7.61 15.07 6.94C14.03 5.07 11.98 3.59 10.25 3.47C8.01 3.30 7.92 3.27 7.26 2.53C6.51 1.69 6.63 1.62 8.92 1.64C10.54 1.65 10.65 1.66 11.12 1.85C11.40 1.97 11.77 2.09 11.94 2.12C12.34 2.19 12.96 2.48 13.34 2.77C13.51 2.90 13.67 3.00 13.71 3.00C13.79 3.00 14.61 3.73 15.46 4.56C16.42 5.49 17.08 6.69 17.08 7.46C17.08 8.08 16.56 9.31 16.01 10.00C15.59 10.54 15.54 10.56 15.20 10.42Z\" /></svg>", "person_plus": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 17.08 15.0\" width=\"17.08\" height=\"15.0\"><path fill=\"#9b9b9b\" fill-rule=\"evenodd\" d=\"M0.67 14.87C-0.22 14.50 -0.27 12.32 0.58 11.07C0.93 10.55 1.95 9.67 2.20 9.67C2.24 9.67 2.34 9.62 2.41 9.56C2.74 9.28 3.99 8.92 5.25 8.74C5.91 8.64 7.33 8.71 7.89 8.87C8.11 8.93 8.44 9.01 8.62 9.04C8.81 9.07 9.00 9.13 9.04 9.16C9.09 9.20 9.27 9.28 9.46 9.33C9.64 9.39 9.85 9.48 9.92 9.54C9.99 9.60 10.12 9.67 10.21 9.70C10.53 9.80 11.46 10.64 11.75 11.09C12.18 11.75 12.33 12.32 12.33 13.30C12.33 14.25 12.15 14.66 11.62 14.88C11.20 15.06 1.09 15.05 0.67 14.87ZM5.38 7.48C5.05 7.44 4.73 7.35 4.66 7.28C4.59 7.22 4.47 7.17 4.39 7.17C3.98 7.17 2.59 5.54 2.58 5.05C2.58 4.91 2.52 4.70 2.46 4.58C2.38 4.45 2.34 4.14 2.34 3.75C2.34 3.36 2.38 3.05 2.46 2.92C2.52 2.80 2.58 2.63 2.58 2.53C2.58 2.44 2.66 2.26 2.75 2.14C2.84 2.03 2.92 1.87 2.92 1.80C2.92 1.72 3.07 1.49 3.27 1.28C4.49 -0.04 6.36 -0.40 7.90 0.41C8.61 0.79 9.42 1.53 9.42 1.80C9.42 1.88 9.47 2.00 9.53 2.08C9.93 2.52 10.18 4.49 9.88 4.75C9.81 4.81 9.75 4.92 9.75 5.00C9.75 5.08 9.68 5.23 9.60 5.34C9.51 5.45 9.42 5.64 9.39 5.76C9.31 6.09 8.45 6.84 7.75 7.18C7.03 7.53 6.36 7.62 5.38 7.48ZM13.86 7.19C13.60 6.97 13.59 6.93 13.56 6.25L13.54 5.54L12.83 5.50C12.44 5.47 12.05 5.41 11.95 5.35C11.60 5.16 11.57 4.70 11.88 4.29C12.10 4.01 12.11 4.01 12.82 3.98L13.54 3.96L13.59 3.29C13.68 2.03 14.01 1.73 14.73 2.25L15.08 2.51L15.10 3.23L15.12 3.96L15.85 4.00C17.01 4.07 17.34 4.45 16.83 5.14L16.57 5.49L15.85 5.52L15.12 5.54L15.10 6.08C15.07 6.88 15.03 6.97 14.64 7.21C14.19 7.47 14.19 7.46 13.86 7.19Z\" /></svg>", "lock_fill": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 14.08 17.75\" width=\"14.08\" height=\"17.75\"><path fill=\"#9b9b9b\" fill-rule=\"evenodd\" d=\"M1.96 17.59C1.82 17.49 1.66 17.42 1.60 17.42C1.49 17.42 0.69 16.85 0.53 16.66C0.48 16.59 0.34 16.30 0.24 16.00C0.05 15.47 0.04 15.36 0.02 12.15C-0.01 9.40 0.01 8.81 0.11 8.61C0.17 8.48 0.25 8.24 0.28 8.08C0.35 7.73 0.76 7.10 1.07 6.89C1.43 6.64 2.17 6.33 2.41 6.33C2.85 6.33 2.87 6.27 2.89 5.02C2.91 3.05 2.94 2.91 3.52 2.03C4.01 1.31 4.82 0.58 5.16 0.58C5.22 0.58 5.36 0.51 5.48 0.42C5.59 0.32 5.76 0.25 5.85 0.25C5.94 0.25 6.12 0.19 6.27 0.12C6.52 -0.01 7.16 -0.01 7.75 0.12C7.86 0.14 8.13 0.19 8.33 0.23C9.00 0.36 10.66 1.77 10.80 2.33C10.83 2.45 10.90 2.60 10.96 2.67C11.12 2.86 11.28 4.02 11.30 5.12L11.31 6.12L11.68 6.30C11.88 6.40 12.07 6.46 12.10 6.45C12.20 6.39 13.04 6.81 13.28 7.04C13.40 7.15 13.50 7.31 13.50 7.40C13.50 7.49 13.55 7.61 13.62 7.66C13.68 7.71 13.81 8.01 13.91 8.31C14.08 8.86 14.09 8.98 14.06 12.17C14.04 13.98 14.01 15.56 13.99 15.68C13.86 16.32 13.05 17.42 12.71 17.42C12.62 17.42 12.48 17.48 12.39 17.56C12.12 17.81 2.32 17.83 1.96 17.59ZM7.42 14.91C7.56 14.84 7.58 14.76 7.53 14.23C7.48 13.60 7.63 13.04 7.87 12.95C8.07 12.87 8.28 12.29 8.17 12.10C8.12 12.00 8.08 11.84 8.08 11.73C8.08 11.16 6.93 10.79 6.45 11.20C6.32 11.31 6.12 11.57 6.00 11.78C5.81 12.14 5.81 12.17 5.94 12.31C6.02 12.40 6.08 12.55 6.08 12.64C6.08 12.74 6.18 12.88 6.29 12.95C6.49 13.08 6.50 13.13 6.50 13.83C6.50 14.55 6.51 14.57 6.76 14.78C7.04 15.02 7.17 15.05 7.42 14.91ZM9.53 5.21C9.50 3.55 9.41 3.21 8.85 2.64C8.09 1.86 7.20 1.55 6.60 1.87C6.46 1.94 6.27 2.00 6.19 2.00C5.74 2.01 4.93 2.84 4.74 3.52C4.59 4.04 4.58 4.11 4.53 5.23L4.49 6.25L7.01 6.23L9.54 6.21L9.53 5.21Z\" /></svg>", "cart": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 13.92 13.17\" width=\"13.92\" height=\"13.17\"><path fill=\"#073049\" fill-rule=\"evenodd\" d=\"M5.08 12.92C4.72 12.57 4.71 12.02 5.05 11.53C5.31 11.14 5.31 11.14 4.87 11.01C3.72 10.67 3.27 9.63 3.79 8.51C4.03 8.00 4.05 7.70 3.87 7.28C3.81 7.11 3.71 6.78 3.67 6.55C3.55 5.92 3.32 5.07 3.21 4.83C3.15 4.72 3.08 4.40 3.04 4.13C3.01 3.86 2.94 3.56 2.88 3.46C2.81 3.37 2.74 3.06 2.71 2.77C2.68 2.48 2.62 2.23 2.57 2.20C2.53 2.18 2.44 2.03 2.38 1.87C2.29 1.66 2.21 1.58 2.06 1.58C1.95 1.58 1.71 1.53 1.53 1.47C1.35 1.41 1.00 1.33 0.76 1.29C-0.01 1.19 -0.25 0.72 0.31 0.42C1.11 0.00 1.11 0.00 1.85 0.08C3.18 0.22 4.34 0.95 4.46 1.73C4.57 2.48 4.18 2.42 8.55 2.42C11.71 2.42 12.47 2.44 12.71 2.54C13.17 2.73 13.74 3.31 13.84 3.70C13.97 4.17 13.88 5.17 13.67 5.58C13.58 5.76 13.50 5.99 13.50 6.08C13.50 6.18 13.42 6.40 13.33 6.58C13.24 6.76 13.17 7.00 13.17 7.10C13.17 7.23 12.97 7.48 12.54 7.88C11.77 8.62 11.97 8.58 8.29 8.58L5.53 8.58L5.17 8.96L4.80 9.33L5.00 9.54L5.20 9.75L7.96 9.75C11.57 9.75 11.93 9.78 12.17 10.10C12.38 10.40 12.29 10.75 11.95 10.90C11.69 11.02 11.70 11.05 12.04 11.49C12.48 12.05 12.35 12.81 11.77 13.08C10.82 13.51 10.05 12.43 10.69 11.57C10.98 11.18 10.90 11.17 8.58 11.17C6.34 11.17 6.11 11.20 6.49 11.50C6.69 11.65 6.81 12.17 6.72 12.53C6.57 13.12 5.53 13.37 5.08 12.92Z\" /></svg>", "lock_soon": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 17.08 20.75\" width=\"17.08\" height=\"20.75\"><path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M4.50 20.61C4.28 20.51 3.83 20.46 2.60 20.42L0.99 20.38L0.62 19.98C0.30 19.65 0.25 19.54 0.25 19.23C0.25 19.04 0.19 18.78 0.13 18.67C-0.05 18.36 -0.05 10.64 0.12 10.33C0.19 10.22 0.25 9.97 0.25 9.77C0.25 9.50 0.32 9.33 0.54 9.04C0.69 8.84 0.84 8.60 0.87 8.51C0.90 8.42 1.03 8.32 1.16 8.29C1.29 8.26 1.47 8.17 1.55 8.08C1.63 7.99 1.77 7.92 1.86 7.92C1.95 7.92 2.09 7.86 2.17 7.78C2.30 7.67 2.97 7.65 8.47 7.66C12.02 7.67 14.73 7.70 14.88 7.75C15.01 7.79 15.22 7.85 15.35 7.87C15.78 7.96 16.47 8.64 16.85 9.35C17.04 9.70 17.04 9.77 17.07 12.68L17.10 15.65L16.74 15.71C16.54 15.74 16.28 15.83 16.17 15.90C16.00 16.01 15.65 16.05 14.54 16.09C13.47 16.12 13.05 16.17 12.82 16.28C12.64 16.35 12.34 16.42 12.15 16.42C11.93 16.42 11.69 16.48 11.54 16.58C11.40 16.67 11.23 16.75 11.15 16.75C10.45 16.75 8.53 18.35 7.87 19.48C7.42 20.24 7.13 20.42 6.31 20.42C5.82 20.42 5.58 20.46 5.33 20.58C4.94 20.78 4.88 20.78 4.50 20.61ZM3.64 6.95C3.57 6.87 3.57 5.60 3.64 4.69C3.68 4.09 3.71 4.00 3.87 3.95C3.96 3.92 4.10 3.85 4.17 3.79C4.24 3.73 4.38 3.66 4.50 3.62C4.61 3.59 4.81 3.49 4.93 3.40C5.23 3.17 5.38 3.27 5.19 3.56C5.06 3.75 5.04 4.03 5.02 5.37L5.00 6.96L4.35 6.98C3.99 7.00 3.67 6.98 3.64 6.95ZM12.25 5.69C12.25 4.97 12.24 4.28 12.22 4.17C12.14 3.81 11.91 3.21 11.79 3.08C11.72 3.00 11.67 2.88 11.67 2.81C11.67 2.39 9.96 1.17 9.37 1.17C8.95 1.17 8.95 1.03 9.39 0.78C9.61 0.66 9.83 0.52 9.88 0.47C10.02 0.31 10.49 -0.00 10.58 -0.00C10.86 0.00 12.67 1.60 12.67 1.85C12.67 1.93 12.81 2.16 13.00 2.36C13.29 2.68 13.33 2.78 13.38 3.30C13.41 3.61 13.49 3.98 13.55 4.10C13.63 4.26 13.67 4.70 13.67 5.66L13.67 7.00L12.95 7.00L12.24 7.00L12.25 5.69Z\" /></svg>", "clock": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 13.08 13.08\" width=\"13.08\" height=\"13.08\"><path fill=\"#185378\" fill-rule=\"evenodd\" d=\"M5.50 12.95C5.29 12.90 5.02 12.84 4.90 12.84C4.77 12.84 4.53 12.76 4.36 12.67C4.18 12.57 3.96 12.50 3.87 12.50C3.77 12.50 3.64 12.44 3.58 12.37C3.52 12.30 3.36 12.19 3.21 12.13C2.53 11.84 1.10 10.33 0.74 9.50C0.69 9.39 0.58 9.13 0.49 8.94C0.40 8.74 0.33 8.51 0.33 8.43C0.33 8.34 0.26 8.04 0.17 7.75C-0.06 7.05 -0.06 6.03 0.17 5.33C0.26 5.05 0.33 4.74 0.33 4.66C0.33 4.57 0.41 4.36 0.50 4.19C0.59 4.02 0.67 3.82 0.67 3.74C0.67 3.67 0.72 3.56 0.79 3.50C0.86 3.45 0.94 3.32 0.97 3.22C1.13 2.71 2.94 0.92 3.29 0.92C3.35 0.92 3.44 0.86 3.50 0.79C3.56 0.72 3.67 0.67 3.74 0.67C3.82 0.67 4.02 0.59 4.19 0.50C4.36 0.41 4.57 0.33 4.65 0.33C4.73 0.33 5.03 0.26 5.32 0.17C6.07 -0.07 6.95 -0.05 8.02 0.22C8.49 0.34 8.95 0.49 9.04 0.55C9.13 0.62 9.26 0.67 9.34 0.67C9.41 0.67 9.56 0.74 9.67 0.83C9.77 0.92 9.89 1.00 9.94 1.00C10.40 1.00 12.50 3.39 12.50 3.92C12.50 3.98 12.57 4.18 12.66 4.37C13.03 5.19 13.18 6.79 12.96 7.53C12.89 7.76 12.83 8.07 12.83 8.22C12.83 8.37 12.76 8.62 12.67 8.77C12.58 8.92 12.50 9.09 12.50 9.15C12.50 9.42 11.76 10.51 11.18 11.11C10.59 11.71 9.44 12.50 9.15 12.50C9.09 12.50 8.92 12.58 8.77 12.67C8.62 12.76 8.39 12.83 8.27 12.83C8.14 12.83 7.84 12.89 7.58 12.96C7.04 13.11 6.02 13.10 5.50 12.95ZM7.99 11.83C8.19 11.74 8.42 11.67 8.50 11.67C8.58 11.67 8.73 11.60 8.84 11.52C8.95 11.44 9.19 11.30 9.37 11.21C9.91 10.94 11.33 9.45 11.33 9.16C11.33 9.11 11.41 8.97 11.50 8.86C11.59 8.74 11.67 8.58 11.67 8.50C11.67 8.42 11.74 8.19 11.83 7.99C11.97 7.69 12.00 7.44 12.00 6.54C12.00 5.64 11.97 5.40 11.83 5.10C11.74 4.90 11.67 4.66 11.67 4.58C11.67 4.50 11.63 4.40 11.57 4.37C11.52 4.34 11.43 4.18 11.36 4.01C11.05 3.27 9.86 2.11 9.00 1.70C7.84 1.14 7.95 1.17 6.56 1.17C5.41 1.17 5.21 1.19 4.86 1.34C3.61 1.89 2.86 2.43 2.31 3.15C1.85 3.76 1.50 4.36 1.50 4.56C1.50 4.64 1.42 4.82 1.33 4.96C1.08 5.33 1.08 7.68 1.33 8.17C1.42 8.35 1.50 8.57 1.50 8.65C1.50 8.74 1.55 8.86 1.62 8.91C1.69 8.97 1.77 9.10 1.80 9.19C1.97 9.74 3.34 11.08 4.01 11.36C4.18 11.43 4.34 11.52 4.37 11.57C4.40 11.63 4.51 11.67 4.61 11.67C4.71 11.67 4.94 11.74 5.12 11.83C5.62 12.07 7.46 12.07 7.99 11.83ZM8.12 8.26C7.71 8.03 7.38 7.80 7.31 7.70C7.28 7.65 7.05 7.50 6.80 7.37C5.95 6.95 5.98 7.05 6.02 4.86C6.04 2.74 6.07 2.64 6.53 2.68C6.70 2.70 6.82 2.77 6.88 2.90C6.94 3.01 7.02 3.14 7.07 3.19C7.14 3.25 7.17 3.80 7.17 4.80L7.17 6.32L7.39 6.49C7.51 6.59 7.65 6.67 7.69 6.67C7.74 6.67 7.86 6.74 7.95 6.83C8.05 6.92 8.32 7.09 8.57 7.21C9.22 7.53 9.35 7.97 8.90 8.25C8.58 8.44 8.46 8.45 8.12 8.26Z\" /></svg>", "hot": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24.0 19.92\" width=\"24.0\" height=\"19.92\"><path fill=\"#013059\" fill-rule=\"evenodd\" d=\"M7.42 19.84C6.91 19.74 6.66 19.54 5.54 18.42L4.46 17.33L2.79 17.33L1.12 17.33L0.77 17.08C0.23 16.68 0.14 16.30 0.18 14.58C0.20 13.51 0.18 13.16 0.10 13.13C-0.05 13.07 -0.05 6.98 0.11 6.85C0.19 6.78 0.21 6.41 0.20 5.23C0.18 3.63 0.26 3.07 0.57 2.81C0.82 2.60 1.72 2.49 3.03 2.51C3.91 2.52 4.37 2.49 4.51 2.42C4.62 2.36 5.24 1.79 5.88 1.16C7.05 0.01 7.06 -0.00 7.44 -0.00C8.03 -0.00 8.50 0.31 9.68 1.46C10.26 2.03 10.78 2.50 10.85 2.51C10.91 2.52 11.66 2.51 12.53 2.50L14.09 2.48L14.55 2.94L15.00 3.39L15.00 5.09L15.00 6.78L16.07 7.87C17.98 9.81 17.99 9.96 16.21 11.75L15.00 12.97L15.00 14.59C15.00 16.53 14.95 16.75 14.47 17.06C14.13 17.29 14.11 17.29 12.36 17.33L10.59 17.38L9.44 18.51C8.37 19.56 7.93 19.93 7.77 19.91C7.74 19.90 7.58 19.87 7.42 19.84ZM23.43 12.90C23.37 12.84 23.33 12.51 23.33 11.98C23.33 11.23 23.35 11.14 23.56 10.84C23.98 10.24 24.00 10.29 24.00 11.71L24.00 13.00L23.77 13.00C23.64 13.00 23.49 12.96 23.43 12.90ZM2.98 11.65C3.04 11.59 3.08 11.33 3.08 11.05C3.09 10.36 3.13 10.32 3.72 10.35L4.21 10.38L4.23 10.95C4.26 11.69 4.33 11.76 4.87 11.73L5.29 11.71L5.31 9.97C5.34 8.05 5.33 8.00 4.86 8.00C4.35 8.00 4.25 8.11 4.25 8.67C4.25 9.22 4.15 9.33 3.67 9.33C3.18 9.33 3.08 9.22 3.08 8.67C3.08 8.12 2.98 8.00 2.50 8.00C1.91 8.00 1.92 7.98 1.92 9.86C1.92 11.76 1.91 11.75 2.50 11.75C2.71 11.75 2.93 11.71 2.98 11.65ZM8.61 11.63C8.94 11.49 9.49 10.93 9.55 10.66C9.85 9.37 9.60 8.67 8.69 8.24C7.61 7.73 6.37 8.16 6.10 9.13C5.98 9.55 5.97 10.41 6.08 10.70C6.18 10.97 6.71 11.49 7.03 11.63C7.37 11.78 8.27 11.78 8.61 11.63ZM11.98 11.65C12.05 11.58 12.08 11.17 12.08 10.36C12.08 9.02 12.09 9.00 12.73 9.00C13.28 9.00 13.41 8.58 12.99 8.16C12.83 8.00 12.74 7.99 11.38 8.02C10.58 8.03 9.90 8.07 9.87 8.10C9.84 8.13 9.80 8.30 9.78 8.47C9.73 8.87 9.89 9.00 10.42 9.00C10.99 9.00 11.00 9.03 11.00 10.42C11.00 11.09 11.03 11.66 11.06 11.69C11.15 11.79 11.88 11.76 11.98 11.65ZM7.37 10.63C7.16 10.42 7.08 10.28 7.09 10.07C7.09 9.66 7.22 9.15 7.35 9.07C7.48 8.99 8.09 8.98 8.22 9.06C8.40 9.18 8.59 9.77 8.54 10.04C8.44 10.51 8.41 10.57 8.12 10.74C7.73 10.97 7.70 10.97 7.37 10.63Z\" /></svg>", "back": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 8.25 16.33\" width=\"8.25\" height=\"16.33\"><path fill=\"#fff\" fill-rule=\"evenodd\" d=\"M7.92 16.27C7.49 16.11 0.27 8.89 0.09 8.45C-0.06 8.07 0.11 7.78 1.05 6.85C1.48 6.43 1.83 6.04 1.83 6.00C1.83 5.96 2.21 5.56 2.68 5.11C3.15 4.66 3.81 4.01 4.16 3.67C4.52 3.32 5.20 2.65 5.69 2.18C6.18 1.70 6.58 1.28 6.58 1.25C6.58 1.11 8.01 0.01 8.14 0.06C8.42 0.17 8.19 0.56 7.40 1.31C6.98 1.71 6.54 2.15 6.42 2.28C6.30 2.41 5.27 3.46 4.12 4.61C1.80 6.93 1.43 7.40 1.36 8.10C1.28 8.86 1.38 8.98 4.95 12.56C7.62 15.24 8.21 15.87 8.21 16.05C8.21 16.29 8.13 16.35 7.92 16.27Z\" /></svg>", "mail": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 17.33 10.83\" width=\"17.33\" height=\"10.83\"><path fill=\"#fffccb\" fill-rule=\"evenodd\" d=\"M1.96 10.77C1.61 10.72 0.91 10.24 0.58 9.83C0.08 9.20 0.07 9.07 0.03 4.31L0.00 0.00L0.96 0.00C1.54 0.00 1.92 0.03 1.92 0.08C1.92 0.17 2.54 0.65 3.05 0.96C3.29 1.10 3.82 1.46 5.32 2.46C5.52 2.60 5.83 2.80 6.01 2.92C6.31 3.11 6.57 3.29 7.39 3.85C7.88 4.18 8.41 4.41 8.70 4.41C8.94 4.42 9.73 4.03 10.04 3.75C10.13 3.67 10.40 3.50 10.62 3.36C10.85 3.23 11.19 3.02 11.38 2.89C11.56 2.76 12.03 2.45 12.42 2.19C12.81 1.93 13.22 1.66 13.33 1.58C13.45 1.51 13.93 1.19 14.40 0.88C14.87 0.57 15.29 0.25 15.34 0.16C15.41 0.02 15.52 -0.00 16.36 -0.00L17.29 -0.00L17.27 2.56C17.23 7.74 17.19 8.86 17.08 9.20C16.93 9.61 16.25 10.37 15.80 10.61L15.46 10.79L8.83 10.80C5.19 10.81 2.10 10.79 1.96 10.77ZM15.29 9.76C15.73 9.55 16.08 9.18 16.18 8.78C16.31 8.32 16.37 3.27 16.26 2.37C16.17 1.62 16.03 1.33 15.74 1.33C15.57 1.33 14.71 1.77 14.18 2.13C13.97 2.26 13.75 2.41 13.68 2.46C13.60 2.51 13.17 2.80 12.71 3.11C11.57 3.87 11.59 3.86 10.48 4.59C8.58 5.86 8.48 5.85 6.54 4.42C6.35 4.29 6.13 4.15 6.04 4.12C5.95 4.08 5.72 3.94 5.54 3.80C5.36 3.65 5.04 3.44 4.83 3.32C4.63 3.20 4.39 3.02 4.30 2.93C4.21 2.83 4.09 2.75 4.02 2.75C3.96 2.75 3.73 2.62 3.51 2.46C2.42 1.63 1.66 1.28 1.36 1.47C1.02 1.68 0.99 2.07 0.99 5.30C1.00 9.06 1.04 9.26 1.94 9.70L2.37 9.92L8.66 9.91C14.61 9.91 14.98 9.90 15.29 9.76Z\" /></svg>", "globe": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 8.25 9.17\" width=\"8.25\" height=\"9.17\"><path fill=\"#1f5175\" fill-rule=\"evenodd\" d=\"M4.07 9.04C3.90 8.98 3.58 8.90 3.36 8.87C2.48 8.74 1.40 7.99 0.83 7.12C0.41 6.49 0.35 6.36 0.28 6.03C0.25 5.85 0.17 5.59 0.11 5.44C-0.18 4.73 0.13 3.00 0.71 2.12C1.06 1.61 1.92 0.78 2.29 0.61C2.43 0.55 2.60 0.47 2.67 0.43C3.43 0.00 4.79 -0.12 5.60 0.17C5.87 0.26 6.13 0.33 6.20 0.33C6.46 0.33 7.65 1.15 7.90 1.50C7.96 1.59 8.06 1.67 8.13 1.67C8.22 1.67 8.25 1.81 8.25 2.33C8.25 3.09 8.16 3.17 7.92 2.62C7.74 2.20 6.87 1.30 6.57 1.21C6.46 1.17 6.30 1.08 6.21 1.00C6.12 0.92 5.95 0.83 5.83 0.81C5.72 0.78 5.54 0.74 5.44 0.71C5.12 0.61 5.24 1.11 5.69 1.75C5.77 1.86 5.83 2.06 5.83 2.20C5.83 2.33 5.89 2.51 5.96 2.59C6.04 2.67 6.11 2.98 6.14 3.43C6.20 4.33 6.22 4.35 6.92 4.28C7.23 4.25 7.65 4.25 7.86 4.29C8.22 4.34 8.25 4.36 8.25 4.59L8.25 4.83L7.31 4.83C6.21 4.83 6.17 4.86 6.16 5.50C6.16 5.75 6.11 6.05 6.04 6.17C5.98 6.28 5.92 6.51 5.92 6.68C5.92 6.84 5.85 7.07 5.76 7.18C5.68 7.29 5.58 7.47 5.54 7.58C5.51 7.70 5.41 7.86 5.32 7.94C5.19 8.07 5.18 8.12 5.26 8.22C5.36 8.35 5.84 8.38 5.96 8.26C6.01 8.22 6.19 8.10 6.36 8.00C6.93 7.69 7.42 7.23 7.80 6.65C8.01 6.34 8.19 6.08 8.21 6.08C8.23 6.08 8.25 6.38 8.25 6.75C8.25 7.28 8.22 7.42 8.13 7.42C8.06 7.42 7.96 7.49 7.90 7.57C7.73 7.82 6.90 8.47 6.67 8.54C6.55 8.57 6.40 8.65 6.33 8.71C6.26 8.76 6.01 8.84 5.77 8.87C5.54 8.90 5.18 8.98 4.99 9.04C4.58 9.19 4.47 9.19 4.07 9.04ZM3.80 8.21C3.85 8.07 3.73 7.79 3.34 7.15C3.18 6.90 3.08 6.60 3.05 6.28C2.89 4.77 2.94 4.83 1.79 4.83C0.81 4.83 0.67 4.87 0.67 5.11C0.67 5.98 1.80 7.59 2.69 7.98C2.89 8.07 3.09 8.19 3.12 8.24C3.21 8.38 3.75 8.36 3.80 8.21ZM4.90 7.90C4.96 7.84 5.00 7.70 5.00 7.58C5.00 7.46 5.04 7.33 5.09 7.28C5.14 7.23 5.23 6.97 5.29 6.70C5.35 6.43 5.46 6.06 5.53 5.88C5.67 5.51 5.70 5.10 5.60 4.93C5.55 4.86 5.27 4.83 4.54 4.85L3.54 4.88L3.52 5.39C3.50 5.72 3.54 6.02 3.63 6.22C3.70 6.40 3.86 6.82 3.97 7.17C4.09 7.51 4.22 7.84 4.27 7.90C4.38 8.03 4.77 8.03 4.90 7.90ZM2.82 4.22C2.86 4.19 2.92 3.82 2.95 3.40C2.98 2.96 3.06 2.57 3.12 2.50C3.18 2.43 3.25 2.23 3.28 2.05C3.30 1.87 3.40 1.64 3.50 1.55C3.59 1.44 3.67 1.25 3.67 1.10C3.67 0.86 3.64 0.83 3.42 0.83C2.59 0.83 0.83 2.58 0.83 3.40C0.83 3.50 0.80 3.60 0.75 3.62C0.60 3.72 0.65 4.17 0.83 4.23C1.01 4.30 2.71 4.28 2.82 4.22ZM5.39 4.20C5.66 4.15 5.73 3.80 5.55 3.34C5.47 3.13 5.38 2.83 5.36 2.67C5.33 2.51 5.24 2.28 5.16 2.15C5.07 2.03 5.00 1.81 5.00 1.65C5.00 1.31 4.88 1.17 4.57 1.17C4.32 1.17 4.13 1.44 3.92 2.12C3.86 2.31 3.76 2.52 3.70 2.59C3.55 2.76 3.45 4.04 3.57 4.20C3.67 4.31 4.86 4.31 5.39 4.20Z\" /></svg>", "tray": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"-0.53 -0.42 115 115\" width=\"115\" height=\"115\"><circle cx=\"56.97\" cy=\"57.08\" r=\"57.5\" fill=\"#fff1db\"/><path fill=\"#cdb8a6\" fill-rule=\"evenodd\" d=\"M54.75 114.26C54.75 114.21 54.80 114.17 54.85 114.15C54.93 114.12 54.92 114.07 54.82 113.97C54.64 113.80 54.04 113.79 53.75 113.96C53.64 114.02 53.41 114.08 53.25 114.08C53.08 114.08 52.91 114.13 52.86 114.18C52.70 114.33 52.61 114.19 52.56 113.73C52.49 112.96 52.54 112.92 53.44 112.93C55.21 112.95 55.79 113.02 55.82 113.23C55.83 113.34 55.79 113.52 55.71 113.63C55.64 113.74 55.58 113.94 55.58 114.08C55.58 114.33 55.58 114.33 55.17 114.33C54.94 114.33 54.75 114.30 54.75 114.26ZM60.88 114.06C60.83 113.80 60.75 113.32 60.73 113.12C60.71 112.97 60.77 112.95 61.50 112.91C61.94 112.89 62.60 112.80 62.98 112.72C63.88 112.52 63.94 112.56 63.87 113.32C63.84 113.63 63.78 113.91 63.75 113.94C63.72 113.98 63.24 114.03 62.68 114.05C62.13 114.07 61.58 114.12 61.46 114.17C61.10 114.30 60.92 114.27 60.88 114.06ZM46.69 113.39C46.42 113.34 46.25 113.27 46.25 113.20C46.25 113.11 46.09 113.08 45.56 113.08C44.52 113.08 44.54 113.09 44.52 112.43C44.49 111.67 44.55 111.60 45.07 111.74C45.30 111.80 45.80 111.90 46.18 111.96C47.62 112.19 47.91 112.33 47.67 112.62C47.61 112.69 47.52 112.91 47.46 113.10C47.34 113.50 47.31 113.51 46.69 113.39ZM69.00 112.96C68.84 112.76 68.79 111.89 68.93 111.77C69.00 111.71 69.35 111.63 69.72 111.58C70.31 111.50 70.71 111.40 71.43 111.17C71.70 111.09 71.79 111.17 71.86 111.58C71.89 111.74 71.93 112.00 71.96 112.15L72.02 112.42L71.60 112.42C71.30 112.42 71.15 112.46 71.10 112.55C71.05 112.64 70.87 112.68 70.41 112.69C69.91 112.71 69.79 112.74 69.77 112.85C69.72 113.08 69.17 113.16 69.00 112.96ZM38.88 111.40C38.74 111.35 38.57 111.26 38.50 111.20C38.43 111.14 38.22 111.07 38.03 111.04C37.79 111.00 37.65 110.92 37.54 110.74C37.43 110.59 37.35 110.53 37.30 110.59C37.17 110.71 36.95 110.68 36.76 110.52C36.59 110.38 36.58 110.35 36.68 109.90C36.81 109.23 36.90 109.17 37.44 109.45C37.68 109.57 37.94 109.67 38.01 109.67C38.08 109.67 38.21 109.72 38.30 109.79C38.39 109.86 38.57 109.91 38.70 109.91C38.83 109.92 39.03 109.97 39.15 110.04C39.28 110.10 39.48 110.18 39.60 110.20C39.90 110.27 39.91 110.53 39.62 110.92C39.51 111.07 39.42 111.27 39.42 111.35C39.42 111.52 39.26 111.53 38.88 111.40ZM76.97 110.78C76.94 110.75 76.92 110.64 76.92 110.54C76.92 110.44 76.82 110.28 76.71 110.18C76.26 109.80 76.52 109.43 77.36 109.28C77.51 109.25 77.68 109.18 77.75 109.12C77.82 109.06 77.99 108.99 78.12 108.95C78.26 108.92 78.43 108.85 78.50 108.80C78.57 108.74 78.78 108.64 78.98 108.56C79.40 108.41 79.43 108.44 79.66 109.13C79.83 109.68 79.78 109.83 79.44 109.83C79.33 109.83 79.18 109.89 79.11 109.96C79.04 110.03 78.86 110.08 78.70 110.08C78.52 110.08 78.39 110.13 78.36 110.21C78.29 110.39 78.17 110.36 78.17 110.17C78.17 110.07 78.11 110.00 78.04 110.00C77.97 110.00 77.92 110.05 77.92 110.10C77.91 110.36 77.12 110.93 76.97 110.78ZM31.42 108.25C31.36 108.15 31.24 108.08 31.12 108.08C30.94 108.08 30.92 108.05 30.92 107.77C30.91 107.54 30.89 107.49 30.83 107.58C30.76 107.69 30.75 107.69 30.75 107.59C30.75 107.49 30.73 107.49 30.65 107.57C30.50 107.72 30.31 107.69 30.37 107.52C30.43 107.31 30.00 107.11 29.87 107.29C29.78 107.40 29.75 107.40 29.56 107.25C29.44 107.16 29.27 107.08 29.17 107.08C28.97 107.08 28.96 107.02 29.12 106.70C29.19 106.57 29.25 106.38 29.25 106.28C29.25 106.10 29.49 105.83 29.66 105.83C29.72 105.83 29.87 105.90 29.99 105.99C30.34 106.24 31.67 106.92 31.79 106.92C31.86 106.92 32.01 107.01 32.14 107.12L32.38 107.32L32.21 107.60C32.00 107.96 31.64 108.42 31.57 108.42C31.53 108.42 31.47 108.34 31.42 108.25ZM84.18 106.87C83.83 106.42 83.82 106.40 83.96 106.20C84.03 106.09 84.20 105.97 84.34 105.95C84.47 105.92 84.62 105.84 84.68 105.78C84.73 105.72 84.82 105.67 84.89 105.67C84.95 105.67 85.07 105.60 85.15 105.52C85.34 105.35 85.70 105.12 86.02 104.99C86.15 104.94 86.25 104.87 86.25 104.83C86.25 104.78 86.36 104.75 86.48 104.75C86.69 104.75 86.74 104.81 86.90 105.19C87.18 105.85 87.11 106.08 86.66 106.08C86.51 106.08 86.42 106.14 86.39 106.25C86.36 106.37 86.28 106.42 86.09 106.42C85.92 106.42 85.81 106.47 85.75 106.58C85.70 106.67 85.61 106.75 85.54 106.75C85.48 106.75 85.39 106.80 85.36 106.86C85.29 106.97 84.70 107.34 84.60 107.33C84.57 107.33 84.38 107.12 84.18 106.87ZM24.31 104.08C24.23 104.03 24.17 103.95 24.17 103.89C24.17 103.83 24.09 103.73 24.00 103.67C23.91 103.60 23.83 103.51 23.83 103.45C23.83 103.40 23.73 103.38 23.58 103.40C23.39 103.43 23.33 103.40 23.33 103.30C23.33 103.22 23.25 103.13 23.15 103.09C23.04 103.05 22.89 102.94 22.81 102.84C22.73 102.75 22.61 102.67 22.54 102.67C22.08 102.67 22.09 102.11 22.55 101.63C22.87 101.30 22.96 101.28 23.16 101.45C23.65 101.90 24.11 102.26 24.54 102.54C25.34 103.05 25.35 103.06 25.21 103.34C25.14 103.47 25.04 103.61 24.98 103.64C24.92 103.68 24.81 103.81 24.73 103.94C24.57 104.19 24.53 104.20 24.31 104.08ZM91.06 102.40C90.58 101.90 90.63 101.76 91.44 101.22C91.82 100.97 92.32 100.57 92.57 100.33C93.07 99.84 93.13 99.85 93.48 100.36C93.89 100.96 93.88 101.02 93.46 101.28C93.26 101.41 93.07 101.57 93.05 101.63C93.03 101.70 92.95 101.75 92.88 101.75C92.81 101.75 92.72 101.83 92.67 101.92C92.62 102.01 92.53 102.08 92.48 102.08C92.42 102.08 92.33 102.16 92.27 102.25C92.21 102.34 92.12 102.42 92.06 102.42C92.00 102.42 91.91 102.49 91.85 102.58C91.70 102.83 91.41 102.77 91.06 102.40ZM17.81 98.74C17.73 98.70 17.67 98.60 17.67 98.54C17.67 98.47 17.63 98.42 17.58 98.42C17.39 98.42 17.00 97.93 17.06 97.78C17.10 97.67 17.08 97.65 16.97 97.69C16.87 97.73 16.72 97.65 16.48 97.42C16.29 97.23 16.10 97.08 16.07 97.08C15.92 97.08 16.01 96.73 16.23 96.48C16.59 96.06 16.75 95.92 16.81 95.92C16.91 95.92 19.00 97.98 19.00 98.07C19.00 98.19 18.74 98.50 18.64 98.50C18.60 98.50 18.47 98.58 18.36 98.67C18.12 98.85 18.02 98.87 17.81 98.74ZM97.27 97.06C96.70 96.63 96.72 96.55 97.53 95.70C97.92 95.29 98.39 94.79 98.58 94.59L98.93 94.22L99.34 94.63C99.80 95.10 99.84 95.26 99.53 95.52C99.12 95.87 98.26 96.76 98.07 97.05C97.83 97.40 97.72 97.40 97.27 97.06ZM12.29 92.63C12.26 92.52 12.18 92.41 12.11 92.38C12.03 92.35 12.00 92.28 12.03 92.20C12.12 91.96 11.90 91.58 11.64 91.52C11.44 91.48 11.41 91.45 11.46 91.25C11.52 90.97 11.38 90.85 11.19 91.01C11.08 91.11 11.05 91.11 11.02 91.01C11.00 90.95 10.91 90.84 10.82 90.76C10.63 90.60 10.62 90.36 10.81 90.30C10.89 90.27 11.10 90.12 11.28 89.96C11.68 89.59 11.67 89.59 12.03 90.10C12.65 90.99 12.91 91.34 13.24 91.68C13.62 92.08 13.61 92.12 13.07 92.54C12.60 92.89 12.36 92.92 12.29 92.63ZM102.79 90.97C102.40 90.75 102.08 90.48 102.08 90.38C102.08 90.28 102.21 90.10 102.85 89.25C103.03 89.02 103.17 88.81 103.17 88.79C103.17 88.76 103.26 88.62 103.38 88.48C103.49 88.35 103.58 88.18 103.58 88.12C103.58 87.72 104.33 88.03 104.73 88.60C104.84 88.75 104.67 89.17 104.50 89.17C104.47 89.17 104.39 89.28 104.33 89.42C104.28 89.55 104.18 89.67 104.11 89.67C104.05 89.67 104.00 89.75 104.00 89.88C104.00 90.03 103.95 90.11 103.83 90.14C103.74 90.17 103.67 90.23 103.67 90.29C103.67 90.34 103.59 90.46 103.50 90.54C103.42 90.62 103.33 90.76 103.32 90.86C103.29 91.07 103.04 91.12 102.79 90.97ZM38.33 86.37C36.86 86.20 35.70 85.64 34.62 84.55C34.25 84.18 33.89 83.74 33.80 83.58C33.72 83.42 33.60 83.18 33.52 83.04C33.19 82.43 33.08 82.17 33.08 82.02C33.08 81.93 33.02 81.71 32.94 81.53C32.80 81.23 32.79 80.69 32.77 74.77C32.75 71.12 32.78 68.15 32.82 67.93C32.96 67.19 33.10 66.71 33.26 66.38C33.35 66.19 33.42 66.01 33.42 65.96C33.42 65.92 33.51 65.74 33.63 65.57C33.88 65.22 33.85 65.00 33.58 65.00C33.42 65.00 32.74 64.38 30.71 62.38C30.53 62.19 30.25 61.94 30.08 61.81C29.61 61.43 28.93 60.79 27.50 59.42C26.15 58.11 25.60 57.60 24.34 56.49C23.96 56.15 23.05 55.28 22.34 54.56C21.62 53.84 20.99 53.25 20.94 53.25C20.78 53.25 20.50 52.51 20.50 52.09C20.50 51.46 21.19 50.91 21.98 50.92C22.37 50.92 22.39 50.94 23.22 51.73C23.96 52.43 24.92 53.30 25.33 53.65C25.40 53.70 26.05 54.32 26.77 55.02C28.01 56.23 28.66 56.83 29.94 57.96C30.25 58.23 31.12 59.04 31.86 59.76C33.68 61.52 34.26 62.05 34.65 62.34C34.87 62.50 35.07 62.76 35.21 63.05C35.41 63.47 35.59 63.61 35.70 63.42C35.77 63.32 36.67 62.83 36.80 62.83C36.85 62.83 37.08 62.75 37.30 62.65L37.71 62.46L57.12 62.46L76.54 62.46L77.00 62.65C77.69 62.94 78.19 63.19 78.41 63.35C78.70 63.57 78.77 63.54 78.98 63.09C79.09 62.84 79.32 62.56 79.52 62.40C79.70 62.25 80.16 61.85 80.53 61.51C81.23 60.89 81.54 60.59 83.59 58.65C84.25 58.03 85.11 57.23 85.50 56.88C86.97 55.56 87.56 55.01 88.64 53.96C89.94 52.69 90.92 51.77 91.34 51.42C91.90 50.95 92.61 50.77 92.83 51.04C92.89 51.11 92.98 51.17 93.04 51.17C93.38 51.17 93.86 52.15 93.68 52.48C93.63 52.58 93.58 52.73 93.58 52.82C93.58 53.00 91.63 54.94 90.33 56.06C89.64 56.65 89.14 57.12 87.99 58.25C87.36 58.87 86.78 59.43 86.69 59.50C86.60 59.57 86.29 59.85 85.99 60.12C85.69 60.40 85.14 60.91 84.76 61.25C84.38 61.59 83.59 62.34 82.99 62.92C81.33 64.53 80.95 64.87 80.67 64.95C80.35 65.05 80.35 65.00 80.79 65.93C81.47 67.38 81.45 67.13 81.48 74.27C81.50 79.68 81.48 80.66 81.38 81.13C81.31 81.43 81.25 81.75 81.25 81.84C81.25 82.05 80.69 83.20 80.31 83.77C79.82 84.49 78.64 85.53 78.11 85.70C78.01 85.73 77.89 85.81 77.83 85.88C77.78 85.95 77.66 86.00 77.58 86.00C77.50 86.00 77.27 86.07 77.07 86.16C76.85 86.25 76.38 86.34 75.88 86.38C74.49 86.48 39.25 86.47 38.33 86.37ZM7.63 85.84C7.60 85.70 7.52 85.55 7.45 85.49C7.37 85.42 7.34 85.31 7.38 85.15C7.42 84.95 7.40 84.90 7.25 84.86C7.10 84.82 7.08 84.77 7.12 84.56C7.17 84.28 7.05 84.07 6.88 84.14C6.81 84.16 6.74 84.10 6.71 83.99C6.67 83.89 6.57 83.74 6.48 83.66C6.26 83.49 6.30 83.44 6.91 83.02L7.40 82.68L7.62 82.99C7.74 83.16 7.83 83.36 7.83 83.44C7.83 83.51 7.87 83.60 7.93 83.63C7.98 83.66 8.07 83.80 8.14 83.95C8.21 84.09 8.37 84.40 8.50 84.62C8.98 85.46 8.97 85.42 8.79 85.55C8.70 85.61 8.58 85.70 8.53 85.74C8.47 85.79 8.33 85.85 8.21 85.88C8.10 85.91 7.98 85.97 7.95 86.01C7.86 86.17 7.68 86.07 7.63 85.84ZM107.41 84.08C107.35 84.03 107.13 83.96 106.94 83.91C106.39 83.76 106.28 83.52 106.58 83.11C106.71 82.93 106.84 82.69 106.88 82.58C106.91 82.47 107.01 82.29 107.09 82.18C107.18 82.07 107.25 81.93 107.25 81.87C107.25 81.82 107.30 81.73 107.36 81.68C107.43 81.62 107.50 81.43 107.53 81.26C107.61 80.78 107.96 80.73 108.44 81.14C108.57 81.25 108.73 81.33 108.80 81.33C108.95 81.33 108.95 81.54 108.79 81.67C108.72 81.72 108.67 81.84 108.67 81.92C108.67 82.01 108.59 82.12 108.50 82.17C108.39 82.22 108.33 82.34 108.33 82.49C108.33 82.62 108.26 82.79 108.17 82.88C108.08 82.96 108.00 83.11 108.00 83.22C108.00 83.32 107.94 83.46 107.88 83.53C107.81 83.60 107.75 83.73 107.75 83.82C107.75 84.04 107.57 84.18 107.41 84.08ZM76.19 83.74C77.37 83.34 78.15 82.62 78.62 81.52L78.84 81.00L78.81 74.31C78.80 69.29 78.77 67.58 78.69 67.46C78.64 67.37 78.53 67.16 78.46 67.00C78.13 66.25 77.15 65.44 76.22 65.15L75.62 64.96L57.08 64.96L38.54 64.96L38.04 65.14C36.39 65.74 35.58 66.77 35.42 68.47C35.30 69.66 35.31 79.83 35.43 80.67C35.64 82.17 36.49 83.18 37.99 83.71L38.54 83.91L57.10 83.91L75.67 83.92L76.19 83.74ZM4.06 78.53C4.03 78.50 4.00 78.27 4.00 78.03C4.00 77.65 3.98 77.60 3.86 77.64C3.74 77.69 3.73 77.65 3.77 77.38C3.84 77.00 3.78 76.83 3.58 76.83C3.43 76.83 3.33 76.68 3.33 76.42C3.33 76.34 3.28 76.22 3.21 76.17C2.96 75.96 3.06 75.77 3.50 75.63C3.73 75.55 3.94 75.45 3.96 75.41C4.12 75.16 4.50 75.45 4.50 75.83C4.50 75.92 4.57 76.14 4.67 76.31C4.76 76.48 4.83 76.69 4.83 76.77C4.83 76.85 4.91 77.06 5.00 77.23C5.09 77.40 5.17 77.58 5.17 77.63C5.17 77.69 5.22 77.78 5.29 77.83C5.52 78.02 5.44 78.22 5.06 78.36C4.60 78.53 4.14 78.61 4.06 78.53ZM110.25 76.38C110.14 76.31 109.99 76.25 109.92 76.25C109.61 76.24 109.56 76.12 109.74 75.78C109.84 75.61 109.92 75.42 109.92 75.37C109.92 75.31 109.97 75.23 110.03 75.18C110.09 75.12 110.17 74.89 110.19 74.66C110.22 74.42 110.28 74.19 110.32 74.14C110.37 74.08 110.43 73.87 110.48 73.67C110.55 73.30 110.56 73.29 110.87 73.30C111.04 73.31 111.21 73.35 111.24 73.40C111.27 73.45 111.43 73.55 111.60 73.62L111.90 73.75L111.74 74.06C111.65 74.23 111.58 74.45 111.58 74.54C111.58 74.63 111.51 74.76 111.42 74.81C111.30 74.89 111.25 75.01 111.25 75.24C111.25 75.53 111.23 75.56 111.08 75.52C110.93 75.48 110.92 75.51 110.97 75.99L111.02 76.50L110.74 76.50C110.59 76.50 110.36 76.44 110.25 76.38ZM1.62 70.61C1.59 70.53 1.54 70.39 1.49 70.31C1.45 70.23 1.42 69.81 1.42 69.37C1.42 68.69 1.40 68.57 1.27 68.52C1.07 68.45 1.00 68.33 1.00 68.03C1.00 67.75 1.11 67.67 1.47 67.67C1.58 67.67 1.75 67.63 1.85 67.58C2.12 67.43 2.31 67.68 2.42 68.36C2.47 68.69 2.58 69.20 2.67 69.50C2.92 70.34 2.90 70.55 2.54 70.62C2.38 70.64 2.12 70.69 1.96 70.72C1.72 70.76 1.66 70.74 1.62 70.61ZM112.08 68.51C111.84 68.44 111.81 68.03 112.02 67.57C112.09 67.41 112.17 66.90 112.21 66.38C112.24 65.87 112.28 65.43 112.30 65.40C112.36 65.30 112.74 65.32 112.94 65.43C113.04 65.48 113.24 65.55 113.38 65.58C113.60 65.63 113.62 65.66 113.61 65.96C113.59 66.13 113.53 66.36 113.46 66.47C113.37 66.60 113.31 66.95 113.29 67.52C113.26 67.99 113.22 68.40 113.18 68.44C113.09 68.53 112.33 68.58 112.08 68.51ZM0.69 62.58C0.27 62.52 0.21 62.48 0.19 62.18C0.07 60.92 0.02 59.69 0.08 59.64C0.12 59.59 0.42 59.54 0.74 59.52C1.45 59.47 1.41 59.36 1.44 61.20L1.46 62.53L1.25 62.58C1.14 62.61 0.88 62.61 0.69 62.58ZM112.96 60.41C112.89 60.30 112.89 54.67 112.95 54.60C112.97 54.58 113.27 54.59 113.62 54.63L114.25 54.69L114.25 55.64C114.25 56.50 114.24 56.59 114.10 56.57C113.99 56.55 113.95 56.61 113.93 56.82C113.89 57.22 113.97 57.38 114.13 57.25C114.24 57.16 114.25 57.34 114.25 58.73C114.25 59.80 114.22 60.34 114.16 60.38C113.96 60.50 113.03 60.52 112.96 60.41ZM0.58 54.40C0.33 54.35 0.09 54.29 0.06 54.25C-0.02 54.18 0.15 52.74 0.25 52.64C0.28 52.61 0.29 52.30 0.27 51.96L0.23 51.35L0.80 51.32C1.55 51.26 1.60 51.29 1.55 51.66C1.53 51.82 1.48 52.53 1.45 53.23C1.39 54.67 1.48 54.56 0.58 54.40ZM112.44 49.48C112.34 49.35 112.17 48.22 112.17 47.68C112.17 47.46 112.11 47.21 112.04 47.12C111.69 46.65 112.06 46.25 112.79 46.31L113.29 46.35L113.31 47.11C113.32 47.67 113.35 47.89 113.45 47.96C113.53 48.02 113.58 48.24 113.60 48.62L113.62 49.19L113.33 49.27C113.17 49.31 112.98 49.40 112.91 49.47C112.75 49.61 112.55 49.62 112.44 49.48ZM45.90 47.32C44.63 47.08 43.72 45.60 44.05 44.32C44.40 42.95 45.65 42.20 47.05 42.51C47.64 42.64 48.24 43.10 48.62 43.71C48.99 44.31 49.00 45.50 48.64 46.10C48.05 47.09 47.03 47.54 45.90 47.32ZM67.32 47.33C65.98 47.13 65.00 45.59 65.38 44.28C65.79 42.86 67.05 42.15 68.49 42.54C68.94 42.66 69.62 43.14 69.79 43.47C69.84 43.55 69.95 43.74 70.04 43.87C70.32 44.29 70.28 45.58 69.97 46.10C69.40 47.06 68.45 47.50 67.32 47.33ZM1.92 46.38C1.80 46.31 1.57 46.24 1.39 46.21C0.99 46.14 0.93 45.97 1.18 45.64C1.33 45.43 1.37 45.29 1.35 44.93C1.34 44.69 1.39 44.36 1.46 44.19C1.53 44.03 1.58 43.77 1.58 43.63C1.58 43.23 1.72 43.15 2.32 43.24C2.98 43.33 3.06 43.40 2.94 43.81C2.68 44.71 2.50 45.51 2.50 45.80C2.50 46.49 2.36 46.63 1.92 46.38ZM110.77 41.56C110.68 41.46 110.58 41.19 110.55 40.96C110.51 40.73 110.44 40.46 110.37 40.37C110.31 40.27 110.23 40.04 110.20 39.87C110.17 39.69 110.07 39.40 109.98 39.23C109.77 38.82 109.81 38.54 110.08 38.54C110.20 38.54 110.38 38.48 110.50 38.40C110.93 38.09 111.20 38.31 111.29 39.04C111.32 39.27 111.40 39.53 111.46 39.63C111.51 39.72 111.59 39.95 111.62 40.15C111.65 40.34 111.75 40.59 111.84 40.70C112.07 40.99 112.05 41.25 111.80 41.25C111.68 41.25 111.56 41.30 111.52 41.36C111.46 41.45 111.05 41.75 110.98 41.75C110.96 41.75 110.87 41.67 110.77 41.56ZM56.06 40.66C55.22 40.33 54.36 39.56 54.16 38.95C54.11 38.78 54.01 38.55 53.95 38.43C53.77 38.08 53.80 36.87 54.00 36.46C54.09 36.27 54.16 36.10 54.16 36.07C54.17 35.93 54.61 35.35 54.94 35.05C56.16 33.92 58.17 33.95 59.37 35.12C60.03 35.76 60.13 35.94 60.44 37.15C60.50 37.40 60.50 37.60 60.44 37.85C60.24 38.64 60.09 39.11 60.02 39.16C59.99 39.19 59.85 39.37 59.72 39.56C59.03 40.58 57.23 41.12 56.06 40.66ZM3.82 38.43C3.71 38.34 3.54 38.25 3.44 38.21C3.33 38.18 3.25 38.12 3.25 38.08C3.25 37.92 3.45 37.58 3.54 37.58C3.69 37.58 4.08 37.19 4.08 37.05C4.08 36.88 3.93 36.88 3.86 37.05C3.82 37.14 3.79 37.15 3.75 37.08C3.65 36.92 3.75 36.69 3.93 36.64C4.07 36.60 4.09 36.55 4.05 36.36C4.01 36.20 4.05 35.98 4.17 35.73C4.35 35.31 4.42 35.26 4.58 35.46C4.65 35.53 4.83 35.58 5.05 35.58C5.56 35.58 5.67 35.91 5.35 36.41C5.21 36.61 5.14 36.78 4.91 37.42C4.86 37.58 4.76 37.84 4.70 38.00C4.65 38.16 4.58 38.36 4.55 38.44C4.49 38.63 4.08 38.63 3.82 38.43ZM107.86 33.90C107.71 33.66 107.58 33.39 107.58 33.30C107.58 33.25 107.45 32.96 107.29 32.67C107.13 32.37 106.95 32.01 106.88 31.86C106.81 31.71 106.71 31.57 106.67 31.54C106.62 31.51 106.58 31.40 106.58 31.28C106.58 31.11 106.62 31.08 106.78 31.10C106.89 31.11 107.10 31.03 107.27 30.89C107.44 30.77 107.61 30.67 107.66 30.67C107.80 30.67 108.00 30.92 108.00 31.11C108.00 31.21 108.08 31.43 108.17 31.61C108.26 31.78 108.33 31.96 108.33 32.02C108.33 32.08 108.41 32.18 108.51 32.24C108.64 32.32 108.67 32.40 108.64 32.58C108.60 32.77 108.63 32.85 108.80 32.96C109.07 33.13 109.06 33.53 108.78 33.57C108.69 33.58 108.56 33.68 108.51 33.80C108.41 34.02 107.98 34.09 107.86 33.90ZM7.38 31.08C7.29 30.99 7.16 30.92 7.08 30.92C7.00 30.92 6.86 30.80 6.76 30.65C6.58 30.36 6.61 30.22 6.92 29.91C7.01 29.82 7.08 29.72 7.08 29.68C7.08 29.64 7.16 29.58 7.26 29.56C7.36 29.53 7.42 29.45 7.41 29.36C7.38 29.09 7.42 29.00 7.54 29.00C7.62 29.00 7.67 28.92 7.67 28.79C7.67 28.68 7.73 28.45 7.81 28.29C7.97 27.95 8.11 27.94 8.80 28.24C9.22 28.43 9.29 28.69 9.00 28.96C8.91 29.04 8.83 29.16 8.83 29.22C8.83 29.27 8.78 29.37 8.72 29.44C8.65 29.50 8.40 29.94 8.16 30.40C7.71 31.29 7.62 31.36 7.38 31.08ZM103.80 26.65C103.53 26.13 103.16 25.57 102.94 25.35C102.88 25.29 102.83 25.18 102.83 25.12C102.83 25.05 102.80 25.00 102.75 25.00C102.67 25.00 102.42 24.57 102.42 24.43C102.42 24.38 102.60 24.19 102.83 24.00C103.31 23.60 103.48 23.61 103.70 24.02C104.04 24.66 104.10 24.75 104.17 24.75C104.21 24.75 104.25 24.84 104.25 24.94C104.25 25.05 104.34 25.22 104.45 25.32C104.56 25.43 104.63 25.57 104.61 25.66C104.58 25.77 104.62 25.80 104.75 25.80C105.01 25.79 105.16 26.04 104.99 26.19C104.92 26.24 104.78 26.43 104.67 26.60C104.42 27.03 104.02 27.05 103.80 26.65ZM11.57 24.12C11.40 24.01 11.24 23.85 11.21 23.75C11.18 23.66 11.12 23.58 11.08 23.58C10.91 23.58 11.02 23.34 11.33 22.99C11.52 22.79 11.67 22.59 11.67 22.55C11.67 22.46 12.06 22.08 12.16 22.08C12.25 22.08 12.67 21.43 12.67 21.28C12.67 21.12 12.72 21.14 13.29 21.45C13.95 21.81 13.95 21.91 13.31 22.63C13.03 22.95 12.63 23.47 12.42 23.77C12.01 24.40 12.00 24.40 11.57 24.12ZM98.70 19.95C98.43 19.64 97.99 19.18 97.73 18.92C97.09 18.29 97.11 18.14 97.95 17.61L98.27 17.40L98.47 17.64C98.57 17.77 98.66 17.94 98.66 18.02C98.67 18.10 98.72 18.17 98.79 18.17C98.88 18.17 98.92 18.26 98.92 18.49C98.92 18.81 99.12 19.00 99.46 19.00C99.52 19.00 99.60 19.07 99.62 19.16C99.65 19.25 99.76 19.33 99.86 19.35C100.18 19.40 100.13 19.70 99.72 20.12C99.52 20.33 99.31 20.50 99.27 20.50C99.22 20.50 98.96 20.25 98.70 19.95ZM16.68 17.71C16.32 17.24 16.25 17.00 16.45 17.00C16.51 17.00 16.59 16.94 16.62 16.87C16.65 16.77 16.74 16.74 16.87 16.77C17.06 16.81 17.07 16.79 17.03 16.61C17.00 16.49 17.02 16.42 17.08 16.42C17.18 16.42 18.00 15.63 18.00 15.54C18.00 15.46 18.36 15.17 18.47 15.17C18.57 15.17 19.26 15.85 19.32 16.00C19.36 16.10 17.27 18.17 17.13 18.17C17.07 18.17 16.87 17.96 16.68 17.71ZM92.86 14.33C92.60 14.10 92.08 13.68 91.71 13.39C91.35 13.11 91.04 12.83 91.02 12.78C90.99 12.68 91.89 11.92 92.03 11.92C92.20 11.92 92.65 12.52 92.60 12.69C92.57 12.83 92.59 12.85 92.72 12.82C92.82 12.79 92.98 12.84 93.09 12.93C93.20 13.01 93.34 13.08 93.40 13.08C93.56 13.08 94.25 13.67 94.25 13.80C94.25 13.90 93.49 14.75 93.40 14.75C93.37 14.75 93.13 14.56 92.86 14.33ZM23.10 12.63C23.00 12.57 22.82 12.35 22.71 12.14C22.50 11.75 22.50 11.75 22.67 11.58C22.76 11.49 22.91 11.42 23.00 11.42C23.09 11.42 23.20 11.34 23.25 11.24C23.33 11.11 23.39 11.08 23.59 11.13C23.83 11.18 23.93 11.07 23.75 10.96C23.70 10.93 23.69 10.87 23.71 10.83C23.74 10.78 23.80 10.77 23.84 10.80C23.97 10.88 24.24 10.75 24.29 10.57C24.32 10.48 24.40 10.42 24.46 10.45C24.52 10.47 24.59 10.41 24.62 10.29C24.67 10.09 24.93 9.95 25.09 10.04C25.14 10.08 25.16 10.15 25.13 10.22C25.07 10.38 25.16 10.58 25.29 10.58C25.39 10.58 25.67 10.93 25.67 11.06C25.67 11.13 25.28 11.39 24.95 11.54C24.78 11.62 24.50 11.84 23.77 12.48C23.43 12.77 23.38 12.78 23.10 12.63ZM86.54 9.83C86.46 9.70 85.71 9.23 84.95 8.84C84.18 8.44 84.07 8.15 84.58 7.80C84.76 7.67 84.92 7.52 84.95 7.45C85.02 7.27 85.21 7.31 85.47 7.54C85.59 7.66 85.74 7.75 85.80 7.75C85.86 7.75 85.95 7.82 85.99 7.90C86.07 8.04 86.53 8.30 87.06 8.50C87.40 8.63 87.57 8.82 87.43 8.91C87.36 8.95 87.34 9.06 87.38 9.20C87.48 9.60 86.74 10.16 86.54 9.83ZM29.77 8.15C29.70 8.09 29.70 8.01 29.76 7.90C29.83 7.77 29.81 7.69 29.66 7.54C29.41 7.27 29.56 7.06 29.96 7.13C30.21 7.18 30.25 7.15 30.50 6.80C30.71 6.51 30.83 6.42 31.00 6.42C31.16 6.42 31.24 6.37 31.27 6.25C31.30 6.14 31.39 6.08 31.52 6.08C31.63 6.08 31.79 6.01 31.87 5.92C32.06 5.71 32.36 5.88 32.49 6.26C32.54 6.39 32.61 6.50 32.66 6.50C32.70 6.50 32.76 6.58 32.79 6.67C32.86 6.90 32.65 7.14 32.30 7.21C32.16 7.25 31.95 7.34 31.84 7.43C31.73 7.51 31.58 7.58 31.50 7.58C31.42 7.58 31.31 7.64 31.25 7.71C31.20 7.77 31.07 7.85 30.97 7.88C30.87 7.91 30.70 8.01 30.59 8.09C30.37 8.27 29.92 8.30 29.77 8.15ZM79.42 6.04C79.36 5.97 79.25 5.92 79.18 5.92C79.10 5.92 78.93 5.84 78.79 5.75C78.65 5.66 78.48 5.58 78.41 5.58C78.34 5.58 78.14 5.51 77.96 5.42C77.78 5.32 77.58 5.25 77.52 5.25C77.35 5.25 76.93 4.99 76.88 4.86C76.86 4.80 76.91 4.68 77.00 4.60C77.09 4.53 77.17 4.42 77.17 4.36C77.17 4.30 77.27 4.16 77.39 4.05C77.63 3.83 77.83 3.77 77.83 3.91C77.83 3.96 77.98 4.03 78.16 4.08C78.34 4.13 78.50 4.22 78.53 4.29C78.56 4.36 78.68 4.42 78.81 4.42C79.17 4.43 79.42 4.55 79.23 4.62C78.83 4.79 79.28 4.98 79.71 4.82C80.15 4.66 80.30 4.84 80.16 5.34C79.96 6.01 79.64 6.31 79.42 6.04ZM37.20 4.82C37.17 4.77 37.14 4.57 37.15 4.39C37.15 4.20 37.11 4.00 37.06 3.94C36.96 3.81 37.05 3.57 37.19 3.59C37.24 3.60 37.40 3.57 37.53 3.51C37.66 3.46 37.88 3.40 38.02 3.39C38.15 3.37 38.29 3.32 38.32 3.27C38.35 3.23 38.55 3.16 38.76 3.13C38.98 3.10 39.21 3.01 39.29 2.91C39.49 2.69 39.73 2.70 39.77 2.93C39.78 3.03 39.90 3.17 40.04 3.25C40.58 3.55 40.15 4.25 39.43 4.25C39.31 4.25 39.13 4.30 39.04 4.36C38.95 4.43 38.75 4.51 38.59 4.54C38.43 4.57 38.19 4.67 38.05 4.76C37.76 4.93 37.29 4.97 37.20 4.82ZM71.79 3.38C70.86 3.07 70.50 2.97 70.01 2.91C69.29 2.82 69.14 2.67 69.21 2.11C69.26 1.75 69.30 1.68 69.55 1.54C69.83 1.39 69.84 1.39 70.19 1.56C70.38 1.66 70.74 1.76 70.99 1.79C71.24 1.83 71.45 1.90 71.47 1.97C71.50 2.05 71.66 2.08 71.96 2.08L72.41 2.08L72.38 2.77C72.36 3.54 72.34 3.56 71.79 3.38ZM45.12 2.58C45.10 2.54 45.08 2.41 45.10 2.30C45.11 2.19 45.06 2.02 44.97 1.93C44.70 1.63 44.82 1.38 45.23 1.38C45.43 1.38 45.62 1.33 45.65 1.28C45.68 1.22 46.02 1.17 46.49 1.15C47.11 1.13 47.28 1.10 47.37 0.98C47.50 0.80 47.75 0.79 47.75 0.97C47.75 1.04 47.84 1.19 47.96 1.30C48.19 1.51 48.25 2.00 48.06 2.15C48.01 2.19 47.64 2.25 47.25 2.28C46.86 2.30 46.39 2.38 46.21 2.44C45.73 2.61 45.19 2.68 45.12 2.58ZM63.12 1.70C62.85 1.64 62.32 1.59 61.95 1.59C61.09 1.58 61.05 1.55 61.19 0.79C61.30 0.16 61.50 -0.01 61.73 0.30C61.83 0.44 61.97 0.46 63.11 0.46C64.37 0.46 64.38 0.46 64.40 0.65C64.42 0.76 64.39 0.89 64.34 0.95C64.28 1.02 64.28 1.15 64.34 1.36C64.39 1.53 64.40 1.71 64.37 1.75C64.31 1.86 63.73 1.84 63.12 1.70ZM53.18 1.51C53.08 1.45 53.08 1.37 53.15 1.07C53.24 0.74 53.23 0.70 53.07 0.58C52.98 0.50 52.91 0.38 52.93 0.29C52.96 0.15 53.05 0.14 54.22 0.15C54.92 0.16 55.58 0.13 55.70 0.09C56.00 -0.03 56.11 0.04 56.23 0.42C56.43 1.06 56.28 1.47 55.87 1.40C55.65 1.35 53.97 1.46 53.54 1.54C53.40 1.57 53.24 1.55 53.18 1.51Z\"/></svg>"};
var SN_NAV_TRACED = {"home": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 20.17 18.42\" width=\"20.17\" height=\"18.42\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M3.00 18.36C2.93 18.33 2.73 18.18 2.56 18.01L2.25 17.72L2.25 13.74C2.25 10.18 2.24 9.75 2.11 9.63C2.04 9.55 1.93 9.51 1.87 9.53C1.78 9.57 0.66 9.61 0.37 9.59C0.33 9.59 0.22 9.45 0.13 9.29C-0.13 8.82 0.13 8.46 1.34 7.57C1.50 7.45 2.04 6.97 2.53 6.50C3.03 6.04 3.58 5.57 3.75 5.46C3.93 5.34 4.46 4.89 4.92 4.45C5.38 4.02 5.92 3.55 6.10 3.41C6.29 3.28 6.52 3.09 6.62 3.00C7.56 2.11 8.45 1.32 8.64 1.19C8.98 0.97 9.14 0.84 9.64 0.39C10.07 -0.01 10.09 -0.02 10.29 0.11C10.49 0.25 11.55 1.20 12.25 1.86C12.46 2.06 12.76 2.32 12.92 2.43C13.08 2.55 13.55 2.95 13.96 3.33C14.37 3.71 14.90 4.16 15.14 4.34C15.54 4.64 16.39 5.39 17.25 6.20C17.46 6.39 17.76 6.65 17.94 6.78C18.20 6.97 19.28 7.91 19.65 8.27C20.51 9.10 20.27 9.50 18.86 9.58C18.44 9.60 18.05 9.67 17.99 9.72C17.92 9.80 17.89 10.84 17.88 13.77C17.87 18.04 17.87 18.08 17.42 18.31C17.10 18.47 13.06 18.46 12.92 18.30C12.85 18.21 12.83 17.42 12.83 15.32C12.84 13.75 12.84 12.39 12.84 12.31C12.84 12.23 12.68 12.09 12.48 11.99C12.15 11.82 11.99 11.81 10.04 11.78C7.11 11.74 7.33 11.44 7.33 15.40C7.33 17.98 7.32 18.32 7.20 18.37C7.04 18.43 3.17 18.42 3.00 18.36Z\" /></svg>", "assets": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 18.08 17.92\" width=\"18.08\" height=\"17.92\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M1.96 17.73C1.89 17.63 1.83 17.47 1.83 17.38C1.83 16.90 1.67 16.79 0.88 16.75L0.13 16.71L0.05 16.43C-0.05 16.06 0.06 16.00 0.77 16.01C1.08 16.02 1.36 16.00 1.38 15.98C1.41 15.95 1.43 14.80 1.42 13.42C1.41 11.62 1.44 10.87 1.51 10.78C1.63 10.64 3.58 10.62 3.84 10.75C4.00 10.84 4.01 10.93 4.00 13.35C3.99 14.73 4.02 15.88 4.06 15.92C4.15 16.01 5.24 16.05 5.48 15.97L5.67 15.91L5.67 12.54C5.67 9.56 5.68 9.18 5.80 9.13C5.97 9.07 7.78 9.07 7.95 9.13C8.07 9.18 8.08 9.56 8.08 12.55C8.08 14.39 8.11 15.93 8.15 15.95C8.29 16.03 9.67 16.03 9.76 15.94C9.81 15.89 9.84 14.56 9.84 11.97C9.83 7.28 9.68 7.75 11.21 7.75L12.25 7.75L12.34 7.97C12.39 8.11 12.42 9.66 12.41 12.06C12.41 14.19 12.43 15.96 12.46 15.98C12.52 16.05 13.95 16.00 14.02 15.93C14.05 15.90 14.09 13.73 14.10 11.12L14.12 6.38L15.29 6.38L16.46 6.38L16.48 11.14L16.50 15.91L16.69 15.97C16.79 16.00 17.01 16.02 17.18 16.01C17.79 15.99 18.23 16.34 17.95 16.62C17.85 16.72 17.64 16.75 17.00 16.75C16.10 16.75 16.08 16.76 16.08 17.30C16.08 17.57 15.85 17.92 15.68 17.92C15.45 17.92 15.22 17.58 15.17 17.20L15.12 16.79L14.05 16.77C12.86 16.74 12.75 16.78 12.75 17.22C12.75 17.47 12.42 17.92 12.24 17.92C12.08 17.92 11.83 17.45 11.83 17.16C11.83 16.76 11.79 16.75 10.59 16.75C9.51 16.75 9.33 16.82 9.33 17.27C9.33 17.39 9.24 17.60 9.12 17.72L8.92 17.96L8.71 17.72C8.56 17.56 8.50 17.39 8.50 17.17C8.50 16.76 8.46 16.75 7.25 16.75C6.16 16.75 6.00 16.81 6.00 17.25C6.00 17.39 5.91 17.59 5.80 17.72L5.59 17.96L5.40 17.77C5.28 17.65 5.20 17.45 5.17 17.19L5.12 16.79L3.96 16.79L2.79 16.79L2.61 17.25C2.34 17.95 2.19 18.06 1.96 17.73ZM1.54 8.06C1.34 7.89 1.32 7.84 1.41 7.68C1.51 7.50 4.41 6.00 4.67 6.00C4.74 6.00 4.84 5.96 4.88 5.92C4.92 5.88 5.24 5.72 5.58 5.58C5.93 5.44 6.96 4.95 7.87 4.49C8.78 4.04 9.59 3.67 9.67 3.67C9.75 3.67 9.86 3.61 9.91 3.55C9.97 3.48 10.13 3.40 10.28 3.37C10.42 3.34 11.29 2.95 12.20 2.49C13.11 2.04 13.90 1.67 13.95 1.67C14.01 1.67 14.20 1.59 14.38 1.50C14.55 1.41 14.77 1.33 14.85 1.33C15.28 1.33 15.03 0.98 14.39 0.69C14.11 0.57 14.08 0.52 14.10 0.29C14.12 0.05 14.13 0.04 14.60 0.04C14.90 0.04 15.12 0.09 15.22 0.17C15.40 0.32 15.93 0.55 16.27 0.62C16.66 0.70 16.79 1.01 16.60 1.39C16.51 1.56 16.42 1.85 16.39 2.03C16.36 2.21 16.29 2.41 16.22 2.49C16.15 2.56 16.07 2.73 16.04 2.86C15.99 3.06 15.72 3.33 15.57 3.33C15.37 3.33 15.28 3.08 15.34 2.69C15.50 1.72 15.56 1.71 12.63 3.17C11.72 3.63 10.91 4.00 10.83 4.00C10.75 4.00 10.64 4.05 10.59 4.12C10.53 4.19 10.37 4.26 10.22 4.29C10.08 4.33 9.21 4.72 8.30 5.17C7.39 5.63 6.58 6.00 6.51 6.00C6.44 6.00 6.33 6.05 6.26 6.11C6.18 6.17 5.94 6.29 5.71 6.37C5.23 6.54 2.17 8.05 2.05 8.17C1.92 8.30 1.78 8.27 1.54 8.06Z\" /></svg>", "promo": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 21.25 21.42\" width=\"21.25\" height=\"21.42\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M14.33 21.29C14.13 21.23 13.79 21.14 13.59 21.08C13.06 20.94 12.45 20.33 12.01 19.49C11.67 18.84 11.64 18.74 11.64 18.11C11.62 17.36 11.51 17.14 11.08 17.04C10.95 17.01 10.80 16.94 10.75 16.88C10.70 16.81 10.55 16.74 10.42 16.71C10.29 16.68 10.08 16.55 9.95 16.41C9.82 16.28 9.64 16.17 9.54 16.17C9.44 16.17 9.30 16.10 9.22 16.01C9.14 15.93 8.53 15.58 7.86 15.25C6.60 14.62 6.19 14.54 5.96 14.86C5.68 15.24 4.15 15.56 3.27 15.41C2.38 15.27 1.87 15.00 1.27 14.37C0.61 13.67 0.33 13.24 0.28 12.84C0.25 12.67 0.18 12.36 0.10 12.15C-0.01 11.83 -0.01 11.69 0.06 11.48C0.11 11.33 0.18 11.00 0.21 10.75C0.24 10.50 0.36 10.12 0.47 9.92C0.58 9.71 0.67 9.50 0.67 9.46C0.67 9.24 1.59 8.48 2.28 8.13C2.99 7.76 3.05 7.75 3.74 7.75C4.15 7.76 4.60 7.81 4.79 7.88C4.97 7.94 5.18 8.00 5.26 8.00C5.47 8.00 6.11 8.34 6.26 8.52C6.42 8.72 6.61 8.68 7.04 8.33C7.21 8.20 7.55 7.99 7.80 7.87C8.05 7.75 8.25 7.62 8.25 7.58C8.25 7.54 8.33 7.49 8.42 7.46C8.52 7.43 8.98 7.15 9.45 6.84C9.91 6.53 10.50 6.17 10.75 6.05C11.00 5.92 11.28 5.75 11.38 5.67C11.47 5.59 11.63 5.48 11.73 5.42C11.90 5.34 11.92 5.27 11.92 4.64C11.92 4.21 11.97 3.88 12.04 3.75C12.11 3.64 12.16 3.47 12.16 3.37C12.17 3.28 12.28 2.98 12.41 2.71C12.55 2.43 12.66 2.17 12.66 2.12C12.67 1.92 13.83 0.86 14.30 0.62C14.57 0.49 14.85 0.33 14.93 0.27C15.27 -0.01 17.36 -0.05 17.95 0.21C18.09 0.27 18.38 0.37 18.60 0.42C19.25 0.58 20.35 1.72 20.87 2.76L21.27 3.57L21.23 4.72L21.20 5.88L20.85 6.61C20.66 7.01 20.44 7.40 20.37 7.48C20.30 7.56 20.10 7.78 19.93 7.98C19.13 8.89 16.70 9.67 15.93 9.26C15.84 9.21 15.67 9.17 15.57 9.17C15.46 9.17 15.15 9.06 14.87 8.92C14.60 8.78 14.34 8.67 14.29 8.67C14.15 8.66 12.77 7.29 12.63 7.01C12.45 6.65 12.31 6.68 11.54 7.22C11.17 7.48 10.65 7.82 10.37 7.96C10.10 8.11 9.53 8.45 9.12 8.73C8.71 9.00 8.26 9.29 8.12 9.36C7.49 9.71 7.39 9.92 7.66 10.37C7.90 10.77 7.95 11.81 7.76 12.40C7.46 13.29 7.47 13.45 7.83 13.73C8.00 13.87 8.27 14.05 8.42 14.12C8.58 14.19 9.10 14.46 9.58 14.71C10.06 14.96 10.49 15.16 10.53 15.16C10.57 15.17 10.71 15.26 10.85 15.38C10.98 15.49 11.15 15.58 11.21 15.58C11.27 15.58 11.43 15.67 11.56 15.78C11.69 15.88 11.95 16.02 12.15 16.08L12.51 16.20L12.86 15.86C13.31 15.43 13.91 15.08 14.22 15.08C14.35 15.08 14.52 15.03 14.60 14.97C14.72 14.88 14.83 14.88 15.23 14.97C15.49 15.03 15.84 15.10 16.00 15.12C16.40 15.18 17.37 16.13 17.69 16.75C18.16 17.70 18.08 19.06 17.51 19.87C17.15 20.39 16.25 21.08 15.93 21.08C15.83 21.08 15.66 21.14 15.56 21.20C15.28 21.37 14.76 21.41 14.33 21.29ZM15.56 19.90C16.63 19.28 16.88 18.77 16.68 17.68C16.58 17.18 16.41 16.96 15.77 16.53C15.31 16.22 15.23 16.20 14.50 16.31C13.66 16.44 12.92 17.31 12.92 18.17C12.92 18.53 13.28 19.42 13.43 19.42C13.47 19.42 13.64 19.54 13.81 19.70C14.27 20.11 15.04 20.20 15.56 19.90ZM5.30 13.71C6.25 13.06 6.81 11.84 6.46 11.18C6.39 11.04 6.33 10.82 6.33 10.69C6.33 10.36 5.35 9.39 4.84 9.21C4.18 8.98 3.53 9.04 2.87 9.40C2.04 9.84 2.06 9.82 1.79 10.38C1.41 11.14 1.42 12.37 1.81 12.92C2.43 13.80 2.94 14.07 4.02 14.08L4.76 14.08L5.30 13.71ZM17.90 7.48C18.20 7.33 18.60 7.07 18.79 6.90C19.39 6.37 19.96 4.95 19.77 4.45C19.72 4.32 19.66 4.03 19.63 3.82C19.55 3.24 19.03 2.49 18.44 2.10C17.66 1.60 16.54 1.32 16.22 1.54C16.12 1.61 15.93 1.67 15.79 1.67C15.66 1.67 15.45 1.72 15.33 1.79C15.22 1.86 15.03 1.96 14.92 2.02C14.35 2.30 13.59 3.43 13.58 4.03C13.57 4.17 13.54 4.38 13.51 4.50C13.31 5.20 14.15 6.98 14.74 7.12C14.86 7.15 15.07 7.29 15.21 7.42C15.49 7.68 15.66 7.72 16.66 7.74C17.30 7.75 17.41 7.73 17.90 7.48Z\" /></svg>", "network": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 21.75 19.42\" width=\"21.75\" height=\"19.42\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M2.80 19.17L2.41 18.91L2.44 17.89C2.50 16.42 2.65 15.02 2.79 14.75C2.86 14.62 2.92 14.44 2.92 14.36C2.92 14.18 3.46 13.08 3.88 12.41C4.14 11.99 5.42 10.68 5.93 10.31C6.04 10.23 6.22 10.10 6.33 10.01C6.45 9.93 6.87 9.70 7.28 9.49C8.15 9.06 8.21 8.97 7.83 8.68C7.22 8.21 6.91 7.81 6.50 6.99L6.07 6.12L6.02 5.08C5.98 4.21 6.00 3.99 6.11 3.77C6.19 3.63 6.25 3.44 6.25 3.36C6.25 2.72 7.43 1.21 8.31 0.73C8.41 0.67 8.66 0.52 8.86 0.40C9.55 -0.02 11.50 -0.10 12.50 0.25C12.66 0.31 12.95 0.41 13.14 0.47C13.39 0.56 13.74 0.84 14.32 1.40C15.08 2.15 15.16 2.26 15.42 2.92C15.85 3.99 15.92 4.56 15.76 5.58C15.56 6.90 15.31 7.40 14.44 8.23C13.58 9.05 13.58 9.04 14.79 9.62C15.20 9.82 15.63 10.08 15.74 10.20C15.85 10.32 15.99 10.42 16.05 10.42C16.27 10.42 17.83 12.11 17.99 12.52C18.04 12.62 18.20 12.91 18.37 13.16C18.53 13.41 18.67 13.69 18.67 13.77C18.67 13.85 18.74 14.04 18.83 14.19C18.92 14.34 19.00 14.56 19.00 14.69C19.00 14.82 19.06 15.01 19.13 15.12C19.24 15.29 19.27 15.68 19.31 17.12L19.36 18.90L19.10 19.16L18.85 19.42L11.02 19.42L3.20 19.42L2.80 19.17ZM18.30 18.32C18.33 18.27 18.35 17.71 18.35 17.09C18.33 15.68 18.16 14.99 17.51 13.68C17.07 12.80 16.98 12.67 16.08 11.78C15.09 10.80 13.98 10.08 13.43 10.08C13.31 10.08 13.08 10.00 12.92 9.90C12.47 9.63 9.38 9.63 8.88 9.90C8.69 10.00 8.47 10.08 8.37 10.08C8.08 10.08 6.98 10.69 6.33 11.21C6.07 11.42 5.28 12.23 5.12 12.45C5.03 12.58 4.84 12.82 4.69 12.98C4.54 13.14 4.42 13.36 4.42 13.47C4.42 13.58 4.34 13.70 4.25 13.75C4.15 13.81 4.08 13.93 4.08 14.07C4.08 14.19 4.01 14.45 3.92 14.64C3.83 14.84 3.72 15.29 3.67 15.64C3.61 16.00 3.55 16.39 3.53 16.50C3.38 17.24 3.40 18.07 3.58 18.24L3.75 18.42L11.00 18.42C16.43 18.42 18.26 18.39 18.30 18.32ZM0.38 16.66C0.02 16.46 0.00 16.35 0.00 14.95C0.00 13.97 0.03 13.51 0.13 13.25C0.19 13.06 0.25 12.82 0.25 12.72C0.25 12.62 0.40 12.23 0.58 11.85C0.77 11.48 0.92 11.10 0.92 11.01C0.92 10.93 1.09 10.70 1.29 10.51C1.50 10.32 1.67 10.11 1.67 10.04C1.67 9.86 2.51 9.09 3.31 8.55C3.56 8.38 3.67 8.25 3.67 8.12C3.67 7.93 3.31 7.17 3.18 7.09C3.00 6.97 2.73 6.15 2.67 5.56C2.51 3.99 2.84 2.96 3.81 1.96C4.12 1.63 4.46 1.32 4.57 1.25C4.68 1.18 4.86 1.06 4.96 0.98C5.23 0.77 5.98 0.68 6.04 0.85C6.13 1.09 5.61 2.02 5.27 2.22C4.82 2.50 4.01 3.33 3.86 3.67C3.53 4.42 3.41 4.94 3.49 5.16C3.53 5.28 3.59 5.58 3.62 5.82C3.65 6.07 3.76 6.41 3.87 6.58C4.13 6.99 4.90 7.75 5.06 7.75C5.25 7.75 5.58 8.14 5.58 8.38C5.58 8.67 5.26 8.97 4.86 9.04C4.53 9.09 3.88 9.38 3.65 9.57C3.59 9.63 3.39 9.78 3.21 9.92C2.55 10.42 2.10 10.90 1.93 11.27C1.84 11.48 1.69 11.69 1.59 11.75C1.48 11.81 1.42 11.92 1.42 12.07C1.42 12.19 1.33 12.48 1.22 12.71C0.97 13.24 0.89 13.74 0.89 14.76C0.89 15.71 0.89 15.72 1.38 15.77C1.86 15.83 1.85 15.82 1.77 16.30L1.70 16.71L1.12 16.73C0.80 16.74 0.47 16.71 0.38 16.66ZM19.99 16.52C19.78 15.97 19.80 15.85 20.07 15.79C20.22 15.76 20.44 15.76 20.56 15.78C20.99 15.88 21.03 15.78 21.01 14.62C21.00 13.85 20.96 13.51 20.87 13.38C20.80 13.29 20.75 13.12 20.75 13.01C20.75 12.78 20.03 11.31 19.74 10.96C18.92 9.97 17.66 9.08 17.08 9.08C16.88 9.08 16.52 8.89 16.40 8.71C16.19 8.42 16.37 8.06 16.93 7.65C17.51 7.23 17.67 7.03 17.99 6.38C18.44 5.46 18.48 4.55 18.11 3.84C17.99 3.61 17.86 3.42 17.83 3.42C17.79 3.42 17.74 3.34 17.71 3.24C17.68 3.15 17.46 2.95 17.22 2.80C16.99 2.64 16.72 2.44 16.62 2.33C16.53 2.23 16.38 2.12 16.29 2.08C16.12 2.02 15.58 1.10 15.58 0.87C15.58 0.71 16.05 0.71 16.33 0.88C16.45 0.94 16.62 1.00 16.71 1.00C16.81 1.00 16.98 1.09 17.08 1.21C17.19 1.32 17.32 1.42 17.37 1.42C17.43 1.42 17.58 1.52 17.72 1.65C17.96 1.86 18.08 2.03 18.69 2.96C19.00 3.44 19.11 4.16 19.05 5.27C18.99 6.14 18.98 6.19 18.54 7.06C18.29 7.55 18.08 8.03 18.08 8.12C18.08 8.32 18.50 8.68 19.42 9.28C19.58 9.38 19.83 9.64 19.97 9.87C20.12 10.09 20.33 10.37 20.45 10.49C20.56 10.61 20.73 10.90 20.83 11.12C20.93 11.35 21.14 11.79 21.29 12.10C21.56 12.62 21.59 12.76 21.67 13.77C21.88 16.54 21.81 16.75 20.71 16.75C20.10 16.75 20.08 16.74 19.99 16.52ZM12.53 8.38C15.00 7.11 15.57 4.29 13.78 2.21C13.57 1.96 13.30 1.74 13.18 1.71C13.07 1.68 12.87 1.57 12.75 1.47C12.38 1.16 11.18 0.89 10.67 1.01C10.51 1.05 10.26 1.08 10.12 1.08C9.52 1.09 7.60 2.47 7.46 3.00C7.42 3.11 7.32 3.38 7.22 3.58C6.98 4.08 6.91 5.48 7.11 5.78C7.18 5.89 7.27 6.12 7.30 6.30C7.43 7.02 8.19 7.84 9.15 8.30C9.92 8.67 10.15 8.73 11.09 8.74C11.78 8.75 11.83 8.74 12.53 8.38Z\" /></svg>", "account": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 22.0 22.08\" width=\"22.0\" height=\"22.08\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M0.17 22.00C0.00 21.90 -0.00 18.82 0.16 18.51C0.22 18.41 0.31 18.15 0.37 17.93C0.60 17.10 0.98 16.21 1.15 16.07C1.21 16.01 1.31 15.84 1.38 15.68C1.45 15.52 1.64 15.23 1.81 15.04C1.98 14.85 2.23 14.53 2.36 14.34C2.50 14.14 2.76 13.87 2.96 13.72C3.15 13.58 3.48 13.32 3.69 13.14C4.15 12.76 5.92 11.83 6.20 11.83C6.48 11.83 6.64 11.63 6.49 11.44C6.32 11.23 6.23 11.17 6.04 11.17C5.74 11.17 4.25 9.62 3.91 8.98C3.76 8.67 3.58 8.33 3.52 8.23C3.47 8.13 3.42 7.94 3.42 7.81C3.42 7.68 3.36 7.49 3.29 7.38C3.05 7.02 3.02 5.40 3.24 4.79C3.34 4.52 3.42 4.20 3.42 4.08C3.42 3.96 3.49 3.76 3.58 3.64C3.67 3.53 3.75 3.38 3.75 3.32C3.75 3.26 3.90 3.00 4.08 2.74C4.27 2.48 4.42 2.23 4.42 2.18C4.42 2.05 5.90 0.89 6.39 0.64C6.63 0.52 6.94 0.42 7.07 0.42C7.20 0.42 7.36 0.36 7.41 0.30C7.78 -0.15 10.69 0.03 11.47 0.54C11.58 0.61 11.73 0.67 11.82 0.67C11.90 0.67 12.06 0.76 12.16 0.87C12.27 0.98 12.46 1.10 12.59 1.13C12.93 1.20 14.24 2.63 14.38 3.08C14.41 3.19 14.51 3.40 14.59 3.54C14.68 3.68 14.75 3.89 14.75 4.00C14.75 4.12 14.83 4.36 14.92 4.54C15.13 4.95 15.16 7.02 14.97 7.40C14.90 7.52 14.83 7.78 14.79 7.98C14.76 8.17 14.66 8.42 14.58 8.53C14.49 8.64 14.42 8.79 14.42 8.86C14.42 9.23 12.67 11.08 12.32 11.08C12.19 11.08 11.58 11.50 11.58 11.58C11.58 11.68 12.06 11.89 12.67 12.05C12.94 12.13 13.23 12.27 13.38 12.42C13.52 12.56 13.70 12.67 13.78 12.67C13.86 12.67 14.14 12.84 14.41 13.06C14.68 13.28 15.00 13.53 15.13 13.62C15.41 13.82 15.61 14.02 15.96 14.45C16.10 14.62 16.30 14.88 16.42 15.03C16.54 15.17 16.72 15.46 16.83 15.67C16.93 15.87 17.07 16.11 17.15 16.19C17.32 16.39 17.75 17.46 17.75 17.71C17.75 17.82 17.82 18.03 17.91 18.18C18.01 18.36 18.08 18.70 18.11 19.16C18.14 19.54 18.21 19.98 18.26 20.13C18.34 20.36 18.34 20.48 18.27 20.69C18.21 20.85 18.17 21.20 18.17 21.48C18.17 21.86 18.14 21.99 18.03 22.03C17.81 22.12 0.30 22.09 0.17 22.00ZM17.40 20.30C17.42 19.40 17.40 19.15 17.25 18.74C17.16 18.47 17.08 18.18 17.08 18.10C17.08 18.02 17.01 17.80 16.92 17.62C16.82 17.45 16.75 17.25 16.75 17.19C16.75 17.13 16.62 16.90 16.46 16.67C16.30 16.44 16.15 16.16 16.12 16.05C16.01 15.61 14.12 13.67 13.80 13.67C13.74 13.67 13.59 13.55 13.46 13.42C13.33 13.28 13.15 13.17 13.06 13.17C12.97 13.17 12.79 13.07 12.65 12.96C12.52 12.84 12.31 12.75 12.20 12.75C12.09 12.75 11.84 12.68 11.65 12.59C10.92 12.27 9.17 12.05 8.44 12.18C8.22 12.22 7.78 12.30 7.46 12.35C7.14 12.39 6.82 12.48 6.75 12.54C6.68 12.60 6.47 12.68 6.29 12.71C5.93 12.77 4.65 13.39 4.33 13.66C3.14 14.66 2.86 14.92 2.55 15.41C2.35 15.71 2.11 16.03 2.01 16.12C1.91 16.20 1.83 16.36 1.83 16.46C1.83 16.56 1.74 16.73 1.63 16.83C1.51 16.94 1.39 17.16 1.36 17.33C1.33 17.49 1.26 17.75 1.20 17.89C1.13 18.04 1.08 18.26 1.08 18.38C1.08 18.49 1.03 18.67 0.97 18.77C0.76 19.09 0.70 21.05 0.88 21.26C1.02 21.41 1.19 21.42 9.20 21.40L17.38 21.38L17.40 20.30ZM17.44 14.03C17.28 13.96 17.30 13.28 17.47 13.22C17.79 13.09 21.62 13.16 21.81 13.30C22.05 13.46 22.07 13.88 21.84 14.00C21.68 14.08 17.65 14.11 17.44 14.03ZM16.47 11.61C16.35 11.49 16.41 10.85 16.55 10.80C16.78 10.71 21.67 10.74 21.84 10.84C22.05 10.95 22.05 11.29 21.83 11.50C21.67 11.66 21.56 11.67 19.10 11.67C17.68 11.67 16.50 11.64 16.47 11.61ZM11.39 10.65C12.55 10.07 13.23 9.42 13.73 8.39C13.92 8.00 14.08 7.59 14.08 7.50C14.08 7.40 14.14 7.21 14.21 7.07C14.47 6.57 14.23 4.62 13.81 3.75C13.48 3.09 12.00 1.50 11.71 1.50C11.61 1.50 11.46 1.43 11.38 1.33C11.29 1.24 11.15 1.17 11.05 1.16C10.95 1.16 10.72 1.09 10.54 1.01C9.68 0.62 7.93 0.78 6.75 1.36C6.22 1.62 4.75 2.94 4.75 3.16C4.75 3.24 4.68 3.40 4.60 3.51C4.32 3.89 4.09 4.54 4.01 5.21C3.91 6.03 4.03 7.55 4.21 7.75C4.28 7.83 4.33 7.92 4.33 7.97C4.33 8.32 5.54 9.96 5.90 10.09C6.03 10.14 6.24 10.28 6.38 10.41C7.00 10.99 7.80 11.18 9.45 11.12L10.52 11.09L11.39 10.65ZM17.33 8.95C17.28 8.81 17.28 8.68 17.34 8.58C17.42 8.42 17.52 8.41 19.69 8.44L21.96 8.46L21.99 8.70C22.04 9.15 21.94 9.17 19.57 9.17L17.41 9.17L17.33 8.95Z\" /></svg>"};
Object.assign(SN_ICO, { plane: SN_TRACED.q_channel, wallet: SN_TRACED.q_withdraw, headset: SN_TRACED.q_service, qBr: SN_TRACED.q_recharge,
  msg: SN_TRACED.msg, wal: SN_TRACED.wal, rec: SN_TRACED.rec, dl: SN_TRACED.dl, pw: SN_TRACED.pw, out: SN_TRACED.out, chev: SN_TRACED.chev, planeW: SN_TRACED.plane_w, tick: SN_TRACED.tick, chip: SN_TRACED.chip, tray: SN_TRACED.tray, eyeOff: SN_TRACED.eye_off, personPlus: SN_TRACED.person_plus, lockFill: SN_TRACED.lock_fill, cart: SN_TRACED.cart, lockSoon: SN_TRACED.lock_soon, clock: SN_TRACED.clock, hot: SN_TRACED.hot, back: SN_TRACED.back, mail: SN_ICO.mail, globe: SN_TRACED.globe });
Object.assign(NAV_SVG, SN_NAV_TRACED);
// ==== END TRACED ICONS ====
// Home "Recharge" round icon: the same green disc as the traced one, but the letters are FCFA (Côte d'Ivoire's currency) instead of the Ethiopian Br.
Object.defineProperty(SN_ICO, 'qBr', { configurable: true, enumerable: true, get(){ return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="1.84 -0.50 52.66 52.66" width="52.7" height="52.7"><circle cx="28.17" cy="25.83" r="26.33" fill="#21b35e"/><text x="28.17" y="32.4" text-anchor="middle" font-family="Poppins,Segoe UI,Arial,sans-serif" font-weight="700" font-size="14.6" fill="#fff" letter-spacing="-.5">'+esc(cur())+'</text></svg>'; } });


// ═══════════════════════════════════════════════════════════════════════════
// PICTURES: every place that shows replaceable art (list: IMAGE-SLOTS.md, server side: art.js).
// The owner uploads a picture per place, per country, in the admin panel (Pictures tab). The app asks /public/choco-images for the list
// (a few hundred bytes: one address per uploaded picture, each with its pixel size and a version in the address). Where nothing is uploaded the
// built-in artwork (art/<file>.svg) shows, so nothing is ever blank.
//   artInfo(slot)               -> { url, w, h, v } | null
//   artImg(slot, builtin, o)    -> an <img> for that place (uploaded picture or art/<builtin>), with width/height so the page never jumps
// The list is kept in the browser per country, so a repeat visit paints the owner's pictures on the very first frame (the pictures themselves are
// cached for a year by address; a new upload is a new address).
// ═══════════════════════════════════════════════════════════════════════════
function artKey(){ return 'choco_art_v2_' + ((typeof REGION !== 'undefined' && REGION && REGION.key) || 'x'); }
function artInfo(slot){
  const a = STATE.art && STATE.art[slot];
  return a && typeof a.url === 'string' && /^https?:\/\//.test(a.url) ? a : null;
}
// What to preload / show for a place: the uploaded address or the built-in file
function artSrc(slot, builtin){ const a = artInfo(slot); return a ? a.url : 'art/' + builtin; }
function artImg(slot, builtin, o){
  o = o || {}; const a = artInfo(slot), w = a ? a.w : o.w, h = a ? a.h : o.h;
  return '<img' + (o.cls ? ' class="' + o.cls + '"' : '') + ' src="' + uiEscAttr(a ? a.url : 'art/' + builtin) + '" alt="' + uiEscAttr(o.alt || '') + '"' + (w && h ? ' width="' + w + '" height="' + h + '"' : '') +
    ' decoding="async"' + (o.lazy ? ' loading="lazy"' : '') + (o.high ? ' fetchpriority="high"' : '') + (o.style ? ' style="' + o.style + '"' : '') + (a ? ' data-art="' + slot + '"' : '') + '>';
}
// the picture as a CSS background value, safe inside a double-quoted style="" attribute (announcement sheet)
function artCssUrl(slot){ const a = artInfo(slot); return a ? "url('" + uiEscAttr(a.url.replace(/['\\()\s]/g, c => '%' + c.charCodeAt(0).toString(16))) + "')" : ''; }
function artLoadCached(){
  try {
    const j = JSON.parse(localStorage.getItem(artKey()) || 'null');
    if (j && typeof j === 'object' && j.art) { STATE.art = j.art; STATE.images = { brand: j.brand || null }; } else STATE.art = STATE.art || {};
    STATE.brandLogo = artInfo('logo') ? STATE.art.logo.url : null;
  } catch (_) { STATE.art = STATE.art || {}; }
}
// A fresh list from the server. Repaints what is on screen only when something really changed.
function artSet(listing){
  const next = (listing && typeof listing.art === 'object' && listing.art) || {}, brand = (listing && listing.brand) || null, was = JSON.stringify([STATE.art || {}, (STATE.images && STATE.images.brand) || null]), now = JSON.stringify([next, brand]);
  STATE.images = listing || {}; STATE.art = next; STATE.brandLogo = artInfo('logo') ? next.logo.url : null;
  try { localStorage.setItem(artKey(), JSON.stringify({ art: next, brand })); } catch (_) {}
  artApplyStatic();
  return was !== now;
}
// The browser's own pictures of the app: tab icon, iPhone home-screen icon and the manifest the installed app is built from. The owner's logo (this country's, else the
// shared one) replaces the built-in C in all of them; the version in the address makes a phone fetch the new one at once. Nothing uploaded: the shipped files stay.
function artApplyHead(){
  try {
    const br = STATE.images && STATE.images.brand, ready = !!(br && br.ready), v = ready ? String(br.v) : '', rk = (REGION && REGION.key) || '';
    const q = '?region=' + encodeURIComponent(rk) + '&v=' + encodeURIComponent(v), base = (typeof API_BASE === 'string' ? API_BASE : '') + '/public/brand/';
    const set = (sel, attrs) => { document.querySelectorAll(sel).forEach(l => { if (!l.dataset.orig) l.dataset.orig = l.getAttribute('href'); l.setAttribute('href', ready ? base + attrs + q : l.dataset.orig); }); };
    set('link[rel="icon"]', 'favicon.png'); set('link[rel="apple-touch-icon"]', 'apple-touch-icon.png');
    document.querySelectorAll('link[rel="manifest"]').forEach(l => { if (!l.dataset.orig) l.dataset.orig = l.getAttribute('href'); const want = rk ? '/manifest.json?region=' + encodeURIComponent(rk) + '&v=' + encodeURIComponent(v || '0') : l.dataset.orig; if (l.getAttribute('href') !== want) l.setAttribute('href', want); });
  } catch (_) {}
}
// Static pieces of the page (loading ring, boot screen, sign-in pages, centre button of the bottom bar) are marked data-art-logo / data-art-lockup in index.html.
function artApplyStatic(){
  artApplyHead();
  try {
    const a = artInfo('logo'), nm = (typeof brandName === 'function' ? brandName() : 'Choco');
    document.querySelectorAll('img[data-art-logo]').forEach(im => {
      if (!im.dataset.orig) im.dataset.orig = im.getAttribute('src');
      if (a) { if (im.getAttribute('src') !== a.url) im.setAttribute('src', a.url); im.classList.add('art-logo'); } else { if (im.getAttribute('src') !== im.dataset.orig) im.setAttribute('src', im.dataset.orig); im.classList.remove('art-logo'); }
    });
    const ah = document.getElementById('authHero'), ax = artInfo('authhero');
    if (ah) { ah.classList.toggle('has-art', !!ax); if (ax) ah.style.setProperty('--auth-art', "url('" + ax.url.replace(/['\\()\s]/g, c => '%' + c.charCodeAt(0).toString(16)) + "')"); else ah.style.removeProperty('--auth-art');
      // the two sliders in the panel (Banners -> sign-in background): opacity 0-100 and softness 0-40 px, both default to "as uploaded"
      const st = STATE.settings || {}, op = Number(st.authHeroOpacity), bl = Number(st.authHeroBlur);
      ah.style.setProperty('--auth-art-op', String(op >= 0 && op <= 100 ? op / 100 : 1)); ah.style.setProperty('--auth-art-blur', (bl > 0 && bl <= 40 ? bl : 0) + 'px'); }
    document.querySelectorAll('img[data-art-lockup]').forEach(im => {
      let w = im.nextElementSibling; if (!(w && w.classList.contains('brandlock'))) { im.insertAdjacentHTML('afterend', artLockupHtml(im.getAttribute('data-art-lockup') === 'light')); w = im.nextElementSibling; }
      w.hidden = !a; im.hidden = !!a; if (a) { w.querySelector('img').setAttribute('src', a.url); w.querySelector('b').textContent = nm; }
    });
  } catch (_) {}
}
function artLockupHtml(light){
  const a = artInfo('logo'), nm = (typeof brandName === 'function' ? brandName() : 'Choco');
  return '<span class="brandlock' + (light ? ' light' : '') + '"' + (a ? '' : ' hidden') + '><img class="art-logo" src="' + (a ? uiEscAttr(a.url) : 'art/logo-mark.svg') + '" alt="" width="30" height="30" decoding="async"><b data-no-i18n>' + esc(nm) + '</b></span>';
}
// A list from the network: fetched with everything else at boot (it is tiny), and again when the country changes.
async function loadArt(force){
  if (!force && dataFresh('art', 30000)) return true;
  const r = await api('/public/choco-images');
  if (r && r.status === 'success') { DATA.at.art = Date.now(); const changed = artSet(r); if (changed) { try { artRepaint(); } catch (_) {} } return true; }
  return false;
}
// Repaint the page on screen after the list changed (never a page with a form on it: typed text would be lost)
var ART_NO_REPAINT = ['deposit', 'withdraw', 'pinset', 'changepw', 'bank', 'profileedit', 'giftcode'];
function artRepaint(){ if (typeof UI !== 'undefined' && UI.cur && ART_NO_REPAINT.indexOf(UI.cur) < 0 && !(UI.sheets && UI.sheets.length) && !UI.dialog) uiRepaint(true); }

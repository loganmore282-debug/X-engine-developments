'use strict';
// In-page audit used by the QA scripts: returns what is wrong with the CURRENT screen (overflow, clipping, small tap targets, labels, blurry images,
// wrong language, contrast). Pure DOM measurements; call `await page.evaluate(AUDIT, {lang:'en'|'fr', dpr})`.
const AUDIT = (opt) => {
  const out = { overflowX: 0, wide: [], clipped: [], small: [], noname: [], noalt: [], blurry: [], lang: [], contrast: [], zeroImg: [], inputsNoLabel: [], textSmall: [] };
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const de = document.documentElement;
  out.overflowX = Math.max(de.scrollWidth, document.body.scrollWidth) - vw;
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false; for (let e = el; e && e !== document.body; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden') return false; } return true; };
  const sel = el => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; else if (el.className && typeof el.className === 'string') s += '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.'); const tx = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24); return s + (tx ? '["' + tx + '"]' : ''); };
  const inScrollX = el => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if ((o === 'auto' || o === 'scroll' || o === 'hidden') && e.scrollWidth > e.clientWidth + 1 && e.getBoundingClientRect().right <= vw + 1) return true; } return false; };
  const all = Array.from(document.querySelectorAll('body *')).filter(e => !e.closest('svg') || e.tagName === 'svg');
  // elements that stick out of the screen on the right / left
  for (const el of all) {
    if (!vis(el)) continue; if (el.closest('#backdrop,.sheet:not(.show),.dialog:not(.show),#toast:not(.show),#sheetHost>*:not(.show)')) continue;
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 1 || r.left < -1) && !inScrollX(el) && !el.closest('.hero-track,.hero,#bgTop,.bg-top,[data-nowrap-scroll],.wheel,.wheel-wrap,.swirl,.fab-wrap')) out.wide.push(sel(el) + ' L' + Math.round(r.left) + ' R' + Math.round(r.right));
    // text clipped by its own box (overflow hidden/clip and scrollWidth > clientWidth)
    const cs = getComputedStyle(el);
    if (el.children.length === 0 && (el.textContent || '').trim() && cs.textOverflow !== 'ellipsis' && (cs.overflow === 'hidden' || cs.overflowX === 'hidden') && el.scrollWidth > el.clientWidth + 2) out.clipped.push(sel(el) + ' sw' + el.scrollWidth + ' cw' + el.clientWidth);
    // text spilling out of its parent card
    if (el.children.length === 0 && (el.textContent || '').trim() && el.parentElement) { const pr = el.parentElement.getBoundingClientRect(), pc = getComputedStyle(el.parentElement); if ((pc.overflow === 'hidden' || pc.overflowX === 'hidden') && (r.right > pr.right + 2 || r.left < pr.left - 2) && cs.position !== 'absolute') out.clipped.push('spill ' + sel(el) + ' in ' + sel(el.parentElement)); }
    if (el.children.length === 0 && (el.textContent || '').trim() && parseFloat(cs.fontSize) < 9) out.textSmall.push(sel(el) + ' ' + cs.fontSize);
  }
  // tap targets
  const tapSel = 'a[href],button,[onclick],[role=button],[role=checkbox],[role=switch],[role=tab],input:not([type=hidden]),select,textarea,[tabindex]:not([tabindex="-1"]),label[for]';
  const seen = new Set();
  for (const el of document.querySelectorAll(tapSel)) {
    if (!vis(el) || el.disabled) continue; if (el.closest('#backdrop,.sheet:not(.show),.dialog:not(.show),#sheetHost>*:not(.show)')) continue;
    if (el.closest('.hero-dots')) continue;
    let r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > vh + 4000) continue;
    // a link inside a bigger tappable parent is covered by the parent
    const p = el.parentElement && el.parentElement.closest(tapSel); if (p && p !== el) { const pr = p.getBoundingClientRect(); if (pr.width >= 40 && pr.height >= 40 && el.tagName !== 'INPUT') continue; }
    const cs = getComputedStyle(el);
    if (cs.display === 'inline' && el.tagName === 'A' && el.closest('p,span,li,label,.help-txt,.muted')) { /* inline text link: measure the line box */ }
    if (r.width < 40 || r.height < 40) { const k = sel(el); if (!seen.has(k)) { seen.add(k); out.small.push(k + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); } }
  }
  // accessible names
  const nameOf = el => (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('aria-labelledby') || el.innerText || el.textContent || '').trim() || (el.querySelector && el.querySelector('img[alt]:not([alt=""])') ? 'img' : '') || (el.value && el.tagName === 'INPUT' && /button|submit/.test(el.type) ? el.value : '');
  for (const el of document.querySelectorAll('a[href],button,[role=button],[role=checkbox],[role=switch]')) { if (!vis(el)) continue; if (!nameOf(el)) out.noname.push(sel(el)); }
  for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=submit]),select,textarea')) {
    if (!vis(el)) continue; const id = el.id; const lab = id && document.querySelector('label[for="' + id + '"]'); const wrap = el.closest('label');
    if (!(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (lab && lab.textContent.trim()) || (wrap && wrap.textContent.trim()) || el.getAttribute('title'))) out.inputsNoLabel.push(sel(el) + (el.placeholder ? ' ph="' + el.placeholder + '"' : ''));
  }
  for (const im of document.querySelectorAll('img')) {
    if (!vis(im)) continue;
    if (!im.hasAttribute('alt')) out.noalt.push(sel(im) + ' ' + (im.getAttribute('src') || '').slice(0, 40));
    if (im.complete && im.naturalWidth === 0) out.zeroImg.push((im.getAttribute('src') || '').slice(0, 60));
    const r = im.getBoundingClientRect(), src = im.currentSrc || im.src || ''; const dpr = opt.dpr || devicePixelRatio || 1;
    if (im.naturalWidth && !/\.svg(\?|$)|^data:image\/svg/.test(src) && r.width > 8 && im.naturalWidth < r.width * dpr * 0.9) out.blurry.push(sel(im) + ' natural ' + im.naturalWidth + ' < ' + Math.round(r.width * dpr) + ' (css ' + Math.round(r.width) + ' x dpr ' + dpr + ')');
  }
  // background-image rasters
  for (const el of all) { if (!vis(el)) continue; const bg = getComputedStyle(el).backgroundImage; const m = bg && bg.match(/url\("?([^")]+)"?\)/); if (m && !/\.svg|svg\+xml/.test(m[1])) { out.bgImgs = out.bgImgs || []; if (out.bgImgs.length < 20) out.bgImgs.push(sel(el) + ' ' + m[1].slice(0, 50)); } }
  // language leaks
  const EN = /\b(the|your|you|and|with|have|has|not|please|from|will|this|that|are|was|for|of to|enter|select|choose|cancel|confirm|save|loading|back|next|today|yesterday|ago|days|balance|withdraw|deposit|wallet|team|orders?|shop|buy|claim|invite|code|points|history|settings|password|phone|number|reward|rewards|join|share|copy|copied|failed|success|error|try again|no data|view|all|active|finished|available|daily|weekly|monthly|annual|salary|level|continue|submit|done|close|search|help|support|about|rules|terms|privacy|log ?out|log ?in|sign ?(in|up)|account|profile|name|edit|delete|remove|add|new|more|less|show|hide|total|amount|fee|net|minimum|maximum)\b/i;
  const FR = /\b(le|la|les|des|du|une|votre|vos|vous|pour|avec|est|pas|sont|dans|sur|mon|mes|compte|solde|retrait|dépôt|mot de passe|téléphone|connexion|inscription|bienvenue|annuler|confirmer|enregistrer|chargement|aujourd'hui|hier|jours|équipe|commandes?|boutique|acheter|récompenses?|inviter|copier|copié|échec|erreur|réessayer|voir|tous|actifs?|terminés?|disponible|quotidien|hebdomadaire|mensuel|annuel|salaire|niveau|continuer|fermer|rechercher|aide|assistance|règles|conditions|confidentialité|déconnexion|profil|nom|modifier|supprimer|ajouter|nouveau|plus|moins|afficher|masquer|montant|frais|minimum|maximum)\b/i;
  const bad = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n; while ((n = walker.nextNode())) {
    const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t.length < 3) continue; const pe = n.parentElement; if (!pe || /SCRIPT|STYLE|NOSCRIPT/.test(pe.tagName) || !vis(pe) || pe.closest('[data-no-i18n]')) continue;
    if (pe.closest('#sheetHost>*:not(.show),.dialog:not(.show)')) continue;
    if (opt.lang === 'fr' && EN.test(t) && !FR.test(t)) bad.push(t.slice(0, 70)); if (opt.lang === 'en' && FR.test(t) && !EN.test(t)) bad.push(t.slice(0, 70));
  }
  out.lang = Array.from(new Set(bad)).slice(0, 25);
  // contrast of text vs flat background
  const lum = c => { const a = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; const p = parse(cs.backgroundColor); if (p && p.a > 0.9) return p.c; } return [255, 255, 255]; };
  const cseen = new Set();
  for (const el of all) {
    if (!vis(el) || el.children.length || !(el.textContent || '').trim()) continue; if (el.closest('#sheetHost>*:not(.show),.dialog:not(.show)')) continue;
    const cs = getComputedStyle(el), fg = parse(cs.color), bg = bgOf(el); if (!fg || !bg || fg.a < 0.9) continue;
    const L1 = lum(fg.c), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const fs = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
    const need = (fs >= 24 || (fs >= 18.66 && bold)) ? 3 : 4.5;
    if (ratio < need) { const k = sel(el) + ' ' + ratio.toFixed(2); if (!cseen.has(sel(el))) { cseen.add(sel(el)); out.contrast.push(k + ' (' + cs.color + ' on rgb(' + bg.join(',') + '), ' + fs + 'px)'); } }
  }
  out.scrollH = document.documentElement.scrollHeight;
  return out;
};
module.exports = { AUDIT };

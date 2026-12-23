'use strict';
// GREEN THEME, MEMBER APP: the brand is a fresh LIGHT GREEN (primary #3ddc84, rich end #2ec978, deep text green #0a7d48 / #0b6b3d, dark ink #052e1b on
// every light-green fill). The old brand red (#e5231d / #e21b2a family and its tints) must be gone from the member app's source, its built page, its
// manifest, its worker, the server pages members see and the icons. ONLY semantic reds (errors, failed / negative, warnings that mean danger) may stay,
// and each one is listed below, rule by rule, with the reason. Also checks the contrast of the text placed on the brand colours, the theme-colour wiring,
// that the app icons are green, and that the worker cache name was bumped past the red release (v474).
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const R = f => path.join(__dirname, f);
const strip = t => t.replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
const css = strip(fs.readFileSync(R('user-src/index.html'), 'utf8'));
const mod = fs.readFileSync(R('user-src/original_module.js'), 'utf8');
const built = fs.readFileSync(R('user/index.html'), 'utf8');

// ---- colour helpers
const rgbOf = tok => { if (tok[0] === '#') { let h = tok.slice(1); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); } const m = tok.match(/\d+(?:\.\d+)?/g); return [+m[0], +m[1], +m[2]]; };
function hsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return { h, s: mx ? d / mx : 0, v: mx, d }; }
const isRed = tok => { const [r, g, b] = rgbOf(tok); const x = hsv(r, g, b); return (x.h >= 335 || x.h <= 28) && x.d > 0.04 && x.v > 0.45 && (x.s > 0.4 || (x.s > 0.06 && x.v > 0.9)); };
const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a, b) => { const la = lum(rgbOf(a)), lb = lum(rgbOf(b)); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

// ---- 1. the old brand reds are banned everywhere a member can see them
const BRAND_REDS = ['#e21b2a', '#e5231d', '#d9251d', '#d92b26', '#d9202a', '#e8453b', '#e8503f', '#c9161d', '#c4121e', '#b0332f', '#e4231c', '#e0211f', '#f03028', '#ef2d27', '#ee2c27', '#d71e1a', '#e5231f', 'rgba(226,27,42', 'rgba(229,35,29', 'rgba(229, 35, 29', 'rgba(228,35,28', 'rgba(224,36,27'];
const files = {
  'user-src/index.html': css, 'user-src/original_module.js': mod, 'user/index.html': strip(built), 'user/share.html': strip(fs.readFileSync(R('user/share.html'), 'utf8')),
  'user/manifest.json': fs.readFileSync(R('user/manifest.json'), 'utf8'), 'user/sw.js': fs.readFileSync(R('user/sw.js'), 'utf8'), 'server.js': fs.readFileSync(R('server.js'), 'utf8'), 'captcha.js': fs.readFileSync(R('captcha.js'), 'utf8'),
};
for (const [name, txt] of Object.entries(files)) for (const r of BRAND_REDS) ok(!txt.toLowerCase().includes(r), name + ' still contains the old brand red ' + r);

// ---- 2. every other red-hued colour literal in the member CSS must sit in a rule on this allow-list (selector fragment -> why it is a SEMANTIC red)
const SEMANTIC_RED = {
  '.notify-ic': 'the circled cross of an error notice (failed sign-in, could not reach the server); the success tick next to it is green',
  '.pa-err': 'the red validation line under the phone box ("Please enter a 9 digit phone number")',
  '.pin-warn': 'the wrong-code line of the Trade Password / authenticator box',
  '.pt-pwerr': 'the error line under the password forms',
  '.pt-noprod.bad': 'the "failed to load products" message',
  '.pt-rec .m em.bad': 'the Failed / Rejected status word in the balance records',
  '.pt-rec .a.out': 'money going out (purchases, withdrawals): a negative amount',
  '.mpf-remind': 'the "send exactly the order amount" reminder box on the payment page: a loss-of-money warning',
  '.mpf-note': 'the "do not save the account number" warning box on the payment page: a loss-of-money warning',
};
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));
const seenSemantic = new Set(); let redTokens = 0;
const literal = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)/g;
for (const { sel, body } of rules) for (const d of body.split(';')) {
  const prop = d.split(':')[0].trim();
  if (prop === '--v-bad') { seenSemantic.add('--v-bad'); continue; }   // :root token for "bad" (failed) states, kept red
  for (const tok of (d.match(literal) || [])) if (isRed(tok)) { redTokens++; const key = Object.keys(SEMANTIC_RED).find(k => sel.includes(k)); ok(key, 'unexpected red colour ' + tok + ' in "' + sel.slice(-60) + '" { ' + d.trim().slice(0, 80) + ' } (not on the semantic-red allow-list)'); seenSemantic.add(key); }
}
ok(seenSemantic.size >= 6, 'the semantic reds (errors, failed, negative, warnings) are still red: ' + [...seenSemantic].join(' | '));
ok(!/\bred\b/i.test(css.replace(/(?:^|[;{\s])(?:content|font-family)\s*:[^;}]*/gi, '')), 'no named "red" colour in the member CSS');
ok(!(mod.match(literal) || []).some(isRed), 'original_module.js has no red colour literal');

// ---- 3. brand tokens and the contrast of the text placed on them (WCAG AA: 4.5 body text, 3 large text / icons)
const PRIMARY = '#3ddc84', RICH = '#2ec978', DEEP = '#0a7d48', DEEPER = '#0b6b3d', INK = '#052e1b', TINT = '#e8faf0', PAGE = '#f4f5fb', WHITE = '#ffffff';
ok(/--mg-green:#3ddc84/.test(css) && /--mg-green-2:#2ec978/.test(css) && /--pt-green:#3ddc84/.test(css) && /--pt-green-d:#2ec978/.test(css) && /--snow-wine:#0a7d48/.test(css), 'the brand tokens carry the light-green family');
const C = (a, b) => Math.round(contrast(a, b) * 100) / 100;
ok(C(INK, PRIMARY) >= 7, 'dark ink on the primary green is AAA: ' + C(INK, PRIMARY));
ok(C(INK, RICH) >= 6, 'dark ink on the rich green is AAA-ish: ' + C(INK, RICH));
ok(C(DEEP, WHITE) >= 4.5 && C(DEEP, PAGE) >= 4.5 && C(DEEP, TINT) >= 4.5, 'deep green text on white / page / tint is AA: ' + [C(DEEP, WHITE), C(DEEP, PAGE), C(DEEP, TINT)]);
ok(C(DEEPER, WHITE) >= 6 && C(DEEPER, TINT) >= 6, 'darker deep green text is AA+: ' + [C(DEEPER, WHITE), C(DEEPER, TINT)]);
ok(C(WHITE, DEEP) >= 4.5, 'white on the deep green (running badge, deposit chip) is AA: ' + C(WHITE, DEEP));
// the text that sits on a light-green fill is the ink, never white
const rule = s => rules.filter(r => r.sel === s || r.sel.endsWith('} ' + s)).map(r => r.body).join(';');
for (const [s, why] of [['.pt-head,.sheet-head', 'the page title bar'], ['.pt-tier header', 'the tier bar'], ['.pt-buy', 'the BUY button'], ['.pt-logout', 'the log out button'], ['.pa-btn', 'the LOGIN / REGISTER button'], ['.primary-button', 'primary buttons'], ['.pt-mid b', 'the phone number on the My banner'], ['.pt-claim button', 'the claim OK button'], ['.pt-win button', 'the gift Collect button'], ['.mpf-submit', 'the payment Submit button']]) {
  const b = rule(s); const col = (b.match(/(?:^|;)\s*color:\s*([^;]+)/g) || []).map(x => x.split(':')[1].trim()); ok(col.length && col.every(c => c.toLowerCase() === INK), why + ' (' + s + ') uses the dark ink, got ' + col.join(','));
}
ok(/\.sheet-head h2\{[^}]*color:#052e1b/.test(css), 'sheet titles are ink on the light-green bar');
ok(/<path d="M15 5l-7 7 7 7" fill="none" stroke="#052e1b"/.test(fs.readFileSync(R('user-src/index.html'), 'utf8')), 'the back chevron on the light-green bar is ink');

// ---- 4. theme colour: the status bar must equal the page (the comment in index.html), manifest in step
const idx = fs.readFileSync(R('user-src/index.html'), 'utf8'), man = JSON.parse(fs.readFileSync(R('user/manifest.json'), 'utf8'));
const theme = (idx.match(/<meta name="theme-color" content="(#[0-9a-fA-F]{6})"/) || [])[1];
ok(theme && theme.toLowerCase() === PAGE && man.theme_color.toLowerCase() === PAGE && man.background_color.toLowerCase() === PAGE, 'theme-color, manifest theme_color and background_color are the page colour ' + PAGE + ' (the header is not a status-bar-coloured band)');

// ---- 5. the worker cache moved past the red release
const cache = +(files['user/sw.js'].match(/potato-shell-v(\d+)/) || [])[1];
ok(cache >= 475, 'sw.js cache is potato-shell-v475 or later, got v' + cache);

// ---- 6. the icons are green (dominant hue of the coloured pixels), same size, not red
// a small PNG reader (8-bit RGB / RGBA, not interlaced) so the test needs no image package
function readPng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8); if (type === 'IHDR') { w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); ct = buf[p + 17]; ok(buf[p + 16] === 8 && buf[p + 20] === 0, 'icon is 8-bit and not interlaced'); } if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len)); p += 12 + len; }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0; ok(bpp > 0, 'icon is RGB or RGBA');
  const raw = require('zlib').inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) { const f = raw[y * (stride + 1)], row = y * stride; for (let x = 0; x < stride; x++) { const v = raw[y * (stride + 1) + 1 + x], a = x >= bpp ? out[row + x - bpp] : 0, b = y ? out[row - stride + x] : 0, c = x >= bpp && y ? out[row - stride + x - bpp] : 0;
    const pr = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (() => { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })(); out[row + x] = (v + pr) & 255; } }
  return { w, h, bpp, data: out };
}
for (const [f, size] of [['user/icon-192.png', 192], ['user/icon-512.png', 512]]) {
  const img = readPng(fs.readFileSync(R(f))); ok(img.w === size && img.h === size, f + ' is ' + size + ' px');
  let g = 0, r = 0, c = 0; for (let i = 0; i < img.data.length; i += img.bpp) { const x = hsv(img.data[i], img.data[i + 1], img.data[i + 2]); if (x.s > 0.25 && x.v > 0.25) { c++; if (x.h >= 90 && x.h <= 170) g++; if (x.h >= 335 || x.h <= 25) r++; } }
  ok(c > img.w * img.h * 0.5 && g / c > 0.95 && r / c < 0.01, f + ' is green: ' + Math.round(g / c * 100) + '% of its coloured pixels green, ' + Math.round(r / c * 100) + '% red');
}
console.log('PASS: member app is light green; only the listed semantic reds remain (' + n + ' checks, ' + redTokens + ' semantic red colour literals)');

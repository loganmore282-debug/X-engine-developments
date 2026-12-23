'use strict';
// GREEN THEME, ADMIN PANEL: the brand is light green; the old brand red must be gone from the panel's source, its built
// page, its manifest and its icons. Only SEMANTIC reds (reject / delete / danger zone / errors / negative amounts) may stay,
// and each one is listed below with the reason. Also checks the brand tokens, the contrast of the text placed on them,
// that the admin icons are green, and that the service worker cache name was bumped past the red release (v191).
const fs = require('fs'), path = require('path'), zlib = require('zlib'), assert = require('node:assert/strict');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const R = f => path.join(__dirname, f);
const src = fs.readFileSync(R('admin-src/index.html'), 'utf8').replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g, '');

// ---- 1. the old brand reds are banned everywhere (source, built page, manifest, worker)
const BRAND_REDS = ['#e5231d', '#c9161d', '#e21b2a', '#d9251d', '#d92b26', '#d9202a', '#e8453b', '#e8503f', 'rgba(229,35,29', 'rgba(229, 35, 29'];
const built = fs.readFileSync(R('admin/index.html'), 'utf8');
for (const [name, txt] of [['admin-src/index.html', src], ['admin/index.html', built], ['admin/manifest.json', fs.readFileSync(R('admin/manifest.json'), 'utf8')], ['admin/sw.js', fs.readFileSync(R('admin/sw.js'), 'utf8')]]) {
  for (const r of BRAND_REDS) ok(!txt.toLowerCase().includes(r), name + ' still contains the old brand red ' + r);
}

// ---- 2. any other red-hued colour literal must be on the explicit semantic-red allow-list
const SEMANTIC_RED = {
  '#d1293e': '--danger: Reject, Delete, Ban, errors, negative amounts, the red count badge',
  'rgba(209,41,62,.1)': '--danger-bg: the tint behind danger pills',
  '#c62828': 'Danger zone heading and the reset-database error text',
  '#e7b4b4': 'Danger zone border / warning box border',
  '#fdecea': 'Danger zone "unfinished money" warning box',
  '#c0392b': 'invalid payment-reference prefix message',
};
function isRed(hex) {
  let h = hex.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return false;
  let hue = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hue *= 60;
  return (hue >= 335 || hue <= 22) && d / mx > 0.4 && mx > 0.35;
}
const reds = new Set((src.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || []).filter(isRed).map(s => s.toLowerCase()));
for (const r of reds) ok(Object.prototype.hasOwnProperty.call(SEMANTIC_RED, r), 'unexpected red colour ' + r + ' in admin-src/index.html (not on the semantic-red allow-list)');
for (const m of src.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
  const hex = '#' + [1, 2, 3].map(i => (+m[i]).toString(16).padStart(2, '0')).join('');
  if (isRed(hex)) ok(Object.keys(SEMANTIC_RED).some(k => m[0].replace(/\s/g, '').startsWith(k.split(',.')[0].replace(/\s/g, ''))), 'unexpected red rgba ' + m[0]);
}

// ---- 3. brand tokens and contrast
const tok = k => (src.match(new RegExp('--' + k + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1];
const EXPECT = { brand: '#34c77b', 'brand-2': '#4fe39a', 'brand-deep': '#1f9d5c', 'brand-tint': '#e7faf0', 'on-brand': '#0b3d24', 'brand-strong': '#17804a' };
for (const [k, v] of Object.entries(EXPECT)) ok((tok(k) || '').toLowerCase() === v, '--' + k + ' should be ' + v + ', is ' + tok(k));
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
ok(cr(EXPECT['on-brand'], EXPECT.brand) >= 4.5, 'on-brand text on --brand needs 4.5:1');
ok(cr(EXPECT['on-brand'], EXPECT['brand-2']) >= 4.5, 'on-brand text on --brand-2 needs 4.5:1');
ok(cr('#ffffff', EXPECT['brand-strong']) >= 4.5, 'white on --brand-strong needs 4.5:1');
ok(cr(EXPECT['brand-strong'], EXPECT['brand-tint']) >= 4.5, '--brand-strong on --brand-tint needs 4.5:1');
ok(/--ok:#17804a/.test(src), 'the Approve / success colour is the AA-safe deep green');
ok(/\.btn\.danger\{background:var\(--danger\)/.test(src), 'destructive buttons stay red');
ok(/\.tab\.active\{background:var\(--brand\)/.test(src), 'the active tab is brand green');
ok(/<meta name="theme-color" content="#34c77b">/.test(src) && /<meta name="theme-color" content="#34c77b">/.test(built), 'theme-color meta is brand green (source and built)');
ok(JSON.parse(fs.readFileSync(R('admin/manifest.json'), 'utf8')).theme_color === '#34c77b', 'manifest theme_color is brand green');
ok(!/var\(--gold/.test(src), 'no leftover --gold tokens (they used to carry the red)');

// ---- 4. the icons are green (dominant hue 120-175) and the cache name moved on
function pngPixels(file) {   // minimal PNG decoder (8-bit RGB/RGBA, non-interlaced), no dependencies
  const b = fs.readFileSync(file); let p = 8, w, h, ct, idat = [];
  while (p < b.length) { const len = b.readUInt32BE(p), t = b.toString('ascii', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; assert.equal(d[8], 8); assert.equal(d[12], 0); } if (t === 'IDAT') idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * bpp), st = w * bpp;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], row = raw.subarray(y * (st + 1) + 1, (y + 1) * (st + 1)), o = y * st;
    for (let x = 0; x < st; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, u = y ? out[o - st + x] : 0, c = x >= bpp && y ? out[o - st + x - bpp] : 0; let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1; else if (f === 4) { const pp = a + u - c, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      out[o + x] = v & 255;
    }
  }
  return { w, h, bpp, px: out };
}
for (const f of ['admin/icon-192.png', 'admin/icon-512.png']) {
  const { w, h, bpp, px } = pngPixels(R(f)); const hist = new Array(36).fill(0); let coloured = 0, redish = 0;
  for (let i = 0; i < w * h; i++) {
    const r = px[i * bpp] / 255, g = px[i * bpp + 1] / 255, b = px[i * bpp + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < .15) continue;
    let hue = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hue *= 60; coloured++; hist[Math.floor(hue / 10) % 36]++; if (hue >= 335 || hue <= 22) redish++;
  }
  const best = hist.indexOf(Math.max(...hist)) * 10;
  ok(coloured > w * h * .4, f + ' has a coloured tile');
  ok(best >= 120 && best <= 170, f + ' dominant hue is ' + best + ' degrees, not green');
  ok(redish === 0, f + ' still has ' + redish + ' red pixels');
}
const cache = +(fs.readFileSync(R('admin/sw.js'), 'utf8').match(/potato-admin-shell-v(\d+)/) || [])[1];
ok(cache >= 192, 'admin service worker cache must be bumped past the red release (v191), is v' + cache);
console.log('PASS: admin green theme (' + n + ' checks)');

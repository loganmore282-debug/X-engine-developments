'use strict';
// The payment-page logo cut-out (Admin > Payment), the same function Smart AI uses: the background goes, every white part goes (also the white inside the picture),
// stray specks go, and the result is cropped tight. Run on plain RGBA bytes.
const fs = require('fs'), assert = require('node:assert/strict');
const src = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
const i = src.indexOf('function psCutout('), j = src.indexOf('function fileToCutoutPng(');
assert.ok(i > 0 && j > i, 'psCutout is in the admin panel');
const psCutout = new Function(src.slice(i, j) + ';return psCutout;')();
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const W = 120, H = 80;
function canvas(bg) { const d = new Uint8ClampedArray(W * H * 4); for (let k = 0; k < W * H; k++) { d[k * 4] = bg[0]; d[k * 4 + 1] = bg[1]; d[k * 4 + 2] = bg[2]; d[k * 4 + 3] = 255; } return d; }
function disc(d, cx, cy, r, c) { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { const o = (y * W + x) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; } }
function alphaAt(r, x, y) { return r.data[(y * r.w + x) * 4 + 3]; }
// a gold logo with a white eye on a white background, with a speck far away
for (const bg of [[255, 255, 255], [0, 0, 0], [40, 90, 160]]) {
  const d = canvas(bg); disc(d, 60, 40, 28, [229, 134, 8]); disc(d, 66, 36, 6, [255, 255, 255]); disc(d, 8, 8, 1, [229, 134, 8]);
  const r = psCutout(d, W, H, { whites: true }); ok(!r.empty, 'something is left (bg ' + bg + ')');
  ok(r.w <= 60 && r.h <= 60 && r.w >= 50 && r.h >= 50, 'cropped tight to the logo, specks dropped (' + r.w + 'x' + r.h + ')');
  ok(alphaAt(r, 1, 1) === 0 || alphaAt(r, 1, 1) < 30, 'the corner is clear');
  ok(alphaAt(r, Math.round(r.w / 2), Math.round(r.h / 2)) > 200, 'the logo itself stays');
  if (bg[0] === 255) { const ex = Math.round(r.w / 2 + 6), ey = Math.round(r.h / 2 - 4); ok(alphaAt(r, ex, ey) < 20, 'the white eye inside the logo is removed too (whites mode)'); }
}
// without whites mode a white part inside the logo stays
{ const d = canvas([255, 255, 255]); disc(d, 60, 40, 28, [229, 134, 8]); disc(d, 66, 36, 6, [255, 255, 255]); const r = psCutout(d, W, H, {}); const ex = Math.round(r.w / 2 + 6), ey = Math.round(r.h / 2 - 4); ok(alphaAt(r, ex, ey) > 200, 'without whites mode the white eye is kept'); }
// a picture that is one flat colour has nothing left
{ const r = psCutout(canvas([255, 255, 255]), W, H, { whites: true }); ok(r.empty === true, 'a blank picture is reported as empty'); }
// the payment-page logo upload keeps the picture as it is: no cut-out is run on it any more
{ const up = src.slice(src.indexOf("data-pslot"), src.indexOf("payPicClear")); const line = (src.match(/const image = [^\n]*fileToSlotImage[^\n]*/) || [''])[0];
  ok(line && !/fileToCutoutPng/.test(line), 'the paylogo upload goes through fileToSlotImage, not the cut-out');
  ok((src.match(/fileToCutoutPng\(/g) || []).length === 1, 'only the definition is left: nothing calls the cut-out');
  ok(/background is kept/.test(src), 'the hint says the background is kept'); }
console.log('test-pay-logo-cutout: ' + n + ' checks passed');

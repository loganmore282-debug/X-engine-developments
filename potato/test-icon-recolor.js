'use strict';
// RED -> LIGHT GREEN recolour for uploaded icons (admin-src potatoRedToGreen, run here through icon-recolor.js which cuts the very same text out of the panel).
// Synthetic RGBA pictures: a red rounded square with a white P and anti-aliased edges, a red + gold icon, a blue icon, a grey icon, a half-transparent red glow,
// the real brand reds, skin / orange / gold tones. Checks: red -> green (hue 130-160), white / blue / grey / gold / skin untouched BYTE for byte, alpha never changed,
// no red left, no red or pink halo on edges, no teal / blue / violet artefact across a red-gold border, darker red -> darker green, a second pass changes nothing.
const assert = require('node:assert/strict');
const { potatoRedToGreen } = require('./icon-recolor');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const hsv = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn; let h = 0; if (c) { h = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4; h *= 60; } return { h, s: mx ? c / mx : 0, v: mx }; };
const inRedCore = (r, g, b) => { const x = hsv(r, g, b); return (x.h >= 350 || x.h <= 10) && x.s > 0.18 && x.v > 0.26; };
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// ---------- picture builders (4x4 supersampled coverage, so every edge is genuinely anti-aliased) ----------
function paint(w, h, shade) {   // shade(x, y) -> [r,g,b,a] for a sample point; samples are averaged (premultiplied) into one pixel
  const d = new Uint8ClampedArray(w * h * 4), SS = 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let R = 0, G = 0, B = 0, A = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const c = shade(x + (i + .5) / SS, y + (j + .5) / SS); if (!c) continue; const a = (c[3] == null ? 255 : c[3]) / 255; R += c[0] * a; G += c[1] * a; B += c[2] * a; A += a; }
    const o = (y * w + x) * 4, t = SS * SS;
    if (A > 0) { d[o] = Math.round(R / A); d[o + 1] = Math.round(G / A); d[o + 2] = Math.round(B / A); d[o + 3] = Math.round(255 * A / t); }
  }
  return d;
}
const rrect = (x, y, x0, y0, x1, y1, r) => { const cx = Math.max(x0 + r, Math.min(x, x1 - r)), cy = Math.max(y0 + r, Math.min(y, y1 - r)); return Math.hypot(x - cx, y - cy) <= r; };
const BRAND_RED = [226, 27, 42];
function redP(w = 128) {          // red rounded square, white 'P'
  const k = w / 128;
  return paint(w, w, (x, y) => {
    if (!rrect(x, y, 6 * k, 6 * k, 122 * k, 122 * k, 26 * k)) return null;
    const inStem = x >= 44 * k && x <= 60 * k && y >= 30 * k && y <= 100 * k;
    const bowl = Math.hypot(x - 66 * k, y - 50 * k), inBowl = bowl <= 26 * k && bowl >= 11 * k && x >= 60 * k;
    return (inStem || inBowl) ? [255, 255, 255, 255] : BRAND_RED.concat(255);
  });
}
function redGold(w = 128) {       // red heart-ish disc touching a gold disc (blends across the border), plus a darker red shade
  return paint(w, w, (x, y) => {
    if (Math.hypot(x - 44, y - 64) <= 34) return y > 78 ? [168, 18, 28, 255] : BRAND_RED.concat(255);
    if (Math.hypot(x - 88, y - 64) <= 30) return [255, 200, 40, 255];
    return null;
  });
}
const blueIcon = (w = 96) => paint(w, w, (x, y) => rrect(x, y, 8, 8, 88, 88, 20) ? [30, 90, 200, 255] : null);
const greyIcon = (w = 96) => paint(w, w, (x, y) => Math.hypot(x - 48, y - 48) <= 40 ? [128, 128, 128, 255] : null);
const goldIcon = (w = 96) => paint(w, w, (x, y) => Math.hypot(x - 48, y - 48) <= 40 ? (y < 48 ? [255, 200, 40, 255] : [255, 140, 0, 255]) : null);
function redGlow(w = 96) {        // red whose alpha fades from 140 in the middle to 0 at the edge
  return paint(w, w, (x, y) => { const t = Math.hypot(x - 48, y - 48) / 44; return t >= 1 ? null : BRAND_RED.concat(Math.round(140 * (1 - t * t))); });
}
const run = (d, dry) => potatoRedToGreen(d, dry);
const alphas = d => { const a = []; for (let i = 3; i < d.length; i += 4) a.push(d[i]); return a.join(); };

// ---------- 1. the real brand reds -> brand greens ----------
{ const pairs = [['#e21b2a', '#3ddc84'], ['#e5231d', '#3ddc84'], ['#d9251d', '#3ddc84'], ['#c9161d', '#2ec978']];
  for (const [rd, gr] of pairs) {
    const d = new Uint8ClampedArray(4 * 64); for (let i = 0; i < 64; i++) d.set(hex(rd).concat(255), i * 4);
    const cnt = run(d); const g = [...d.slice(0, 3)], t = hex(gr), x = hsv(...g);
    ok(cnt === 64, rd + ' counted as red');
    ok(x.h >= 130 && x.h <= 160, rd + ' becomes hue ' + x.h.toFixed(0) + ' (130-160)');
    ok(g.every((c, i) => Math.abs(c - t[i]) <= 28), rd + ' -> rgb(' + g + ') is close to the brand green ' + gr);
    ok(x.s < 0.8 && x.v < 0.95, rd + ' green is not neon (s ' + x.s.toFixed(2) + ' v ' + x.v.toFixed(2) + ')');
  } }

// ---------- 2. red rounded square with a white P ----------
{ const d = redP(), o = d.slice(); const cnt = run(d);
  ok(cnt > 5000, 'the red P icon is seen as red (' + cnt + ' pixels)');
  ok(alphas(d) === alphas(o), 'alpha is identical, pixel for pixel');
  let red = 0, white = 0, green = 0, bad = 0, halo = 0, soft = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (!o[i + 3]) { ok(d[i] === o[i] && d[i + 1] === o[i + 1] && d[i + 2] === o[i + 2], 'a fully transparent pixel is untouched'); continue; }
    const src = [o[i], o[i + 1], o[i + 2]], out = [d[i], d[i + 1], d[i + 2]], sx = hsv(...src), ox = hsv(...out);
    if (src.every(c => c === 255)) { white++; if (out.some(c => c !== 255)) bad++; continue; }
    if (sx.s > 0.09) {           // red, or red mixed with white along the P
      if (inRedCore(...out)) red++;
      if (sx.s > 0.25) { if (ox.h < 130 || ox.h > 160) bad++; else green++; }
      if (sx.s <= 0.25 && ox.s > 0.04 && (ox.h < 125 || ox.h > 165)) halo++;
      if (sx.s < 0.5) soft++;
    }
  }
  ok(white > 500 && green > 8000, 'white (' + white + ') and red (' + green + ') pixels exist');
  ok(soft > 40, 'the picture really has soft edge pixels (' + soft + ')');
  ok(bad === 0, 'every white pixel is still pure white and every red pixel is green (' + bad + ' wrong)');
  ok(red === 0, 'no pixel is left in the red range (' + red + ')');
  ok(halo === 0, 'no pink / red halo on the soft edges (' + halo + ')');
  // second pass: nothing left to do, nothing changes
  const again = d.slice(); ok(run(again) === 0, 'a second pass finds no red'); ok(Buffer.compare(Buffer.from(again), Buffer.from(d)) === 0, 'and changes nothing, byte for byte'); }

// ---------- 3. red + gold (blends across the border) ----------
{ const d = redGold(), o = d.slice(); ok(run(d) > 3000, 'the red + gold icon has red');
  ok(alphas(d) === alphas(o), 'alpha identical');
  let goldSame = 0, goldMoved = 0, artefact = 0, redLeft = 0, darkOk = true, lights = [];
  for (let i = 0; i < d.length; i += 4) {
    if (!o[i + 3]) continue;
    const sx = hsv(o[i], o[i + 1], o[i + 2]), ox = hsv(d[i], d[i + 1], d[i + 2]);
    if (sx.h >= 36 && sx.h <= 52 && sx.s > 0.3) { if (d[i] === o[i] && d[i + 1] === o[i + 1] && d[i + 2] === o[i + 2]) goldSame++; else goldMoved++; }
    if (ox.s > 0.25 && ox.v > 0.3 && ox.h > 165 && ox.h < 330) artefact++;    // teal / blue / violet would be wrong anywhere on a red -> gold border
    if (inRedCore(d[i], d[i + 1], d[i + 2])) redLeft++;
  }
  ok(goldSame > 2000 && goldMoved === 0, 'the gold stays exactly as it was (' + goldSame + ' pixels, ' + goldMoved + ' moved)');
  ok(artefact === 0, 'no teal / blue / violet pixel appears at the red-gold border (' + artefact + ')');
  ok(redLeft === 0, 'no red left on the red + gold icon (' + redLeft + ')');
  // the darker red shade becomes the darker green
  const at = (img, x, y) => { const i = (y * 128 + x) * 4; return [img[i], img[i + 1], img[i + 2]]; };
  ok(lum(...at(d, 40, 90)) < lum(...at(d, 40, 50)), 'the darker red shade is a darker green (' + lum(...at(d, 40, 90)).toFixed(0) + ' < ' + lum(...at(d, 40, 50)).toFixed(0) + ')');
  ok(hsv(...at(d, 40, 90)).h >= 130 && hsv(...at(d, 40, 90)).h <= 160, 'the dark shade is green too'); }

// ---------- 3b. red next to blue (the border blends are purple-pink): nothing ends up red, the border runs green -> teal -> blue ----------
{ const d = paint(128, 128, (x, y) => Math.hypot(x - 44, y - 64) <= 34 ? BRAND_RED.concat(255) : Math.hypot(x - 88, y - 64) <= 34 ? [30, 90, 200, 255] : null), o = d.slice();
  ok(run(d) > 3000, 'the red + blue icon has red'); ok(alphas(d) === alphas(o), 'alpha identical');
  let left = 0, blueSame = 0, blueMoved = 0, warm = 0;
  for (let i = 0; i < d.length; i += 4) { if (!o[i + 3]) continue;
    if (inRedCore(d[i], d[i + 1], d[i + 2])) left++;
    const x = hsv(d[i], d[i + 1], d[i + 2]); if (x.s > 0.25 && x.v > 0.3 && (x.h < 100 || x.h > 345)) warm++;      // red / orange / yellow / crimson must not appear anywhere (a crimson or purple blend pixel between the old red and the blue is the original colour mix, below 340, and stays)
    if (o[i] === 30 && o[i + 1] === 90 && o[i + 2] === 200) { if (d[i] === 30 && d[i + 1] === 90 && d[i + 2] === 200) blueSame++; else blueMoved++; } }
  ok(left === 0, 'no red pixel is left next to the blue (' + left + ')'); ok(warm === 0, 'no warm / pink border pixel appears (' + warm + ')'); ok(blueSame > 2000 && blueMoved === 0, 'the blue stays exactly as it was'); }

// ---------- 4. blue, grey and gold-only icons are left alone (byte for byte, and the count says 0) ----------
for (const [name, mk] of [['blue', blueIcon], ['grey', greyIcon], ['gold / orange', goldIcon]]) {
  const d = mk(), o = d.slice(); ok(run(d) === 0, name + ' icon has no red'); ok(Buffer.compare(Buffer.from(d), Buffer.from(o)) === 0, name + ' icon is byte-identical after the call'); }

// ---------- 5. a half-transparent red glow ----------
{ const d = redGlow(), o = d.slice(); ok(run(d) > 500, 'the glow is red'); ok(alphas(d) === alphas(o), 'glow alpha unchanged (' + [...new Set(Array.from(d).filter((_, i) => i % 4 === 3))].length + ' distinct values)');
  let wrong = 0, seen = 0; for (let i = 0; i < d.length; i += 4) if (o[i + 3] >= 16) { seen++; const x = hsv(d[i], d[i + 1], d[i + 2]); if (x.h < 130 || x.h > 160) wrong++; }
  ok(seen > 1000 && wrong === 0, 'every visible glow pixel is green (' + wrong + ' wrong of ' + seen + ')'); }

// ---------- 6. tones that are NOT red are never touched ----------
{ const keep = { 'skin 1': [198, 134, 66], 'skin 2': [241, 194, 125], 'skin 3': [255, 219, 172], 'skin 4': [141, 85, 36], 'skin 5': [224, 172, 105], 'orange': [255, 122, 0], 'gold': [255, 215, 0], 'amber': [255, 191, 0], 'yellow': [255, 255, 0], 'brown': [120, 72, 30], 'tan': [210, 180, 140],
    'white': [255, 255, 255], 'black': [0, 0, 0], 'grey': [128, 128, 128], 'light grey': [230, 230, 232], 'blue': [30, 90, 200], 'navy': [10, 20, 80], 'purple': [120, 40, 160], 'cyan': [0, 200, 220], 'green': [40, 190, 90], 'magenta': [200, 0, 160], 'material pink': [233, 30, 99], 'light pink': [255, 128, 171], 'hot pink': [255, 20, 147] };
  for (const [k, c] of Object.entries(keep)) { const d = new Uint8ClampedArray(4 * 16); for (let i = 0; i < 16; i++) d.set(c.concat(255), i * 4); ok(run(d) === 0 && [...d.slice(0, 3)].join() === c.join(), k + ' stays exactly ' + c); } }

// ---------- 7. sweep of the whole colour cube ----------
{ let moved = 0, total = 0, greens = 0, redCount = 0, wrongGreen = 0;
  const step = 17;
  for (let r = 0; r < 256; r += step) for (let g = 0; g < 256; g += step) for (let b = 0; b < 256; b += step) {
    const d = Uint8ClampedArray.of(r, g, b, 255); total++;
    // a picture of 8 such pixels so the 4-pixel rule is met
    const big = new Uint8ClampedArray(32); for (let i = 0; i < 8; i++) big.set([r, g, b, 255], i * 4);
    run(big); const same = big[0] === r && big[1] === g && big[2] === b;
    const x = hsv(r, g, b), dist = Math.min(x.h, 360 - x.h), lim = x.h > 180 ? 20.5 : 25.5;
    if (dist >= lim || x.s < 0.04 || x.v <= 0.14) { if (!same) moved++; }       // outside the red band (below 340 or above 25), grey or black: exactly unchanged
    if (dist <= 8 && x.s >= 0.5 && x.v >= 0.45) { redCount++; const o = hsv(big[0], big[1], big[2]); if (o.h < 133 || o.h > 160) wrongGreen++; else greens++; }
    if (dist <= 10 && x.s >= 0.5 && x.v >= 0.45 && inRedCore(big[0], big[1], big[2])) wrongGreen++;
  }
  ok(moved === 0, 'across ' + total + ' colours of the RGB cube, nothing outside the red band moved (' + moved + ')');
  ok(redCount > 100 && wrongGreen === 0, 'every vivid red of the cube (' + redCount + ') becomes a green of hue 133-160 (' + wrongGreen + ' wrong)'); }

// ---------- 8. the fallbacks ----------
{ const d = Uint8ClampedArray.of(...BRAND_RED, 255, ...BRAND_RED, 255); ok(run(d) === 2 && d[0] === 226, 'fewer than 4 red pixels: counted, but the picture is left alone');
  const e = new Uint8ClampedArray(4 * 9); for (let i = 0; i < 9; i++) e.set(BRAND_RED.concat(255), i * 4); const before = e.slice(); ok(run(e, true) === 9 && Buffer.compare(Buffer.from(e), Buffer.from(before)) === 0, 'dry run counts and writes nothing');
  ok(run(new Uint8ClampedArray(0)) === 0, 'an empty picture is fine');
  const z = new Uint8ClampedArray(4 * 9); for (let i = 0; i < 9; i++) z.set(BRAND_RED.concat(0), i * 4); ok(run(z) === 0 && z[0] === 226, 'fully transparent red is not touched'); }

// ---------- 9. wiring ----------
const fs = require('fs'), adm = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
ok(/fileToCutoutPng\(f, 640, _iconsGreenOn\)/.test(adm) && /fileToSquarePng\(f,512,_iconsGreenOn\)/.test(adm), 'icon and app icon uploads pass the switch to the recolour');
ok(/_payLogo = await fileToCutoutPng\(f, 256\)/.test(adm), 'payment-number logos (MTN yellow, Airtel red) are NOT recoloured');
console.log('PASS: icon red -> light green recolour (' + n + ' checks)');

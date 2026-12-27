'use strict';
// PICTURES in the member app (real Chromium, API mocked): a picture the owner uploaded shows on the right page, per country, and the built-in art shows
// where nothing is uploaded; salary icons and banners are drawn from a picture at least 2x (here 3x) their on-screen size at a 3x phone, with no CSS blur or
// smoothing hack; the picture list is tiny; the QR on App Download is the styled, real one and decodes (when a decoder is available).
// Run: NODE_PATH=$(npm root -g) node test-choco-images-ui.js        Screenshots: $SHOTS (default /tmp/choco-img-shots)
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const kit = require('./ui-kit'), { png } = require('./test-image-fixtures');
const SHOTS = process.env.SHOTS || '/tmp/choco-img-shots'; fs.mkdirSync(SHOTS, { recursive: true });
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const PICS = 'https://pics.choco.example.com';
// what the server's /public/choco-images returns once the owner has uploaded these (same shape as server.js)
const art = (o) => { const a = {}; for (const [k, [w, h]] of Object.entries(o)) a[k] = { url: PICS + '/public/art/' + k + '.png?region=ug&v=abcdef012345', w, h, v: 'abcdef012345' }; return a; };
const UPLOADED = art({ logo: [512, 512], home: [1098, 468], salaryweekly: [273, 210], salarymonthly: [273, 210], salaryannual: [273, 210], promo: [1098, 429], profilebanner: [1086, 465], luckyhero: [300, 270], giftcode: [312, 312], emptybox: [420, 360], announcement: [1170, 384], appdownload: [396, 600], checkinbanner: [1098, 450] });

async function main() {
  const served = {};
  // ── Uganda, with pictures uploaded ──
  let env = await kit.start({ region: 'ug', ctx: { deviceScaleFactor: 3 } });
  const origNew = env.browser.newContext.bind(env.browser);
  env.browser.newContext = async o => { const c = await origNew(o); await c.route(PICS + '/**', r => { const k = new URL(r.request().url()).pathname.split('/').pop().replace(/\..*/, ''), a = UPLOADED[k]; served[k] = (served[k] || 0) + 1; r.fulfill({ status: 200, contentType: 'image/png', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, body: png(a ? a.w : 64, a ? a.h : 64, { alpha: true }) }); }); return c; };
  env.routes['/public/choco-images'] = { status: 'success', logo: UPLOADED.logo.url, authhero: null, banner2: null, banner3: null, checkinbanner: UPLOADED.checkinbanner.url, promo: UPLOADED.promo.url, home: UPLOADED.home.url, art: UPLOADED };
  env.routes['/public/banner'] = { status: 'success', image: UPLOADED.home.url };
  let p = await env.open({ signed: true, wait: 3200 });
  await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
  const imgs = () => p.evaluate(() => [...document.images].filter(i => i.offsetWidth > 0).map(i => ({ src: i.currentSrc, nw: i.naturalWidth, nh: i.naturalHeight, w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height, filter: getComputedStyle(i).filter, ir: getComputedStyle(i).imageRendering, art: i.dataset.art || '', alt: i.alt, lazy: i.loading, dec: i.decoding, wa: i.getAttribute('width'), ha: i.getAttribute('height'), cls: i.className })));
  await p.screenshot({ path: SHOTS + '/ug-home.png' });
  let L = await imgs();
  for (const k of ['salaryweekly', 'salarymonthly', 'salaryannual']) {
    const i = L.find(x => x.art === k); ok(i, 'uploaded ' + k + ' icon is on Home', L.map(x => x.src.slice(-40)));
    ok(i.src.startsWith(PICS) && i.nw === 273, k + ' comes from the uploaded address at its real size', i);
    ok(i.nw / Math.max(i.w, i.h) >= 2.5 && i.nw / Math.max(i.w, i.h) <= 3.5, k + ' is drawn from a picture ' + (i.nw / i.w).toFixed(2) + 'x its size on screen (sharp on 2x and 3x phones)', i);
    ok(i.filter === 'none' && i.ir === 'auto', k + ' has no CSS blur or smoothing hack', i);
    ok(i.wa && i.ha && i.dec === 'async', k + ' has width/height (no layout jump) and decodes off the main thread', i);
  }
  const sm = L.find(x => x.art === 'salaryweekly'); ok(sm.w >= 90 && sm.w <= 125 && sm.h <= 120, 'a salary icon fits its card (' + sm.w.toFixed(0) + ' x ' + sm.h.toFixed(0) + ')', sm);
  ok(L.some(x => x.art === 'home' && x.nw === 1098 && x.nw / x.w >= 2.5), 'Home banner 1 is the uploaded picture, at 3x', L.filter(x => x.art === 'home'));
  ok(L.some(x => x.art === 'promo' && x.lazy === 'lazy'), 'the promo banner is uploaded and loads lazily (below the fold)');
  ok(L.filter(x => /art-logo/.test(x.cls) && x.src.startsWith(PICS)).length >= 1, 'the uploaded logo shows in the top bar', L.map(x => x.cls));
  ok(!L.some(x => /art\/hero-1\.svg$/.test(x.src)), 'no built-in slide 1 behind the uploaded one');
  ok(!L.some(x => /salary-(weekly|monthly|annual)\.webp$/.test(x.src)), 'the built-in salary art is not drawn where an upload exists');
  // every picture on Home: no CSS filter that changes the picture (blur, contrast, grayscale...) and no pixelated rendering; the soft drop shadows under the 3D icons are fine
  const plain = (f) => f === 'none' || f.replace(/drop-shadow\(rgba\([^)]*\)[^)]*\)/g, '').trim() === '';
  ok(L.every(x => plain(x.filter) && x.ir === 'auto'), 'no image on Home has a picture-changing CSS filter or image-rendering', L.filter(x => !plain(x.filter) || x.ir !== 'auto'));
  ok(L.every(x => !/blur|contrast|saturate|grayscale|brightness|sepia|hue-rotate/.test(x.filter)), 'no blur or colour filter on any Home picture', L.filter(x => /blur|contrast|saturate|grayscale|brightness|sepia|hue-rotate/.test(x.filter)));
  // the page really loaded them from the picture host (not inlined)
  ok(served.salaryweekly >= 1 && served.salarymonthly >= 1 && served.promo >= 1, 'the pictures are separate downloads', served);
  // list size
  const listBytes = JSON.stringify(env.routes['/public/choco-images']).length; ok(listBytes < 4500, 'the picture list is ' + listBytes + ' bytes, not a pile of base64', listBytes);

  // other pages
  for (const [js, art_, name] of [["uiGo('profile',null,{fast:true})", 'profilebanner', 'Profile banner'], ["uiGo('spin',null,{fast:true})", 'luckyhero', 'Lucky Draw picture'], ["uiGo('giftcode',null,{fast:true})", 'giftcode', 'Gift Code picture'], ["uiGo('checkin',null,{fast:true})", 'checkinbanner', 'Check-in banner']]) {
    await p.evaluate(js); await p.waitForTimeout(1500); const l = await imgs(); await p.screenshot({ path: SHOTS + '/ug-' + art_ + '.png' });
    const i = l.find(x => x.art === art_); ok(i && i.src.startsWith(PICS), name + ' shows the uploaded picture', l.map(x => x.src.slice(-30)));
    ok(i.nw / Math.max(i.w, 1) >= 2.4, name + ' is ' + (i.nw / i.w).toFixed(1) + 'x its on-screen size', i);
  }
  // the shop's empty state uses the uploaded picture
  env.routes['/public/products'] = { status: 'success', products: [] };
  await p.evaluate("DATA.at={};STATE.products=[];uiGo('shop',null,{fast:true})"); await p.waitForTimeout(1600);
  ok((await imgs()).some(x => x.art === 'emptybox'), 'empty state shows the uploaded picture');
  // App Download: the owner's picture replaces the phone drawing; the QR is the styled, real one
  await p.evaluate("uiGo('appdownload',null,{fast:true})"); await p.waitForTimeout(1500); L = await imgs();
  ok(L.some(x => x.art === 'appdownload'), 'App Download shows the uploaded picture'); ok(!(await p.$('.phone-mock')), 'and not the phone drawing');
  const qr = await p.evaluate(() => { const s = document.querySelector('#dlQr svg'); return s ? { w: s.getBoundingClientRect().width, vb: s.getAttribute('viewBox'), paths: s.querySelectorAll('path').length, gold: !!s.querySelector('linearGradient'), dark: (s.innerHTML.match(/#2b1409/g) || []).length } : null; });
  ok(qr && qr.w >= 90 && qr.paths >= 2 && qr.gold && qr.dark >= 2, 'the App Download QR is the styled vector one (chocolate dots, gold C plate)', qr);
  await p.screenshot({ path: SHOTS + '/ug-appdownload.png' });
  // Decode the styled QR when a decoder is installed (jsQR); the PNG the app saves is drawn from the same vector.
  let jsQR = null, PNG = null; for (const base of ['', '/tmp/claude-0/s/928644339500/scratchpad/choco-b/dec/node_modules/']) { try { jsQR = require(base + 'jsqr'); PNG = require(base + 'pngjs').PNG; break; } catch (_) {} }
  const payload = 'https://choco.example.com/?ref=AB12CD&utm=qr-test';
  const b64 = await p.evaluate(u => new Promise(res => uiQrPng(u, 720, b => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); })), payload);
  ok(/^data:image\/png/.test(b64), 'Save QR makes a PNG');
  const bin = Buffer.from(b64.split(',')[1], 'base64'); ok(bin.readUInt32BE(16) === 720 && bin.readUInt32BE(20) === 720, 'a 720 x 720 picture drawn from the vector, not a small one stretched');
  let decoded = 'not checked (no QR decoder installed)';
  if (jsQR) { const im = PNG.sync.read(bin), r = jsQR(new Uint8ClampedArray(im.data), im.width, im.height); decoded = r ? r.data : null; ok(decoded === payload, 'the saved QR decodes to the real address', decoded); }
  console.log('  QR decode:', jsQR ? 'jsQR -> ' + decoded : decoded);
  const dev = await p.evaluate(() => document.querySelector('#dlQr svg') && document.querySelector('#dlQr svg').outerHTML.length); ok(dev > 2000, 'QR is vector markup', dev);
  ok(!env.errors.length, 'no page errors', env.errors);
  await env.close();

  // ── Côte d'Ivoire, nothing uploaded: built-in art, French ──
  env = await kit.start({ region: 'ci', ctx: { deviceScaleFactor: 3 } });
  p = await env.open({ signed: true, wait: 3200 });
  await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
  L = await p.evaluate(() => [...document.images].filter(i => i.offsetWidth > 0).map(i => ({ src: i.currentSrc, nw: i.naturalWidth, w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height, art: i.dataset.art || '', filter: getComputedStyle(i).filter })));
  ok(L.some(x => /art\/salary-weekly\.webp$/.test(x.src)) && L.some(x => /art\/salary-annual\.webp$/.test(x.src)), 'with nothing uploaded the built-in salary art shows', L.map(x => x.src.slice(-30)));
  ok(!L.some(x => x.art), 'no uploaded picture leaks from the other country', L.filter(x => x.art));
  ok(L.filter(x => /salary-/.test(x.src)).every(x => x.nw >= x.w * 2.5 && x.filter === 'none'), 'built-in salary pictures are at least 2.5x their on-screen size (sharp on 2x and 3x phones)');
  await p.screenshot({ path: SHOTS + '/ci-home.png' });
  ok(!env.errors.length, 'no page errors (ci)', env.errors);
  await env.close();
  console.log('PASS pictures in the member app: ' + checks + ' checks (screenshots in ' + SHOTS + ')');
}
main().catch(e => { console.error('FAIL', e && e.stack || e); process.exit(1); });

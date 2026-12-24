'use strict';
// The admin panel's PICTURES tab, end to end: the BUILT panel (admin/index.html, real Chromium) talks to a REAL server. The owner opens Pictures, sees every place
// with its recommended size and a "Built-in" badge, uploads a picture (progress, size check, wrong type refused before it leaves the browser), replaces it, removes it,
// switches country (each keeps its own), and sees French when the panel is in French. Also checks that the older uploads (Banners tab) keep their quality now.
// Run: NODE_PATH=$(npm root -g) node test-choco-images-admin.js        Screenshots: $SHOTS (default /tmp/choco-img-shots)
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const { harness } = require('./test-choco-lib'), h = harness('imgadmin');
const { png } = require('./test-image-fixtures'), art = require('./art');
const SHOTS = process.env.SHOTS || '/tmp/choco-img-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const ASERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const serve = (root, port) => new Promise(res => { const s = http.createServer((q, r) => { let f = path.join(root, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream'); r.end(d); }); }); s.listen(port, '127.0.0.1', () => res(s)); });

(async () => { let b, web; try {
  await h.start({ PUBLIC_URL: ASERVER });   // picture addresses are https://<api host>/..., which the test routes to the real server (the panel only loads https pictures)
  web = await serve(path.join(__dirname, 'admin'), 8873); b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS' };
  // The panel's address is a placeholder; every call goes to the real server, and the answer is handed back with CORS headers (the panel is on another origin).
  const sent = [];
  await p.route(ASERVER + '/**', async r => {
    const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const u = new URL(req.url()); sent.push(req.method() + ' ' + u.pathname + u.search);
    try { const res = await r.fetch({ url: h.base + u.pathname + u.search }); await r.fulfill({ response: res, headers: Object.assign({}, res.headers(), CORS) }); } catch (_) {}
  });
  await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await p.goto('http://127.0.0.1:8873/index.html', { waitUntil: 'commit' }); await p.waitForTimeout(1500);
  await p.fill('#keyInput', h.KEY); await p.click('#loginBtn'); await p.waitForTimeout(2500);

  // ── the tab exists and shows every place ──
  ok(await p.$('.tab[data-tab="pictures"]'), 'a Pictures tab is in the tab bar'); ok((await p.textContent('.tab[data-tab="pictures"]')).trim() === 'Pictures', 'named Pictures');
  await p.click('.tab[data-tab="pictures"]'); await p.waitForSelector('.pic-card', { timeout: 8000 });
  let cards = await p.$$eval('.pic-card', c => c.map(x => ({ slot: x.dataset.slot, badge: x.querySelector('.pill-tag').textContent.trim(), rec: x.querySelector('.pic-rec').textContent.replace(/\s+/g, ' '), thumb: !!x.querySelector('.pic-thumb img'), file: !!x.querySelector('input[type=file]') })));
  ok(cards.length === art.SLOTS.length, 'every place has a card (' + cards.length + ')', cards.length);
  ok(cards.every(c => c.badge === 'Built-in' || !art.SLOT_BY_KEY[c.slot].builtin), 'nothing uploaded: every card says Built-in', cards.filter(c => c.badge !== 'Built-in').map(c => c.slot));
  const sal = cards.find(c => c.slot === 'salaryweekly'); ok(/351 × 345 px/.test(sal.rec) && /117 × 115 px/.test(sal.rec) && /Transparent/.test(sal.rec), 'the salary icon card shows the recommended size, the on-screen size and the transparency note', sal.rec);
  ok(cards.filter(c => art.SLOT_BY_KEY[c.slot].builtin).every(c => c.thumb), 'built-in pictures are previewed');
  ok(await p.evaluate(() => document.querySelector('.tab[data-tab="pictures"]').classList.contains('active')), 'the tab is marked active');
  ok(/Uganda/.test(await p.textContent('#content h2')), 'the heading names the country being edited');
  await p.screenshot({ path: SHOTS + '/admin-pictures-empty.png' });

  // ── a wrong type is stopped in the browser, nothing is sent ──
  sent.length = 0;
  await p.setInputFiles('input[data-pic-file="promo"]', { name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>') });
  await p.waitForTimeout(700);
  ok(/PNG, JPEG or WebP/.test(await p.textContent('.pic-card[data-slot="promo"] .pic-warn')), 'an SVG is refused in the browser with a plain message');
  ok(!sent.some(s => /POST \/admin\/art/.test(s)), 'and nothing was sent to the server', sent);

  // ── upload ──
  const wk = png(351, 345, { alpha: true });
  await p.setInputFiles('input[data-pic-file="salaryweekly"]', { name: 'weekly.png', mimeType: 'image/png', buffer: wk });
  await p.waitForFunction(() => /Your picture/.test(document.querySelector('.pic-card[data-slot="salaryweekly"] .pill-tag').textContent), null, { timeout: 8000 });
  let badge = await p.textContent('.pic-card[data-slot="salaryweekly"] .pill-tag'); ok(/351 × 345/.test(badge), 'the card now says Your picture, with its real size', badge);
  ok(await p.$('.pic-card[data-slot="salaryweekly"] [data-pic-clear]'), 'a Remove button appears');
  await p.waitForTimeout(800);
  ok(await p.evaluate(() => { const i = document.querySelector('.pic-card[data-slot="salaryweekly"] .pic-thumb img'); return i.complete && i.naturalWidth === 351 && /\/public\/art\/salaryweekly\.png/.test(i.src); }), 'the preview is the uploaded picture');
  const posts = sent.filter(s => /^POST \/admin\/art\/salaryweekly\?region=ug/.test(s)); ok(posts.length === 1, 'one upload went to the server for Uganda', sent);
  let pub = (await h.call('GET', '/public/choco-images?region=ug')).j; ok(pub.art.salaryweekly && pub.art.salaryweekly.w === 351, 'the member app list has it at once');
  ok(!(await h.call('GET', '/public/choco-images?region=ci')).j.art.salaryweekly, 'and Côte d\'Ivoire does not');
  const served = Buffer.from(await (await fetch(pub.art.salaryweekly.url.replace(/^https?:\/\/[^/]+/, h.base))).arrayBuffer()); ok(served.equals(wk), 'the picture the member app gets is the file that was chosen, byte for byte (no re-compression through the panel)');
  await p.screenshot({ path: SHOTS + '/admin-pictures-uploaded.png' });

  // ── a big picture is shrunk only as far as needed (never enlarged), and too-small gets a warning ──
  await p.setInputFiles('input[data-pic-file="salarymonthly"]', { name: 'big.png', mimeType: 'image/png', buffer: png(2400, 2400, { alpha: true }) });
  await p.waitForFunction(() => /Your picture/.test(document.querySelector('.pic-card[data-slot="salarymonthly"] .pill-tag').textContent), null, { timeout: 20000 });
  badge = await p.textContent('.pic-card[data-slot="salarymonthly"] .pill-tag'); ok(/900 × 900/.test(badge), 'a 2400 px icon was brought down to the 900 px this place accepts', badge);
  await p.setInputFiles('input[data-pic-file="salaryannual"]', { name: 'small.png', mimeType: 'image/png', buffer: png(80, 78, { alpha: true }) });
  await p.waitForFunction(() => /Your picture/.test(document.querySelector('.pic-card[data-slot="salaryannual"] .pill-tag').textContent), null, { timeout: 8000 });
  ok(/80 × 78/.test(await p.textContent('.pic-card[data-slot="salaryannual"] .pill-tag')), 'a small picture is kept at its own size, never enlarged');
  ok(/blurry/.test(await p.textContent('.pic-card[data-slot="salaryannual"] .pic-warn')), 'and the panel warns that it will look blurry');

  // ── replace, then remove ──
  const v1 = pub.art.salaryweekly.v;
  await p.setInputFiles('input[data-pic-file="salaryweekly"]', { name: 'weekly2.png', mimeType: 'image/png', buffer: png(300, 295, { alpha: true }) });
  await p.waitForFunction(() => /300 × 295/.test(document.querySelector('.pic-card[data-slot="salaryweekly"] .pill-tag').textContent), null, { timeout: 8000 });
  pub = (await h.call('GET', '/public/choco-images?region=ug')).j; ok(pub.art.salaryweekly.v !== v1 && pub.art.salaryweekly.w === 300, 'replacing gives a new version (the app shows it at once)');
  await p.click('.pic-card[data-slot="salaryweekly"] [data-pic-clear]'); await p.waitForFunction(() => document.querySelector('.pic-card[data-slot="salaryweekly"] .pill-tag').textContent.trim() === 'Built-in', null, { timeout: 8000 });
  ok(!(await h.call('GET', '/public/choco-images?region=ug')).j.art.salaryweekly, 'Remove brings the built-in picture back in the app');

  // ── the other country keeps its own, and the panel follows the country switch ──
  await p.selectOption('#regionSwitch', 'ci'); await p.waitForFunction(() => /Côte d/.test((document.querySelector('#content h2') || {}).textContent || ''), null, { timeout: 8000 });
  badge = await p.textContent('.pic-card[data-slot="salarymonthly"] .pill-tag'); ok(/Built-in/.test(badge), 'the Uganda pictures are not shown for Côte d\'Ivoire', badge);
  await p.setInputFiles('input[data-pic-file="promo"]', { name: 'promo-ci.png', mimeType: 'image/png', buffer: png(1098, 429) });
  await p.waitForFunction(() => /Your picture/.test(document.querySelector('.pic-card[data-slot="promo"] .pill-tag').textContent), null, { timeout: 8000 });
  ok((await h.call('GET', '/public/choco-images?region=ci')).j.art.promo && !(await h.call('GET', '/public/choco-images?region=ug')).j.art.promo, 'a Côte d\'Ivoire upload stays in Côte d\'Ivoire');
  // French: the panel's own language switch
  await p.selectOption('#langSwitch', 'fr'); await p.waitForTimeout(1200);
  const fr = await p.evaluate(() => ({ h: document.querySelector('#content h2').textContent, card: document.querySelector('.pic-card[data-slot="salaryannual"]').textContent, tab: document.querySelector('.tab[data-tab="pictures"]').textContent }));
  ok(/Images pour/.test(fr.h) && /Icône Salaire annuel/.test(fr.card) && /Taille idéale/.test(fr.card) && /Image par défaut|Votre image/.test(fr.card) && fr.tab.trim() === 'Images', 'in French the heading, places, sizes and badges are French', fr);
  await p.screenshot({ path: SHOTS + '/admin-pictures-fr.png' });
  await p.selectOption('#langSwitch', 'en'); await p.waitForTimeout(500);

  // ── All countries: reading only ──
  await p.selectOption('#regionSwitch', 'all'); await p.waitForTimeout(1500);
  ok(/Choose a country at the top/.test(await p.textContent('#content')) && (await p.$$('input[data-pic-file]')).length === 1 && await p.$('input[data-pic-file="logo"]'), 'All countries: only the shared Logo can be uploaded, and it says to choose a country for the rest');

  // ── the older uploads keep quality: a transparent PNG goes through the Banners tab as PNG, not a JPEG box ──
  await p.selectOption('#regionSwitch', 'ug'); await p.waitForTimeout(800); await p.click('.tab[data-tab="banners"]'); await p.waitForSelector('#brandLogoFile', { state: 'attached', timeout: 8000 });
  await p.setInputFiles('#brandLogoFile', { name: 'logo.png', mimeType: 'image/png', buffer: png(400, 400, { alpha: true }) }); await p.waitForTimeout(2500);
  const lg = (await h.call('GET', '/public/choco-images?region=ug')).j; ok(lg.art.logo && /\.png\?/.test(lg.art.logo.url) && lg.art.logo.w === 400, 'logo uploaded in the Banners tab is stored as a PNG at its own size (transparency kept)', lg.art.logo);
  const adm = (await h.admin('GET', '/admin/art', null, 'ug')).j.slots.find(s => s.key === 'logo'); ok(adm.uploaded && adm.mime === 'image/png', 'and the Pictures tab sees it');
  ok(!errs.length, 'no page errors in the panel', errs);
  console.log('PASS admin Pictures tab: ' + n + ' checks (screenshots in ' + SHOTS + ')');
  await b.close(); web.close(); await h.stop();
} catch (e) { try { if (b) await b.close(); if (web) web.close(); } catch (_) {} await h.fail(e); } })();

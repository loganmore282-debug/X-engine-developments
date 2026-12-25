'use strict';
// The admin panel's WITHDRAWAL FEES editor (Settings tab), end to end: the BUILT panel (admin/index.html, real Chromium) talks to a REAL server. The owner opens Pictures, sees every place
// with its recommended size and a "Built-in" badge, uploads a picture (progress, size check, wrong type refused before it leaves the browser), replaces it, removes it,
// switches country (each keeps its own), and sees French when the panel is in French. Also checks that the older uploads (Banners tab) keep their quality now.
// Run: NODE_PATH=$(npm root -g) node test-choco-images-admin.js        Screenshots: $SHOTS (default /tmp/choco-img-shots)
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const { harness } = require('./test-choco-lib'), h = harness('feeadmin');
const { png } = require('./test-image-fixtures'), art = require('./art');
const SHOTS = process.env.SHOTS || '/tmp/choco-img-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const ASERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const serve = (root, port) => new Promise(res => { const s = http.createServer((q, r) => { let f = path.join(root, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream'); r.end(d); }); }); s.listen(port, '127.0.0.1', () => res(s)); });

(async () => { let b, web; try {
  await h.start({ PUBLIC_URL: ASERVER });   // picture addresses are https://<api host>/..., which the test routes to the real server (the panel only loads https pictures)
  web = await serve(path.join(__dirname, 'admin'), 8877); b = await chromium.launch();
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
  await p.goto('http://127.0.0.1:8877/index.html', { waitUntil: 'commit' }); await p.waitForTimeout(1500);
  await p.fill('#keyInput', h.KEY); await p.click('#loginBtn'); await p.waitForTimeout(2500);

  // ── Uganda: the table, and no percentage box ──
  await p.click('.tab[data-tab="settings"]'); await p.waitForSelector('#feeBody tr', { timeout: 8000 });
  ok(await p.$$eval('#feeBody tr', r => r.length) === 12, 'Uganda shows the 12 standard rows');
  ok(!(await p.$('#sFee')), 'Uganda has no percentage box');
  ok(!!(await p.$('#feeStd')) && !(await p.$('#feeClear')), 'Uganda offers "load the standard rates", not "remove all rows"');
  ok(await p.$eval('#feeBody tr:nth-child(6) [data-f=fee]', e => e.value) === '13000', 'row 6 (60,001 to 125,000) has fee 13,000');
  // change a fee, add a row, save: the member app sees it
  await p.fill('#feeBody tr:nth-child(1) [data-f=fee]', '2500'); await p.click('#feeAdd'); await p.waitForTimeout(100);
  ok(await p.$$eval('#feeBody tr', r => r.length) === 13, 'Add row adds one'); ok(await p.$eval('#feeBody tr:nth-child(13) [data-f=min]', e => e.value) === '7000001', 'the new row starts after the last one');
  await p.fill('#feeBody tr:nth-child(13) [data-f=max]', '9000000'); await p.fill('#feeBody tr:nth-child(13) [data-f=fee]', '160000');
  await p.click('#saveFees'); await p.waitForTimeout(900);
  let pub = (await h.call('GET', '/public/settings?region=ug')).j; let bands = (pub.settings || pub).withdrawFeeBands;
  ok(bands.length === 13 && bands[0].fee === 2500 && bands[12].max === 9000000, 'the saved table is what the member app gets', bands && bands.length);
  // a bad table is refused with a message and nothing changes
  await p.fill('#feeBody tr:nth-child(2) [data-f=min]', '3000'); await p.click('#saveFees'); await p.waitForTimeout(900);
  pub = (await h.call('GET', '/public/settings?region=ug')).j; ok((pub.settings || pub).withdrawFeeBands[1].min === 7501, 'overlapping rows are refused and the saved table is unchanged');
  // remove a row, then load the standard rates again and save
  await p.click('#feeBody tr:nth-child(13) [data-rm]'); ok(await p.$$eval('#feeBody tr', r => r.length) === 12, 'Remove deletes a row');
  await p.click('#feeStd'); await p.click('#saveFees'); await p.waitForTimeout(900);
  pub = (await h.call('GET', '/public/settings?region=ug')).j; ok((pub.settings || pub).withdrawFeeBands[0].fee === 2000 && (pub.settings || pub).withdrawFeeBands.length === 12, 'the standard rates come back');
  await p.screenshot({ path: SHOTS + '/admin-fee-table-ug.png' });
  // ── Côte d'Ivoire: percentage box, no rows until the owner adds some ──
  await p.selectOption('#regionSwitch', 'ci'); await p.waitForTimeout(1200); await p.click('.tab[data-tab="settings"]'); await p.waitForSelector('#feeCard', { timeout: 8000 });
  ok(!!(await p.$('#sFee')), "Côte d'Ivoire keeps the percentage box"); ok(await p.$$eval('#feeBody tr', r => r.length) === 0, "and has no rows"); ok(await p.$eval('#feeNone', e => e.style.display !== 'none'), 'it says the percentage is charged');
  ok(!!(await p.$('#feeClear')) && !(await p.$('#feeStd')), 'it offers "remove all rows", not the Uganda rates');
  await p.click('#feeAdd'); await p.fill('#feeBody tr:nth-child(1) [data-f=min]', '1000'); await p.fill('#feeBody tr:nth-child(1) [data-f=max]', '100000'); await p.fill('#feeBody tr:nth-child(1) [data-f=fee]', '700'); await p.click('#saveFees'); await p.waitForTimeout(900);
  pub = (await h.call('GET', '/public/settings?region=ci')).j; ok(((pub.settings || pub).withdrawFeeBands || []).length === 1, "a table can be given to Côte d'Ivoire");
  await p.click('#feeClear'); await p.click('#saveFees'); await p.waitForTimeout(900);
  pub = (await h.call('GET', '/public/settings?region=ci')).j; ok(!((pub.settings || pub).withdrawFeeBands || []).length, "and removed again, back to the percentage");
  ok(!errs.length, 'no script errors', errs);
  console.log('PASS admin withdrawal fee editor: ' + n + ' checks');
} finally { try { b && await b.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} } })().catch(e => { console.error(e); process.exit(1); });

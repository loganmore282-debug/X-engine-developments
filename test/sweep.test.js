'use strict';
// (monkey sweep)  (live signal from the server, or the timer) must never make a page flash: no grey placeholder cards, no replay of the fade-in, no jump of the scroll position, and a tap still works once.
// Run: NODE_PATH=$(npm root -g) node test/flash.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 4500 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json() }; };
  const b = await chromium.launch();
  try {
    const cat = (await A('/categories', 'POST', { name: 'Sweep football', price: 3000, icon: 'ball', hot: true, code: '7KQ9XA', link: 'https://example.com/b/7KQ9XA' })).j.category;
    for (const [h, a] of [['Liverpool', 'Spurs'], ['Inter', 'Napoli']]) await A('/games', 'POST', { categoryId: cat.id, day: 'today', home: h, away: a, league: 'League', time: '20:00', tip: 'Over 2.5 goals', odds: 1.8 });
    await A('/news', 'POST', { title: 'Sweep article', body: 'Body.\n\nMore.', notify: false });
    const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1 }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); const nf = []; p.on('response', r => { if (r.status() === 404) nf.push(new URL(r.url()).pathname); });
    await p.goto(U + '/'); await p.waitForSelector('.nav', { timeout: 8000 }); await sleep(800);
    const routes = ['#/', '#/vip', '#/free', '#/news', '#/help', '#/history', '#/c/' + cat.id, '#/n/nope', '#/c/nope', '#/o/nope', '#/zzz', '#/news', '#/'];
    // 1. hammer the router: hash changes back to back, then the page must settle on the last one and not be empty
    for (let round = 0; round < 6; round++) for (const r of routes) { await p.evaluate(h => { location.hash = h; }, r); await sleep(round % 2 ? 15 : 60); }
    await sleep(1500); const filled = await p.evaluate(() => ({ app: document.querySelector('#app').children.length, sk: document.querySelectorAll('.lw, .nwk, .skl').length, hash: location.hash }));
    ok(filled.app > 0 && filled.sk === 0, 'after a burst of fast navigation the page is filled and no placeholder is stuck (' + JSON.stringify(filled) + ')');
    // 2. theme toggle many times quickly: always ends in a clean state, no overlay left behind
    await p.evaluate(() => { location.hash = '#/'; }); await sleep(800);
    for (let i = 0; i < 12; i++) { const t = await p.$('#tg'); if (!t) break; await t.click({ force: true }).catch(() => {}); await sleep(i % 3 ? 40 : 200); }
    await sleep(1200); const th = await p.evaluate(() => ({ leftovers: document.querySelectorAll('.tcirc, .tover, [class*="reveal"]').length, cls: document.body.className, bg: getComputedStyle(document.body).backgroundColor }));
    ok(th.leftovers === 0 && /light|dark/.test(th.cls), 'after rapid theme toggling no animation overlay is left behind (' + JSON.stringify(th) + ')');
    // 3. back button after all that: pressing it leaves the page set, never a blank screen
    for (let i = 0; i < 4; i++) { await p.goBack().catch(() => {}); await sleep(250); }
    await sleep(800); const bl = await p.evaluate(() => document.querySelector('#app').innerText.trim().length);
    ok(bl > 0, 'pressing Back several times never leaves a blank screen');
    // 4. a double tap on a category opens it once (one history step)
    await p.goto(U + '/#/'); await p.waitForSelector('[data-go^="#/c/"]', { timeout: 8000 }); await sleep(600);
    const len0 = await p.evaluate(() => history.length); await p.dblclick('[data-go^="#/c/"]'); await sleep(900); const len1 = await p.evaluate(() => history.length);
    ok(len1 - len0 <= 1, 'a double tap on a category adds one history step, not two (' + (len1 - len0) + ')');
    // 5. offline then back online: shows a message but recovers, no errors thrown
    await ctx.setOffline(true); await p.evaluate(() => { location.hash = '#/news'; }); await sleep(1200); await ctx.setOffline(false); await sleep(1800); await p.evaluate(() => { location.hash = '#/'; }); await sleep(1500);
    const rec = await p.evaluate(() => ({ app: document.querySelector('#app').innerText.trim().length, sk: document.querySelectorAll('.lw, .nwk, .skl').length })); ok(rec.app > 0 && rec.sk === 0, 'going offline and back online recovers the page (' + JSON.stringify(rec) + ')');
    ok(errs.length === 0, 'no page errors during the whole sweep: ' + errs.slice(0, 3).join(' | '));
    ok(nf.length > 0 && nf.every(u => /^\/api\/(news|category|order)\/nope(\/tips)?$/.test(u)), 'the only 404s are the made-up ids this sweep asked for, never a missing file: ' + [...new Set(nf)].join(' '));
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  finally { await b.close(); srv.kill(); f.stop && f.stop(); }
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

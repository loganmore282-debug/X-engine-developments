'use strict';
// The loader must not blink: opening a tab draws ONE loader and makes the requests it needs (the Free tab = one request).
// Run: NODE_PATH=$(npm root -g) node test/loader.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 4500 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
  const b = await chromium.launch();
  try {
    const paid = (await A('/categories', 'POST', { name: 'Paid football', price: 3000, icon: 'ball', code: 'PAID11', link: 'https://example.com/b/PAID11' })).j.category;
    const fr = (await A('/categories', 'POST', { name: 'Free picks', free: true, icon: 'cal', code: 'FRE55K', link: 'https://example.com/b/FRE55K' })).j.category;
    for (const [h, a] of [['Liverpool', 'Spurs'], ['Inter', 'Napoli']]) { await A('/games', 'POST', { categoryId: paid.id, day: 'today', home: h, away: a, league: 'League', time: '20:00', tip: 'Over 2.5 goals', odds: 1.8 }); await A('/games', 'POST', { categoryId: fr.id, day: 'today', home: h + ' F', away: a + ' F', league: 'League', time: '21:00', tip: 'Over 1.5 goals', odds: 1.4 }); }
    await A('/games', 'POST', { categoryId: fr.id, day: 'yesterday', home: 'Porto', away: 'Braga', league: 'League', time: '20:00', tip: 'Home win', odds: 1.5 });
    const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1 }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const reqs = []; await p.route('**/api/**', async r => { const u = new URL(r.request().url()).pathname; if (/^\/api\/(free|category|home|history)/.test(u)) { reqs.push(u + new URL(r.request().url()).search); await sleep(700); } try { await r.continue(); } catch (_) {} });   // a slow phone connection: every page request takes 0.7 s
    await p.addInitScript(() => { window.__ld = 0; window.__sk = 0; document.addEventListener('DOMContentLoaded', () => { new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; if (n.matches && n.matches('.ld') || (n.querySelector && n.querySelector('.ld'))) window.__ld++; } }).observe(document.body, { childList: true, subtree: true }); }); });
    await p.goto(U + '/'); await p.waitForSelector('.catrow', { timeout: 10000 }); await sleep(900);
    reqs.length = 0; await p.evaluate(() => { window.__ld = 0; });
    // open the Free tips tab the way a phone does: tap the bottom bar
    await p.click('.nav [data-go="#/free"]'); await p.waitForSelector('.bs .bl', { timeout: 10000 }); await sleep(500);
    const ld = await p.evaluate(() => window.__ld);
    ok(ld === 1, 'Free tips: exactly one loader is drawn while it loads (' + ld + ')');
    ok(reqs.filter(x => x.startsWith('/api/free')).length === 1 && reqs.filter(x => x.startsWith('/api/category')).length === 0, 'Free tips: one request, not two (' + reqs.join(' ') + ')');
    ok(/FRE55K/.test(await p.locator('.sc').innerText()) && (await p.locator('.sgw [data-seg=y]').count()) === 1, 'Free tips: the page is complete (day switch, booking code)');
    // switching to Yesterday inside the tab: still one request and one loader
    reqs.length = 0; await p.evaluate(() => { window.__ld = 0; });
    await p.click('.sgw [data-seg=y]'); await p.waitForSelector('.bs .bl', { timeout: 10000 }); await sleep(600);
    ok(await p.evaluate(() => window.__ld) <= 1 && reqs.filter(x => x.startsWith('/api/free')).length === 1 && /d=y/.test(await p.evaluate(() => location.hash)), 'Free tips Yesterday: one loader at most, one request (' + reqs.join(' ') + ')');
    // a paid category and the other tabs: one loader each
    for (const [hash, sel, name] of [['#/c/' + paid.id, '.bs', 'a category'], ['#/vip', '.catrow', 'VIP'], ['#/', '.catrow', 'Home']]) {
      await p.evaluate(() => { window.__ld = 0; }); await p.evaluate(h => { location.hash = h; }, hash); await p.waitForSelector(sel, { timeout: 10000 }); await sleep(700);
      const n = await p.evaluate(() => window.__ld); ok(n <= 1, name + ': at most one loader (' + n + ')');
    }
    // a live signal while the Free tab is open does not bring the loader back
    await p.evaluate(() => { location.hash = '#/free'; }); await p.waitForSelector('.bs .bl', { timeout: 10000 }); await sleep(900); await p.evaluate(() => { window.__ld = 0; });
    for (let k = 0; k < 3; k++) { await A('/settings', 'PUT', Object.assign({}, (await A('/settings')).j, { smsDailyCap: 700 + k })); await sleep(1400); }
    ok(await p.evaluate(() => window.__ld) === 0 && (await p.locator('.bs .bl').count()) >= 1, 'Free tips: a live refresh never brings the loader back');
    ok(!errs.length, 'no page errors ' + errs.join(' | '));
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  finally { await b.close(); srv.kill(); f.stop(); }
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

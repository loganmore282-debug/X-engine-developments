'use strict';
// A background refresh (live signal from the server, or the timer) must never make a page flash: no grey placeholder cards, no replay of the fade-in, no jump of the scroll position, and a tap still works once.
// Run: NODE_PATH=$(npm root -g) node test/flash.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 4400 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json() }; };
  const b = await chromium.launch();
  try {
    const cat = (await A('/categories', 'POST', { name: 'Flash football', price: 3000, icon: 'ball', hot: true, code: '7KQ9XA', link: 'https://example.com/b/7KQ9XA' })).j.category, fr = (await A('/categories', 'POST', { name: 'Free picks', free: true, icon: 'cal' })).j.category;
    for (const [h, a] of [['Liverpool', 'Spurs'], ['Inter', 'Napoli'], ['Valencia', 'Getafe']]) { await A('/games', 'POST', { categoryId: cat.id, day: 'today', home: h, away: a, league: 'League', time: '20:00', tip: 'Over 2.5 goals', odds: 1.8 }); await A('/games', 'POST', { categoryId: fr.id, day: 'today', home: h, away: a, league: 'League', time: '20:00', tip: 'Home win', odds: 1.5 }); }
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    for (let i = 0; i < 6; i++) await A('/news', 'POST', { title: 'Article ' + i, body: 'Body of article ' + i + '.\n\nMore text here.', image: i % 2 ? png : undefined, notify: false });
    const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1 }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { window.__sk = 0; window.__swaps = 0; document.addEventListener('DOMContentLoaded', () => { const mo = new MutationObserver(ms => { for (const m of ms) { for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; if (n.matches && n.matches('.lw,.nwk,.skl,.dc') || n.querySelector && n.querySelector('.lw,.nwk,.skl')) window.__sk++; } if (m.target.id === 'app' && m.addedNodes.length) window.__swaps++; } }); mo.observe(document.documentElement, { childList: true, subtree: true }); }); });
    // pages to check: where, a selector that proves it has shown, and one element to keep an eye on
    const pages = [['#/', '.cat, .crow, [data-go^="#/c/"]', 'Home'], ['#/vip', '.nav', 'VIP'], ['#/free', '.nav', 'Free tips'], ['#/news', '.nw:not(.nwk)', 'News'], ['#/help', '.hcard, .hr', 'Help'], ['#/c/' + cat.id, '.bs', 'Category']];
    for (const [hash, sel, name] of pages) {
      await p.goto(U + '/' + hash); await p.waitForSelector(sel, { timeout: 8000 }); await sleep(1800);
      await p.evaluate(() => { window.__sk = 0; window.__swaps = 0; const sc = document.querySelector('.sc'); window.__sc = sc; if (sc) { sc.scrollTop = 40; window.__top = sc.scrollTop; } window.__first = document.querySelector('.nw, .bs, .hr, .catrow, .cat') || null; });
      // an unrelated change on the server: every open page gets the live signal and refreshes quietly
      for (let k = 0; k < 3; k++) { await A('/settings', 'PUT', Object.assign({}, (await A('/settings')).j, { smsDailyCap: 600 + k })); await sleep(900); }
      const r = await p.evaluate(() => ({ sk: window.__sk, swaps: window.__swaps, same: window.__sc === document.querySelector('.sc'), first: !window.__first || document.contains(window.__first), top: document.querySelector('.sc') ? document.querySelector('.sc').scrollTop : 0, want: window.__top || 0 }));
      ok(r.sk === 0, name + ': no placeholder cards appear during a background refresh (' + r.sk + ')');
      ok(r.swaps === 0 && r.same && r.first, name + ': nothing is redrawn when nothing changed (page swaps ' + r.swaps + ', same scroller ' + r.same + ', same first card ' + r.first + ')');
      ok(Math.abs(r.top - r.want) <= 2, name + ': the scroll position stays (' + r.top + ' of ' + r.want + ')');
    }
    // a real change still shows up, without placeholders
    await p.goto(U + '/#/news'); await p.waitForSelector('.nw:not(.nwk)'); await sleep(1800); await p.evaluate(() => { window.__sk = 0; });
    const before = await p.locator('.nw').count(); await A('/news', 'POST', { title: 'Brand new article', body: 'Fresh.', notify: false }); await p.waitForFunction(n => document.querySelectorAll('.nw').length === n + 1, before, { timeout: 8000 });
    ok((await p.evaluate(() => window.__sk)) === 0 && /Brand new article/.test(await p.locator('.nw').first().innerText()), 'News: a new article appears at the top live, with no placeholder cards in between');
    // a tap is not doubled by refreshes: open an article and press Back once
    await sleep(1200); await p.click('.nw >> nth=1'); await p.waitForSelector('.ab h1'); for (let k = 0; k < 2; k++) { await A('/settings', 'PUT', Object.assign({}, (await A('/settings')).j, { smsDailyCap: 700 + k })); await sleep(900); }
    await p.click('[data-back]'); await sleep(900); ok(/#\/news$/.test(await p.evaluate(() => location.hash)), 'one Back press from an article goes back exactly one step, even after live refreshes');
    ok(errs.length === 0, 'no page errors: ' + errs.join('|')); await ctx.close();
  } catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); }
  await b.close(); srv.kill(); f.stop && f.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

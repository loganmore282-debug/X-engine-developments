'use strict';
// When a page cannot load, members see our own 500 picture, "Sorry, something went wrong", the reason, and a solid lime "Refresh page" button that really retries.
// Run: NODE_PATH=$(npm root -g) node test/errview.test.js [screenshot-folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.argv[2]; if (OUT) fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const f = fakes(), fp = await f.start(), port = 4700 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
  const b = await chromium.launch();
  try {
    const c = (await A('/categories', 'POST', { name: 'Paid football', price: 3000, icon: 'ball', code: 'PAID11', link: 'https://example.com/b/PAID11' })).j.category;
    await A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'Liverpool', away: 'Spurs', league: 'League', time: '20:00', tip: 'Over 2.5 goals', odds: 1.8 });
    for (const theme of ['dark', 'light']) {
      const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: theme }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.addInitScript(t => { try { localStorage.setItem('kt-theme', t); localStorage.setItem('kt_theme', t); } catch (_) {} }, theme);
      let down = true, calls = 0; await p.route('**/api/home*', r => { calls++; if (down) return r.abort('failed'); return r.continue(); });
      await p.goto(U + '/'); await p.waitForSelector('.e5 .ill5', { timeout: 12000 }); await sleep(2300);   // the start-up loader shows 1.5 s first
      const v = await p.evaluate(() => { const e = document.querySelector('.e5'), h = e.querySelector('h3'), pp = e.querySelector('p'), b = e.querySelector('#retry'), ill = e.querySelector('.ill5').getBoundingClientRect(), br = b.getBoundingClientRect(), bs = getComputedStyle(b);
        return { h: h.textContent, p: pp.textContent, btn: b.textContent.trim(), hasIcon: !!b.querySelector('svg'), ill: [Math.round(ill.width), Math.round(ill.height)], ctr: Math.abs((br.left + br.width / 2) - innerWidth / 2) < 2, bg: bs.backgroundColor, nav: !!document.querySelector('.nav'), head: !!document.querySelector('.top'), old: /Try again/.test(document.body.innerText) }; });
      ok(v.h === 'Sorry, something went wrong' && /connection/i.test(v.p), theme + ': heading + reason shown (' + v.h + ' / ' + v.p + ')');
      ok(v.btn === 'Refresh page' && v.hasIcon && v.ctr, theme + ': a centred "Refresh page" button with its icon');
      ok(/^rgb\(156, 232, 0\)$/.test(v.bg), theme + ': the button is solid lime (' + v.bg + ')');
      ok(v.ill[0] >= 180 && v.ill[0] <= 300 && v.ill[1] > 150, theme + ': the 500 picture is a good size (' + v.ill + ')');
      ok(v.nav && v.head && !v.old, theme + ': header and bottom bar stay, and the old "Try again" is gone');
      if (OUT) await p.screenshot({ path: path.join(OUT, theme + '-500.png') });
      const before = calls; down = false; await p.click('#retry'); await p.waitForSelector('.catrow', { timeout: 10000 });
      ok(calls > before && (await p.locator('.e5').count()) === 0, theme + ': Refresh page retries and the home page loads (' + (calls - before) + ' new request)');
      ok(!errs.length, theme + ': no page errors ' + errs.join('|'));
      await ctx.close();
    }
    // History: its error uses the same box
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 } }), p = await ctx.newPage(); let down = false;
    await p.route('**/api/history*', r => down ? r.abort('failed') : r.continue());
    await p.goto(U + '/'); await p.waitForSelector('.catrow'); down = true; await p.evaluate(() => { location.hash = '#/history'; }); await p.waitForSelector('.e5 .ill5', { timeout: 10000 });
    ok((await p.locator('.e5 #retry').innerText()).trim() === 'Refresh page', 'History: the same error box with a Refresh page button');
    down = false; await p.click('.e5 #retry'); await p.waitForFunction(() => !document.querySelector('.e5'), null, { timeout: 10000 }); ok(true, 'History: Refresh page loads it again');
  } catch (e) { fail++; console.log('CRASH', e.stack || e); }
  await b.close(); srv.kill(); f.stop();
  console.log(fail ? 'FAILED ' + fail + ' (' + pass + ' ok)' : 'all ' + pass + ' checks pass'); process.exit(fail ? 1 : 0);
})();

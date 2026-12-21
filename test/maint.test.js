'use strict';
// Maintenance mode: the admin switch, what members get (503 + a full-screen screen that appears live and leaves by itself), and what keeps working.
// Run: NODE_PATH=$(npm root -g) node test/maint.test.js [screenshot-folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = process.argv[2]; if (OUT) fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const f = fakes(), fp = await f.start(), port = 4800 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DEV = 'd'.repeat(32);
  const A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
  const M = async (p, m, b) => { const r = await fetch(U + '/api' + p, { method: m || 'GET', headers: { 'x-device': DEV, 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
  const b = await chromium.launch();
  try {
    const c = (await A('/categories', 'POST', { name: 'Paid football', price: 3000, icon: 'ball', code: 'PAID11', link: 'https://example.com/b/PAID11' })).j.category;
    await A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'Liverpool', away: 'Spurs', league: 'League', time: '20:00', tip: 'Over 2.5 goals', odds: 1.8 });
    // ---------- 1. the server side ----------
    ok((await M('/home')).s === 200, 'off: members get the home page');
    ok((await M('/status')).j.maint === false, 'off: /api/status says maintenance is off');
    ok((await A('/settings')).j.maint.on === false && /tune-up/.test((await A('/settings')).j.maint.defaultTitle), 'admin settings carry the maintenance state and the standard wording');
    let r = await A('/maintenance', 'PUT', { on: true, title: '  <b>Back at 9pm</b>  ', text: 'We are adding new leagues.' });
    ok(r.s === 200 && r.j.maint.on === true && /Back at 9pm/.test(r.j.maint.title), 'turning it on works (' + JSON.stringify(r.j.maint) + ')');
    ok(!/[<>]/.test(r.j.maint.title), 'tags are stripped from the title');
    let h = await M('/home'); ok(h.s === 503 && h.j.maintenance === true && /Back at 9pm/.test(h.j.title) && h.j.text === 'We are adding new leagues.', 'on: members get 503 with the title and message');
    for (const q of [{ p: '/free' }, { p: '/category/' + c.id }, { p: '/news' }, { p: '/help' }, { p: '/history' }, { p: '/pay', m: 'POST', b: { device: DEV, categoryId: c.id, phone: '0772000111', network: 'mtn' } }]) { const x = await M(q.p, q.m || 'GET', q.b); ok(x.s === 503 && x.j.maintenance === true, 'on: ' + q.p + ' is held (' + x.s + ')'); }
    const st = await M('/status'); ok(st.s === 200 && st.j.maint === true && /Back at 9pm/.test(st.j.title), 'on: /api/status still answers');
    const ord = await M('/order/abc123'); ok(ord.s !== 503, 'on: a payment status check is not held (' + ord.s + ')');
    const ac = await fetch(U + '/api/stream'), ok2 = ac.status === 200; try { ac.body.cancel(); } catch (_) {} ok(ok2, 'on: the live stream still connects');
    ok((await A('/categories')).s === 200 && (await A('/settings')).j.maint.on === true, 'on: the admin panel keeps working');
    ok((await fetch(U + '/')).status === 200 && (await fetch(U + '/app.js')).status === 200, 'on: the page and its script still load (so the screen can show)');
    await A('/maintenance', 'PUT', { on: true, title: '', text: '' }); h = await M('/home'); ok(h.j.title === "pawaTips is getting a tune-up" && /safe/.test(h.j.text), 'empty boxes use the standard wording');
    await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true, liveEveryMin: 5 }); ok((await A('/settings')).j.maint.on === true, 'saving the other settings does not switch maintenance off');
    const t1 = (await A('/settings')).j.maint.since; await A('/maintenance', 'PUT', { on: true, title: 'x', text: 'y' }); ok((await A('/settings')).j.maint.since === t1 && t1 > 0, 'saving the wording again keeps the original "ON since" time');
    await A('/maintenance', 'PUT', { on: false, title: '', text: '' }); ok((await M('/home')).s === 200 && (await M('/status')).j.maint === false, 'off again: everything is back');
    // ---------- 2. members in a browser ----------
    for (const theme of ['dark', 'light']) {
      const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: theme }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.addInitScript(t => { try { localStorage.setItem('kt_theme', t); } catch (_) {} }, theme);
      await p.goto(U + '/'); await p.waitForSelector('.catrow'); await sleep(2000);
      ok((await p.locator('#mt').count()) === 0, theme + ': normal site while maintenance is off');
      await A('/maintenance', 'PUT', { on: true, title: 'We are tuning the pitch', text: 'Back very soon. Thank you for waiting.' });
      await p.waitForSelector('#mt .ill6', { timeout: 8000 }); ok(true, theme + ': a member already on the site sees the maintenance screen appear by itself');
      await sleep(700);
      const v = await p.evaluate(() => { const m = document.querySelector('#mt'), r = m.getBoundingClientRect(), ill = m.querySelector('.ill6').getBoundingClientRect(), top = getComputedStyle(document.body).getPropertyValue('--bg').trim(); return { h2: m.querySelector('h2').textContent, p: m.querySelector('p').textContent, full: Math.abs(r.width - innerWidth) < 1 && Math.abs(r.height - innerHeight) < 1, z: +getComputedStyle(m).zIndex, ill: [Math.round(ill.width), Math.round(ill.height)], bg: getComputedStyle(m).backgroundColor, hasHead: !!m.querySelector('.top .logo'), onTop: document.elementFromPoint(180, 400).closest('#mt') !== null && document.elementFromPoint(180, 760).closest('#mt') !== null }; });
      ok(v.h2 === 'We are tuning the pitch' && v.p === 'Back very soon. Thank you for waiting.', theme + ': title and message are the ones you set');
      ok(v.full && v.z >= 1000 && v.onTop, theme + ': it covers the whole screen, bottom bar included (z ' + v.z + ')');
      ok(v.ill[0] >= 200 && v.ill[0] <= 340 && v.hasHead, theme + ': the picture is a good size and the pawaTips header is there (' + v.ill + ')');
      ok(theme === 'dark' ? /rgb\(22, 26, 29\)/.test(v.bg) : /rgb\(242, 242, 242\)/.test(v.bg), theme + ': background follows the theme (' + v.bg + ')');
      if (OUT) await p.screenshot({ path: path.join(OUT, theme + '-maint.png') });
      await A('/maintenance', 'PUT', { on: true, title: 'New title', text: 'New message.' }); await sleep(1200);
      ok((await p.locator('#mt h2').innerText()) === 'New title', theme + ': changing the wording updates the open screen');
      await A('/maintenance', 'PUT', { on: false, title: '', text: '' });
      await p.waitForSelector('#mt', { state: 'detached', timeout: 15000 }); await p.waitForSelector('.catrow', { timeout: 12000 }); ok((await p.locator('#mt').count()) === 0, theme + ': when maintenance ends the site comes back by itself (the screen goes, the home page loads)');
      ok(!errs.length, theme + ': no page errors ' + errs.join('|'));
      // a fresh visit while it is on
      await A('/maintenance', 'PUT', { on: true, title: '', text: '' });
      const q = await ctx.newPage(); await q.goto(U + '/'); await q.waitForSelector('#mt .ill6', { timeout: 10000 }); await sleep(2200);
      ok((await q.locator('#mt h2').innerText()) === 'pawaTips is getting a tune-up' && (await q.locator('.e5').count()) === 0, theme + ': a visitor arriving during maintenance gets the screen, not an error page');
      ok(await q.evaluate(() => { const e = document.querySelector('#mt h2').getBoundingClientRect(); return e.top > 0 && e.bottom < innerHeight; }), theme + ': title is on screen without scrolling');
      await A('/maintenance', 'PUT', { on: false, title: '', text: '' }); await q.waitForSelector('#mt', { state: 'detached', timeout: 15000 }); await q.waitForSelector('.catrow', { timeout: 12000 }); await ctx.close();
    }
    // ---------- 3. the admin switch ----------
    const ctx = await b.newContext({ viewport: { width: 380, height: 800 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('.catrow');
    await p.click('.nav [data-tab=set]'); await p.waitForSelector('#mtc');
    const first = await p.evaluate(() => { const c = document.querySelector('#mtc'); return { top: c.getBoundingClientRect().top, status: c.querySelector('#mts').textContent, btn: c.querySelector('#mtb').textContent, ph: c.querySelector('#mtt').placeholder }; });
    ok(first.status === 'Off' && first.btn === 'Turn maintenance ON' && /tune-up/.test(first.ph), 'admin: the card shows Off, the ON button and the standard wording as a hint');
    ok(first.top < 400, 'admin: the Maintenance card is the first thing in Settings (' + Math.round(first.top) + 'px from the top)');
    if (OUT) await p.screenshot({ path: path.join(OUT, 'admin-off.png') });
    await p.fill('#mtt', 'Short break'); await p.fill('#mtm', 'Back in ten minutes.'); await p.click('#mtb'); await p.waitForSelector('.dlg');
    ok(/Turn on maintenance/.test(await p.locator('.dlg .dt').innerText()), 'admin: turning it on asks first');
    await p.click('.dlg #dn'); await sleep(300); ok((await M('/home')).s === 200, 'admin: Cancel leaves the site running');
    await p.click('#mtb'); await p.waitForSelector('.dlg'); await p.click('.dlg .btn.red'); await p.waitForFunction(() => /^ON since/.test(document.querySelector('#mts').textContent), null, { timeout: 8000 });
    const on = await p.evaluate(() => ({ s: document.querySelector('#mts').textContent, btn: document.querySelector('#mtb').textContent, t: document.querySelector('#mtt').value, m: document.querySelector('#mtm').value }));
    ok(/Uganda time/.test(on.s) && on.btn === 'Turn maintenance OFF' && on.t === 'Short break' && on.m === 'Back in ten minutes.', 'admin: after confirming, the card says ON since (Uganda time), keeps your wording and offers OFF (' + on.s + ')');
    ok((await M('/home')).s === 503 && (await M('/status')).j.title === 'Short break', 'admin: members really are held, with your title');
    if (OUT) await p.screenshot({ path: path.join(OUT, 'admin-on.png') });
    await p.click('#mtb'); await p.waitForFunction(() => document.querySelector('#mts').textContent === 'Off', null, { timeout: 8000 });
    ok((await M('/home')).s === 200, 'admin: turning it off needs no confirmation and the site is back at once');
    ok(!errs.length, 'admin: no page errors ' + errs.join('|'));
  } catch (e) { fail++; console.log('CRASH', e.stack || e); }
  await b.close(); srv.kill(); f.stop();
  console.log(fail ? 'FAILED ' + fail + ' (' + pass + ' ok)' : 'all ' + pass + ' checks pass'); process.exit(fail ? 1 : 0);
})();

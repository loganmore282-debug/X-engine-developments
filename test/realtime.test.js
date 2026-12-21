'use strict';
// Real-time and the screen bugs found in the review, in a real browser: a change made in admin shows on a member's open page by itself (no reload, no spinner),
// the payment sheet keeps its error, can be closed while waiting, accepts +256 numbers and closes the moment the payment settles, News' X does not
// bring News back with Back, the bar works on a 404 address, and the admin keeps what is typed and never doubles a save. Run: node test/realtime.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'); const { chromium } = require('playwright');
const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 4600 + Math.floor(Math.random() * 300), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/b' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => (await (await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json());
  const cat = (await A('/categories', 'POST', { name: 'Football today', price: 3000, code: 'ABC123' })).category;
  await A('/games', 'POST', { categoryId: cat.id, day: 'today', home: 'Arsenal', away: 'Chelsea', league: 'EPL', time: '20:00', tip: 'Home win', odds: 1.6 });
  const b = await chromium.launch(); const errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 } }), p = await ctx.newPage();
    p.on('pageerror', e => errs.push(String(e)));
    await p.goto(U + '/'); await p.waitForSelector('.catrow'); await sleep(2200);
    // 1. a change in admin shows on the open page by itself: no reload, no spinner on the way
    let sawSpinner = false; await p.exposeFunction('seen', () => { sawSpinner = true; });
    await p.evaluate(() => { new MutationObserver(() => { if (document.querySelector('.lw')) window.seen(); }).observe(document.getElementById('app'), { childList: true, subtree: true }); });
    const t0 = Date.now(); await A('/categories', 'POST', { name: 'Second list', price: 2000 }); await A('/games', 'POST', { categoryId: (await A('/categories')).categories.find(c => c.name === 'Second list').id, day: 'today', home: 'X', away: 'Y', league: 'L', time: '19:00', tip: 'Draw', odds: 3 });
    let n = 1; for (let i = 0; i < 40 && n < 2; i++) { await sleep(150); n = await p.locator('.catrow').count(); }
    ok(n === 2, 'a category added in admin appears on the open Home page by itself (' + n + ' rows)'); ok(Date.now() - t0 < 4000, 'and quickly (' + (Date.now() - t0) + ' ms)');
    ok(!sawSpinner, 'the refresh does not flash the loading spinner');
    // 1b. anti-copy: nothing is selectable, long-press / right-click do nothing, typing fields still work
    const nc = await p.evaluate(() => { const a = document.querySelector('.catrow'), cm = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); a.dispatchEvent(cm); const ss = new Event('selectstart', { bubbles: true, cancelable: true }); a.dispatchEvent(ss); const r = document.createRange(); r.selectNodeContents(a); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return { us: getComputedStyle(a).userSelect, cm: cm.defaultPrevented, ss: ss.defaultPrevented, sel: String(s).length }; });
    ok(nc.us === 'none' && nc.cm && nc.ss, 'text is not selectable and the long-press / right-click menu is blocked (' + JSON.stringify(nc) + ')');
    await sleep(200); ok((await p.evaluate(() => String(getSelection()).length)) === 0, 'a selection made by script is removed at once');
    // 2. payment sheet
    await p.click('.catrow:has(.l) >> nth=0'); await p.waitForSelector('#cta'); await p.click('#cta'); await p.waitForSelector('[data-net="mtn"]'); await p.click('[data-net="mtn"]'); await p.waitForSelector('#ph');
    ok((await p.locator('#ph').evaluate(e => getComputedStyle(e).userSelect)) === 'text', 'number fields can still be typed in and selected');
    await p.fill('#ph', '+256 772 000 111'); ok(!(await p.locator('#pay').evaluate(e => e.classList.contains('dis'))), 'a pasted +256 number is accepted');
    await p.fill('#ph', '0392000111'); ok(await p.locator('#pay').evaluate(e => e.classList.contains('dis')), 'a number the server would refuse (039...) keeps Pay grey');
    await p.fill('#ph', '0772000111');
    await p.route('**/api/pay', r => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Too many tries. Please wait a minute.' }) }));
    await p.click('#pay'); await p.waitForSelector('#perr'); await sleep(300);
    ok(/Too many tries/.test(await p.locator('#perr').innerText()), 'a payment error stays visible on the sheet');
    await p.unroute('**/api/pay');
    await p.click('#pay'); await p.waitForFunction(() => /Processing/.test((document.querySelector('#pay') || {}).textContent || '')); await sleep(900);
    ok((await p.locator('.wait').count()) === 0, 'no separate waiting page: Processing stays on the pay page');
    await p.click('#pmx'); await sleep(400); ok((await p.locator('.sheet').count()) === 0, 'the sheet can be closed while waiting for the phone');
    // 2b. not enough money: the payment fails and the red box names it, with the Pay button back
    f.st.failReason = 'Insufficient funds in the subscriber account'; await p.click('#cta'); await p.waitForSelector('[data-net="mtn"]'); await p.click('[data-net="mtn"]'); await p.waitForSelector('#ph'); await p.fill('#ph', '0772000333'); await p.click('#pay');
    await p.waitForFunction(() => /Processing/.test((document.querySelector('#pay') || {}).textContent || '')); await sleep(1300); await fetch(`http://127.0.0.1:${fp}/fake/fail/${Object.keys(f.st.collects).pop()}`);
    await p.waitForSelector('#perr.box', { timeout: 15000 }); const eb = await p.evaluate(() => { const e = document.querySelector('#perr'); return { t: e.textContent, bg: getComputedStyle(e).backgroundColor, c: getComputedStyle(e).color, pay: document.querySelector('#pay').textContent.trim(), dis: document.querySelector('#pay').classList.contains('dis'), proc: !!document.querySelector('.pcard.proc') }; });
    ok(eb.t === 'Insufficient funds in your MTN account to complete this transaction. Please fund your account and try again.' && eb.bg === 'rgb(146, 38, 26)' && eb.c === 'rgb(255, 255, 255)', 'not enough money shows the red box with the message (' + eb.t + ' / ' + eb.bg + ')');
    ok(/^Pay UGX/.test(eb.pay) && !eb.dis && !eb.proc, 'the Pay button is back and the amount is no longer dimmed'); f.st.failReason = '';
    await p.click('#pmx'); await sleep(400);
    // 3. open it again, pay, and the sheet closes the moment the server settles the payment
    await p.click('#cta'); await p.waitForSelector('[data-net="mtn"]'); await p.click('[data-net="mtn"]'); await p.waitForSelector('#ph'); await p.fill('#ph', '0772000222'); await p.click('#pay'); await p.waitForFunction(() => /Processing/.test((document.querySelector('#pay') || {}).textContent || ''));
    await sleep(2500); const ref = Object.keys(f.st.collects).pop(); await fetch(`http://127.0.0.1:${fp}/fake/approve/${ref}`); const a0 = Date.now();
    let gone = false; for (let i = 0; i < 60 && !gone; i++) { await sleep(100); gone = (await p.locator('.sheet').count()) === 0; }
    ok(gone, 'the sheet closes by itself once the payment settles'); console.log('settled in', Date.now() - a0, 'ms');
    await p.waitForSelector('#cp', { timeout: 8000 }); await p.click('#cp'); await sleep(400);
    ok(/Copied/.test(await p.evaluate(() => (document.querySelector('.toast') || {}).textContent || '')), 'the booking-code Copy button still works with anti-copy on');
    // 4. News: X then Back does not bring News back
    await p.goto(U + '/'); await p.waitForSelector('.catrow'); await p.click('.nav [data-go="#/news"]'); await p.waitForSelector('.nw, .em'); await p.click('#nx'); await sleep(700);
    ok(await p.evaluate(() => location.hash === '#/' || location.hash === ''), 'X on News returns to Home (' + await p.evaluate(() => location.hash) + ')');
    await p.goBack(); await sleep(300); ok(await p.evaluate(() => location.hash !== '#/news'), 'Back after X does not show News again');
    // 5. unknown address: the bar still works
    await p.goto(U + '/nope'); await p.waitForSelector('.e4'); await p.click('.nav [data-go="#/vip"]'); await sleep(500);
    ok(await p.evaluate(() => location.pathname === '/' && location.hash === '#/vip'), 'on a 404 address the bottom bar still opens the page');
    await ctx.close();
    // 6. admin: typing survives a live refresh; a double tap saves once
    const c2 = await b.newContext({ viewport: { width: 360, height: 740 } }), q = await c2.newPage(); q.on('pageerror', e => errs.push(String(e)));
    await q.goto(U + '/sec9/'); await q.fill('#k', 'adminkey123'); await q.click('#go'); await q.waitForSelector('.catrow');
    await q.click('.nav [data-tab="games"]'); await q.waitForSelector('#h'); await q.fill('#h', 'Zed United'); await q.fill('#tp', 'Draw no bet');
    await A('/categories', 'POST', { name: 'Third', price: 1000 }); await sleep(1500);   // a live event while typing: waits, never wipes
    ok((await q.inputValue('#h')) === 'Zed United', 'a live update while typing does not wipe the add-game form');
    await q.click('.top .t2'); await sleep(1800);   // leave the field: the refresh now runs, and the typed text comes back
    ok((await q.inputValue('#h')) === 'Zed United' && (await q.inputValue('#tp')) === 'Draw no bet', 'and the typed text is still there after the refresh');
    await q.click('.nav [data-tab="cats"]'); await q.waitForSelector('#add'); const before = await q.locator('.catrow').count();
    await q.click('#add'); await q.waitForSelector('#save'); await q.fill('#n', 'Dbl'); await q.fill('#p', '1500');
    await q.evaluate(() => { const s = document.getElementById('save'); s.click(); s.click(); }); await sleep(1500);
    const after = (await A('/categories')).categories.filter(c => c.name === 'Dbl').length; ok(after === 1, 'a double tap on Save makes one category (' + after + ')');
    ok(errs.length === 0, 'no page errors (' + errs.slice(0, 2).join(' | ') + ')');
    await c2.close();
  } catch (e) { ok(false, 'crashed: ' + e.stack.split('\n').slice(0, 6).join(' | ')); }
  await b.close(); srv.kill(); f.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

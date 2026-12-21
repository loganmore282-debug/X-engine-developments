'use strict';
// Users tab: find a phone number, see what it bought, block / unblock it. A blocked number and its devices cannot pay, restore history, get texts or read paid tips. Run: node test/users.test.js [screenshot folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'); const { chromium } = require('playwright');
const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 5800 + Math.floor(Math.random() * 150), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/b' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DA = 'a'.repeat(32), DB = 'b'.repeat(32), DC = 'c'.repeat(32), DD = 'd'.repeat(32);
  const call = async (p, o = {}) => { const r = await fetch(U + p, Object.assign({ headers: Object.assign({ 'x-device': DA, 'Content-Type': 'application/json' }, o.h || {}) }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const A = (p, m, body, key) => call('/sec9/api' + p, { method: m || 'GET', body, h: { 'x-admin-key': key === undefined ? 'adminkey123' : key } });
  const buy = async (dev, phone, cat) => { const r = await call('/api/pay', { method: 'POST', body: { device: dev, categoryId: cat, phone } }); if (r.s !== 200) return r; const ref = Object.keys(f.st.collects).pop(); await fetch(`http://127.0.0.1:${fp}/fake/approve/${ref}`); for (let i = 0; i < 12; i++) { await sleep(500); const s = (await call('/api/order/' + r.j.orderId, { h: { 'x-device': dev } })).j; if (s.status === 'paid') return Object.assign(r, { paid: true }); } return r; };
  const b = await chromium.launch(), errs = [];
  try {
    const cat = (await A('/categories', 'POST', { name: 'Football', price: 3000, code: 'ABC123' })).j.category;
    await A('/games', 'POST', { categoryId: cat.id, day: 'today', home: 'Arsenal', away: 'Chelsea', league: 'EPL', time: '20:00', tip: 'SECRET-TIP-1', odds: 1.6 });
    ok((await call('/sec9/api/users', { h: { 'x-admin-key': 'wrong' } })).s === 401 && (await call('/sec9/api/users/772000111/block', { method: 'POST' })).s === 401, 'users routes need the admin key');
    let u = (await A('/users')).j; ok(u.total === 0 && u.paying === 0 && u.blocked === 0 && u.users.length === 0, 'no users before anybody pays');

    // ---- buying, then finding the number
    const p1 = await buy(DA, '0772000111', cat.id); ok(p1.paid, 'a first purchase goes through');
    await call('/api/pay', { method: 'POST', body: { device: DB, categoryId: cat.id, phone: '0752333444' } });   // an attempt that is never approved
    u = (await A('/users')).j; ok(u.total === 2 && u.paying === 1 && u.users.length === 2 && u.users[0].phone === '752333444', 'two numbers listed, newest activity first (' + u.total + ')');
    const row = u.users.find(x => x.phone === '772000111'); ok(row && row.paid === 1 && row.spent === 3000 && row.orders === 1 && row.devices === 1 && row.blocked === false, 'the paying number shows 1 paid, UGX 3,000, 1 device');
    for (const q of ['772000', '0772 000 111', '+256772000111', '256772000111', '772000111', '000111']) ok((await A('/users?q=' + encodeURIComponent(q))).j.users.some(x => x.phone === '772000111'), 'search finds it with "' + q + '"');
    ok((await A('/users?q=999')).j.users.length === 0 && (await A('/users?filter=paid')).j.users.length === 1 && (await A('/users?filter=blocked')).j.users.length === 0, 'search for nothing, the Paid filter and the Blocked filter work');
    const nf = (await A('/users?q=0773999888')).j; ok(nf.users.length === 0 && nf.exact === '773999888', 'a full number nobody used still answers "exact" so it can be opened and blocked');
    let d = (await A('/users/0772000111')).j.user; ok(d.orderList.length === 1 && d.orderList[0].status === 'paid' && d.orderList[0].category === 'Football' && d.orderList[0].amount === 3000 && d.blocked === false, 'the detail lists the purchase');
    ok((await A('/users/12345')).s === 400 && (await A('/users/abc/block', 'POST')).s === 400 && (await A('/users/0812000000')).s === 400, 'a bad number (too short, letters, not a 07 number) is refused');

    // ---- blocking
    ok((await call('/api/category/' + cat.id)).j.unlocked === true, 'before blocking: tips are readable');
    const bl = await A('/users/0772000111/block', 'POST', { note: '<script>x</script> chargeback ' + 'z'.repeat(200) });
    ok(bl.s === 200 && bl.j.user.blocked === true && bl.j.user.note.length <= 120 && bl.j.user.blockedAt > 0, 'blocking works and the note is capped at 120 characters');
    ok((await A('/users?filter=blocked')).j.users.length === 1 && (await A('/users')).j.blocked === 1, 'it appears under Blocked and the count says 1');
    let r = await call('/api/category/' + cat.id); ok(r.j.unlocked === false && !JSON.stringify(r.j).includes('SECRET-TIP') && r.j.code === null, 'a blocked device sees the category locked, no tips, no code');
    ok((await call('/api/order/' + p1.j.orderId + '/tips')).s === 404 && (await call('/api/order/' + p1.j.orderId + '/resend', { method: 'POST', body: {} })).s === 404, 'paid tips and the resend text are refused');
    ok((await call('/api/history')).j.orders.length === 0, 'its history is empty');
    r = await call('/api/pay', { method: 'POST', body: { device: DA, categoryId: cat.id, phone: '0752111222' } }); ok(r.s === 403 && /can no longer buy tips/.test(r.j.error), 'the blocked device cannot pay even with another number (' + r.s + ')');
    r = await call('/api/pay', { method: 'POST', body: { device: DC, categoryId: cat.id, phone: '0772000111' } }); ok(r.s === 403, 'the blocked number cannot pay from a new device');
    const smsBefore = f.st.sms.length;
    await call('/api/recover/request', { method: 'POST', body: { phone: '0772000111' } }); await sleep(600); ok(f.st.sms.length === smsBefore, 'no recovery code is texted to a blocked number');
    ok((await call('/api/recover/confirm', { method: 'POST', body: { phone: '0772000111', device: DC, code: '1234' } })).s === 400, 'recovery for a blocked number is refused');
    r = await buy(DD, '0701222333', cat.id); ok(r.paid, 'everybody else can still buy');
    ok((await call('/api/category/' + cat.id, { h: { 'x-device': DD } })).j.unlocked === true, 'and read their tips');
    ok((await call('/api/category/' + cat.id, { h: { 'x-device': DB } })).j.unlocked === false, 'an unrelated device is unaffected');
    d = (await A('/users/0772000111')).j.user; ok(d.blocked && d.orderList.length === 1, 'the blocked number keeps its history in admin');
    // a number nobody used can be blocked in advance
    ok((await A('/users/0773999888/block', 'POST', { note: 'seen elsewhere' })).j.user.blocked === true && (await A('/users?filter=blocked')).j.users.length === 2, 'a number with no purchases can be blocked in advance and is listed');
    r = await call('/api/pay', { method: 'POST', body: { device: DC, categoryId: cat.id, phone: '0773999888' } }); ok(r.s === 403, 'that number is refused when it tries to pay');

    // ---- unblocking
    ok((await A('/users/0772000111/unblock', 'POST')).j.user.blocked === false, 'unblock works');
    r = await call('/api/category/' + cat.id); ok(r.j.unlocked === true && /SECRET-TIP-1/.test(JSON.stringify(r.j)), 'after unblocking the tips are readable again');
    ok((await call('/api/order/' + p1.j.orderId + '/tips')).s === 200 && (await call('/api/history')).j.orders.length === 1, 'tips and history are back');
    ok((await call('/api/pay', { method: 'POST', body: { device: DC, categoryId: cat.id, phone: '0772000111' } })).s === 200, 'the number can pay again');
    ok((await A('/users?filter=blocked')).j.users.length === 1, 'only the pre-blocked number is left under Blocked');

    // ---- the admin screens
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
    await p.goto(U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('.catrow');
    const nav = await p.evaluate(() => [...document.querySelectorAll('.nav div')].map(e => ({ t: e.textContent.trim(), w: e.scrollWidth, c: e.clientWidth, r: e.getBoundingClientRect().right })));
    ok(nav.length === 6 && nav.map(x => x.t).join() === 'Categories,Games,News,Sales,Users,Settings' && nav.every(x => x.w <= x.c + 1 && x.r <= 361), 'the bottom bar has six tabs and every label fits (' + nav.map(x => x.t + ':' + x.w + '/' + x.c).join(' ') + ')');
    await p.click('.nav [data-tab=users]'); await p.waitForSelector('#uq'); await sleep(500);
    const cards = await p.locator('.kp').innerText(); ok(/People\s*4/.test(cards) && /Have paid\s*2/.test(cards), 'the Users tab shows the counts (' + cards.replace(/\s+/g, ' ') + ')');
    ok((await p.locator('#ul .catrow').count()) === 4 && /0772 000 111/.test(await p.locator('#ul').innerText()), 'the list shows the numbers in 0772 000 111 form');
    if (process.argv[2]) { fs.mkdirSync(process.argv[2], { recursive: true }); await p.screenshot({ path: path.join(process.argv[2], 'users-list.png') }); }
    await p.fill('#uq', '772000'); await sleep(700); ok((await p.locator('#ul .catrow').count()) === 1 && /0772 000 111/.test(await p.locator('#ul').innerText()), 'typing digits narrows the list as you type');
    await p.fill('#uq', '0773 999 888'); await sleep(700); ok(/No purchases from 0773 999 888/.test(await p.locator('#ul').innerText()) === false, 'a number with a block entry is listed (it is under Blocked)');
    await p.fill('#uq', '0712 345'); await sleep(700); ok((await p.locator('#ul .catrow').count()) === 0 && /Nobody matches/.test(await p.locator('#ul').innerText()), 'an unknown partial number says nobody matches');
    await p.fill('#uq', '0774 888 777'); await sleep(700); ok(/No purchases from 0774 888 777/.test(await p.locator('#ul').innerText()) && (await p.locator('#ul [data-u]').count()) === 1, 'a full unknown number offers "Open this number"');
    await p.fill('#uq', ''); await sleep(600);
    await p.click('#ul .catrow:has-text("0772 000 111")'); await p.waitForSelector('#ublk'); await sleep(400);
    ok(/Paid purchases\s*1/.test(await p.locator('.sc').innerText()) && /Football/.test(await p.locator('.sc').innerText()) && (await p.locator('#ublk.red').count()) === 1, 'the detail page shows the totals, the purchase and a red Block button');
    if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'users-detail.png') });
    await p.fill('#unote', 'chargeback'); await p.click('#ublk'); await p.waitForSelector('.dlg'); await sleep(250);
    ok(/Block 0772 000 111\?/.test(await p.locator('.dlg').innerText()), 'blocking asks first');
    await p.click('.dlg .btn.red'); await p.waitForSelector('#uub'); await sleep(500);
    ok(/Since/.test(await p.locator('.sc').innerText()) && /Reason: chargeback/.test(await p.locator('.sc').innerText()) && (await p.locator('.top .pill', { hasText: 'Blocked' }).count()) === 1, 'after blocking: "Since ...", the reason and a Blocked mark');
    if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'users-blocked.png') });
    await p.click('#bk'); await p.waitForSelector('#uq'); await sleep(500);
    ok((await p.locator('#ul .catrow:has-text("0772 000 111") .bdg').count()) === 1, 'back on the list the number carries a red Blocked badge');
    await p.click('[data-f=blocked]'); await sleep(700); ok((await p.locator('#ul .catrow').count()) === 2, 'the Blocked filter lists both blocked numbers');
    await p.click('#ul .catrow:has-text("0772 000 111")'); await p.waitForSelector('#uub'); await p.click('#uub'); await p.waitForSelector('.dlg'); await p.click('.dlg .btn.red'); await p.waitForSelector('#ublk'); await sleep(300);
    ok((await A('/users/0772000111')).j.user.blocked === false, 'unblocking from the page works');
    ok(errs.length === 0, 'no page errors (' + errs.join(' | ').slice(0, 200) + ')');
  } catch (e) { fail++; console.log('FAIL exception', e && e.stack || e); }
  await b.close(); srv.kill(); f.stop && f.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

'use strict';
// Admin dashboard, phone size: every recent transaction shows its member and opens that member on a tap; a failed recharge says Failed with the amount tried, never "+UGX 0".
const http = require('http'), fs = require('fs'), path = require('path');
const { harness } = require('./test-choco-lib.js'); const { chromium } = require('playwright');
const ROOT = path.join(__dirname, 'admin'); const h = harness('recenttx'); let b, srv;
(async () => {
  try {
    await h.start({ TZ: 'UTC' });
    const m1 = await h.signup(h.UG(1), { fund: 100000 }), m2 = await h.signup(h.UG(2), { fund: 20000 });
    await h.withDb(async st => {
      const row = (_id, userId, x) => st.collection('transactions').updateOne({ _id }, { $set: Object.assign({ userId, type: 'deposit', regionKey: 'ug' }, x) }, { upsert: true });
      await row('t-fail', m1.uid, { amount: 0, displayAmount: 15000, status: 'failed', description: 'Deposit: Failed (UGX 15,000)', createdAt: new Date(Date.now() + 9000) });
      await row('t-old', m1.uid, { amount: 0, status: 'failed', description: 'Deposit: Failed (UGX 18,000)', createdAt: new Date(Date.now() + 8000) });
      await row('t-wait', m2.uid, { amount: 25000, status: 'pending', description: 'Deposit: Processing (UGX 25,000)', createdAt: new Date(Date.now() + 7000) });
      await row('t-gone', 'nobody', { amount: 500, status: 'success', description: 'x', createdAt: new Date(Date.now() + 6000) });
    });
    await h.sleep(900);
    const plain = (await h.admin('POST', '/admin/transactions/list', { limit: 12 }, 'ug')).j.transactions; h.ok(plain.every(t => !('userPhone' in t)), 'the big list does not look members up');
    srv = http.createServer((q, r) => { let f = path.join(ROOT, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(d); }); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, serviceWorkers: 'block' })).newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    const SERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
    await p.route(SERVER + '/**', async route => { const u = new URL(route.request().url()); await route.fulfill({ response: await route.fetch({ url: h.base + u.pathname + u.search }) }); });
    await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await p.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' }); await p.fill('#keyInput', h.KEY); await p.click('#loginBtn');
    await p.waitForSelector('#dashTx tr[data-uid]', { timeout: 12000 }); await p.waitForTimeout(500);
    const rows = await p.$$eval('#dashTx tr', a => a.map(r => [...r.cells].map(c => c.innerText.replace(/\s+/g, ' ').trim())));
    const ph = s => String(s).replace(/\D/g, '').slice(-9), acc = async uid => (await h.admin('POST', '/admin/user/detail', { userId: uid }, 'ug')).j.user;
    const u1 = await acc(m1.uid), u2 = await acc(m2.uid);
    h.ok(ph(rows[0][1]).endsWith(ph(u1.phone)) , 'the row names its member: ' + rows[0].join(' | ')); h.ok(ph(rows[2][1]) === ph(u2.phone), 'another row, another member: ' + rows[2].join(' | '));
    h.ok(/Failed/.test(rows[0][2]) && /^UGX 15,000$/.test(rows[0][3]), 'a failed recharge says Failed with the amount tried'); h.ok(/^UGX 18,000$/.test(rows[1][3]), 'also when only its text holds the amount');
    h.ok(/Processing/.test(rows[2][2]) && /^UGX 25,000$/.test(rows[2][3]), 'a waiting one is not shown as money in'); h.ok(/Deleted user/.test(rows[3][1]) && /^\+UGX 500$/.test(rows[3][3]), 'a deleted member: ' + rows[3].join(' | '));
    h.ok(!rows.some(r => /[+−]UGX 0$/.test(r[3])), 'no "+UGX 0" anywhere');
    if (process.env.SHOT) { await p.$eval('#dashTx', e => e.closest('.panel-card').scrollIntoView()); await p.evaluate(() => scrollBy(0, -110)); await p.waitForTimeout(300); await p.screenshot({ path: process.env.SHOT + '-list.png' }); }
    h.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nothing sticks out sideways');
    await p.click('#dashTx tr:nth-child(3)'); await p.waitForSelector('#userTx', { timeout: 8000 }); await p.waitForTimeout(400);
    const txt = await p.$eval('.modal', e => e.innerText); h.ok(txt.replace(/\D/g, '').includes(ph(u2.phone)), 'a tap opens the member who made it');
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-user.png' });
    h.ok(!errs.length, 'no page errors: ' + errs.join(' | '));
    await b.close(); srv.close(); await h.finish('recent transactions'); process.exit(0);
  } catch (e) { try { if (b) await b.close(); if (srv) srv.close(); } catch (_) {} await h.fail(e); }
})();

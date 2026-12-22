'use strict';
// The payment lookup: MarzPay answers "was it paid?" only for ITS OWN transaction id (from the reply that sent the prompt), not for our reference.
// Before: pawaTips asked with its own reference, MarzPay said "not found", and a paid order stayed on "Processing". Run: node test/marzid.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'); const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 4890 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  const P = async (p, body, dev) => { const r = await fetch(U + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-device': dev }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  const status = async (id, dev) => (await (await fetch(U + '/api/order/' + id, { headers: { 'x-device': dev } })).json()).status;
  const waitFor = async (id, dev, want, ms) => { const t0 = Date.now(); let s; while (Date.now() - t0 < ms) { s = await status(id, dev); if (s === want) return s; await sleep(400); } return s; };
  try {
    const cat = (await A('/categories', 'POST', { name: 'VVIP', price: 500 })).j.category; await A('/games', 'POST', { categoryId: cat.id, day: 'today', home: 'A', away: 'B', league: 'L', time: '23:00', tip: 'Home win', odds: 1.8 });
    // ---------- 1. paid on the phone -> the page unlocks, with MarzPay only knowing its own transaction id ----------
    const D1 = 'a'.repeat(32), p1 = await P('/api/pay', { device: D1, categoryId: cat.id, phone: '0769968158' }, D1);
    ok(p1.status === 200 && p1.j.orderId, 'the payment prompt is sent');
    const ref1 = Object.keys(f.st.collects).pop(), tx1 = f.st.collects[ref1];
    ok(tx1.uuid && tx1.callback && /\/api\/marzpay\/notify$/.test(tx1.callback), 'MarzPay is given our notice address (' + tx1.callback + ')');
    ok(await status(p1.j.orderId, D1) === 'pending', 'before the buyer approves it is waiting');
    await fetch(`http://127.0.0.1:${fp}/fake/approve/${ref1}`);
    ok(await waitFor(p1.j.orderId, D1, 'paid', 6000) === 'paid', 'after the buyer approves, the order becomes paid (found by MarzPay\'s id)');
    const tips = await fetch(U + '/api/order/' + p1.j.orderId + '/tips', { headers: { 'x-device': D1 } }); ok(tips.status === 200, 'the tips are open');
    // ---------- 2. the notice makes it settle at once, without waiting for the sweep ----------
    const D2 = 'b'.repeat(32), p2 = await P('/api/pay', { device: D2, categoryId: cat.id, phone: '0752000222' }, D2), ref2 = Object.keys(f.st.collects).pop();
    await fetch(`http://127.0.0.1:${fp}/fake/approve/${ref2}`); await fetch(`http://127.0.0.1:${fp}/fake/notify/${ref2}`);
    ok(await waitFor(p2.j.orderId, D2, 'paid', 2500) === 'paid', 'a MarzPay notice settles the order within seconds');
    // ---------- 3. a notice alone never pays: MarzPay's API must confirm ----------
    const D3 = 'c'.repeat(32), p3 = await P('/api/pay', { device: D3, categoryId: cat.id, phone: '0772000333' }, D3), ref3 = Object.keys(f.st.collects).pop();
    await fetch(`http://127.0.0.1:${fp}/fake/notify/${ref3}`); await sleep(1500);   // the fake sent "completed" but the payment is still processing at MarzPay
    ok(await status(p3.j.orderId, D3) === 'pending', 'a notice for a payment MarzPay still shows as processing does not pay it');
    const forged = await fetch(U + '/api/marzpay/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transaction: { uuid: 'zzzzzzzz-1', reference: p3.j.orderId, status: 'completed' } }) }); ok(forged.status === 200, 'a forged notice is answered but ignored');
    await sleep(800); ok(await status(p3.j.orderId, D3) === 'pending', 'a forged notice does not pay');
    // ---------- 4. admin: mark a stuck purchase as paid ----------
    const ord = (await A('/users/772000333')).j.user.orderList[0]; ok(ord && ord.status === 'pending', 'the admin sees the waiting purchase');
    let mk = await A('/orders/' + ord.id + '/paid', 'POST', {}); ok(mk.status === 200 && mk.j.ok, 'Mark paid works');
    ok(await status(p3.j.orderId, D3) === 'paid', 'the buyer now has it');
    mk = await A('/orders/' + ord.id + '/paid', 'POST', {}); ok(mk.j.already === true, 'marking twice changes nothing');
    ok((await fetch(U + '/sec9/api/orders/' + ord.id + '/paid', { method: 'POST' })).status === 401, 'without the admin key it is refused');
    ok((await A('/orders/not-an-id/paid', 'POST', {})).status === 404, 'an unknown purchase is a 404');
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  srv.kill(); f.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

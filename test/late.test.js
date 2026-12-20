'use strict';
// A payment that times out is still re-checked, so money that moves late still unlocks the tips; a payment the provider said "failed" is not revived.
// Also: hostile ids can't crash the server. Run: node test/late.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 3700 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/bk', TIPS_SECRETS_FILE: dir + '/none.js', KT_ORDER_TTL_MS: '1500', KT_LATE_GAP_MS: '800' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DEV = 'e'.repeat(32);
  const call = async (p, o = {}) => { const r = await fetch(U + p, Object.assign({ headers: { 'x-device': DEV, 'Content-Type': 'application/json', 'x-admin-key': 'adminkey123' } }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  try {
    const c = (await call('/sec9/api/categories', { method: 'POST', body: { name: 'Late', price: 2000 } })).j.category;
    await call('/sec9/api/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home: 'A', away: 'B', league: 'L', time: '20:00', tip: 'Home win', odds: 1.5 } });
    // 1. times out, then the money moves late -> unlocked
    const p1 = await call('/api/pay', { method: 'POST', body: { device: DEV, categoryId: c.id, phone: '0772000111' } }); ok(p1.s === 200, 'pay accepted');
    await sleep(2200); ok((await call('/api/order/' + p1.j.orderId)).j.status === 'failed', 'an unconfirmed payment shows as failed after the time limit');
    await fetch(`http://127.0.0.1:${fp}/fake/approve/${Object.keys(f.st.collects).pop()}`);
    let st = ''; for (let i = 0; i < 30 && st !== 'paid'; i++) { await sleep(500); st = (await call('/api/order/' + p1.j.orderId)).j.status; }
    ok(st === 'paid', 'money that moved late still marks the order paid (' + st + ')');
    ok((await call('/api/order/' + p1.j.orderId + '/tips')).j.games.length === 1, 'and the tips unlock');
    // 2. the provider said failed -> never revived
    const DEV2 = 'f'.repeat(32), p2 = await call('/api/pay', { method: 'POST', body: { device: DEV2, categoryId: c.id, phone: '0772000222' } });
    const ref2 = Object.keys(f.st.collects).pop(); await fetch(`http://127.0.0.1:${fp}/fake/fail/${ref2}`);
    const o2 = await fetch(U + '/api/order/' + p2.j.orderId, { headers: { 'x-device': DEV2 } }).then(r => r.json()); ok(o2.status === 'failed', 'provider failure shows failed');
    await fetch(`http://127.0.0.1:${fp}/fake/approve/${ref2}`); await sleep(3500);
    const o2b = await fetch(U + '/api/order/' + p2.j.orderId, { headers: { 'x-device': DEV2 } }).then(r => r.json()); ok(o2b.status === 'failed', 'a payment the provider failed is not revived');
    // 3. hostile ids cannot crash the server
    for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', '%']) { await fetch(U + '/api/order/' + id, { headers: { 'x-device': DEV } }).catch(() => {}); await fetch(U + '/api/news/' + id).catch(() => {}); await fetch(U + '/api/category/' + id, { headers: { 'x-device': DEV } }).catch(() => {}); }
    ok((await call('/health')).s === 200, 'server still up after __proto__ / constructor ids');
    ok((await call('/api/order/__proto__')).s === 404 && (await call('/api/category/constructor')).s === 404, 'those ids are plain not-found');
  } catch (e) { ok(false, 'test crashed: ' + e.message); }
  srv.kill(); f.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

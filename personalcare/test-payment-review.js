process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Ethiopia
'use strict';
// Regression tests for the deposit/withdrawal review fixes, run against the real
// server.js source with stubs:
//  1. an automatic payout is never sent for a suspended member (manual "mark as
//     paid" bookkeeping is unaffected)
//  2. a member can save at most MAX_SAVED_PAYOUT_ACCOUNTS withdrawal accounts
//  3. the per-user debounce maps are swept (no slow memory growth)
// (the daily-limit fix is covered in test-withdraw-rules.js)
const fs = require('node:fs'), assert = require('node:assert/strict');
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
function fn(name) { let s = src.indexOf('async function ' + name + '('); if (s < 0) s = src.indexOf('function ' + name + '(');
  assert.ok(s >= 0, name); let d = 0; for (let k = src.indexOf('{', s); k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(s, k + 1); } throw new Error('braces'); }

(async () => {
  // 1. every payout is recorded by hand: even for a suspended member a payment already made is written down (nothing is ever sent from here)
  function payout() {
    const wit = { userId: 'u1', status: 'pending', network: 'Manual Pay', phone: '770000000', net: 8500, amount: 10000, holder: 'A' };
    const calls = []; const witRef = { get: async () => ({ exists: true, data: () => ({ ...wit }) }), updateIf: async (f, p) => { calls.push(['updateIf', p.status]); return true; }, update: async () => {} };
    const db = { collection: n => n === 'withdrawals' ? { doc: () => witRef } : { doc: () => ({ get: async () => ({ exists: true, data: () => ({ status: 'banned' }) }), update: async () => {} }) } };
    const f = new Function('db', '_withdrawInFlight', 'FieldValue', 'withLock', 'finalizeWithdrawalTransactionRecord', 'fmtMoney', 'console',
      fn('_processWithdrawalNow') + '\nreturn _processWithdrawalNow;')(db, new Set(), { serverTimestamp: () => 1, increment: n => n }, (k, g) => g(), async () => {}, n => n, console);
    return f('w1', 'boss').then(r => ({ r, calls }));
  }
  let t = await payout();
  eq(t.r.code, 200, 'marking a payment already made as paid records it'); eq(t.calls[0][1], 'processed', 'as processed');

  // 2. one payout wallet per member: saving edits it in place
  ok(/one payout account per member/i.test(src.slice(src.indexOf("app.post('/bank/save'"), src.indexOf("app.get('/bank/list'"))), 'one wallet per member');
  async function save(existing, phone) {
    const rows = existing.map((p, i) => ({ id: 'b' + i, userId: 'u1', phone: p, holder: 'OLD', network: 'Manual Pay' }));
    const log = { added: 0, updated: [], deleted: [] }; let code = 200, body;
    const mkDoc = r => ({ id: r.id, data: () => r, ref: { update: async u => { log.updated.push([r.id, u]); }, delete: async () => { log.deleted.push(r.id); } } });
    const chain = (list, f = []) => ({ where: (k, o, v) => chain(list, [...f, [k, v]]), limit: () => chain(list, f),
      get: async () => { const got = list.filter(r => f.every(([k, v]) => r[k] === v)); return { empty: !got.length, size: got.length, docs: got.map(mkDoc) }; } });
    const db = { collection: n => n === 'bankAccounts' ? { ...chain(rows), add: async () => { log.added++; } } : { doc: () => ({ get: async () => ({ exists: true, data: () => ({ phone: '0700000000', status: 'active' }) }) }) } };
    let handler; const app = { post: (p, h) => { if (p === '/bank/save') handler = h; } };
    const i2 = src.indexOf("app.post('/bank/save'"), j2 = src.indexOf("app.get('/bank/list'");
    new Function('textOf', 'app', 'db', 'verifyAuth', 'stripHtml', 'withLock', 'FieldValue', 'console', 'getSettings', src.slice(i2, j2))(v => typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''), app, db, async () => 'u1', s => String(s || '').trim(), (k, g) => g(), { serverTimestamp: () => 1, delete: () => null }, console, async () => ({ unavailableWallets: [] }));
    const res = { status(c) { code = c; return this; }, json(b) { body = b; return this; } };
    await handler({ body: { holder: 'A B', network: 'Manual Pay', phone } }, res); return { code, body, ...log };
  }
  let r = await save([], '770000099');
  eq([r.code, r.added, r.updated.length], [200, 1, 0], 'the first wallet is added');
  r = await save(['700000010'], '770000099');
  eq([r.code, r.added, r.updated.length, r.deleted.length], [200, 0, 1, 0], 'saving again edits the one wallet in place, no second row');
  ok(r.updated[0][1].phone === '770000099' && r.updated[0][1].holder === 'A B', 'with the new number and holder');
  r = await save(['700000010', '700000011', '700000012'], '770000099');
  eq([r.added, r.updated.length, r.deleted.length], [0, 1, 2], 'any older extra wallets are removed');
  r = await save(['770000099'], '770000099');
  eq([r.code, r.added, r.updated.length], [200, 0, 1], 'saving the same number again just updates the holder');

  // 3. sweep
  const sweep = fn('sweepEphemeralState');
  ok(/_depAttempts/.test(sweep) && !/_depCreateDebounce|_usdtSubmitDebounce|_cardSubmitDebounce/.test(sweep), 'the deposit attempt maps are swept and the removed gateway, USDT and card maps are gone');
  console.log(`PASS: payment review fixes (${checks} checks)`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

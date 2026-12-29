'use strict';
// Manual MTN / Airtel recharge (Ghana): the numbers and names typed in the admin panel, the member's
// order + claim, and the guarantee that NOTHING here credits a wallet. Real server.js source against mocks.
const fs = require('node:fs'), assert = require('node:assert/strict');
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const a = src.indexOf('// ── MANUAL MTN / AIRTEL RECHARGE (Ghana) ──'), b = src.indexOf('// END MANUAL MTN / AIRTEL RECHARGE', a);
ok(a >= 0 && b > a, 'manual recharge block found');
const block = src.slice(a, b);
// The REAL phone helpers of server.js (region, localDigits, cleanPhone, badPhoneMessage), so a number is judged exactly as in production.
const cut = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i); if (i < 0 || j < 0) throw new Error('cannot cut ' + from); return src.slice(i, j); };
const phoneSrc = cut('const POTATO_REGIONS = {', 'function currentRegionKey()') + 'function currentRegionKey(){}\n' + cut('function localDigits(raw, region) {', '// Synthetic login email') + cut('function cleanPhone(raw, region) {', '// Does a cleaned number look like');

// ── in-memory database with just what the block uses ──
const SERVER_TS = { __ts: true };
function makeDb() {
  const cols = new Map(); let n = 0;
  const col = name => { if (!cols.has(name)) cols.set(name, new Map()); return cols.get(name); };
  const snapOf = (name, id) => { const row = col(name).get(id); return { id, exists: !!row, data: () => row && structuredClone(row), ref: refOf(name, id) }; };
  const refOf = (name, id) => ({
    id,
    get: async () => snapOf(name, id),
    set: async v => { col(name).set(id, structuredClone(v)); },
    update: async v => { const r = col(name).get(id); if (!r) throw new Error('NOT_FOUND'); Object.assign(r, structuredClone(v)); },
    updateIf: async (f, v) => { const r = col(name).get(id); if (!r) return false; for (const k of Object.keys(f)) if (r[k] !== f[k]) return false; Object.assign(r, structuredClone(v)); return true; },
    delete: async () => { col(name).delete(id); },
  });
  const query = (name, filters = []) => ({
    where: (f, o, v) => query(name, filters.concat([[f, v]])),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...col(name).keys()].map(id => snapOf(name, id)).filter(s => filters.every(([f, v]) => s.data()[f] === v)), get size() { return this.docs.length; } }),
  });
  return { cols, col, collection: name => ({
    doc: id => refOf(name, id || ('id' + (++n))),
    add: async v => { const id = 'id' + (++n); col(name).set(id, structuredClone(v)); return refOf(name, id); },
    where: (f, o, v) => query(name, [[f, v]]),
    get: async () => query(name).get(),
  }) };
}
function build(db, ctx) {
  const handlers = {};
  const app = { get: (p, h) => { handlers['GET ' + p] = h; }, post: (p, h) => { handlers['POST ' + p] = h; } };
  const mk = new Function('app', 'db', 'ctx', 'FieldValue', 'tsMillis', 'MAX_MONEY_AMOUNT', 'fmtMoney', 'paymentAmount', 'getSettings',
    'verifyAuth', 'verifyAdmin', 'verifyOwner', 'logAdminAction', 'uniqueRef', 'nowStr', 'newStatementId', '_userBeingDeleted',
    'require', phoneSrc + '\n' + block + '\nreturn { extractManualRef, extractManualAmount, sweepManualOrders, activePayChannels, dropPayChannelsCache };');
  const api = mk(app, db, ctx, { serverTimestamp: () => SERVER_TS }, v => (v && v.getTime ? v.getTime() : 0), 1e9,
    n => 'GHS ' + n, v => Number(v), async () => ({ minDeposit: 300 }),
    async () => ctx.user, () => ctx.admin, () => ctx.owner, () => {}, async l => l + (++ctx.refN), () => ({ date: '01/01/2026', time: '10:00' }), () => 'S' + (++ctx.refN), new Set(), p => require(__dirname + '/' + p.replace(/^\.\//, '')));
  return { handlers, api };
}
async function call(h, body, opts = {}) {
  const out = { code: 200, body: null };
  const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; }, set() { return this; } };
  await h({ body, headers: {}, ...opts }, res);
  return out;
}
const LOGO = 'data:image/png;base64,iVBORw0KGgo=';

(async () => {
  const db = makeDb();
  const ctx = { user: 'u1', owner: true, admin: true, refN: 0 };
  const { handlers: H, api } = build(db, ctx);
  db.col('users').set('u1', { phone: '+233571111111', status: 'active', walletBalance: 100, totalDeposited: 0 });
  db.col('users').set('u2', { phone: '+233552222222', status: 'active', walletBalance: 0, totalDeposited: 0 });
  db.col('users').set('ban', { phone: '+233583333333', status: 'banned' });

  // ── reference extraction (what a pasted SMS / Transaction ID may be) ──
  const X = api.extractManualRef;
  eq(X('You have sent GHS 30,000 to MARY NAKATO (233572123456) on 2026-01-02 13:07:25. Fee GHS 0. Financial Transaction Id: 71234567890. Your new balance is GHS 12,500.'), { ref: '71234567890', kind: 'mtn' }, 'MTN SMS: Financial Transaction Id');
  eq(X('TID: MP233102.1307.A12345. You have sent GHS 30,000 to MARY NAKATO 0552123456.'), { ref: 'MP233102.1307.A12345', kind: 'airtel' }, 'Airtel SMS: TID');
  eq(X('Trans ID 1234ABCD99 GHS 30,000 sent'), { ref: '1234ABCD99', kind: 'airtel' }, 'Trans ID label');
  eq(X('71234567890'), { ref: '71234567890', kind: 'mtn' }, 'a bare MTN Transaction ID');
  eq(X('mp233102.1307.a12345'), { ref: 'MP233102.1307.A12345', kind: 'airtel' }, 'a bare Airtel TID (any case)');
  for (const bad of ['', 'hello', '12345', 'ABCDEFGHIJ', 'I paid', 'Transaction ID: abc', 'TID', 'sent GHS 30,000 to Mary']) eq(X(bad), null, 'refused: ' + bad);
  eq(api.extractManualAmount('You have sent GHS 30,000 to X. Fee GHS 500. Your new balance is GHS 12,500'), 30000, 'amount: the sent figure, not the fee or the balance');
  eq(api.extractManualAmount('Paid GHS 1,550.50 on'), 1550.5, 'amount with comma and cents');
  eq(api.extractManualAmount('You have sent GH₵250.00 to X. Fee GH₵0.00. Balance GH₵1,000.00'), 250, 'amount in the cedi sign form (GH₵250.00)');
  eq(api.extractManualAmount('thank 100 for it'), null, 'the letter K inside a word is not money');
  eq(api.extractManualAmount('no money here'), null, 'no amount');

  // ── admin: payment numbers (an MTN / Airtel number and the name it is registered to) ──
  let r = await call(H['POST /admin/pay-channels/save'], { kind: 'mtn', accountName: 'Mary Nakato', accountNumber: '0572123456', logo: LOGO });
  eq(r.code, 200, 'owner can add an MTN number'); const c1 = r.body.id;
  eq([db.col('payChannels').get(c1).name, db.col('payChannels').get(c1).kind, db.col('payChannels').get(c1).accountNumber], ['MTN Mobile Money', 'mtn', '0572123456'], 'the network name is fixed by the kind');
  r = await call(H['POST /admin/pay-channels/save'], { kind: 'airtel', accountName: 'John Okello', accountNumber: '+233 552 987 654' });
  const c2 = r.body.id; ok(c2 && c2 !== c1, 'second payment number (Airtel)');
  eq(db.col('payChannels').get(c2).accountNumber, '0552987654', 'a +233 number is stored the way it is typed to pay: 0552987654');
  r = await call(H['POST /admin/pay-channels/save'], { name: 'Airtel Money', accountName: 'Old Style', accountNumber: '552111222', active: false });
  const c3 = r.body.id; eq([r.code, db.col('payChannels').get(c3).kind], [200, 'airtel'], 'the network may also be named (name: Airtel Money), nine digits are enough');
  for (const bad of [
    { kind: 'bank', accountName: 'a', accountNumber: '0572123456' },                       // not an MTN / Airtel network
    { name: 'Telebirr', accountName: 'a', accountNumber: '0572123456' },
    { kind: 'mtn', accountName: '', accountNumber: '0572123456' },                           // no account name
    { kind: 'mtn', accountName: '12345', accountNumber: '0572123456' },                      // a name with no letter
    { kind: 'mtn', accountName: 'a', accountNumber: '12' },
    { kind: 'mtn', accountName: 'a', accountNumber: '0812123456' },                          // does not start 02 or 05
    { kind: 'mtn', accountName: 'a', accountNumber: '+251911234567' },                       // another country
    { kind: 'mtn', accountName: 'a', accountNumber: '07721234567' },                         // too long
    { kind: 'mtn', accountName: 'a', accountNumber: '0572123456; drop', },
    { kind: 'mtn', accountName: 'a', accountNumber: '0572123456', logo: 'data:image/jpeg;base64,AAAA' }]) {
    r = await call(H['POST /admin/pay-channels/save'], bad); eq(r.code, 400, 'refused: ' + JSON.stringify(bad).slice(0, 70));
  }
  r = await call(H['POST /admin/pay-channels/save'], { kind: 'mtn', accountName: 'a', accountNumber: '0572123456', logo: 'data:image/png;base64,' + 'A'.repeat(300000) });
  eq(r.code, 400, 'an oversized logo is refused');
  ctx.owner = false;
  r = await call(H['POST /admin/pay-channels/save'], { kind: 'mtn', accountName: 'a', accountNumber: '0572123456' }); eq(r.code, 401, 'staff cannot add a payment number');
  r = await call(H['POST /admin/pay-channels/delete'], { id: c3 }); eq(r.code, 401, 'staff cannot delete one');
  ctx.owner = true;
  r = await call(H['POST /admin/pay-channels/save'], { id: c1, kind: 'mtn', accountName: 'Mary Nakato', accountNumber: '0572123456' });
  eq(db.col('payChannels').get(c1).logo, LOGO, 'editing without sending a logo keeps the logo');
  r = await call(H['POST /admin/pay-channels/save'], { id: c1, kind: 'mtn', accountName: 'Mary Nakato', accountNumber: '0572123456', logo: '' });
  eq(db.col('payChannels').get(c1).logo, '', 'an empty logo removes it');
  r = await call(H['POST /admin/pay-channels/list'], {});
  const l1 = r.body.channels.find(c => c.id === c1);
  ok(/^data:image\/png;base64,/.test(l1.shownLogo) && l1.ownLogo === false, 'with no logo of its own the admin sees the built-in MTN logo');
  ok(/^data:image\/png;base64,/.test(r.body.defaultLogos.airtel) && r.body.defaultLogos.mtn !== r.body.defaultLogos.airtel, 'the built-in MTN and Airtel logos are different pictures');
  await call(H['POST /admin/pay-channels/save'], { id: c1, kind: 'mtn', accountName: 'Mary Nakato', accountNumber: '0572123456', logo: LOGO });
  // a row from an older period (bank / Telebirr / Wave) is ignored, not shown and not counted
  db.col('payChannels').set('legacy', { name: 'Commercial Bank', kind: 'bank', accountName: 'Old', accountNumber: '1000809418239', active: true, order: 0 });
  db.col('payChannels').set('legacy2', { name: 'Telebirr', kind: 'wallet', accountName: 'Old', accountNumber: '0262499914', active: true, order: 0 });
  api.dropPayChannelsCache();
  r = await call(H['POST /admin/pay-channels/list'], {}); eq(r.body.channels.length, 3, 'admin sees the three MTN / Airtel numbers and none of the old bank / wallet rows');
  ok(r.body.channels.every(c => c.accountNumber && c.accountName), 'admin list carries the account numbers and names');
  r = await call(H['GET /public/pay-channels'], {});
  eq(r.body.channels.map(c => c.name), ['MTN Mobile Money', 'Airtel Money'], 'members see only the shown ones, in order, named by their network');
  ok(r.body.channels.every(c => !('accountNumber' in c) && !('accountName' in c)), 'the public list never carries an account number or name');
  eq(r.body.channels[0].logo, LOGO, 'an uploaded logo wins');
  ok(/^data:image\/png;base64,/.test(r.body.channels[1].logo), 'a number without a logo shows its built-in network logo');

  // ── member: order ──
  r = await call(H['POST /deposit/manual/order'], { amount: 100, channelId: c1 }); eq(r.code, 400, 'below the minimum is refused'); ok(/GHS 300/.test(r.body.message), 'the minimum is worded in GHS');
  r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: 'nope' }); eq(r.code, 400, 'unknown channel refused');
  r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: c3 }); eq(r.code, 400, 'a hidden channel cannot be ordered');
  ctx.user = 'ban'; r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: c1 }); eq(r.code, 403, 'a banned member is refused'); ctx.user = 'u1';
  r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: c1 });
  eq(r.code, 200, 'order created'); let o1 = r.body;
  eq([o1.accountName, o1.accountNumber, o1.channel.name], ['Mary Nakato', '0572123456', 'MTN Mobile Money'], 'the name and number to pay are returned');
  ok(o1.expiresAt - Date.now() > 29 * 60 * 1000 && o1.expiresAt - Date.now() <= 30 * 60 * 1000, 'thirty minute clock');
  const dep1 = db.col('pendingDeposits').get(o1.depositId);
  eq([dep1.status, dep1.method, dep1.amount, dep1.userId], ['pending', 'manual', 550, 'u1'], 'a pending manual order is stored');
  const realNow = Date.now;
  // switching to another payment address is a NEW order with a fresh thirty minute clock; the old unsent one is closed
  Date.now = () => realNow() + 60000; api.dropPayChannelsCache();
  r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: c2, depositId: o1.depositId });
  ok(r.body.depositId !== o1.depositId && r.body.reference !== o1.reference, 'switching starts a NEW order');
  eq([r.code, r.body.accountNumber, r.body.accountName], [200, '0552987654', 'John Okello'], 'with the other account ' + JSON.stringify(r.body));
  ok(r.body.expiresAt - o1.expiresAt >= 59000, 'and its clock starts over (a fresh thirty minutes)');
  eq(db.col('pendingDeposits').get(o1.depositId).status, 'failed', 'the old unsent order is closed');
  eq([...db.col('pendingDeposits').values()].filter(d => d.status === 'pending').length, 1, 'a member never has two open orders');
  const sw = r.body;
  // coming back after leaving: the SAME open order, same clock
  r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: c2, depositId: sw.depositId, resume: true });
  eq([r.body.depositId, r.body.expiresAt], [sw.depositId, sw.expiresAt], 'resume hands back the same order and the same clock');
  r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: c2, depositId: o1.depositId, resume: true });
  eq([r.code, r.body.code], [409, 'ORDER_GONE'], 'a closed order cannot be resumed');
  Date.now = realNow; api.dropPayChannelsCache();
  r = await call(H['POST /deposit/manual/order'], { amount: 700, channelId: c2 });
  ok(r.body.depositId !== sw.depositId, 'opening the pages again is a new order too');
  eq(db.col('pendingDeposits').get(sw.depositId).status, 'failed', 'and the previous one is closed');
  o1 = r.body;
  eq(db.col('pendingDeposits').get(o1.depositId).amount, 700, 'the new order carries the latest amount');

  // ── member: claim ──
  const bal = () => db.col('users').get('u1').walletBalance + ':' + db.col('users').get('u1').totalDeposited;
  const before = bal();
  r = await call(H['POST /deposit/manual/submit'], { depositId: o1.depositId, sms: 'I paid' });
  eq([r.code, r.body.message], [400, 'Please enter the correct payment SMS or Transaction ID.'], 'text without a Transaction ID is refused');
  r = await call(H['POST /deposit/manual/submit'], { depositId: 'missing', sms: '71234567890' }); eq(r.code, 404, 'unknown order');
  ctx.user = 'u2'; r = await call(H['POST /deposit/manual/submit'], { depositId: o1.depositId, sms: '71234567890' }); eq(r.code, 404, 'somebody else\'s order'); ctx.user = 'u1';
  Date.now = () => realNow() + 10000;
  r = await call(H['POST /deposit/manual/submit'], { depositId: o1.depositId, sms: 'You have sent GHS 700 to Mary Nakato. Fee GHS 0. Financial Transaction Id: 80123456789. New balance GHS 10,000.' });
  eq([r.code, r.body.state], [200, 'review'], 'an MTN SMS is accepted for review');
  const dep = db.col('pendingDeposits').get(o1.depositId);
  eq([dep.status, dep.pastedSmsTxId, dep.pastedSmsAmount, dep.pastedSmsAmountMatches], ['review', '80123456789', 700, true], 'claim stored with the code and the amount check');
  eq(bal(), before, 'submitting credits NOTHING');
  eq([...db.col('transactions').values()].filter(t => t.depositId === o1.depositId).length, 1, 'a Processing record appears in the member\'s history');
  Date.now = () => realNow() + 20000;
  r = await call(H['POST /deposit/manual/submit'], { depositId: o1.depositId, sms: '80123456789' });
  ok(r.body.alreadySubmitted, 'submitting the same order again changes nothing');
  eq([...db.col('transactions').values()].filter(t => t.depositId === o1.depositId).length, 1, 'and adds no second record');
  // the same real transfer cannot back a second claim by someone else
  ctx.user = 'u2';
  Date.now = () => realNow() + 30000;
  r = await call(H['POST /deposit/manual/order'], { amount: 550, channelId: c2 }); const o2 = r.body;
  Date.now = () => realNow() + 40000;
  r = await call(H['POST /deposit/manual/submit'], { depositId: o2.depositId, sms: 'Transaction ID: 80123456789' });
  eq(r.code, 409, 'a Transaction ID that is already claimed cannot be claimed again');
  eq(db.col('pendingDeposits').get(o2.depositId).status, 'pending', 'the refused order stays open');
  Date.now = () => realNow() + 50000;
  r = await call(H['POST /deposit/manual/submit'], { depositId: o2.depositId, sms: 'TID: MP233102.1307.A12345' });
  eq(r.body.state, 'review', 'a different code is fine');
  Date.now = realNow;
  eq(db.col('users').get('u2').walletBalance, 0, 'and still no credit');

  // ── expiry sweep ──
  ctx.user = 'u1'; ctx.owner = true;
  db.col('pendingDeposits').set('old', { userId: 'u1', method: 'manual', status: 'pending', amount: 1, expiresAt: new Date(Date.now() - 3 * 3600 * 1000) });
  db.col('pendingDeposits').set('fresh', { userId: 'u1', method: 'manual', status: 'pending', amount: 1, expiresAt: new Date(Date.now() + 600000) });
  db.col('pendingDeposits').set('gw', { userId: 'u1', method: undefined, status: 'pending', amount: 1 });
  await api.sweepManualOrders();
  eq([db.col('pendingDeposits').get('old').status, db.col('pendingDeposits').get('fresh').status, db.col('pendingDeposits').get('gw').status], ['failed', 'pending', 'pending'], 'only an old unpaid manual order is closed');
  // ── delete ──
  r = await call(H['POST /admin/pay-channels/delete'], { id: c3 }); eq(r.code, 200, 'owner can delete'); api.dropPayChannelsCache();
  r = await call(H['POST /admin/pay-channels/list'], {}); eq(r.body.channels.length, 2, 'it is gone');
  ok(!db.col('payChannels').has(c3), 'removed from the database');
  // wiring
  ok(/manualPay: manualPayOn,\s+depositAvailable: manualPayOn/.test(src), 'public settings publish manualPay and open Recharge when numbers exist');
  ok(/setInterval\(sweepManualOrders, 5 \* 60 \* 1000\)/.test(src), 'unpaid orders are closed on a timer');
  ok(/'\/admin\/pay-channels\/save'/.test((src.match(/const IMAGE_BODY_ROUTES = new Set\(\[[^\]]*\]\)/) || [''])[0]), 'saving a payment number may carry a logo (big body)');
  console.log('PASS: manual MTN / Airtel recharge (' + checks + ' checks)');
})().catch(e => { console.error(e); process.exitCode = 1; });

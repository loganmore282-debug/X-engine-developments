'use strict';
// Uganda Pay (Uganda only): the Merchant IDs the owner types (one row per network), the member's order (30 minute clock, the dial code, a newer order closes the older one) and "I have paid",
// which files the payment to the admin Recharges tab and NEVER credits a wallet. Real server.js source against mocks.
const fs = require('node:fs'), assert = require('node:assert/strict');
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const a = src.indexOf('const UGPAY_KINDS = '), b = src.indexOf('// END UGANDA PAY', a);
ok(a >= 0 && b > a, 'Uganda Pay block found');
const block = src.slice(a, b);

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
// A stand-in for the server's cleanPhone / REGIONS for Uganda: 9 digits starting with 7, from 07.., +256.., 256.. or the 9 digits.
const REGIONS = { ug: { key: 'ug', name: 'Uganda', dialCode: '256', localLength: 9, prefixes: ['7'] } };
function cleanPhone(raw) {
  let d = String(raw == null ? '' : raw).replace(/\D/g, ''); if (d.startsWith('256')) d = d.slice(3); else if (d.startsWith('0')) d = d.slice(1);
  return /^7\d{8}$/.test(d) ? '+256' + d : null;
}
function build(db, ctx) {
  const handlers = {}, pushes = [];
  const app = { get: (p, h) => { handlers['GET ' + p] = h; }, post: (p, h) => { handlers['POST ' + p] = h; } };
  const mk = new Function('app', 'db', 'FieldValue', 'tsMillis', 'currentRegionKey', 'MAX_MONEY_AMOUNT', 'fmtMoney', 'paymentAmount', 'getSettings', 'verifyAuth', 'verifyAdmin', 'verifyOwner', 'logAdminAction',
    'uniqueRef', 'nowStr', 'newStatementId', '_userBeingDeleted', 'cleanPhone', 'REGIONS', 'badPhoneMessage', 'depositFullyCredited', 'sendAdminPush', 'MANUAL_ORDER_MS', 'cleanPayText', 'setInterval',
    block + '\nreturn { ugpayDialOk, ugpayDialString, ugLocalNumber, activeUgPayChannels, _ugpayOrderAt, _ugpayCheckAt, UGPAY_MAX_WAITING };');
  const api = mk(app, db, { serverTimestamp: () => SERVER_TS }, v => (v && v.getTime ? v.getTime() : 0), () => ctx.region, 1e9, n => 'UGX ' + n, v => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : NaN),
    async () => ({ minDeposit: 10000, maxDeposit: 5000000 }), async () => ctx.user, () => ctx.admin, () => ctx.owner, () => {}, async l => l + (++ctx.refN), () => ({ date: '01/01/2026', time: '10:00' }),
    () => 'S' + (++ctx.refN), new Set(), cleanPhone, REGIONS, () => 'That is not a valid Uganda mobile-money number. Use the format 07XXXXXXXX or +2567XXXXXXXX.',
    d => d.status === 'matched' && !d.needsManualCredit, async (t, bd, data) => { pushes.push({ t, bd, data }); }, 30 * 60 * 1000, (v, m) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, m),
    () => ({ unref() {} }));
  return { handlers, api, pushes };
}
async function call(h, body, opts = {}) {
  const out = { code: 200, body: null };
  const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; }, set() { return this; } };
  await h({ body, headers: {}, ...opts }, res);
  return out;
}
(async () => {
  const db = makeDb();
  const ctx = { user: 'u1', owner: true, admin: true, refN: 0, region: 'ug' };
  const { handlers: H, api, pushes } = build(db, ctx);
  const reset = () => { api._ugpayOrderAt.clear(); api._ugpayCheckAt.clear(); };
  for (const id of ['u1', 'u2', 'u3']) db.col('users').set(id, { phone: '0711111111', status: 'active', walletBalance: 100, totalDeposited: 0 });
  // ── dial codes ──
  for (const g of ['*165*3*{merchant}*{amount}*1#', '*185*9#', '*185*9*{merchant}*{amount}#', '*123#']) ok(api.ugpayDialOk(g), 'a dial code is allowed: ' + g);
  for (const bad of ['', '165*3#', '*165*abc#', '*165*3*1', 'tel:*165#', '*165*3*{other}#', '*1*2*3*4*5*6*7*8*9*0*1*2*3*4*5*6*7*8*9*0*1*2*3*4*5*6*7*8*9*0*1#', '*165#<script>']) ok(!api.ugpayDialOk(bad), 'a dial code is refused: ' + bad);
  eq(api.ugpayDialString({ kind: 'mtn', merchantCode: '0772123456' }, 10000), '*165*1*1#', 'MTN default dial code (the send-money menu)');
  eq(api.ugpayDialString({ kind: 'airtel', merchantCode: '0751234567' }, 20000), '*185*1#', 'Airtel default is the send-money menu code');
  eq(api.ugpayDialString({ kind: 'airtel', merchantCode: '0751234567', ussd: '*185*9*{merchant}*{amount}#' }, 20000), '*185*9*0751234567*20000#', 'an owner template still fills the holes');
  eq(api.ugpayDialString({ kind: 'mtn', merchantCode: '1', ussd: 'tel:evil' }, 1), '*165*1*1#', 'a bad template is ignored, the default is used');
  // ── member phone numbers ──
  for (const g of ['0769968158', '+256769968158', '256769968158', '769968158', '07 69 96 81 58']) eq(api.ugLocalNumber(g), '0769968158', 'a Ugandan number is read: ' + g);
  for (const bad of ['', '12345', '0669968158', '07699681581', 'abc', '+225769968158']) eq(api.ugLocalNumber(bad), '', 'a number is refused: ' + bad);
  // ── admin: one row per network ──
  let r = await call(H['POST /admin/ugpay/list'], {}); eq(r.body.channels, [], 'nothing is set up yet'); ok(r.body.available === true, 'Uganda: available');
  ctx.owner = false; r = await call(H['POST /admin/ugpay/save'], { kind: 'mtn', merchantCode: '0772123456', accountName: 'JULIET' }); eq(r.code, 401, 'only the owner saves'); ctx.owner = true;
  ctx.region = 'ci'; r = await call(H['POST /admin/ugpay/save'], { kind: 'mtn', merchantCode: '0772123456', accountName: 'JULIET' }); eq(r.code, 400, 'not in Cote d\'Ivoire'); ok(/only for Uganda/.test(r.body.message), 'says why');
  r = await call(H['POST /admin/ugpay/list'], {}); ok(r.body.available === false && r.body.channels.length === 0, 'Cote d\'Ivoire has nothing to list'); ctx.region = 'ug';
  for (const [body, re] of [[{ kind: 'bus', merchantCode: '0772123456', accountName: 'J' }, /MTN or Airtel/], [{ kind: 'mtn', merchantCode: '52AB', accountName: 'J' }, /(MTN|Airtel) number/], [{ kind: 'mtn', merchantCode: '12', accountName: 'J' }, /(MTN|Airtel) number/],
    [{ kind: 'mtn', merchantCode: '1234567890123', accountName: 'J' }, /(MTN|Airtel) number/], [{ kind: 'mtn', merchantCode: '0772123456', accountName: '' }, /account name/], [{ kind: 'mtn', merchantCode: '0772123456', accountName: 'J', ussd: '*165*abc#' }, /digits, \* and #/]]) {
    r = await call(H['POST /admin/ugpay/save'], body); ok(r.code === 400 && re.test(r.body.message), 'refused: ' + JSON.stringify(body) + ' -> ' + r.body.message);
  }
  // The payment number must be a real Ugandan number OF THAT NETWORK: an Airtel number cannot be saved as MTN, or the other way round.
  r = await call(H['POST /admin/ugpay/save'], { kind: 'mtn', merchantCode: '0751234567', accountName: 'J' }); ok(r.code === 400 && /MTN number/.test(r.body.message), 'an Airtel number cannot be the MTN payment number');
  r = await call(H['POST /admin/ugpay/save'], { kind: 'airtel', merchantCode: '0772123456', accountName: 'J' }); ok(r.code === 400 && /Airtel number/.test(r.body.message), 'an MTN number cannot be the Airtel payment number');
  r = await call(H['POST /admin/ugpay/save'], { kind: 'mtn', merchantCode: '+256 772 123 456', accountName: 'JULIET NABIFO' }); eq(r.body.status, 'success', 'a number typed with +256 and spaces is accepted'); eq(db.col('ugpayChannels').get('ug_mtn').merchantCode, '0772123456', 'and is saved as 0772123456');
  r = await call(H['POST /admin/ugpay/save'], { kind: 'mtn', merchantCode: '0772123456', accountName: 'JULIET NABIFO' }); eq(r.body.status, 'success', 'MTN is saved'); eq(r.body.id, 'ug_mtn', 'one row per network');
  r = await call(H['POST /admin/ugpay/save'], { kind: 'mtn', merchantCode: '0772123457', accountName: 'JULIET NABIFO' }); eq(db.col('ugpayChannels').size, 1, 'saving MTN again updates the same row'); eq(db.col('ugpayChannels').get('ug_mtn').merchantCode, '0772123457', '... with the new Merchant ID');
  await call(H['POST /admin/ugpay/save'], { kind: 'mtn', merchantCode: '0772123456', accountName: 'JULIET NABIFO' });
  eq((await api.activeUgPayChannels()).map(c => c.kind), ['mtn'], 'members are offered MTN only');
  await call(H['POST /admin/ugpay/save'], { kind: 'airtel', merchantCode: '0751234567', accountName: 'JULIET NABIFO', ussd: '*185*9*{merchant}*{amount}#' });
  eq((await api.activeUgPayChannels()).map(c => c.kind), ['mtn', 'airtel'], 'then both, MTN first');
  await call(H['POST /admin/ugpay/save'], { kind: 'airtel', merchantCode: '0751234567', accountName: 'JULIET NABIFO', ussd: '*185*9*{merchant}*{amount}#', active: false });
  eq((await api.activeUgPayChannels()).map(c => c.kind), ['mtn'], 'Off hides a network');
  await call(H['POST /admin/ugpay/save'], { kind: 'airtel', merchantCode: '0751234567', accountName: 'JULIET NABIFO', ussd: '*185*9*{merchant}*{amount}#', active: true });
  ctx.region = 'ci'; eq(await api.activeUgPayChannels(), [], 'Cote d\'Ivoire members are offered nothing'); ctx.region = 'ug';
  // ── the member's order ──
  reset();
  for (const [body, re] of [[{ amount: 'x', kind: 'mtn', payer: '0769968158' }, /amount/], [{ amount: 10000, kind: 'bus', payer: '0769968158' }, /MTN or Airtel/], [{ amount: 10000, kind: 'mtn', payer: '12345' }, /not a valid Uganda/],
    [{ amount: 5000, kind: 'mtn', payer: '0769968158' }, /Minimum recharge/], [{ amount: 9000000, kind: 'mtn', payer: '0769968158' }, /Maximum recharge/], [{ amount: 1e12, kind: 'mtn', payer: '0769968158' }, /too large/]]) {
    reset(); r = await call(H['POST /deposit/ugpay/order'], body); ok(r.code === 400 && re.test(r.body.message), 'order refused: ' + JSON.stringify(body) + ' -> ' + r.body.message);
  }
  reset(); ctx.region = 'ci'; r = await call(H['POST /deposit/ugpay/order'], { amount: 10000, kind: 'mtn', payer: '0769968158' }); eq(r.code, 400, 'a Cote d\'Ivoire member cannot order'); eq(api._ugpayOrderAt.size, 0, '... and is refused before anything is recorded for them'); eq(db.col('pendingDeposits').size, 0, '... and no order exists'); ctx.region = 'ug';
  db.col('users').get('u2').status = 'banned'; ctx.user = 'u2'; reset(); r = await call(H['POST /deposit/ugpay/order'], { amount: 10000, kind: 'mtn', payer: '0769968158' }); eq(r.code, 403, 'a suspended member cannot order'); ctx.user = 'u1';
  reset(); r = await call(H['POST /deposit/ugpay/order'], { amount: 10000, kind: 'mtn', payer: '+256769968158' }); eq(r.body.status, 'success', 'an order is made');
  const o1 = r.body.order; eq([o1.kind, o1.network, o1.merchantCode, o1.accountName, o1.payer, o1.amount], ['mtn', 'MTN Mobile Money', '0772123456', 'JULIET NABIFO', '0769968158', 10000], 'the order carries what the page shows');
  eq(o1.dial, '*165*1*1#', 'with the MTN dial code'); ok(o1.expiresAt > Date.now() + 29 * 60000 && o1.expiresAt < Date.now() + 31 * 60000, 'a 30 minute clock');
  const d1 = db.col('pendingDeposits').get(o1.depositId);
  ok(d1.ugpay === true && d1.method === 'manual' && d1.provider === 'manual' && d1.status === 'pending' && d1.regionKey === 'ug' && d1.commissionBasis === 'deposit' && /^U/.test(d1.ref), 'it is stored as a pending manual deposit of Uganda Pay');
  eq(db.col('users').get('u1').walletBalance, 100, 'ordering moves no money');
  r = await call(H['POST /deposit/ugpay/order'], { amount: 20000, kind: 'airtel', payer: '0769968158' }); eq(r.code, 429, 'pressing Pay twice quickly is slowed down');
  reset(); r = await call(H['POST /deposit/ugpay/order'], { amount: 20000, kind: 'airtel', payer: '0769968158' }); const o2 = r.body.order;
  eq(o2.dial, '*185*9*0751234567*20000#', 'Airtel uses the owner template'); eq(db.col('pendingDeposits').get(o1.depositId).status, 'failed', 'a newer order closes the older unpaid one'); ok(/Replaced/.test(db.col('pendingDeposits').get(o1.depositId).failureReason), '... with its reason');
  // ── "I have paid" ──
  reset(); r = await call(H['POST /deposit/ugpay/check'], { depositId: o1.depositId }); eq(r.body.state, 'expired', 'the replaced order says it has closed');
  ctx.user = 'u3'; r = await call(H['POST /deposit/ugpay/check'], { depositId: o2.depositId }); eq(r.code, 404, 'another member cannot see this order'); ctx.user = 'u1';
  r = await call(H['POST /deposit/ugpay/check'], { depositId: 'nope' }); eq(r.code, 404, 'an unknown order is not found');
  r = await call(H['POST /deposit/ugpay/check'], { depositId: o2.depositId }); eq(r.body.state, 'open', 'a quiet look at an unpaid order says open'); eq(pushes.length, 0, '... and files nothing');
  reset(); r = await call(H['POST /deposit/ugpay/check'], { depositId: o2.depositId, claim: true });
  eq(r.body.state, 'waiting', 'I have paid: the payment is waiting for the owner'); ok(/Payment not received yet/.test(r.body.message), '"Payment not received yet" is what the member reads');
  const d2 = db.col('pendingDeposits').get(o2.depositId);
  ok(d2.status === 'review' && /number 0751234567/.test(d2.reviewReason) && /0769968158/.test(d2.reviewReason) && /Airtel/.test(d2.reviewReason), 'it is filed for review with the evidence the owner needs: ' + d2.reviewReason);
  eq(db.col('users').get('u1').walletBalance, 100, 'NO money moved'); ok(!d2.matchedAmount && d2.status !== 'matched', 'and the deposit is not credited');
  eq(db.col('transactions').size, 1, 'one "Deposit: Processing" ledger row'); eq(pushes.length, 1, 'the owner is pushed once');
  reset(); r = await call(H['POST /deposit/ugpay/check'], { depositId: o2.depositId, claim: true }); eq(r.body.state, 'waiting', 'pressing again still waits'); eq(db.col('transactions').size, 1, '... with no second ledger row'); eq(pushes.length, 1, '... and no second push');
  r = await call(H['POST /deposit/ugpay/check'], { depositId: o2.depositId, claim: true }); eq(r.body.state, 'wait', 'pressing within 4 seconds is slowed down');
  // the owner approves (what creditDeposit does): the next answer is "credited" at once, even inside the 4 second slow-down
  db.col('pendingDeposits').get(o2.depositId).status = 'matched';
  r = await call(H['POST /deposit/ugpay/check'], { depositId: o2.depositId, claim: true }); eq(r.body.state, 'credited', 'an approved payment is told at once, not slowed down'); eq(r.body.amount, 20000, 'with its amount');
  // closed by the owner
  reset(); r = await call(H['POST /deposit/ugpay/order'], { amount: 10000, kind: 'mtn', payer: '0769968158' }); const o3 = r.body.order;
  db.col('pendingDeposits').get(o3.depositId).status = 'failed'; db.col('pendingDeposits').get(o3.depositId).failureReason = 'Declined by admin';
  r = await call(H['POST /deposit/ugpay/check'], { depositId: o3.depositId }); eq(r.body.state, 'closed', 'a payment the owner rejected is closed'); ok(/customer service/.test(r.body.message), '... and says to contact customer service');
  // an order nobody paid, long past its clock
  reset(); r = await call(H['POST /deposit/ugpay/order'], { amount: 10000, kind: 'mtn', payer: '0769968158' }); const o4 = r.body.order;
  db.col('pendingDeposits').get(o4.depositId).expiresAt = new Date(Date.now() - 61 * 60000);
  reset(); r = await call(H['POST /deposit/ugpay/check'], { depositId: o4.depositId, claim: true }); eq(r.body.state, 'expired', 'an order past its clock and the grace has closed'); eq(db.col('pendingDeposits').get(o4.depositId).status, 'pending', '... and nothing is filed for the owner');
  // the cap on payments waiting at once
  ok(api.UGPAY_MAX_WAITING >= 1 && api.UGPAY_MAX_WAITING <= 10, 'the waiting cap is a small number (' + api.UGPAY_MAX_WAITING + ')');
  const dock = [];
  for (let i = 0; i < api.UGPAY_MAX_WAITING + 1; i++) { db.col('pendingDeposits').set('w' + i, { userId: 'u1', ugpay: true, status: i < api.UGPAY_MAX_WAITING ? 'review' : 'pending', amount: 10000, ref: 'U' + i, expiresAt: new Date(Date.now() + 60000), network: 'MTN Mobile Money', merchantCode: '0772123456', senderPhone: '0769968158' }); dock.push('w' + i); }
  reset(); r = await call(H['POST /deposit/ugpay/check'], { depositId: 'w' + api.UGPAY_MAX_WAITING, claim: true }); eq(r.code, 429, 'a member cannot have more than ' + api.UGPAY_MAX_WAITING + ' payments waiting'); eq(db.col('pendingDeposits').get('w' + api.UGPAY_MAX_WAITING).status, 'pending', '... the extra one is not filed');
  // ── wiring in the real server: public settings carry the flags but never a Merchant ID; it is Uganda only; the owner approves ──
  const ps = src.slice(src.indexOf("app.get('/public/settings'"), src.indexOf('// Members must never be shown a payout'));
  ok(/ugandaPay: ugpayKinds\.length > 0, ugandaPayKinds: ugpayKinds/.test(ps) && /depositAvailable: manualPayOn \|\| ugpayKinds\.length > 0/.test(ps), 'public settings say whether Uganda Pay is on, and recharge opens with it');
  ok(!/merchantCode/.test(ps), 'public settings never carry a Merchant ID');
  eq((ps.match(/ugandaPay\w*:/g) || []).sort(), ['ugandaPay:', 'ugandaPayKinds:'], 'public settings carry exactly two Uganda Pay keys: the on/off flag and the list of networks');
  ok(/app\.post\('\/admin\/deposit\/force-credit', async \(req, res\) => \{\s+if \(!verifyOwner\(req\)\)/.test(src), 'only the owner approves a payment (Force-credit)');
  ok(!/creditDeposit/.test(block), 'the Uganda Pay code never calls creditDeposit');
  console.log('test-choco-ugpay: ' + checks + ' checks passed');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });

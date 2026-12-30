/* CHRONOVA — UGANDA PAY (the only way to recharge; owner, 2026-12-30)
   Boots the REAL server.js on an in-memory database and proves, through the real routes:
     - the owner (and only the owner) saves the MTN and Airtel Merchant IDs; a network with none saved is not offered to members;
     - an order is refused in plain words for a number that is not a Ugandan mobile number or is on the OTHER network
       (Airtel = 070 073 074 075, MTN = 076 077 078 079), with "looksLike" so the page can offer the switch;
     - the amount must be whole digits inside the minimum and maximum;
     - an order never credits anything, and "I have paid" only marks it claimed: only the admin's Approve puts money in the wallet, exactly once;
     - the old MarzPay, ObPay and ZengaPay recharge routes refuse, and the card deposit is still there;
     - a member cannot look at (or claim) somebody else's order; repeated "I have paid" taps are slowed; an unpaid order is replaced by a new one.
   Run:  node test-ugpay.js      (exits 0 = all green)                                                                              */
process.env.MONGODB_URI = 'mongodb://mock';
process.env.ADMIN_KEY = 'super-secret-owner-key';
process.env.FIREBASE_API_KEY = 'test';
process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"t","private_key":"k","client_email":"e"}';
process.env.MARZPAY_KEY = 'dGVzdDp0ZXN0';
process.env.PORT = '3996';
const Module = require('module');
const mockdb = require('./test-mockdb.js');
const dbPath = require.resolve('./db.js'); const dbMod = new Module(dbPath); dbMod.exports = mockdb; dbMod.loaded = true; require.cache[dbPath] = dbMod;
const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => { if (String(t).startsWith('uid:')) return { uid: t.slice(4) }; throw new Error('bad'); }, updateUser: async () => ({}), createCustomToken: async () => 'x' }), messaging: () => ({ send: async () => ({}), sendEachForMulticast: async m => { (global.__pushes = global.__pushes || []).push(m); return { successCount: 1, failureCount: 0, responses: [] }; } }) };
faMod.loaded = true; require.cache[faPath] = faMod;
const realFetch = global.fetch;
let marzCalls = 0;
global.fetch = async (url, opts = {}) => {
  const u = String(url); if (!u.includes('wearemarz.com') && !u.includes('obpay') && !u.includes('zengapay')) return realFetch(url, opts);
  marzCalls++; return { ok: true, status: 200, json: async () => ({ status: 'success', data: { transaction: { uuid: 'CTX-' + marzCalls, status: 'pending' } } }) };
};
require('./server.js');

const BASE = 'http://127.0.0.1:3996';
async function call(p, { token, body, method } = {}) {
  const headers = { 'Content-Type': 'application/json' }; if (token) headers.Authorization = 'Bearer ' + token;
  const r = await realFetch(BASE + p, { method: method || 'POST', headers, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { code: r.status, body: j || {} };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 260) : '')); } }
const userDoc = id => mockdb.__store.get('users').get(id);
const deps = () => [...(mockdb.__store.get('pendingDeposits') || new Map()).values()];
const plain = r => r.body.status === 'error' && !/something went wrong/i.test(r.body.message || '');

(async () => {
  await sleep(1200);
  let r = await call('/admin/check-key', { body: { key: 'super-secret-owner-key' } });
  const owner = r.body.token; check('the owner signs in', !!owner, r.body);
  r = await call('/admin/admins/create', { token: owner, body: { username: 'bea', password: 'correct horse battery' } });
  r = await call('/admin/login', { body: { username: 'bea', password: 'correct horse battery' } });
  const staff = r.body.token; check('a staff login exists', !!staff, r.body);
  await call('/admin/settings/update', { token: owner, body: { welcomeBonus: 0, minDeposit: 10000, maxDeposit: 5000000 } });
  const U = 'uid:amina-uid', V = 'uid:vic-uid';
  for (const [t, ph] of [[U, '0771000099'], [V, '0771000098']]) { await call('/account/create-profile', { token: t, body: { phone: ph } }); await call('/register', { token: t, body: { referralCode: '' } }); }
  const bal = () => userDoc('amina-uid').walletBalance || 0;

  console.log('\n── 1. The Merchant IDs: only the owner, only valid ones; a network with none is not offered');
  r = await call('/settings/public', { method: 'GET' });
  check('before any Merchant ID, Uganda Pay is not offered', r.body.ugandaPay === false && Array.isArray(r.body.ugandaPayKinds) && r.body.ugandaPayKinds.length === 0, r.body);
  r = await call('/admin/ugpay/list', { token: owner, body: {} });
  check('the owner can list (nothing saved yet)', r.body.status === 'success' && (r.body.channels || []).length === 0 && r.body.prefixes && r.body.prefixes.airtel.join() === '070,073,074,075' && r.body.prefixes.mtn.join() === '076,077,078,079', r.body);
  r = await call('/admin/ugpay/list', { body: {} });
  check('no sign-in: list refused', r.code === 401, r.code);
  r = await call('/admin/ugpay/save', { token: staff, body: { kind: 'mtn', merchantCode: '8000111', accountName: 'CHRONOVA LTD' } });
  check('a staff login cannot save a Merchant ID', r.code === 401, [r.code, r.body]);
  r = await call('/admin/ugpay/save', { token: owner, body: { kind: 'mtn', merchantCode: '80', accountName: 'CHRONOVA LTD' } });
  check('a 2-digit Merchant ID is refused in words', r.code === 400 && plain(r) && /3 to 12 digits/.test(r.body.message), r.body);
  r = await call('/admin/ugpay/save', { token: owner, body: { kind: 'mtn', merchantCode: '80x0111', accountName: 'CHRONOVA LTD' } });
  check('a Merchant ID with a letter is refused', r.code === 400 && plain(r), r.body);
  r = await call('/admin/ugpay/save', { token: owner, body: { kind: 'mtn', merchantCode: '8000111', accountName: '' } });
  check('no account name is refused', r.code === 400 && plain(r), r.body);
  r = await call('/admin/ugpay/save', { token: owner, body: { kind: 'zenga', merchantCode: '8000111', accountName: 'X' } });
  check('an unknown network is refused', r.code === 400 && plain(r), r.body);
  r = await call('/admin/ugpay/save', { token: owner, body: { kind: 'mtn', merchantCode: '8000111', accountName: 'CHRONOVA LTD', ussd: 'rm -rf; <b>' } });
  check('a dial code with letters or symbols is refused', r.code === 400 && plain(r), r.body);
  r = await call('/admin/ugpay/save', { token: owner, body: { kind: 'mtn', merchantCode: '8000111', accountName: 'CHRONOVA LTD' } });
  check('the owner saves MTN', r.body.status === 'success', r.body);
  r = await call('/settings/public', { method: 'GET' });
  check('now MTN is offered and Airtel is not', r.body.ugandaPay === true && r.body.ugandaPayKinds.join() === 'mtn', r.body);
  r = await call('/admin/ugpay/save', { token: owner, body: { kind: 'airtel', merchantCode: '7329749', accountName: 'FRED MINDREA' } });
  check('the owner saves Airtel', r.body.status === 'success', r.body);
  r = await call('/settings/public', { method: 'GET' });
  check('both networks are offered', r.body.ugandaPayKinds.slice().sort().join() === 'airtel,mtn', r.body);
  await call('/admin/ugpay/save', { token: owner, body: { kind: 'airtel', merchantCode: '7329749', accountName: 'FRED MINDREA', active: false } });
  r = await call('/settings/public', { method: 'GET' });
  check('switching Airtel off takes it away from members', r.body.ugandaPayKinds.join() === 'mtn', r.body);
  r = await call('/deposit/ugpay/order', { token: U, body: { amount: 30000, kind: 'airtel', payer: '0731234567' } });
  check('an order for a network the owner switched off is refused in words', r.code === 400 && plain(r) && /not available/i.test(r.body.message), r.body);
  await call('/admin/ugpay/save', { token: owner, body: { kind: 'airtel', merchantCode: '7329749', accountName: 'FRED MINDREA', active: true } });

  { const st = mockdb.__store; if (!st.has('adminPushTokens')) st.set('adminPushTokens', new Map()); st.get('adminPushTokens').set('t1', { token: 'tok-owner-1' }); }
  global.__pushes = [];
  r = await call('/deposit/ugpay/order', { token: U, body: { amount: 33000, kind: 'airtel', payer: '0731234567' } });
  await sleep(300);
  const orderPush = (global.__pushes || []).map(m => JSON.stringify(m)).find(x => /New Uganda Pay order/.test(x));
  check('a new order sends the owner a push alert naming the amount and the network', r.code === 200 && !!orderPush && /33,000/.test(orderPush) && /Airtel/.test(orderPush), [r.code, (global.__pushes || []).length]);
  await sleep(3200);   // the 3 second slow-down between orders

  console.log('\n── 2. The number must belong to the chosen network, and be a whole Ugandan number');
  const order = (token, body) => call('/deposit/ugpay/order', { token, body });
  const b0 = bal();
  for (const [kind, num] of [['airtel', '0771234567'], ['airtel', '0791234567'], ['airtel', '0761234567'], ['mtn', '0701234567'], ['mtn', '0731234567'], ['mtn', '0741234567'], ['mtn', '0751234567']]) {
    r = await order(U, { amount: 30000, kind, payer: num });
    const other = kind === 'airtel' ? 'mtn' : 'airtel';
    check(kind + ' with ' + num + ' is refused as another network ("looks like ' + other + '")', r.code === 400 && r.body.code === 'WRONG_NETWORK' && r.body.looksLike === other && new RegExp('not a valid ' + (kind === 'airtel' ? 'Airtel' : 'MTN') + ' Uganda number').test(r.body.message), r.body);
  }
  for (const p of ['076', '077', '078', '079']) { r = await order(U, { amount: 30000, kind: 'airtel', payer: p + '1234567' }); check('MTN prefix ' + p + ' is not an Airtel number, and looks like MTN', r.code === 400 && r.body.code === 'WRONG_NETWORK' && r.body.looksLike === 'mtn', r.body); }
  for (const p of ['070', '073', '074', '075']) { r = await order(U, { amount: 30000, kind: 'mtn', payer: p + '1234567' }); check('Airtel prefix ' + p + ' is not an MTN number, and looks like Airtel', r.code === 400 && r.body.code === 'WRONG_NETWORK' && r.body.looksLike === 'airtel', r.body); }
  for (const [kind, num] of [['mtn', '0431234567'], ['airtel', '0431234567'], ['mtn', '0711234567'], ['airtel', '0781234567x']]) {
    r = await order(U, { amount: 30000, kind, payer: num });
    check(kind + ' with ' + num + ' is refused' + (num.startsWith('04') ? ' with NO "looks like"' : ''), r.code === 400 && plain(r) && !r.body.looksLike, r.body);
  }
  for (const num of ['', 'abc', '077123456', '07712345678', '+254771234567', '0771234567; x', null, 77123456, {}, ['0771234567']]) {
    r = await order(U, { amount: 30000, kind: 'mtn', payer: num });
    check('a bad number ' + JSON.stringify(num) + ' is refused in words', r.code === 400 && plain(r), r.body);
  }
  for (const a of ['30000abc', 30000.5, '1e5', '', null, -30000, 0, [30000], 5000, 9000000, '9999999999999']) {
    r = await order(U, { amount: a, kind: 'mtn', payer: '0771234567' });
    check('a bad amount ' + JSON.stringify(a) + ' is refused', r.code === 400 && plain(r), r.body);
  }
  r = await order(U, { amount: 30000, kind: 'zenga', payer: '0771234567' });
  check('an unknown network is refused', r.code === 400 && plain(r), r.body);
  r = await order(U, { amount: 30000, kind: 'airtel', payer: '0731234567' }).then(async x => { await sleep(3100); return x; });
  check('Airtel with 073 is accepted', r.body.status === 'success', r.body);
  check('none of the refusals made an order (only the push-test order and the accepted Airtel one exist), moved money or called a payment company', deps().length === 2 && bal() === b0 && marzCalls === 0, [deps().length, bal() - b0, marzCalls]);
  r = await call('/deposit/ugpay/order', { body: { amount: 30000, kind: 'mtn', payer: '0771234567' } });
  check('no sign-in: refused', r.code === 401, r.code);

  console.log('\n── 3. Each way of writing the number works, and the order shows what the page needs');
  await sleep(3100);
  let o = null;
  for (const [n, kind] of [['0771234567', 'mtn'], ['+256771234567', 'mtn'], ['256771234567', 'mtn'], ['771234567', 'mtn'], ['077 123 4567', 'mtn'], ['0701234567', 'airtel'], ['0791234567', 'mtn']]) {
    r = await order(U, { amount: 30000, kind, payer: n }); await sleep(3100);
    check('"' + n + '" is accepted for ' + kind + ' and kept as ' + (n.replace(/\D/g, '').slice(-9).padStart(10, '0')), r.body.status === 'success' && r.body.order.payer === '0' + n.replace(/\D/g, '').slice(-9), r.body);
    o = r.body.order;
  }
  r = await order(U, { amount: 30000, kind: 'mtn', payer: '0771234567' });
  o = r.body.order; await sleep(100);
  check('the order carries the Merchant ID, the account name, the amount and a countdown', o.merchantCode === '8000111' && o.accountName === 'CHRONOVA LTD' && o.amount === 30000 && o.expiresAt > Date.now() + 20 * 60000 && o.expiresAt < Date.now() + 31 * 60000, o);
  check('MTN\'s one-line code holds the Merchant ID and the amount', o.dial === '*165*3*8000111*30000*1#', o.dial);
  await sleep(3100);
  r = await order(U, { amount: 30000, kind: 'airtel', payer: '0731234567' });
  check('Airtel\'s code is its menu code *185*9#', r.body.order.dial === '*185*9#' && r.body.order.merchantCode === '7329749' && r.body.order.accountName === 'FRED MINDREA', r.body.order);
  await sleep(3100);
  await call('/admin/ugpay/save', { token: owner, body: { kind: 'airtel', merchantCode: '7329749', accountName: 'FRED MINDREA', ussd: '*185*9*{merchant}*{amount}#' } });
  r = await order(U, { amount: 45000, kind: 'airtel', payer: '0731234567' });
  check('an owner-set dial code gets the Merchant ID and the amount put in', r.body.order.dial === '*185*9*7329749*45000#', r.body.order);
  await call('/admin/ugpay/save', { token: owner, body: { kind: 'airtel', merchantCode: '7329749', accountName: 'FRED MINDREA', ussd: '' } });
  const open = deps().filter(d => d.ugpay && d.status === 'awaiting_payment');
  check('a new order replaces the member\'s unpaid one: only one is open', open.length === 1, open.map(d => d.status));
  check('the older ones were closed as replaced, not left open', deps().filter(d => d.ugpay && d.status === 'expired' && d.closedReason === 'replaced').length === deps().filter(d => d.ugpay).length - 1);
  check('an order never put money in the wallet', bal() === b0, bal() - b0);

  console.log('\n── 4. "I have paid" only marks the order; the admin\'s Approve is what credits, once');
  const id = o && deps().find(d => d.ugpay && d.status === 'awaiting_payment') ? [...mockdb.__store.get('pendingDeposits').entries()].find(([k, v]) => v.ugpay && v.status === 'awaiting_payment')[0] : null;
  r = await call('/deposit/ugpay/check', { token: U, body: { depositId: id } });
  check('looking at the order (no claim) says it is still open and changes nothing', r.body.state === 'open' && mockdb.__store.get('pendingDeposits').get(id).status === 'awaiting_payment', r.body);
  r = await call('/deposit/ugpay/check', { token: V, body: { depositId: id, claim: true } });
  check('somebody else cannot look at or claim this order', r.code === 404 && mockdb.__store.get('pendingDeposits').get(id).status === 'awaiting_payment', [r.code, r.body]);
  r = await call('/admin/badges', { token: staff, body: {} });
  const nUnpaid = r.body.pendingDeposits;
  r = await call('/deposit/ugpay/check', { token: U, body: { depositId: id, claim: true } });
  check('"I have paid" says waiting and the wallet is untouched', r.body.state === 'waiting' && /not received/i.test(r.body.message) && bal() === b0, r.body);
  check('the order is now "claimed" in the admin list', mockdb.__store.get('pendingDeposits').get(id).status === 'claimed' && mockdb.__store.get('pendingDeposits').get(id).manualPending === true);
  r = await call('/deposit/ugpay/check', { token: U, body: { depositId: id, claim: true } });
  check('pressing it again straight away is slowed', r.body.state === 'wait', r.body);
  r = await call('/admin/badges', { token: staff, body: {} });
  check('the admin badge counts the order that is waiting for approval (the Deposits tab shows the number)', r.code === 200 && r.body.pendingDeposits >= 1, r.body);
  const nBefore = r.body.pendingDeposits;
  check('an order nobody has paid yet is NOT counted; the claimed one is (+1)', nBefore === nUnpaid + 1, [nUnpaid, nBefore]);
  r = await call('/admin/deposits/list', { token: staff, body: {} });
  const row = (r.body.deposits || []).find(d => d.id === id || d.ref === mockdb.__store.get('pendingDeposits').get(id).ref);
  check('the admin Deposits list shows it as a Uganda Pay order waiting for a decision', !!row && row.ugpay === true && row.status === 'claimed', row);
  r = await call('/admin/deposit/approve', { token: staff, body: { orderId: id } });
  check('a staff login may approve it', r.body.status === 'success', r.body);
  check('the wallet went up by exactly the order\'s UGX 45,000', bal() === b0 + 45000, bal() - b0);
  { const html = require('fs').readFileSync('./admin.html', 'utf8');
    check('the Deposits tab carries a badge that refreshBadges fills from pendingDeposits', /data-tab="deposits">Deposits <span class="badge-n hidden" id="dBadge">/.test(html) && /s\.pendingDeposits>0\)\{ \$\('dBadge'\)\.textContent=s\.pendingDeposits/.test(html)); }
  r = await call('/admin/badges', { token: staff, body: {} });
  check('after approval the badge number goes down by one', r.body.pendingDeposits === nBefore - 1, [nBefore, r.body]);
  r = await call('/admin/deposit/approve', { token: owner, body: { orderId: id } });
  check('approving again changes nothing', bal() === b0 + 45000, bal() - b0);
  await sleep(4100);
  r = await call('/deposit/ugpay/check', { token: U, body: { depositId: id } });
  check('the page is told "credited" at once', r.body.state === 'credited' && r.body.amount === 45000, r.body);
  const both = await Promise.all([call('/admin/deposit/approve', { token: owner, body: { orderId: id } }), call('/admin/deposit/approve', { token: staff, body: { orderId: id } })]);
  check('two approvals at the same moment still credit nothing more', bal() === b0 + 45000, bal() - b0);

  console.log('\n── 5. A rejected order and a closed order tell the member plainly');
  await sleep(3100);
  r = await order(U, { amount: 20000, kind: 'mtn', payer: '0771234567' }); const id2 = [...mockdb.__store.get('pendingDeposits').entries()].find(([k, v]) => v.ugpay && v.status === 'awaiting_payment')[0];
  await sleep(4100); await call('/deposit/ugpay/check', { token: U, body: { depositId: id2, claim: true } });
  r = await call('/admin/deposit/reject', { token: staff, body: { orderId: id2 } });
  check('a staff login cannot reject', r.code === 401, r.code);
  r = await call('/admin/deposit/reject', { token: owner, body: { orderId: id2 } });
  r = await call('/deposit/ugpay/check', { token: U, body: { depositId: id2 } });
  check('after a rejection the page says it could not be confirmed', r.body.state === 'closed' && /customer service/i.test(r.body.message), r.body);
  check('the rejected order added no money', bal() === b0 + 45000, bal() - b0);
  await sleep(3100);
  r = await order(U, { amount: 20000, kind: 'mtn', payer: '0771234567' }); const id3 = [...mockdb.__store.get('pendingDeposits').entries()].find(([k, v]) => v.ugpay && v.status === 'awaiting_payment')[0];
  await mockdb.__store.get('pendingDeposits').get(id3) && Object.assign(mockdb.__store.get('pendingDeposits').get(id3), { expiresAtMs: Date.now() - 1000 });
  r = await call('/deposit/ugpay/check', { token: U, body: { depositId: id3 } });
  check('an order past its time is closed ("start again")', r.body.state === 'expired' && /start again/i.test(r.body.message) && mockdb.__store.get('pendingDeposits').get(id3).status === 'expired', r.body);

  console.log('\n── 6. The old recharge routes are closed; the card deposit is still there');
  const before = deps().length;
  for (const p of ['/deposit/marzpay', '/deposit/obpay', '/deposit/zengapay']) {
    r = await call(p, { token: U, body: { amount: 30000, phone: '0771234567', network: 'MTN' } });
    check(p + ' is refused (Uganda Pay only)', r.code === 400 && r.body.code === 'UGPAY_ONLY' && /Uganda Pay/.test(r.body.message), [r.code, r.body]);
  }
  check('no payment company was called and no deposit was made by those', marzCalls === 0 && deps().length === before, [marzCalls, deps().length - before]);
  r = await call('/deposit/card', { token: U, body: { amount: 30000 } });
  check('the card deposit route still answers (not removed)', r.code !== 404, r.code);

  console.log('\n── 7. Many orders at once cannot pile up');
  await sleep(3100);
  const burst = await Promise.all([1, 2, 3, 4, 5, 6].map(() => order(V, { amount: 20000, kind: 'mtn', payer: '0771234567' })));
  check('six taps at once make one order, not six', burst.filter(x => x.body.status === 'success').length === 1 && deps().filter(d => d.userId === 'vic-uid' && d.status === 'awaiting_payment').length === 1, burst.map(x => x.code));

  console.log('\n── 8. A member has a few payments waiting for the admin at most; a paused account cannot order');
  const pd = mockdb.__store.get('pendingDeposits');
  for (let i = 0; i < 5; i++) pd.set('seed-claimed-' + i, { userId: 'vic-uid', ugpay: true, manual: true, manualPending: true, status: 'claimed', amount: 20000, ref: 'S' + i, expiresAtMs: Date.now() + 3600000 });
  const vid = [...pd.entries()].find(([k, v]) => v.userId === 'vic-uid' && v.ugpay && v.status === 'awaiting_payment')[0];
  r = await call('/deposit/ugpay/check', { token: V, body: { depositId: vid, claim: true } });
  check('with five payments already waiting, one more "I have paid" is refused in words and the order stays open', r.code === 429 && plain(r) && pd.get(vid).status === 'awaiting_payment', [r.code, r.body]);
  userDoc('vic-uid').status = 'banned'; await sleep(3100);
  r = await order(V, { amount: 20000, kind: 'mtn', payer: '0771234567' });
  check('a paused account cannot order', r.code === 403 && plain(r), r.body);
  userDoc('vic-uid').status = 'active';

  console.log('\n' + (fail ? '❌ ' + fail + ' FAILED, ' + pass + ' passed' : '✅ ALL ' + pass + ' CHECKS PASSED'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });

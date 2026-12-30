/* CHRONOVA — MONEY INPUT GUARDS (found by feeding the real server hostile values)
   Before: a withdrawal of "20000abc" or 20000.7 was accepted (fractions of a shilling in the wallet); a withdrawal to "", "abc", "12" or a foreign
   number took the money off the wallet and could only fail later; a saved payout account could be any 9 digits; one deposit could be 1,000,000,000,000;
   the owner's manual credit accepted a NEGATIVE amount (took money off the member and paid the upline a negative commission) and any size.
   Boots the REAL server.js on an in-memory database and proves each one is now refused in plain words, that every normal value still works,
   and that a refused request never moves money.
   Run:  node test-input-guards.js      (exits 0 = all green)                                                          */
process.env.MONGODB_URI = 'mongodb://mock';
process.env.ADMIN_KEY = 'test-admin-key';
process.env.FIREBASE_API_KEY = 'test';
process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"t","private_key":"k","client_email":"e"}';
process.env.MARZPAY_KEY = 'dGVzdDp0ZXN0';
process.env.PORT = '3999';
const Module = require('module');
const mockdb = require('./test-mockdb.js');
const dbPath = require.resolve('./db.js'); const dbMod = new Module(dbPath); dbMod.exports = mockdb; dbMod.loaded = true; require.cache[dbPath] = dbMod;
const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => { if (String(t).startsWith('uid:')) return { uid: t.slice(4) }; throw new Error('bad'); }, updateUser: async () => ({}), createCustomToken: async uid => 'ct:' + uid }) };
faMod.loaded = true; require.cache[faPath] = faMod;
const realFetch = global.fetch;
let marzN = 0;
global.fetch = async (url, opts = {}) => {   // the payment company, stubbed: every collection is accepted and stays pending
  const u = String(url); if (!u.includes('wearemarz.com')) return realFetch(url, opts);
  return { ok: true, status: 200, json: async () => ({ status: 'success', data: { transaction: { uuid: 'CTX-' + (++marzN), status: 'pending' } } }) };
};
require('./server.js');

const BASE = 'http://127.0.0.1:3999';
async function call(method, p, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' }; if (token) headers.Authorization = 'Bearer ' + token;
  const r = await realFetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { code: r.status, body: j || {} };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 200) : '')); } }
const userDoc = id => mockdb.__store.get('users').get(id);
const wits = () => [...mockdb.__store.get('withdrawals').values()];
const plain = r => r.body.status === 'error' && !/something went wrong/i.test(r.body.message || '');

(async () => {
  await sleep(1200);
  const ADMIN = { adminKey: 'test-admin-key' };
  await call('POST', '/admin/settings/update', { body: { ...ADMIN, welcomeBonus: 0, maxWithdrawalsPerDay: 100 } });
  await call('POST', '/admin/products/save', { body: { ...ADMIN, key: 'w1', label: 'Test Watch', price: 30000, cycle: 8 } });
  const U = 'uid:zed-uid', V = 'uid:vic-uid';
  for (const [t, ph] of [[U, '0771000099'], [V, '0771000098']]) { await call('POST', '/account/create-profile', { token: t, body: { phone: ph } }); await call('POST', '/register', { token: t, body: { referralCode: '' } }); }
  await call('POST', '/admin/deposit', { body: { ...ADMIN, userId: 'zed-uid', amount: 500000, note: 'seed' } });
  await call('POST', '/invest/create', { token: U, body: { tierKey: 'w1' } });
  const bal = () => userDoc('zed-uid').walletBalance;
  const b0 = bal();

  console.log('\n── 1. A withdrawal amount is a whole number written in digits');
  for (const a of ['20000abc', 20000.7, '20000.5', '1e5', '', null, -20000, 0, [20000], { a: 1 }, 'Infinity', '0x4e20', 1e21, '9999999999999']) {
    const r = await call('POST', '/withdraw/request', { token: U, body: { amount: a, phone: '0771000099' } });
    check('refused: amount ' + JSON.stringify(a), r.code === 400 && plain(r), [r.code, r.body]);
  }
  check('none of those moved any money or made a request', bal() === b0 && wits().length === 0, [bal() - b0, wits().length]);
  let r = await call('POST', '/withdraw/request', { token: U, body: { amount: 20000, phone: '0771000099' } });
  check('a plain 20000 works', r.body.status === 'success' && r.body.netAmount === 16600 && r.body.fee === 3400, r.body);
  r = await call('POST', '/withdraw/request', { token: U, body: { amount: '20000', phone: '0771000099' } });
  check('"20000" as text works too', r.body.status === 'success', r.body);
  r = await call('POST', '/withdraw/request', { token: U, body: { amount: ' 20000 ', phone: '0771000099' } });
  check('" 20000 " with spaces works too', r.body.status === 'success', r.body);
  check('the wallet went down by exactly 60,000 and holds whole shillings', bal() === b0 - 60000 && Number.isInteger(bal()), [bal(), b0]);

  console.log('\n── 2. A payout number must be a real Ugandan mobile number');
  const before = [bal(), wits().length];
  for (const p of ['', 'abc', null, undefined, '12', '0771000099; drop', '+254712345678', '0811111111', '0771000099abc', '077100009', '07710000999', '+256 6 71000099', 7710000990, {}, ['0771000099']]) {
    const r = await call('POST', '/withdraw/request', { token: U, body: { amount: 20000, phone: p } });
    check('refused: number ' + JSON.stringify(p), r.code === 400 && plain(r), [r.code, r.body]);
  }
  check('none of those moved money or made a request', bal() === before[0] && wits().length === before[1], [bal(), wits().length]);
  const good = ['0771000099', '771000099', '256771000099', '+256771000099', '+256 771 000 099', '0771-000-099', '(0771) 000.099', '0701234567', '0751234567'];
  for (const p of good) { const r = await call('POST', '/withdraw/request', { token: U, body: { amount: 10000, phone: p } }); check('accepted: ' + p, r.body.status === 'success', r.body); }
  check('every one is stored as +256 and 9 digits', wits().slice(before[1]).every(w => /^\+256[7]\d{8}$/.test(w.withdrawalPhone)), wits().map(w => w.withdrawalPhone));

  console.log('\n── 3. A saved payout account must be a real number too');
  for (const p of ['', 'abc', '12', '123456789', '0811111111', '+254712345678', '0771000099; drop']) {
    const r = await call('POST', '/account/add-bank', { token: V, body: { holderName: 'Vic Test', phone: p, network: 'MTN' } });
    check('refused: ' + JSON.stringify(p), r.code === 400 && plain(r), [r.code, r.body]);
  }
  r = await call('POST', '/account/add-bank', { token: V, body: { holderName: 'Vic Test', phone: '0771000098', network: 'MTN' } });
  check('a real number is saved', r.body.status === 'success', r.body);
  check('and stored as the nine digits the app expects', (userDoc('vic-uid').bankAccounts || []).some(a => a.phone === '771000098'), userDoc('vic-uid').bankAccounts);
  r = await call('POST', '/account/add-bank', { token: V, body: { holderName: 'Vic Test', phone: '+256 771 000 098', network: 'MTN' } });
  check('the same number typed another way is the same account', r.body.status === 'error' && /already saved/.test(r.body.message), r.body);

  console.log('\n── 4. One deposit has a ceiling');
  await sleep(100);
  // Recharge is by Uganda Pay only now (the MarzPay / ObPay / ZengaPay recharge routes are closed, see test-ugpay.js); the ceiling is checked on the Uganda Pay order and the older manual-order route.
  r = await call('POST', '/admin/ugpay/save', { body: { ...ADMIN, kind: 'mtn', merchantCode: '8000111', accountName: 'TEST ACCOUNT' } });
  check('(set-up) a Merchant ID is saved', r.body.status === 'success', r.body);
  for (const [i, [name, ep]] of [['Uganda Pay', '/deposit/ugpay/order'], ['manual', '/deposit/manual/create']].entries()) {
    const tok = 'uid:dep' + i + '-uid';
    await call('POST', '/account/create-profile', { token: tok, body: { phone: '07710001' + (10 + i) } }); await call('POST', '/register', { token: tok, body: { referralCode: '' } });
    const r = await call('POST', ep, { token: tok, body: { amount: 1e12, phone: '0771000199', kind: 'mtn', payer: '0771000199' } });
    check(name + ': UGX 1,000,000,000,000 is refused with the ceiling in the message', r.code === 400 && /Maximum deposit is UGX 50,000,000/.test(r.body.message || ''), [r.code, r.body]);
  }
  await call('POST', '/admin/settings/update', { body: { ...ADMIN, maxDeposit: 1000000 } });
  { const tok = 'uid:dep9-uid'; await call('POST', '/account/create-profile', { token: tok, body: { phone: '0771000159' } }); await call('POST', '/register', { token: tok, body: { referralCode: '' } });
    const r = await call('POST', '/deposit/ugpay/order', { token: tok, body: { amount: 2000000, kind: 'mtn', payer: '0771000159' } });
    check('the owner can lower the ceiling in settings (UGX 1,000,000)', r.code === 400 && /Maximum deposit is UGX 1,000,000/.test(r.body.message || ''), [r.code, r.body]); }
  await call('POST', '/admin/settings/update', { body: { ...ADMIN, maxDeposit: 50000000 } });
  { const tok = 'uid:dep8-uid'; await call('POST', '/account/create-profile', { token: tok, body: { phone: '0771000158' } }); await call('POST', '/register', { token: tok, body: { referralCode: '' } });
    const r = await call('POST', '/deposit/ugpay/order', { token: tok, body: { amount: 50000000, kind: 'mtn', payer: '0771000158' } });
    check('exactly the ceiling is still allowed', r.body.status === 'success', [r.code, r.body]); }

  console.log('\n── 5. The owner\'s manual credit and debit');
  const upBefore = userDoc('zed-uid').walletBalance;
  for (const a of [-1000, 0, 'abc', 'Infinity', 1e15, 1000000001]) {
    const r = await call('POST', '/admin/deposit', { body: { ...ADMIN, userId: 'zed-uid', amount: a, note: 'x' } });
    check('credit refused: ' + JSON.stringify(a), r.code === 400 && plain(r), [r.code, r.body]);
  }
  check('and no money moved', userDoc('zed-uid').walletBalance === upBefore, userDoc('zed-uid').walletBalance - upBefore);
  r = await call('POST', '/admin/deposit', { body: { ...ADMIN, userId: 'zed-uid', amount: 5000, note: 'ok' } });
  check('a normal credit of 5,000 works', r.body.status === 'success' && userDoc('zed-uid').walletBalance === upBefore + 5000, r.body);
  r = await call('POST', '/admin/deposit', { body: { ...ADMIN, userId: 'zed-uid', amount: 1000000000, note: 'ceiling' } });
  check('exactly UGX 1,000,000,000 is allowed', r.body.status === 'success', r.body);
  const balNow = userDoc('zed-uid').walletBalance;
  for (const a of ['Infinity', 1e15, 1000000001]) {
    const r = await call('POST', '/admin/debit', { body: { ...ADMIN, userId: 'zed-uid', amount: a, note: 'x' } });
    check('debit refused: ' + JSON.stringify(a), r.code === 400 && plain(r), [r.code, r.body]);
  }
  check('and the balance is still a number, unchanged', Number.isFinite(userDoc('zed-uid').walletBalance) && userDoc('zed-uid').walletBalance === balNow, userDoc('zed-uid').walletBalance);
  r = await call('POST', '/admin/debit', { body: { ...ADMIN, userId: 'zed-uid', amount: 1000, note: 'ok' } });
  check('a normal debit of 1,000 works', r.body.status === 'success' && userDoc('zed-uid').walletBalance === balNow - 1000, r.body);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SUITE CRASH:', e); process.exit(1); });

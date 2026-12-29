/* CHECK-IN CONCURRENCY GUARD
   Boots the REAL server.js against the in-memory database (test-mockdb.js) with Firebase auth stubbed,
   but gives that database the transaction behaviour of the REAL db.js: on MongoDB Atlas M0 there are no
   ACID transactions, so runTransaction() runs the callback (the reads) FIRST and only commits the queued
   writes afterwards, over the network. Then it proves that a member who taps "Check in" many times at the
   same instant (or sends the request in parallel on purpose) is paid the daily bonus exactly ONCE.

   Run:  node test-checkin-race.js            (exits 0 = all green)   */

process.env.MONGODB_URI = 'mongodb://mock';
process.env.ADMIN_KEY = 'test-admin-key';
process.env.FIREBASE_API_KEY = 'test';
process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"t","private_key":"k","client_email":"e"}';
process.env.MARZPAY_KEY = 'dGVzdDp0ZXN0';
process.env.PORT = '3996';

const Module = require('module');

const mockdb = require('./test-mockdb.js');
const dbPath = require.resolve('./db.js');
const dbMod = new Module(dbPath); dbMod.exports = mockdb; dbMod.loaded = true;
require.cache[dbPath] = dbMod;

const faPath = require.resolve('firebase-admin');
const faMod = new Module(faPath);
faMod.exports = {
  initializeApp: () => {},
  credential: { cert: () => ({}) },
  auth: () => ({
    verifyIdToken: async tok => {
      if (String(tok).startsWith('uid:')) return { uid: tok.slice(4) };
      throw new Error('invalid token');
    },
    updateUser: async () => ({}),
    createCustomToken: async uid => 'ct:' + uid,
  }),
};
faMod.loaded = true;
require.cache[faPath] = faMod;


// The real db.js transaction: fn() collects the writes, they land later (a network round trip), one after another.
mockdb.db.runTransaction = async fn => {
  const ops = [];
  const t = { get: ref => ref.get(), set: (ref, d, o) => ops.push(() => ref.set(d, o)), update: (ref, d) => ops.push(() => ref.update(d)) };
  const result = await fn(t);
  await new Promise(r => setTimeout(r, 8));
  for (const op of ops) await op();
  return result;
};

const realFetch = global.fetch;
require('./server.js');

const BASE = 'http://127.0.0.1:3996';
async function call(method, p, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await realFetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { code: r.status, body: j };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function seedUser(uid, overrides = {}) {
  mockdb.__store.get('users') || mockdb.__store.set('users', new Map());
  mockdb.__store.get('users').set(uid, { registrationDone: true, walletBalance: 0, totalInvested: 0, name: uid, phone: '0771000001', status: 'active', ...overrides });
}
const user = uid => mockdb.__store.get('users').get(uid);
const checkinRows = uid => [...(mockdb.__store.get('transactions') || new Map()).values()].filter(x => x.userId === uid && x.type === 'checkin');

(async () => {
  await sleep(1200);

  console.log('\n── 1. Ten parallel "Check in" requests from one member');
  seedUser('alice-uid');
  const rs = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/checkin', { token: 'uid:alice-uid' })));
  const ok200 = rs.filter(r => r.body && r.body.status === 'success');
  check('exactly one of the ten is paid', ok200.length === 1, rs.map(r => r.code));
  check('the other nine are told "Already checked in today"', rs.filter(r => r.code === 400 && r.body && r.body.alreadyDone === true).length === 9, rs.map(r => r.code + ':' + (r.body && r.body.message)));
  check('the wallet got the bonus once (500), not ten times', user('alice-uid').walletBalance === 500, user('alice-uid').walletBalance);
  check('the day counter moved once', user('alice-uid').checkinDays === 1, user('alice-uid').checkinDays);
  check('the total earned moved once', user('alice-uid').totalEarned === 500, user('alice-uid').totalEarned);
  check('exactly one check-in row in the history', checkinRows('alice-uid').length === 1, checkinRows('alice-uid').length);

  console.log('\n── 2. A later tap the same day is still refused');
  const again = await call('POST', '/checkin', { token: 'uid:alice-uid' });
  check('"Already checked in today"', again.code === 400 && again.body.alreadyDone === true, again);
  check('and nothing moved', user('alice-uid').walletBalance === 500 && checkinRows('alice-uid').length === 1);

  console.log('\n── 3. Two different members checking in at once are both paid');
  seedUser('bob-uid'); seedUser('cara-uid');
  const [b, c] = await Promise.all([call('POST', '/checkin', { token: 'uid:bob-uid' }), call('POST', '/checkin', { token: 'uid:cara-uid' })]);
  check('both are paid', b.body.status === 'success' && c.body.status === 'success', [b.body, c.body]);
  check('500 each', user('bob-uid').walletBalance === 500 && user('cara-uid').walletBalance === 500);

  console.log('\n── 4. Yesterday\'s streak continues, and a parallel burst still pays once');
  const d = new Date(Date.now() + 3 * 3600000 - 86400000).toISOString().slice(0, 10);
  seedUser('dina-uid', { lastCheckinDate: d, checkinStreak: 4, checkinDays: 4, walletBalance: 100 });
  const rd = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/checkin', { token: 'uid:dina-uid' })));
  check('one success', rd.filter(r => r.body && r.body.status === 'success').length === 1, rd.map(r => r.code));
  check('streak is 5 (once)', user('dina-uid').checkinStreak === 5, user('dina-uid').checkinStreak);
  check('wallet is 600 (100 + one bonus)', user('dina-uid').walletBalance === 600, user('dina-uid').walletBalance);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SUITE CRASH:', e); process.exit(1); });

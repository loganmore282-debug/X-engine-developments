/* CHRONOVA — EACH CASHBACK LANDS, AND IS RECORDED, AT THE EXACT 24-HOUR MARK
   Owner report: a watch bought at 07:47:14 showed its first cashback at 07:48:05, because the sweep ran once a minute and stamped "now".
   Now the sweep runs every 5 seconds and each day's record is stamped with its own due moment (purchase time + k x 24 h), one record per day,
   even when the server was down and several days are paid at once; the last day absorbs any rounding so the total is exact.
   Boots the REAL server.js on the in-memory database, seeds investments bought at known moments, waits for the sweep and reads the records.
   Run:  node test-cashback-timing.js      (exits 0 = all green)                                                        */
process.env.MONGODB_URI = 'mongodb://mock';
process.env.ADMIN_KEY = 'super-secret-owner-key';
process.env.FIREBASE_API_KEY = 'test';
process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"t","private_key":"k","client_email":"e"}';
process.env.MARZPAY_KEY = 'dGVzdDp0ZXN0';
process.env.PORT = '3984';
const Module = require('module');
const mockdb = require('./test-mockdb.js');
const dbPath = require.resolve('./db.js'); const dbMod = new Module(dbPath); dbMod.exports = mockdb; dbMod.loaded = true; require.cache[dbPath] = dbMod;
const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => { if (String(t).startsWith('uid:')) return { uid: t.slice(4) }; throw new Error('bad'); }, updateUser: async () => ({}), createCustomToken: async uid => 'ct:' + uid }) };
faMod.loaded = true; require.cache[faPath] = faMod;
require('./server.js');

const BASE = 'http://127.0.0.1:3984';
async function call(p, { token, body, raw, method } = {}) {
  const headers = { 'Content-Type': 'application/json' }; if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, { method: method || 'POST', headers, body: raw !== undefined ? raw : (body ? JSON.stringify(body) : undefined) });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { code: r.status, body: j || {} };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 220) : '')); } }
const DAY = 86400000;
const fmt = ms => { const d = new Date(ms + 3 * 3600000), p = n => String(n).padStart(2, '0'); return p(d.getUTCMonth() + 1) + '/' + p(d.getUTCDate()) + '/' + d.getUTCFullYear() + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()); };
const st = mockdb.__store; for (const c of ['users', 'investments', 'transactions']) if (!st.has(c)) st.set(c, new Map());
const txOf = id => [...st.get('transactions').values()].filter(t => t.investmentId === id && t.type === 'gem_payout').sort((a, b) => a.dueAtMs - b.dueAtMs);
function seed(id, uid, boughtMs, o) {
  st.get('users').set(uid, { name: uid, phone: '0771000000', walletBalance: 0, totalEarned: 0, status: 'active', totalInvested: o.price });
  st.get('investments').set(id, { userId: uid, status: 'active', tierLabel: 'Test', cycle: o.cycle, payoutsTotal: o.cycle, payoutsMade: o.made || 0, paidOut: o.paidOut || 0,
    expectedReturn: o.expected, dailyPayout: o.daily, price: o.price, createdAt: new Date(boughtMs), nextPayoutAt: new Date(boughtMs + DAY) });
}
(async () => {
  await sleep(300);
  const now = Date.now();
  // A: bought 24 h and 9 s ago -> due 9 s ago. B: bought 3 days + 30 s ago, nothing paid yet -> three days due.  C: 3-day cycle that does not divide evenly.  D: bought 23 h 59 min ago -> nothing due.
  const bA = now - DAY - 9000, bB = now - 3 * DAY - 30000, bC = now - 3 * DAY - 20000, bD = now - DAY + 60000;
  seed('invA', 'uA', bA, { cycle: 120, expected: 750000, daily: 6250, price: 25000 });
  seed('invB', 'uB', bB, { cycle: 120, expected: 750000, daily: 6250, price: 25000 });
  seed('invC', 'uC', bC, { cycle: 3, expected: 1000, daily: 333, price: 100 });
  seed('invD', 'uD', bD, { cycle: 120, expected: 750000, daily: 6250, price: 25000 });
  await sleep(9000);   // the sweep runs every 5 seconds
  const a = txOf('invA');
  check('A: exactly one cashback record', a.length === 1, a.length);
  check('A: it is stamped with the exact due moment (bought + 24 h), not with when the sweep ran', a[0] && a[0].dueAtMs === bA + DAY && (a[0].date + ' ' + a[0].time) === fmt(bA + DAY), a[0]);
  check('A: it was paid within the sweep (the wallet got UGX 6,250 once)', st.get('users').get('uA').walletBalance === 6250 && a[0].amount === 6250, st.get('users').get('uA'));
  check('A: the next payout is exactly 24 h after the purchase moment, not drifted', Math.abs(new Date(st.get('investments').get('invA').nextPayoutAt).getTime() - (bA + 2 * DAY)) < 1000, st.get('investments').get('invA').nextPayoutAt);
  const b = txOf('invB');
  check('B: three days paid after a gap = three separate records, one per day', b.length === 3 && b.map(x => x.description.match(/day (\d+)\//)[1]).join() === '1,2,3', b.map(x => x.description));
  check('B: each record is stamped bought + k x 24 h (the same clock time each day)', b.every((x, i) => x.dueAtMs === bB + (i + 1) * DAY && (x.date + ' ' + x.time) === fmt(bB + (i + 1) * DAY)), b.map(x => x.date + ' ' + x.time));
  check('B: the wallet got exactly 3 x UGX 6,250', st.get('users').get('uB').walletBalance === 18750 && b.reduce((s, x) => s + x.amount, 0) === 18750, st.get('users').get('uB').walletBalance);
  const c = txOf('invC');
  check('C: a 3-day cycle that does not divide evenly pays 333, 333, 334 and closes the product', c.map(x => x.amount).join() === '333,333,334' && st.get('investments').get('invC').status === 'matured' && st.get('users').get('uC').walletBalance === 1000, [c.map(x => x.amount), st.get('investments').get('invC').status]);
  check('D: 23 h 59 min after the purchase nothing is paid yet', txOf('invD').length === 0 && st.get('users').get('uD').walletBalance === 0);
  // E: falls due 4 seconds from now; the 5-second sweep must pay it within the next 9 seconds (a once-a-minute sweep would not).
  const bE = Date.now() - DAY + 4000;
  seed('invE', 'uE', bE, { cycle: 120, expected: 750000, daily: 6250, price: 25000 });
  await sleep(9500);
  const e = txOf('invE');
  check('E: a cashback that falls due is paid within a few seconds (the sweep runs every 5 seconds)', e.length === 1 && st.get('users').get('uE').walletBalance === 6250 && e[0].dueAtMs === bE + DAY, [e.length, st.get('users').get('uE').walletBalance]);
  await sleep(1000);
  check('another sweep does not pay anything twice', txOf('invA').length === 1 && txOf('invB').length === 3 && st.get('users').get('uA').walletBalance === 6250 && st.get('users').get('uB').walletBalance === 18750);
  console.log('\n' + (fail ? '❌ ' + fail + ' FAILED' : '✅ ALL ' + pass + ' CHECKS PASSED'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('❌ SUITE CRASH', e); process.exit(1); });

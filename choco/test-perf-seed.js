'use strict';
// Seeds a LARGE local Choco database straight through the local store (no server running), for the performance measurements in test-perf-bench.js.
//   node test-perf-seed.js <data-dir> [members=20000] [transactions=200000] [orders=50000]
// Shapes copy what the real server writes (users, authAccounts, memberSessions, transactions, investments, withdrawals, pendingDeposits, pointsLedger,
// notifications). A few "sample" members get known session tokens (written to <data-dir>/perf-tokens.json): a typical one, a heavy one (thousands of
// ledger rows, hundreds of plans) and a team leader (a deep downline). Everyone shares ONE password hash so seeding takes seconds, not minutes.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { openStore } = require('./localstore');
const dir = process.argv[2]; if (!dir) { console.error('usage: node test-perf-seed.js <data-dir> [members] [transactions] [orders]'); process.exit(1); }
const N = Number(process.argv[3]) || 20000, TX = Number(process.argv[4]) || 200000, OR = Number(process.argv[5]) || 50000;
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const hex = n => crypto.randomBytes(n).toString('hex'), pick = a => a[Math.floor(rnd() * a.length)];
const now = Date.now(), DAY = 864e5;
const when = (maxDaysAgo) => new Date(now - Math.floor(rnd() * maxDaysAgo * DAY));
const dstr = d => { const p = x => String(x).padStart(2, '0'); return { date: `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/${d.getUTCFullYear()}`, time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}` }; };
const salt = hex(16), PW = 'Perf-pass-0001', HASH = `scrypt$32768$8$1$${salt}$` + crypto.scryptSync(PW, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }).toString('hex');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const st = openStore({ dir, log: { log() {}, warn() {}, error() {} } });
const t0 = Date.now();
(async () => {
  const users = [], auth = [], uids = [];
  for (let i = 0; i < N; i++) {
    const uid = hex(12), ug = rnd() < 0.6, d = when(90), local = String(100000000 + i).slice(-9);
    const phone = ug ? '+256' + '7' + local.slice(1) : '+225' + '07' + local.slice(1, 9), rk = ug ? 'ug' : 'ci';
    const ref = uids.length && rnd() < 0.85 ? pick(uids.slice(Math.max(0, uids.length - 3000))) : null;
    uids.push(uid);
    const code = hex(4);
    users.push({ _id: uid, regionKey: rk, phone, walletBalance: ri(0, 900000), totalDeposited: ri(0, 2000000), totalEarned: ri(0, 300000), totalWithdrawn: ri(0, 500000), totalInvested: ri(0, 1500000),
      checkinStreak: ri(0, 30), lastCheckinAt: d.getTime(), lastCheckinClaimDay: '2026-12-23', teamL1Count: 0, teamL2Count: 0, teamL3Count: 0, teamCommission: 0, referredBy: ref, referralCode: code, referralCodeLower: code,
      registrationDone: true, status: 'active', createdAt: d, publicId: String(i + 1).padStart(5, '0'), points: ri(0, 5000), firstInvestmentDone: rnd() < 0.5, creditedKeys: [], debitedWithdrawalIds: [] });
    auth.push({ _id: rk + '-' + phone.replace(/\D/g, ''), uid, phone, regionKey: rk, passwordHash: HASH, createdAt: d, passwordChangedAt: d });
  }
  // team leader: 40 direct, each with 10 of their own, each with 3 more (about 1,600 downline members)
  const leader = users[5]; const l1 = users.slice(100, 140); l1.forEach(u => { u.referredBy = leader._id; u.regionKey = leader.regionKey; });
  l1.forEach((u, i) => users.slice(200 + i * 10, 210 + i * 10).forEach((v, j) => { v.referredBy = u._id; v.regionKey = leader.regionKey; users.slice(1000 + (i * 10 + j) * 3, 1003 + (i * 10 + j) * 3).forEach(w => { w.referredBy = v._id; w.regionKey = leader.regionKey; }); }));
  const typical = users[7], heavy = users[9];
  const tx = [], inv = [], wd = [], dep = [], pts = [], notes = [];
  const txTypes = ['deposit', 'withdraw', 'investment', 'cashback', 'commission', 'checkin', 'welcome_bonus', 'promocode', 'admin_credit', 'purchase_cashback'];
  const mkTx = (u, i) => { const d = when(60), ty = pick(txTypes), p = dstr(d); return { _id: crypto.randomUUID(), userId: u._id, statementId: 'B' + hex(8), type: ty, description: ty + ' ' + i, amount: ri(500, 300000), status: pick(['success', 'success', 'success', 'pending', 'failed']), date: p.date, time: p.time, createdAt: d, regionKey: u.regionKey }; };
  for (let i = 0; i < TX; i++) tx.push(mkTx(i < 4000 ? heavy : i < 4010 ? typical : users[Math.floor(Math.pow(rnd(), 2) * N)], i));   // skewed: a few members have many rows
  const mkInv = (u, i) => { const active = rnd() < 0.6, d = active ? when(25) : when(70), p = dstr(d), amount = pick([30000, 90000, 270000, 500000, 900000]); return { _id: crypto.randomUUID(), userId: u._id, tierKey: 'product-' + ri(1, 8), tierLabel: 'Product-' + ri(1, 8), amount, cycle: 30, expectedReturn: amount * 3, status: active ? 'active' : 'matured', dailyPayout: Math.round(amount * 3 / 30), payoutsTotal: 30, payoutsMade: active ? 0 : 30, paidOut: active ? 0 : amount * 3, isFirstInvestment: i % 7 === 0, commissionBasis: 'deposit', commissionPaidLevels: [], commissionPending: false, perks: { cashback: 0, cashbackDelayMinutes: 0, inviteBonus: 0, points: 10 }, postPending: false, date: p.date, time: p.time, createdAt: d, regionKey: u.regionKey }; };
  for (let i = 0; i < OR; i++) inv.push(mkInv(i < 300 ? heavy : i < 306 ? typical : users[Math.floor(Math.pow(rnd(), 2) * N)], i));
  for (let i = 0; i < Math.round(N * 0.5); i++) { const u = i < 150 ? heavy : users[ri(0, N - 1)], d = when(60), p = dstr(d), amount = ri(2, 100) * 5000;
    wd.push({ _id: crypto.randomUUID(), userId: u._id, amount, fee: Math.round(amount * 0.15), net: Math.round(amount * 0.85), holder: 'A B', network: 'MTN Mobile Money', phone: u.phone, ref: 'S' + hex(8), status: pick(['processed', 'processed', 'pending', 'rejected', 'processing']), regionKey: u.regionKey, date: p.date, time: p.time, createdAt: d }); }
  for (let i = 0; i < Math.round(N); i++) { const u = i < 150 ? heavy : users[ri(0, N - 1)], d = when(60), p = dstr(d);
    dep.push({ _id: crypto.randomUUID(), userId: u._id, phone: u.phone, network: null, amount: ri(6, 200) * 5000, ref: 'S' + hex(8), marzReference: 'm-' + hex(8), status: pick(['success', 'success', 'pending', 'failed', 'review']), provider: 'marzpay', commissionBasis: 'deposit', commissionPending: false, commissionPaidLevels: [], regionKey: u.regionKey, date: p.date, time: p.time, createdAt: d, walletCredited: true }); }
  for (let i = 0; i < Math.round(N * 1.5); i++) { const u = i < 500 ? heavy : users[ri(0, N - 1)], d = when(60), p = dstr(d);
    pts.push({ _id: u._id + ':checkin:' + i, userId: u._id, delta: ri(1, 20), type: 'checkin', key: 'checkin:' + i, date: p.date, time: p.time, createdAt: d, regionKey: u.regionKey }); }
  // sessions for the sample members
  const tokens = {}, sess = [];
  for (const [name, u] of [['typical', typical], ['heavy', heavy], ['leader', leader]]) {
    const token = crypto.randomBytes(32).toString('base64url'); tokens[name] = { token, uid: u._id, phone: u.phone, region: u.regionKey, password: PW, login: u.phone.replace(/\D/g, '') };
    sess.push({ _id: crypto.createHash('sha256').update(token).digest('hex'), uid: u._id, phone: u.phone, regionKey: u.regionKey, authTime: Math.floor(now / 1000), createdAt: new Date(now), lastActiveAt: new Date(now), expiresAt: new Date(now + 8 * 3600e3), revoked: false });
  }
  // dead sessions (the usual pile-up): 3 per member
  for (let i = 0; i < N * 3; i++) { const u = users[i % N], d = when(10); sess.push({ _id: hex(32), uid: u._id, phone: u.phone, regionKey: u.regionKey, authTime: Math.floor(d / 1000), createdAt: d, lastActiveAt: d, expiresAt: new Date(d.getTime() + 8 * 3600e3), revoked: true }); }
  const put = async (c, docs) => { for (let i = 0; i < docs.length; i += 5000) await st.collection(c).insertMany(docs.slice(i, i + 5000)); };
  await put('users', users); await put('authAccounts', auth); await put('transactions', tx); await put('investments', inv); await put('withdrawals', wd); await put('pendingDeposits', dep);
  await put('pointsLedger', pts); await put('memberSessions', sess);
  st.compact(); await st.close();
  fs.writeFileSync(path.join(dir, 'perf-tokens.json'), JSON.stringify(tokens), { mode: 0o600 });
  console.log(`seeded ${dir}: ${N} members, ${TX} transactions, ${OR} plans, ${wd.length} withdrawals, ${dep.length} recharges, ${pts.length} points rows, ${sess.length} sessions in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
})().catch(e => { console.error(e); process.exit(1); });

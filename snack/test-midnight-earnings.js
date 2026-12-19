'use strict';
// Earnings: HOURLY mode (Admin > Settings "Credit earnings every hour", the default): a product of N days pays 24*N steps, one at each full clock hour after the hour it was bought in.
// Maturity mode (switch off): the days are recorded at LOCAL MIDNIGHT and the whole return is credited at MATURITY. (Owner: "let it be per hour not midnight".)
// The real functions are cut out of server.js / original_module.js and run on a fake clock with a fake database.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const acorn = require('acorn');
const server = fs.readFileSync(__dirname + '/server.js', 'utf8'), mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8'), admin = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
const tree = acorn.parse(server, { ecmaVersion: 'latest' });
const fn = name => { const f = tree.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name); assert.ok(f, 'missing server function ' + name); return server.slice(f.start, f.end); };
const cut = (src, name) => { const a = src.indexOf('function ' + name + '('); assert.ok(a >= 0, name); let d = 0, i = src.indexOf('{', a); for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(a, j + 1); } throw new Error('unbalanced ' + name); };
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const DAY = 86400000;

// ---------- 1. the schedule: one earning at each local midnight after the day of purchase
for (const off of [60, 180]) {   // Cameroon (UTC+1) and Uganda (UTC+3)
  const c = vm.createContext({ tzOffMs: () => off * 60000 });
  vm.runInContext(['payoutDayStartMs', 'payoutDueAtMs', 'payoutsDueCount', 'payoutInstants'].map(fn).join('\n'), c);
  const local = (y, mo, d, h, mi, s, ms) => Date.UTC(y, mo - 1, d, h, mi, s, ms || 0) - off * 60000;   // an instant given as local wall-clock time
  const buy = local(2026, 10, 26, 15, 2, 7), tag = ' (UTC+' + off / 60 + ')';
  ok(c.payoutDueAtMs(buy, 1) === local(2026, 10, 27, 0, 0, 0), 'bought at 15:02:07 -> the first earning is at the next local midnight' + tag);
  ok(c.payoutDueAtMs(buy, 3) === local(2026, 10, 29, 0, 0, 0), 'the third earning is two midnights after the first' + tag);
  ok(c.payoutDueAtMs(local(2026, 10, 26, 0, 0, 0), 1) === local(2026, 10, 27, 0, 0, 0), 'bought exactly at midnight -> the first earning is a full day later' + tag);
  ok(c.payoutDueAtMs(buy, 0) === c.payoutDueAtMs(buy, 1), 'an earning number below 1 is read as the first');
  const total = 8;
  ok(c.payoutsDueCount(buy, local(2026, 10, 26, 23, 59, 59, 999), total) === 0, 'nothing is due one millisecond before midnight' + tag);
  ok(c.payoutsDueCount(buy, local(2026, 10, 27, 0, 0, 0), total) === 1, 'the first earning is due the instant midnight comes' + tag);
  ok(c.payoutsDueCount(buy, local(2026, 10, 28, 0, 0, 0), total) === 2 && c.payoutsDueCount(buy, local(2026, 10, 27, 23, 59, 59), total) === 1, 'one more at every midnight' + tag);
  ok(c.payoutsDueCount(buy, local(2027, 3, 1, 12, 0, 0), total) === total, 'never more than the cycle');
  const inst = c.payoutInstants(buy, total);
  ok(inst.length === total && inst.every((t, i) => t === c.payoutDueAtMs(buy, i + 1)) && inst.every((t, i) => i === 0 || t - inst[i - 1] === DAY), 'the earnings are one day apart');
  ok(inst[total - 1] === c.payoutDayStartMs(buy) + total * DAY, 'the last earning (maturity) is the cycle-th midnight after the day of purchase');
  ok(c.payoutDayStartMs(buy) === local(2026, 10, 26, 0, 0, 0), 'the day of purchase starts at local midnight' + tag);
}

// ---------- 2. the settlement. Maturity mode: nothing reaches the wallet before maturity, which pays everything still unpaid, once. Hourly mode: every full hour pays its share.
const OFF = 3600000;   // Cameroon
function harness(investments, daily) {
  const state = { users: { member: { walletBalance: 0, totalEarned: 0, status: 'active' } }, investments, transactions: {}, now: 0, settings: { earningsHourly: daily !== false } };
  const apply = (row, patch) => { for (const [k, v] of Object.entries(patch)) { if (v && v.op === 'inc') row[k] = (row[k] || 0) + v.n; else if (v && v.op === 'union') row[k] = [...new Set([...(row[k] || []), ...v.items])]; else if (v && v.op === 'remove') row[k] = (row[k] || []).filter(x => !v.items.includes(x)); else row[k] = structuredClone(v); } };
  const snapshot = (col, id) => { const row = state[col] && state[col][id]; const frozen = row && structuredClone(row); return { id, exists: !!row, data: () => structuredClone(frozen), ref: ref(col, id) }; };
  const ref = (col, id) => ({ id, get: async () => snapshot(col, id), update: async patch => { assert(state[col] && state[col][id], 'missing ' + col + '/' + id); apply(state[col][id], patch); },
    updateIf: async (filter, patch) => { const row = state[col] && state[col][id]; if (!row || !Object.entries(filter).every(([k, v]) => { if (v && '$ne' in Object(v)) return Array.isArray(row[k]) ? !row[k].includes(v.$ne) : row[k] !== v.$ne; return row[k] === v; })) return false; apply(row, patch); return true; },
    createIfAbsent: async data => { state[col] = state[col] || {}; if (state[col][id]) return false; state[col][id] = {}; apply(state[col][id], data); return true; } });
  const query = (col, filters = [], limit = Infinity) => ({ where: (k, op, v) => query(col, [...filters, [k, op, v]], limit), orderBy: () => query(col, filters, limit), limit: x => query(col, filters, x), doc: id => ref(col, id),
    get: async () => { const docs = Object.entries(state[col] || {}).filter(([, row]) => filters.every(([k, op, v]) => op === '==' ? row[k] === v : true)).slice(0, limit).map(([id]) => snapshot(col, id)); return { docs, empty: !docs.length }; } });
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(state.now); } static now() { return state.now; } }
  const c = vm.createContext({ getSettings: async () => state.settings, db: { collection: col => query(col) }, console: { error() {}, warn() {} }, Date: FakeDate,
    FieldValue: { increment: x => ({ op: 'inc', n: x }), arrayUnion: (...items) => ({ op: 'union', items }), arrayRemove: (...items) => ({ op: 'remove', items }), serverTimestamp: () => new FakeDate() },
    tsMillis: v => v instanceof Date ? v.getTime() : Date.parse(v), nowStr: () => ({ date: '2026-10-06', time: '13:00' }), newStatementId: () => 'statement', tzOffMs: () => OFF,
    CASHBACK_PARALLEL: 8, HOUR_MS: 3600000, setImmediate, withLock: async (_k, work) => work(), _creditingPayouts: new Set(), _sweepingCashback: false, _lastFullCashbackSweep: 0 });
  vm.runInContext(['eatNextMidnight', 'payoutDayStartMs', 'payoutDueAtMs', 'payoutsDueCount', 'hourAnchorMs', 'hourDueAtMs', 'hoursDueCount', 'hoursMadeOf', 'settleInvestmentIfDue', '_settleDueInvestmentNow', '_settleHourStep', 'settleMany', 'reconcileCashback'].map(fn).join('\n'), c);
  return { state, c };
}
const local = (d, h, mi) => Date.UTC(2026, 9, d, h, mi || 0) - OFF;   // 2026-10-<d> h:mi, Cameroon time
(async () => {
  // ----- hourly mode (the default): each full hour pays its share
  const inv24 = (o) => Object.assign({ userId: 'member', status: 'active', payoutsTotal: 1, payoutsMade: 0, expectedReturn: 2400, paidOut: 0, createdAt: new Date(local(10, 15, 20)), tierLabel: 'Asset' }, o || {});
  {   // a 1-day product, 2,400 total, bought on the 10th at 15:20 -> 100 at every full hour from 16:00 on the 10th to 15:00 on the 11th
    const { state, c } = harness({ inv1: inv24() });
    const run = async t => { state.now = t; await c.reconcileCashback(); };
    await run(local(10, 15, 59)); ok(state.investments.inv1.hoursMade === undefined && state.users.member.walletBalance === 0, 'before the first full hour nothing is paid');
    await run(local(10, 16, 0) + 1000); ok(state.investments.inv1.hoursMade === 1 && state.users.member.walletBalance === 100 && state.users.member.totalEarned === 100 && state.investments.inv1.paidOut === 100, 'at 16:00 the first hour pays 100 (1/24 of the day)');
    await run(local(10, 16, 40)); ok(state.users.member.walletBalance === 100, 'nothing more inside the same hour');
    await run(local(10, 17, 0) + 1000); ok(state.users.member.walletBalance === 200 && state.investments.inv1.hoursMade === 2 && state.investments.inv1.status === 'active', 'at 17:00 the second hour: 200 in the balance, still running');
    const rows = Object.values(state.transactions); ok(rows.length === 1 && rows[0].type === 'cashback' && rows[0].amount === 200 && rows[0].description === 'Asset earnings', 'the ledger keeps ONE row for the day, growing with every hour (200 now), worded as earnings');
    ok(state.users.member.creditedPayoutKeys.length === 0, 'the once-only tokens are dropped once the cursor is past them (a member document does not gather 24 a day)');
    await run(local(11, 0, 0) + 1000); ok(state.users.member.walletBalance === 900 && Object.keys(state.transactions).length === 1, 'by 00:00 nine hours are paid: 900, still ONE ledger row');
    await run(local(11, 15, 0) + 1000); ok(state.investments.inv1.status === 'matured' && state.investments.inv1.hoursMade === 24 && state.users.member.walletBalance === 2400 && state.investments.inv1.paidOut === 2400 && state.investments.inv1.payoutsMade === 1, 'the 24th hour (15:00 the next day) matures it: exactly the full 2,400');
    await run(local(20, 0, 1)); ok(state.users.member.walletBalance === 2400 && Object.values(state.transactions).reduce((n, r) => n + r.amount, 0) === 2400, 'running again later pays nothing more, and the ledger rows add up to 2,400');
  }
  {   // an amount that does not divide evenly: the steps add up to the exact return
    const { state, c } = harness({ inv1: inv24({ expectedReturn: 1000 }) });
    state.now = local(11, 16, 0); await c.reconcileCashback();
    ok(state.users.member.walletBalance === 1000 && state.investments.inv1.paidOut === 1000 && state.investments.inv1.status === 'matured', '1,000 over 24 hours is paid in rounded steps that add up to exactly 1,000');
  }
  {   // a two-day product spans two ledger rows (one per day)
    const { state, c } = harness({ inv1: inv24({ payoutsTotal: 2, expectedReturn: 4800 }) });
    state.now = local(12, 15, 30); await c.reconcileCashback();
    ok(state.investments.inv1.status === 'matured' && state.users.member.walletBalance === 4800 && state.investments.inv1.payoutsMade === 2, 'a 2-day product is paid 48 steps and matures');
    const rows = Object.entries(state.transactions); ok(rows.length === 2 && rows.map(([, r]) => r.amount).sort().join() === '2400,2400' && rows.some(([id]) => /:d0$/.test(id)) && rows.some(([id]) => /:d1$/.test(id)), 'two ledger rows, one per day, 2,400 each');
  }
  {   // a server that was off for hours: caught up in one pass, one credit per missed hour, the right sum
    const { state, c } = harness({ inv1: inv24({ payoutsTotal: 3, expectedReturn: 7200 }) });
    state.now = local(11, 9, 30); await c.reconcileCashback();   // 17 full hours after 15:00 on the 10th
    ok(state.investments.inv1.hoursMade === 18 && state.users.member.walletBalance === 1800, 'a late start catches every missed hour up (18 hours = 1,800)');
    state.now = local(14, 9); await c.reconcileCashback();
    ok(state.investments.inv1.status === 'matured' && state.users.member.walletBalance === 7200, 'and finishes at exactly the full return');
  }
  {   // a product held to maturity until now (3 days recorded at midnight, nothing paid): every elapsed hour is released at once, never twice
    const { state, c } = harness({ inv1: inv24({ payoutsTotal: 4, payoutsMade: 2, expectedReturn: 9600 }) });
    state.now = local(12, 17, 30); await c.reconcileCashback();   // 50 full hours since 15:00 on the 10th
    ok(state.investments.inv1.hoursMade === 50 && state.users.member.walletBalance === 5000 && state.investments.inv1.paidOut === 5000, 'a product with days recorded but nothing paid is brought up to date: 50 hours = 5,000');
    state.now = local(14, 15, 0) + 1000; await c.reconcileCashback();
    ok(state.users.member.walletBalance === 9600 && state.investments.inv1.status === 'matured', 'and ends at exactly 9,600');
  }
  {   // a product already paid day by day under the oldest rule (1 of 3 days, 2,400 of 7,200) is not paid twice
    const { state, c } = harness({ inv1: inv24({ payoutsTotal: 3, payoutsMade: 1, expectedReturn: 7200, paidOut: 2400 }) });
    state.users.member.walletBalance = 2400; state.users.member.totalEarned = 2400;
    state.now = local(13, 15, 0) + 1000; await c.reconcileCashback();
    ok(state.users.member.walletBalance === 7200 && state.investments.inv1.paidOut === 7200, 'the rest is paid hour by hour up to exactly 7,200, never more');
  }
  {   // a banned member's product is not credited, and does not move on
    const { state, c } = harness({ inv1: inv24() });
    state.users.member.status = 'banned'; state.now = local(11, 9); await c.reconcileCashback();
    ok(state.users.member.walletBalance === 0 && state.investments.inv1.hoursMade === undefined, 'a banned member gets nothing in hourly mode either');
    state.users.member.status = 'active'; state.now = local(11, 9, 0) + 11 * 60000; await c.reconcileCashback();
    ok(state.users.member.walletBalance === 1800 && state.investments.inv1.hoursMade === 18, 'and when the ban is lifted every missed hour is paid');
  }
  {   // the switch is read live: flipping it to maturity mode stops the hourly credits
    const { state, c } = harness({ inv1: inv24({ payoutsTotal: 3, expectedReturn: 7200 }) });
    state.now = local(10, 17, 0) + 1000; await c.reconcileCashback(); state.settings.earningsHourly = false;
    ok(state.users.member.walletBalance === 200, 'two hours were paid while it was on');
    state.now = local(12, 3, 0); await c.reconcileCashback(); ok(state.users.member.walletBalance === 200 && state.investments.inv1.payoutsMade >= 1, 'switched off: the days are only recorded, nothing is paid');
    state.now = local(14, 3, 0); await c.reconcileCashback(); ok(state.users.member.walletBalance === 7200 && state.investments.inv1.status === 'matured', 'and maturity tops it up to exactly the full return');
  }

  // ----- maturity mode (the switch off)
  {   // a new product: 3 days, 3000 total, bought on the 10th at 15:00
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 3, payoutsMade: 0, expectedReturn: 3000, paidOut: 0, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } }, false);
    const run = async t => { state.now = t; await c.reconcileCashback(); };
    await run(local(10, 23, 59)); ok(state.investments.inv1.payoutsMade === 0, 'before the first midnight nothing is recorded');
    await run(local(11, 0, 1)); ok(state.investments.inv1.payoutsMade === 1 && state.investments.inv1.status === 'active', 'at the first midnight the day is recorded');
    ok(state.users.member.walletBalance === 0 && state.users.member.totalEarned === 0 && Object.keys(state.transactions).length === 0 && state.investments.inv1.paidOut === 0, 'but NOTHING reaches the balance, the earnings total or the ledger');
    await run(local(12, 0, 1)); ok(state.investments.inv1.payoutsMade === 2 && state.users.member.walletBalance === 0, 'the second midnight: still locked, balance still 0');
    await run(local(12, 20)); ok(state.investments.inv1.payoutsMade === 2, 'no extra day in the same day');
    await run(local(13, 0, 1)); ok(state.investments.inv1.status === 'matured' && state.investments.inv1.payoutsMade === 3, 'the third midnight is the maturity');
    ok(state.users.member.walletBalance === 3000 && state.users.member.totalEarned === 3000 && state.investments.inv1.paidOut === 3000, 'the WHOLE return is credited at maturity, in one go');
    const rows = Object.values(state.transactions); ok(rows.length === 1 && rows[0].type === 'cashback' && rows[0].amount === 3000 && rows[0].description === 'Asset earnings', 'one ledger row for it, worded as earnings (not "daily cashback")');
    await run(local(20, 0, 1)); await run(local(21, 0, 1)); ok(state.users.member.walletBalance === 3000 && Object.keys(state.transactions).length === 1, 'running again later pays nothing more');
  }
  {   // a server that was off for days: caught up in one pass, one credit
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 3, payoutsMade: 0, expectedReturn: 3000, paidOut: 0, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } }, false);
    state.now = local(16, 9); await c.reconcileCashback();
    ok(state.investments.inv1.status === 'matured' && state.users.member.walletBalance === 3000 && Object.keys(state.transactions).length === 1, 'a late start catches every missed day up with ONE credit of the full return');
  }
  {   // a product bought before this rule: one day already paid under the old rule -> topped up, never paid twice
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 3, payoutsMade: 1, expectedReturn: 3000, paidOut: 1000, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } }, false);
    state.users.member.walletBalance = 1000; state.users.member.totalEarned = 1000;
    state.now = local(13, 0, 1); await c.reconcileCashback();
    ok(state.investments.inv1.status === 'matured' && state.users.member.walletBalance === 3000 && state.investments.inv1.paidOut === 3000, 'an older product that had already been paid 1,000 receives only the remaining 2,000 at maturity');
    ok(Object.values(state.transactions)[0].amount === 2000, 'its ledger row is for 2,000');
  }
  {   // a banned member's product is not credited
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 2, payoutsMade: 0, expectedReturn: 2000, paidOut: 0, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } }, false);
    state.users.member.status = 'banned'; state.now = local(14, 9); await c.reconcileCashback();
    ok(state.users.member.walletBalance === 0 && state.investments.inv1.status === 'active', 'a banned member gets nothing and the product stays running');
  }

  // ---------- 3. the settlement code itself
  ok(/const amount = willComplete \? Math\.max\(0, fExpected - fPaidOut\) : 0;/.test(server) && /return _settleHourStep\(doc\)/.test(server) && /earningsHourly !== false/.test(server), 'maturity mode still credits only on the last day; hourly mode runs its own step');
  ok(/const cum = willComplete \? fExpected : Math\.round\(fExpected \* j \/ H\);/.test(server) && /const amount = Math\.max\(0, cum - fPaidOut\);/.test(server), 'an hourly step pays the cumulative share minus what was paid, the last one the rest');
  ok(/earningsHourly: true,/.test(server) && /'earningsHourly'/.test(server) && /earningsHourly: s\.earningsHourly !== false/.test(server), 'the switch exists, defaults on, saves as a boolean and reaches the app');
  ok(/const payoutKey = `\$\{doc\.id\}:\$\{newMade\}`;/.test(server) && /const payoutKey = `\$\{doc\.id\}:h\$\{j\}`;/.test(server) && /creditedPayoutKeys: \{ \$ne: payoutKey \}/.test(server), 'each day (maturity mode) and each hour has its own once-only token');
  ok(!/daily cashback`/.test(server), 'no ledger row is worded "daily cashback" any more');
  ok(/migratePayoutsToMidnightOnce/.test(server) && /payoutMidnightLocked/.test(server), 'running products are moved to the midnight schedule once at start-up');
  ok(/setInterval\(reconcileCashback, 500\)/.test(server), 'the 0.5 s sweep still picks every product up at its own due time');

  // ---------- 4. the app: locked earnings, other earnings, the clock
  {
    const STATE = { products: [], investments: [], account: {} };
    const c = vm.createContext({ STATE, Number, Math, Date });
    vm.runInContext(['planStats', 'snMoney2', 'snLockedTotal', 'snOtherEarnings'].map(f => cut(mod, f)).join('\n'), c);
    const inv = (o) => Object.assign({ status: 'active', tierKey: 'x', payoutsTotal: 8, payoutsMade: 0, expectedReturn: 800, paidOut: 0, createdAt: new Date().toISOString() }, o);
    ok(c.planStats(inv({ payoutsMade: 3 })).locked === 300, 'three of eight days of an 800 product = 300 locked');
    ok(c.planStats(inv({ payoutsMade: 0 })).locked === 0, 'nothing locked before the first midnight');
    ok(c.planStats(inv({ status: 'matured', payoutsMade: 8, paidOut: 800 })).locked === 0, 'a matured product has nothing locked (it is in the balance)');
    ok(c.planStats(inv({ status: 'cancelled', payoutsMade: 3 })).locked === 0, 'a cancelled product has nothing locked');
    ok(c.planStats(inv({ payoutsMade: 3, paidOut: 200 })).locked === 100, 'what an older version already paid is not counted twice');
    STATE.investments = [inv({ payoutsMade: 3 }), inv({ payoutsMade: 1, expectedReturn: 1600 }), inv({ status: 'matured', payoutsMade: 8, paidOut: 800 }), inv({ status: 'cancelled', payoutsMade: 5 })];
    ok(c.snLockedTotal() === 300 + 200, 'the total locked earnings add up the running products only');
    STATE.account = { totalEarned: 5000 }; ok(c.snOtherEarnings() === 4200, 'other earnings = total earned (5,000) minus what the products paid (800)');
    STATE.account = { totalEarned: 100 }; ok(c.snOtherEarnings() === 0, 'never negative');
    STATE.account = {}; STATE.investments = []; ok(c.snOtherEarnings() === 0 && c.snLockedTotal() === 0, 'no account data: zero');
    ok(c.snMoney2(1234.5) === '1,234.50', 'money shows two decimals');
  }
  for (const off of [60, 180]) {   // maturity mode: the Income clock counts down to the earliest next local midnight among the running orders
    let now = 0; const STATE = { investments: [] };
    const c = vm.createContext({ STATE, ptServerNow: () => now, Number, Math, tzOffMs: () => off * 60000, snEarnHourly: () => false, planStats: i => ({ createdMs: i.createdMs, made: i.payoutsMade || 0, matured: i.status === 'matured' }) });
    vm.runInContext(cut(mod, 'snCycle'), c);
    const L = (d, h, mi, s) => Date.UTC(2026, 9, d, h, mi || 0, s || 0) - off * 60000;
    STATE.investments = [{ status: 'active', createdMs: L(26, 15, 2, 7), payoutsMade: 0 }, { status: 'active', createdMs: L(26, 20, 0), payoutsMade: 0 }, { status: 'matured', createdMs: L(10, 9), payoutsMade: 8 }, { status: 'cancelled', createdMs: L(1, 9), payoutsMade: 0 }];
    now = L(26, 18, 0); let r = c.snCycle();
    ok(r.has && r.left === 6 * 3600000 && Math.round(r.pct) === 75, 'at 18:00 local: 06:00:00 to midnight, 75% of the day gone (a finished or cancelled order is not counted) (UTC+' + off / 60 + ')');
    now = L(26, 23, 59, 59); r = c.snCycle(); ok(r.left === 1000 && r.pct > 99.9, 'one second before midnight: 00:00:01 left');
    now = L(27, 0, 0, 4); STATE.investments[0].payoutsMade = 1; STATE.investments[1].payoutsMade = 1; r = c.snCycle();
    ok(r.left === DAY - 4000 && r.pct < 1, 'after the midnight the clock points at the NEXT midnight, a full day away');
    STATE.investments = []; r = c.snCycle(); ok(!r.has && r.left === 0 && r.pct === 0, 'no running order: 00:00:00 and 0%');
  }
  {   // hourly mode: the clock counts down to the next full hour, the bar is the share of the hour gone
    let now = 0; const STATE = { investments: [] };
    const c = vm.createContext({ STATE, ptServerNow: () => now, Number, Math, tzOffMs: () => 180 * 60000, snEarnHourly: () => true, planStats: i => ({ createdMs: i.createdMs, hours: i.hours || 0, made: 0, matured: i.status === 'matured' }) });
    vm.runInContext(cut(mod, 'snCycle'), c);
    const L = (d, h, mi, sec) => Date.UTC(2026, 9, d, h, mi || 0, sec || 0) - 180 * 60000;
    STATE.investments = [{ status: 'active', createdMs: L(26, 15, 20), hours: 0 }, { status: 'matured', createdMs: L(10, 9), hours: 192 }];
    now = L(26, 15, 45); let r = c.snCycle();
    ok(r.has && r.left === 15 * 60000 && Math.round(r.pct) === 75, 'at 15:45 the next payment (16:00) is 00:15:00 away and 75% of the hour has gone');
    now = L(26, 15, 59, 59); r = c.snCycle(); ok(r.left === 1000 && r.pct > 99.9, 'one second before the hour: 00:00:01 left');
    STATE.investments[0].hours = 1; now = L(26, 16, 0, 4); r = c.snCycle(); ok(r.left === 3600000 - 4000 && r.pct < 1, 'after the payment the clock points at the NEXT hour, a full hour away');
    STATE.investments = []; r = c.snCycle(); ok(!r.has && r.left === 0 && r.pct === 0, 'no running order: 00:00:00 and 0%');
  }
  {   // planStats reads the hourly cursor (and, for a product that never ran hourly, what it was paid)
    const c = vm.createContext({ STATE: { products: [] }, Number, Math, Date }); vm.runInContext(cut(mod, 'planStats'), c);
    const base = { status: 'active', tierKey: 'x', payoutsTotal: 4, payoutsMade: 1, expectedReturn: 4800, paidOut: 0, createdAt: new Date().toISOString() };
    let st = c.planStats({ ...base, hoursMade: 30, paidOut: 1500 }); ok(st.hours === 30 && Math.abs(st.frac - 1.25) < 1e-9 && st.made === 1, 'hoursMade 30 = 1.25 days done (continuous progress), 1 whole day recorded');
    st = c.planStats({ ...base, paidOut: 1200 }); ok(st.hours === 24 && st.frac === 1, 'an older product paid 1,200 of 4,800 reads as 24 of 96 hours');
    st = c.planStats({ ...base, paidOut: 0 }); ok(st.hours === 0, 'nothing paid, no cursor: 0 hours');
  }
  const income = mod.slice(mod.indexOf('function snPaintIncome()'), mod.indexOf('var _snNavSeq'));
  ok(/Total locked earnings: /.test(income) && /Other earnings: /.test(income) && !/Total Earnings: /.test(income), 'the Income page shows "Total locked earnings" and "Other earnings" instead of "Total Earnings"');
  ok(/Earnings added at midnight/.test(income) && /Earnings added every hour/.test(income) && /Credited to your balance at maturity/.test(income) && /Credited to your balance every hour/.test(income) && /snEarnHourly\(\)/.test(income) && !/every 24 hours/.test(income), 'the settlement card says earnings are added every hour and credited every hour, or at midnight and at maturity when the switch is off');
  {   // the bar's caption and the locked line follow the switch
    const STATE = { settings: {}, investments: [], account: {} };
    const c = vm.createContext({ STATE, Number, Math, Date }); vm.runInContext(cut(mod, 'snEarnHourly'), c);
    ok(c.snEarnHourly() === true, 'hourly is the default when the setting is absent'); STATE.settings = { earningsHourly: false }; ok(c.snEarnHourly() === false, 'switched off: maturity mode'); STATE.settings = { earningsHourly: true }; ok(c.snEarnHourly() === true, 'switched on: hourly');
  }
  ok(/ptServerNow\(\) % 1000/.test(mod) && /X-Server-Time/.test(mod) && /X-Server-Time/.test(server) && /exposedHeaders: \['X-Server-Time'\]/.test(server), 'the countdown follows the server clock, ticking on its whole seconds');

  // ---------- 5. the admin panel and the welcome text no longer promise a payment every 24 hours
  ok(/each product earns 24 payments a day, one at every full hour/.test(admin) && !/pays one payment every 24 hours/.test(admin), 'the admin schedule explanation describes both modes');
  ok(/id="sEarnHourly"/.test(admin) && /earningsHourly:\$\('sEarnHourly'\)\.checked/.test(admin) && /Credit earnings every hour/.test(admin), 'the admin Settings tab has the switch and saves it');
  ok(/Your earnings are credited to your balance every hour\./.test(server) && /EARN_LINE/.test(server) && !/Your daily profit is paid every 24 hours\.\\nInvite/.test(server), 'the default welcome text describes the daily rule, and a saved old text is rewritten to follow the switch');
  console.log('PASS: earnings credited every hour (or at maturity when switched off), locked earnings and other earnings (' + n + ' checks)');
})().catch(e => { console.error(e); process.exit(1); });

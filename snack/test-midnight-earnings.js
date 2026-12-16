'use strict';
// Earnings: each product records its daily earning at LOCAL MIDNIGHT, but the money reaches the balance only at MATURITY, all at once.
// (Owner: "make earnings credit at maturity ... daily earnings are added at midnight, so no putting them on the account balance until mature".)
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

// ---------- 2. the settlement: nothing reaches the wallet before maturity; maturity pays everything still unpaid, once
const OFF = 3600000;   // Cameroon
function harness(investments) {
  const state = { users: { member: { walletBalance: 0, totalEarned: 0, status: 'active' } }, investments, transactions: {}, now: 0 };
  const apply = (row, patch) => { for (const [k, v] of Object.entries(patch)) { if (v && v.op === 'inc') row[k] = (row[k] || 0) + v.n; else if (v && v.op === 'union') row[k] = [...new Set([...(row[k] || []), ...v.items])]; else row[k] = structuredClone(v); } };
  const snapshot = (col, id) => { const row = state[col] && state[col][id]; const frozen = row && structuredClone(row); return { id, exists: !!row, data: () => structuredClone(frozen), ref: ref(col, id) }; };
  const ref = (col, id) => ({ id, get: async () => snapshot(col, id), update: async patch => { assert(state[col] && state[col][id], 'missing ' + col + '/' + id); apply(state[col][id], patch); },
    updateIf: async (filter, patch) => { const row = state[col] && state[col][id]; if (!row || !Object.entries(filter).every(([k, v]) => { if (v && '$ne' in Object(v)) return Array.isArray(row[k]) ? !row[k].includes(v.$ne) : row[k] !== v.$ne; return row[k] === v; })) return false; apply(row, patch); return true; },
    createIfAbsent: async data => { state[col] = state[col] || {}; if (state[col][id]) return false; state[col][id] = {}; apply(state[col][id], data); return true; } });
  const query = (col, filters = [], limit = Infinity) => ({ where: (k, op, v) => query(col, [...filters, [k, op, v]], limit), orderBy: () => query(col, filters, limit), limit: x => query(col, filters, x), doc: id => ref(col, id),
    get: async () => { const docs = Object.entries(state[col] || {}).filter(([, row]) => filters.every(([k, op, v]) => op === '==' ? row[k] === v : true)).slice(0, limit).map(([id]) => snapshot(col, id)); return { docs, empty: !docs.length }; } });
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(state.now); } static now() { return state.now; } }
  const c = vm.createContext({ db: { collection: col => query(col) }, console: { error() {}, warn() {} }, Date: FakeDate,
    FieldValue: { increment: x => ({ op: 'inc', n: x }), arrayUnion: (...items) => ({ op: 'union', items }), serverTimestamp: () => new FakeDate() },
    tsMillis: v => v instanceof Date ? v.getTime() : Date.parse(v), nowStr: () => ({ date: '2026-10-06', time: '13:00' }), newStatementId: () => 'statement', tzOffMs: () => OFF,
    CASHBACK_PARALLEL: 8, setImmediate, withLock: async (_k, work) => work(), _creditingPayouts: new Set(), _sweepingCashback: false, _lastFullCashbackSweep: 0 });
  vm.runInContext(['eatNextMidnight', 'payoutDayStartMs', 'payoutDueAtMs', 'payoutsDueCount', 'settleInvestmentIfDue', '_settleDueInvestmentNow', 'settleMany', 'reconcileCashback'].map(fn).join('\n'), c);
  return { state, c };
}
const local = (d, h, mi) => Date.UTC(2026, 9, d, h, mi || 0) - OFF;   // 2026-10-<d> h:mi, Cameroon time
(async () => {
  {   // a new product: 3 days, 3000 total, bought on the 10th at 15:00
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 3, payoutsMade: 0, expectedReturn: 3000, paidOut: 0, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } });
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
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 3, payoutsMade: 0, expectedReturn: 3000, paidOut: 0, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } });
    state.now = local(16, 9); await c.reconcileCashback();
    ok(state.investments.inv1.status === 'matured' && state.users.member.walletBalance === 3000 && Object.keys(state.transactions).length === 1, 'a late start catches every missed day up with ONE credit of the full return');
  }
  {   // a product bought before this rule: one day already paid under the old rule -> topped up, never paid twice
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 3, payoutsMade: 1, expectedReturn: 3000, paidOut: 1000, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } });
    state.users.member.walletBalance = 1000; state.users.member.totalEarned = 1000;
    state.now = local(13, 0, 1); await c.reconcileCashback();
    ok(state.investments.inv1.status === 'matured' && state.users.member.walletBalance === 3000 && state.investments.inv1.paidOut === 3000, 'an older product that had already been paid 1,000 receives only the remaining 2,000 at maturity');
    ok(Object.values(state.transactions)[0].amount === 2000, 'its ledger row is for 2,000');
  }
  {   // a banned member's product is not credited
    const { state, c } = harness({ inv1: { userId: 'member', status: 'active', payoutsTotal: 2, payoutsMade: 0, expectedReturn: 2000, paidOut: 0, createdAt: new Date(local(10, 15)), tierLabel: 'Asset' } });
    state.users.member.status = 'banned'; state.now = local(14, 9); await c.reconcileCashback();
    ok(state.users.member.walletBalance === 0 && state.investments.inv1.status === 'active', 'a banned member gets nothing and the product stays running');
  }

  // ---------- 3. the settlement code itself
  ok(/const amount = willComplete \? Math\.max\(0, fExpected - fPaidOut\) : 0;/.test(server), 'only the last day credits, and it credits what is still unpaid');
  ok(/const payoutKey = `\$\{doc\.id\}:\$\{newMade\}`;/.test(server) && /creditedPayoutKeys: \{ \$ne: payoutKey \}/.test(server), 'each day still has its own once-only token');
  ok(!/daily cashback`/.test(server), 'no ledger row is worded "daily cashback" any more');
  ok(/migratePayoutsToMidnightOnce/.test(server) && /payoutMidnightLocked/.test(server), 'running products are moved to the midnight schedule once at start-up');
  ok(/setInterval\(reconcileCashback, 500\)/.test(server), 'the 0.5 s sweep still picks every product up at its own due time');

  // ---------- 4. the app: locked earnings, other earnings, the midnight clock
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
  for (const off of [60, 180]) {   // the Income clock counts down to the earliest next local midnight among the running orders
    let now = 0; const STATE = { investments: [] };
    const c = vm.createContext({ STATE, ptServerNow: () => now, Number, Math, tzOffMs: () => off * 60000, planStats: i => ({ createdMs: i.createdMs, made: i.payoutsMade || 0, matured: i.status === 'matured' }) });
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
  const income = mod.slice(mod.indexOf('function snPaintIncome()'), mod.indexOf('var _snNavSeq'));
  ok(/Total locked earnings: /.test(income) && /Other earnings: /.test(income) && !/Total Earnings: /.test(income), 'the Income page shows "Total locked earnings" and "Other earnings" instead of "Total Earnings"');
  ok(/Earnings added at midnight/.test(income) && /Credited to your balance at maturity/.test(income) && !/every 24 hours/.test(income), 'the settlement card says earnings are added at midnight and credited at maturity');
  ok(/ptServerNow\(\) % 1000/.test(mod) && /X-Server-Time/.test(mod) && /X-Server-Time/.test(server) && /exposedHeaders: \['X-Server-Time'\]/.test(server), 'the countdown follows the server clock, ticking on its whole seconds');

  // ---------- 5. the admin panel and the welcome text no longer promise a payment every 24 hours
  ok(/records its daily earning at midnight, but the money reaches the wallet only when the product matures/.test(admin) && !/pays one payment every 24 hours/.test(admin), 'the admin schedule explanation describes the new rule');
  ok(/Your daily earnings are added at midnight and credited when your product matures\./.test(server) && !/Your daily profit is paid every 24 hours\.\\nInvite/.test(server), 'the default welcome text describes the new rule, and a saved old text is rewritten');
  console.log('PASS: earnings at midnight, credited at maturity, locked earnings and other earnings (' + n + ' checks)');
})().catch(e => { console.error(e); process.exit(1); });

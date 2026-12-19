'use strict';
// Inject a process loss after an atomic wallet credit and verify recovery.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const acorn = require('acorn');
const source = fs.readFileSync(__dirname + '/server.js', 'utf8');
const tree = acorn.parse(source, { ecmaVersion: 'latest' });
function fn(name) {
  const node = tree.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
  assert(node, 'Missing production function ' + name);
  return source.slice(node.start, node.end);
}

function harness(daily) {
  const state = {
    users: { member: { walletBalance: 0, totalEarned: 0, status: 'active' } },
    investments: { inv1: { userId: 'member', status: 'active', payoutsTotal: 2, payoutsMade: 0,
      expectedReturn: 2000, paidOut: 0, createdAt: new Date(Date.now() - 3 * 86400000), tierLabel: 'Asset' } },
    transactions: {},
    crashAfterWalletWrite: true,
  };
  function apply(row, patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (value?.op === 'inc') row[key] = (row[key] || 0) + value.n;
      else if (value?.op === 'remove') row[key] = (row[key] || []).filter(x => !value.items.includes(x));
      else if (value?.op === 'union') row[key] = [...new Set([...(row[key] || []), ...value.items])];
      else row[key] = structuredClone(value);
    }
  }
  function snapshot(col, id) {
    const row = state[col]?.[id];
    const frozen = row && structuredClone(row);
    return { id, exists: !!row, data: () => structuredClone(frozen), ref: ref(col, id) };
  }
  function ref(col, id) {
    return {
      id,
      get: async () => snapshot(col, id),
      update: async patch => {
        assert(state[col]?.[id], `missing ${col}/${id}`);
        apply(state[col][id], patch);
      },
      updateIf: async (filter, patch) => {
        const row = state[col]?.[id];
        if (!row || !Object.entries(filter).every(([key, value]) => {
          if (value && '$ne' in Object(value)) return Array.isArray(row[key]) ? !row[key].includes(value.$ne) : row[key] !== value.$ne;
          return row[key] === value;
        })) return false;
        apply(row, patch);
        if (col === 'users' && state.crashAfterWalletWrite && patch.creditedPayoutKeys) {
          state.crashAfterWalletWrite = false;
          throw new Error('SIMULATED_PROCESS_CRASH_AFTER_WALLET_WRITE');
        }
        return true;
      },
      createIfAbsent: async data => {
        state[col] ||= {};
        if (state[col][id]) return false;
        state[col][id] = {};
        apply(state[col][id], data);
        return true;
      },
    };
  }
  function query(col, filters = [], limit = Infinity) {
    return {
      where: (key, op, value) => query(col, [...filters, [key, op, value]], limit),
      orderBy: () => query(col, filters, limit),
      limit: n => query(col, filters, n),
      doc: id => ref(col, id),
      add: async data => { const id = 'tx' + Object.keys(state.transactions).length; await ref(col, id).createIfAbsent(data); return ref(col, id); },
      get: async () => {
        const docs = Object.entries(state[col] || {}).filter(([, row]) => filters.every(([key, op, value]) => op === '==' ? row[key] === value : true))
          .slice(0, limit).map(([id]) => snapshot(col, id));
        return { docs, empty: !docs.length };
      },
    };
  }
  const db = { collection: col => query(col) };
  const c = vm.createContext({ HOUR_MS: 3600000, getSettings: async () => ({ earningsHourly: daily !== false }), db, console: { error() {}, warn() {} }, Date,
    FieldValue: { increment: n => ({ op: 'inc', n }), arrayUnion: (...items) => ({ op: 'union', items }), arrayRemove: (...items) => ({ op: 'remove', items }), serverTimestamp: () => new Date() },
    tsMillis: value => value instanceof Date ? value.getTime() : Date.parse(value),
    nowStr: () => ({ date: '2026-10-06', time: '13:00' }), newStatementId: () => 'statement',
    tzOffMs: () => 10800000, CASHBACK_PARALLEL: 8, setImmediate, withLock: async (_key, work) => work(), _creditingPayouts: new Set(), _sweepingCashback: false, _lastFullCashbackSweep: 0,
  });
  vm.runInContext([fn('eatNextMidnight'), fn('payoutDayStartMs'), fn('payoutDueAtMs'), fn('payoutsDueCount'), fn('hourAnchorMs'), fn('hourDueAtMs'), fn('hoursDueCount'), fn('hoursMadeOf'), fn('settleInvestmentIfDue'), fn('_settleDueInvestmentNow'), fn('_settleHourStep'), fn('settleMany'), fn('reconcileCashback')].join('\n'), c);
  return { state, c };
}

async function maturityMode() {
  const { state, c } = harness(false);
  // Two days are due. The first only records the day (nothing reaches the wallet before maturity); the crash comes during the maturity credit itself.
  await assert.rejects(c.settleInvestmentIfDue(await c.db.collection('investments').doc('inv1').get()), /SIMULATED_PROCESS_CRASH_AFTER_WALLET_WRITE/);
  assert.equal(state.investments.inv1.status, 'active', 'the payout cursor is still retryable');
  assert.equal(state.investments.inv1.payoutsMade, 1, 'the first day was recorded, with no credit');
  assert.equal(state.users.member.walletBalance, 2000, 'the atomic maturity credit landed (the whole return, once) before the process stopped');
  assert.equal(Object.keys(state.transactions).length, 0, 'the ledger row had not been written yet');
  await c.reconcileCashback();
  assert.equal(state.investments.inv1.status, 'matured', 'the reconciler advances the cursor on retry');
  assert.equal(state.users.member.walletBalance, 2000, 'the retry does not credit the maturity payout a second time');
  assert.equal(Object.keys(state.transactions).length, 1, 'exactly one ledger row, for the maturity credit');
  assert.equal(state.investments.inv1.paidOut, 2000, 'the product shows the full return as paid');
  console.log('PASS: crash after the maturity credit is retried once; cursor and ledger recover without a duplicate credit');
}
async function hourlyMode() {
  // The same crash with earnings credited every hour: hour 1's credit lands, the process stops before the hour is recorded, the retry records it WITHOUT paying it twice,
  // and the following hours pay on: 48 hourly steps in all, exactly the full return, one ledger row per day.
  const { state, c } = harness(true);
  await assert.rejects(c.settleInvestmentIfDue(await c.db.collection('investments').doc('inv1').get()), /SIMULATED_PROCESS_CRASH_AFTER_WALLET_WRITE/);
  assert.equal(state.investments.inv1.hoursMade, undefined, 'the cursor had not moved when the process stopped');
  assert.equal(state.users.member.walletBalance, 42, 'hour 1\'s credit landed (42 = 2,000 / 48 rounded, once) before the process stopped');
  assert.equal(Object.keys(state.transactions).length, 0, 'the ledger row had not been written yet');
  await c.reconcileCashback();
  assert.equal(state.investments.inv1.status, 'matured', 'the reconciler carried every hour on after the retry');
  assert.equal(state.investments.inv1.hoursMade, 48, 'all 48 hourly steps were taken');
  assert.equal(state.users.member.walletBalance, 2000, 'the retried hour was not paid twice: the full 2,000 exactly');
  assert.equal(state.investments.inv1.paidOut, 2000, 'the product shows the full return as paid');
  const rows = Object.values(state.transactions);
  assert.equal(rows.length, 2, 'one ledger row per day');
  assert.equal(rows.reduce((n, r) => n + r.amount, 0), 2000, 'the ledger rows add up to 2,000');
  assert.ok(rows.every(r => new Set(r.hourTokens).size === r.hourTokens.length), 'no hour is counted twice in a ledger row');
  console.log('PASS: hourly mode: a crash after an hour\'s credit is retried once; no duplicate credit');
}
(async () => { await maturityMode(); await hourlyMode(); })().catch(error => { console.error(error); process.exitCode = 1; });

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

function harness() {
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
  const c = vm.createContext({ db, console: { error() {}, warn() {} }, Date,
    FieldValue: { increment: n => ({ op: 'inc', n }), arrayUnion: (...items) => ({ op: 'union', items }), serverTimestamp: () => new Date() },
    tsMillis: value => value instanceof Date ? value.getTime() : Date.parse(value),
    nowStr: () => ({ date: '2026-10-06', time: '13:00' }), newStatementId: () => 'statement',
    tzOffMs: () => 10800000, CASHBACK_PARALLEL: 8, setImmediate, withLock: async (_key, work) => work(), _creditingPayouts: new Set(), _sweepingCashback: false, _lastFullCashbackSweep: 0,
  });
  vm.runInContext([fn('eatNextMidnight'), fn('payoutDueAtMs'), fn('payoutsDueCount'), fn('settleInvestmentIfDue'), fn('_settleDueInvestmentNow'), fn('settleMany'), fn('reconcileCashback')].join('\n'), c);
  return { state, c };
}

async function main() {
  const { state, c } = harness();
  await assert.rejects(c.settleInvestmentIfDue(await c.db.collection('investments').doc('inv1').get()), /SIMULATED_PROCESS_CRASH_AFTER_WALLET_WRITE/);
  assert.equal(state.investments.inv1.status, 'active', 'the payout cursor is still retryable');
  assert.equal(state.users.member.walletBalance, 1000, 'the atomic credit of the first day landed before the process stopped');
  await c.reconcileCashback();
  assert.equal(state.investments.inv1.status, 'matured', 'the reconciler advances the cursor on retry');
  assert.equal(state.users.member.walletBalance, 2000, 'the retry does not double-credit day 1 and the second day is paid once');
  assert.equal(Object.keys(state.transactions).length, 2, 'one durable cashback ledger row per day paid');
  // Cashback every 24 hours after the purchase (owner, 2026-12-27): the k-th payment is due exactly k x 24 hours after the purchase, never at a midnight.
  const DAY = 86400000;
  const one = async h => h.c.settleInvestmentIfDue(await h.c.db.collection('investments').doc('inv1').get());
  const fresh = mut => { const h = harness(); h.state.crashAfterWalletWrite = false; mut(h.state.investments.inv1, h.state); return h; };
  // Nothing in the first 24 hours (even across a midnight); the first payment one minute after them; the next is aimed 24 hours further on.
  const created = Date.now() - (DAY - 60000);
  const h2 = fresh(r => { r.payoutsTotal = 5; r.expectedReturn = 5000; r.createdAt = new Date(created); });
  await one(h2);
  assert.equal(h2.state.users.member.walletBalance, 0, '1 minute before its first 24 hours nothing is paid, even if a midnight has passed');
  assert.equal(Object.keys(h2.state.transactions).length, 0);
  const created2 = Date.now() - (DAY + 60000); h2.state.investments.inv1.createdAt = new Date(created2);
  await one(h2);
  assert.equal(h2.state.users.member.walletBalance, 1000, '1 minute after its first 24 hours the first payment is made');
  assert.equal(h2.state.investments.inv1.payoutsMade, 1); assert.equal(h2.state.investments.inv1.status, 'active');
  assert.equal(new Date(h2.state.investments.inv1.nextPayoutAt).getTime(), created2 + 2 * DAY, 'the sweep is aimed at the second 24 hours');
  await one(h2); assert.equal(h2.state.users.member.walletBalance, 1000, 'asking again pays nothing more until the next 24 hours');
  // A member several days behind (a restart, a deploy) is caught up one payment per pass: 3 days in = 3 payments.
  const h3 = fresh(r => { r.payoutsTotal = 5; r.expectedReturn = 5000; r.createdAt = new Date(Date.now() - (3 * DAY + 60000)); });
  await one(h3);
  assert.equal(h3.state.users.member.walletBalance, 3000, 'three completed 24-hour periods = three payments');
  assert.equal(h3.state.investments.inv1.payoutsMade, 3); assert.equal(h3.state.investments.inv1.status, 'active');
  assert.equal(Object.keys(h3.state.transactions).length, 3, 'one ledger row each');
  // The payments add up to expectedReturn exactly (1000 over 3 days) and the last one closes the product.
  const h4 = fresh(r => { r.payoutsTotal = 3; r.expectedReturn = 1000; r.createdAt = new Date(Date.now() - (3 * DAY + 60000)); });
  await one(h4);
  assert.equal(h4.state.users.member.walletBalance, 1000, 'exactly expectedReturn in all');
  assert.equal(h4.state.investments.inv1.status, 'matured'); assert.equal(h4.state.investments.inv1.paidOut, 1000);
  assert.deepEqual(Object.values(h4.state.transactions).map(t => t.amount).sort(), [333, 333, 334]);
  // Products that were running under the midnight schedule keep what they were paid: one paid 2 days' worth at midnights, now 2.5 days in, is owed nothing more yet.
  const h5 = fresh(r => { r.payoutsTotal = 8; r.expectedReturn = 8000; r.payoutsMade = 3; r.paidOut = 3000; r.createdAt = new Date(Date.now() - (2.5 * DAY)); });
  h5.state.users.member.walletBalance = 3000;
  await one(h5);
  assert.equal(h5.state.users.member.walletBalance, 3000, 'a product already paid ahead of the new times is not paid again');
  assert.equal(h5.state.investments.inv1.payoutsMade, 3);
  h5.state.investments.inv1.createdAt = new Date(Date.now() - (4 * DAY + 60000));
  await one(h5);
  assert.equal(h5.state.users.member.walletBalance, 4000, 'and pays its 4th when its 4th 24 hours are complete');
  // A stale snapshot (read before another pass paid) cannot pay a payment that is not yet due: the locked re-read decides.
  const h6 = fresh(r => { r.payoutsTotal = 5; r.expectedReturn = 5000; r.createdAt = new Date(Date.now() - (2 * DAY + 60000)); });
  const stale = await h6.c.db.collection('investments').doc('inv1').get();
  await one(h6);
  assert.equal(h6.state.users.member.walletBalance, 2000, 'two payments are due and paid');
  await h6.c.settleInvestmentIfDue(stale);
  assert.equal(h6.state.users.member.walletBalance, 2000, 'a stale copy of the row cannot pay the third before its time');
  assert.equal(h6.state.investments.inv1.payoutsMade, 2);
  console.log('PASS: crash after wallet credit is retried once; cashback is paid every 24 hours after the purchase, caught up one payment per pass, adding up exactly; ledger recovers without a duplicate credit');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

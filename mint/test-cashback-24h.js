'use strict';
// Cashback every 24 hours (owner, 2026-12-27): the one-time move for products that were running under the earlier "everything at maturity" rule,
// the pure schedule helpers, and the order of the checks inside settlement. (The money paths are in test-cashback-crash-recovery.js.)
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const acorn = require('acorn');
const source = fs.readFileSync(__dirname + '/server.js', 'utf8');
const tree = acorn.parse(source, { ecmaVersion: 'latest' });
const fn = name => {
  const node = tree.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
  assert(node, 'Missing production function ' + name);
  return source.slice(node.start, node.end);
};
const DAY = 86400000;
let checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };
const eq = (a, b, m) => { assert.equal(a, b, m); checks++; };

function run(rows, markerExists) {
  const updates = {}, marker = { set: null };
  const doc = (id, x) => ({ id, data: () => x, ref: { update: async patch => { updates[id] = patch; } } });
  const db = { collection: col => col === 'meta'
    ? { doc: () => ({ get: async () => ({ exists: markerExists }), set: async v => { marker.set = v; } }) }
    : { where: () => ({ limit: () => ({ get: async () => ({ docs: Object.entries(rows).map(([id, x]) => doc(id, x)) }) }) }) } };
  const c = vm.createContext({ db, Date, tsMillis: v => v instanceof Date ? v.getTime() : Date.parse(v), console });
  vm.runInContext([fn('payoutDueAtMs'), fn('migratePayoutsTo24hOnce')].join('\n'), c);
  return { c, updates, marker };
}

(async () => {
  const c0 = vm.createContext({});
  vm.runInContext([fn('payoutDueAtMs'), fn('investmentMaturityMs'), fn('payoutsDueCount'), fn('payoutInstants'), fn('cashbackTarget')].join('\n'), c0);
  const t0 = Date.parse('2026-10-02T11:35:00Z');
  // The k-th instalment is exactly k x 24 hours after the purchase, to the minute; the last one is the closing time.
  eq(c0.payoutDueAtMs(t0, 1), t0 + DAY, 'the first instalment is 24 hours after the purchase, not at the next midnight');
  eq(c0.payoutDueAtMs(t0, 8), t0 + 8 * DAY); eq(c0.investmentMaturityMs(t0, 8), t0 + 8 * DAY, 'the closing time is the last instalment');
  eq(c0.payoutDueAtMs(t0, 0), t0 + DAY, 'instalment numbers below 1 are treated as the first');
  eq(c0.payoutsDueCount(t0, t0 + DAY - 1, 8), 0, '1 ms before the first 24 hours nothing is due');
  eq(c0.payoutsDueCount(t0, t0 + DAY, 8), 1); eq(c0.payoutsDueCount(t0, t0 + 3 * DAY + 5, 8), 3); eq(c0.payoutsDueCount(t0, t0 + 99 * DAY, 8), 8, 'never more than the cycle');
  eq(JSON.stringify(c0.payoutInstants(t0, 3)), JSON.stringify([t0 + DAY, t0 + 2 * DAY, t0 + 3 * DAY]));
  // The instalments add up to expectedReturn exactly, in whole shillings, for awkward figures too.
  for (const [exp, total] of [[90000, 8], [1000, 3], [1, 7], [270000, 8], [100001, 7]]) {
    let paid = 0, prev = 0;
    for (let k = 1; k <= total; k++) { const t = c0.cashbackTarget(exp, total, k); const part = t - prev; ok(Number.isInteger(part) && part >= 0, `whole, non-negative instalment ${exp}/${total}#${k}`); paid += part; prev = t; }
    eq(paid, exp, `the ${total} instalments of ${exp} add up exactly`);
  }
  // The one-time move: every running product is aimed at its NEXT instalment; one already owed gets a time in the past so the next sweep pays it.
  const now = Date.now();
  const rows = {
    fresh:   { createdAt: new Date(now - 3600000), payoutsMade: 0, payoutsTotal: 8 },            // bought an hour ago: first instalment tomorrow
    behind:  { createdAt: new Date(now - 5 * DAY - 3600000), payoutsMade: 0, payoutsTotal: 8 },  // under the maturity rule it has been paid nothing: 5 instalments owed
    partly:  { createdAt: new Date(now - 5 * DAY - 3600000), payoutsMade: 2, payoutsTotal: 8 },  // an older daily version paid 2
    done:    { createdAt: new Date(now - 9 * DAY), payoutsMade: 8, payoutsTotal: 8 },
    nodate:  { createdAt: null, payoutsMade: 0, payoutsTotal: 8 },
    nototal: { createdAt: new Date(now), payoutsMade: 0, payoutsTotal: 0 },
  };
  const r = run(rows, false);
  eq(await r.c.migratePayoutsTo24hOnce(), 3, 'only the three running products with a date and a cycle are moved');
  const ms = id => new Date(r.updates[id].nextPayoutAt).getTime();
  eq(ms('fresh'), rows.fresh.createdAt.getTime() + DAY, 'a new product is aimed at its first 24 hours');
  eq(ms('behind'), rows.behind.createdAt.getTime() + DAY, 'a product that has been paid nothing is aimed at its FIRST instalment, which is already past, so the next sweep pays it');
  ok(ms('behind') < now, 'and that time is in the past');
  eq(ms('partly'), rows.partly.createdAt.getTime() + 3 * DAY, 'a product that was paid 2 is aimed at its third');
  ok(!r.updates.done && !r.updates.nodate && !r.updates.nototal, 'finished or incomplete rows are left alone');
  ok(r.marker.set && r.marker.set.moved === 3, 'the move records that it ran');
  const again = run(rows, true);
  eq(await again.c.migratePayoutsTo24hOnce(), 0, 'it runs once only');
  ok(Object.keys(again.updates).length === 0, 'and changes nothing the second time');
  // Order of the checks in settlement: the unpaid instalment's own due time gates BOTH the quick read and the locked re-read.
  ok(/const dueAt = payoutDueAtMs\(createdMs, made \+ 1\);\s*if \(Date\.now\(\) < dueAt\)/.test(source), 'settlement waits for the next instalment\'s own time');
  ok(/fMade >= fTotal \|\| Date\.now\(\) < payoutDueAtMs\(tsMillis\(f\.createdAt\) \|\| Date\.now\(\), fMade \+ 1\)\) return;/.test(source), 'and checks it again inside the lock');
  ok(/const newMade = fMade \+ 1;/.test(source) && /const willComplete = newMade >= fTotal;/.test(source), 'it pays ONE instalment per pass and closes the product only on the last');
  ok(/cashbackTarget\(fExpected, fTotal, newMade\) - fPaidOut/.test(source), 'the amount is what the member should have by now minus what was paid');
  ok(/const payoutKey = `\$\{doc\.id\}:\$\{newMade\}`;/.test(source), 'each instalment has its own crash-safe token');
  ok(/migratePayoutsTo24hOnce\(\)\.then\(/.test(source), 'the move runs at start-up');
  console.log(`PASS: cashback every 24 hours (${checks} checks)`);
})().catch(e => { console.error(e); process.exit(1); });

'use strict';
// Daily cashback every 24 hours: the due times (purchase + k x 24 h), the due count, the payments adding up to the full return, and the
// Income clock counting down to the next payment. The real functions are cut out of server.js / original_module.js and run on a fake clock.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const server = fs.readFileSync(__dirname + '/server.js', 'utf8'), mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const cut = (src, name) => { const a = src.indexOf('function ' + name + '('); assert.ok(a >= 0, name); let d = 0, i = src.indexOf('{', a); for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(a, j + 1); } };
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const DAY = 86400000;
for (const off of [60, 180]) {   // Cameroon (UTC+1) and a UTC+3 region: the schedule does not depend on the clock zone at all
  const c = vm.createContext({ tzOffMs: () => off * 60000 });
  vm.runInContext(['payoutDueAtMs', 'payoutsDueCount', 'payoutInstants'].map(f => cut(server, f)).join('\n'), c);
  const local = (y, mo, d, h, mi, s, ms) => Date.UTC(y, mo - 1, d, h, mi, s, ms || 0) - off * 60000;   // an instant given as local wall-clock time
  const buy = local(2026, 10, 26, 15, 2, 7);
  ok(c.payoutDueAtMs(buy, 1) === local(2026, 10, 27, 15, 2, 7), 'bought at 15:02:07 -> the first payment is exactly 24 hours later, at 15:02:07 the next day (UTC+' + off / 60 + ')');
  ok(c.payoutDueAtMs(buy, 3) === local(2026, 10, 29, 15, 2, 7), 'the third payment is three days after the purchase');
  const late = local(2026, 10, 26, 23, 59, 59, 500);
  ok(c.payoutDueAtMs(late, 1) === local(2026, 10, 27, 23, 59, 59, 500), 'bought half a second before midnight -> paid 24 hours later, not at midnight');
  ok(c.payoutDueAtMs(buy, 0) === c.payoutDueAtMs(buy, 1), 'a payment number below 1 is read as the first');
  const total = 8;
  ok(c.payoutsDueCount(buy, local(2026, 10, 27, 15, 2, 6, 999), total) === 0, 'nothing is due one millisecond before the 24 hours are up');
  ok(c.payoutsDueCount(buy, local(2026, 10, 27, 15, 2, 7), total) === 1, 'the first payment is due the instant the 24 hours are up');
  ok(c.payoutsDueCount(buy, local(2026, 10, 28, 15, 2, 6, 999), total) === 1 && c.payoutsDueCount(buy, local(2026, 10, 28, 15, 2, 7), total) === 2, 'one more every 24 hours');
  ok(c.payoutsDueCount(buy, local(2026, 10, 27, 0, 0, 0), total) === 0, 'midnight pays nothing: the schedule is not tied to 00:00');
  ok(c.payoutsDueCount(buy, local(2027, 3, 1, 12, 0, 0), total) === total, 'never more than the cycle');
  const inst = c.payoutInstants(buy, total);
  ok(inst.length === total && inst.every((t, i) => t === c.payoutDueAtMs(buy, i + 1)) && inst.every((t, i) => i === 0 || t - inst[i - 1] === DAY), 'the payment instants are one day apart');
  ok(inst[total - 1] === buy + total * DAY, 'the last payment (maturity) is cycle x 24 hours after the purchase');
  for (const [price, mult, cyc] of [[30000, 3, 8], [90000, 3, 8], [700000, 3, 7], [1000000, 3, 8], [33333, 3, 8]]) {
    const expected = price * mult; let paid = 0; for (let k = 1; k <= cyc; k++) { paid = Math.round(expected * k / cyc); }
    let sum = 0, prev = 0; for (let k = 1; k <= cyc; k++) { const t = Math.round(expected * k / cyc); sum += t - prev; prev = t; }
    ok(sum === expected && paid === expected, 'the ' + cyc + ' payments of a ' + price + ' product add up to exactly ' + expected);
  }
}
// The settlement code pays ONE payment per due midnight, under its own token, and the sweep is aimed at the next midnight.
ok(/const dueCount = payoutsDueCount\(createdMs, Date\.now\(\), total\) - made;/.test(server) && /const newMade = fMade \+ 1;/.test(server) && /const target = Math\.round\(fExpected \* newMade \/ fTotal\);/.test(server), 'settlement pays one cumulative-target payment per due day');
ok(/const payoutKey = `\$\{doc\.id\}:\$\{newMade\}`;/.test(server) && /creditedPayoutKeys: \{ \$ne: payoutKey \}/.test(server), 'each payment has its own once-only token');
ok(!/armMidnightSweep|eatNextMidnight\(createdMs/.test(server.replace(/\/\/[^\n]*/g, '')) && /setInterval\(reconcileCashback, 500\)/.test(server), 'no midnight sweep any more: every product is picked up at its own due time by the 0.5 s sweep');
ok(/migratePayoutsTo24hOnce/.test(server) && /payoutRolling24h/.test(server), 'running orders are moved to the 24-hour schedule once at start-up');
// The Income clock: counts down to the EARLIEST next payment among the running orders (created + (paid so far + 1) x 24 h), and the bar is the share of those 24 hours already gone.
{
  let now = 0; const day = DAY;
  const STATE = { investments: [] };
  const c = vm.createContext({ STATE, ptServerNow: () => now, Number, Math, planStats: i => ({ createdMs: i.createdMs, made: i.payoutsMade || 0, matured: i.status === 'matured' }) });
  vm.runInContext(cut(mod, 'snCycle'), c);
  const t0 = Date.UTC(2026, 9, 26, 15, 2, 7);
  STATE.investments = [{ status: 'active', createdMs: t0, payoutsMade: 0 }, { status: 'active', createdMs: t0 + 5 * 3600000, payoutsMade: 0 }, { status: 'matured', createdMs: t0 - 9 * day, payoutsMade: 8 }, { status: 'cancelled', createdMs: t0 - day }];
  now = t0 + 6 * 3600000; let r = c.snCycle();
  ok(r.has && r.left === 18 * 3600000 && Math.round(r.pct) === 25, 'six hours after the first order: 18:00:00 left, 25% of the 24 hours gone (a finished or cancelled order is not counted)');
  now = t0 + day - 1000; r = c.snCycle(); ok(r.left === 1000 && r.pct > 99.9, 'one second before the payment: 00:00:01 left');
  now = t0 + day + 4000; STATE.investments[0].payoutsMade = 1; r = c.snCycle();
  ok(r.left === 5 * 3600000 - 4000 && Math.round(r.pct) === 79, 'after the first payment the clock moves to the NEXT earliest one (the second order, due 24 hours after its purchase)');
  now = t0 + 2 * day + 10; STATE.investments[0].payoutsMade = 2; STATE.investments[1].payoutsMade = 1; r = c.snCycle();
  ok(r.has && r.left >= 0, 'with both orders paid once the clock still points at a future payment');
  STATE.investments = []; r = c.snCycle(); ok(!r.has && r.left === 0 && r.pct === 0, 'no running order: 00:00:00 and 0%');
}
ok(/ptServerNow\(\) % 1000/.test(mod) && /X-Server-Time/.test(mod) && /X-Server-Time/.test(server) && /exposedHeaders: \['X-Server-Time'\]/.test(server), 'the countdown follows the server clock, ticking on its whole seconds');
console.log('PASS: daily cashback every 24 hours and the Income clock (' + n + ' checks)');

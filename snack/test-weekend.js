'use strict';
// No weekend rest and no weekend withdrawal block: every midnight counts, any day of the week can withdraw. The three settings
// (weekend rest, weekend withdrawals, referral code required) are gone from the server, the admin panel and the app.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const acorn = require('acorn');
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const ast = acorn.parse(src, { ecmaVersion: 'latest' });
const pick = names => names.map(n => { const f = ast.body.find(x => x.type === 'FunctionDeclaration' && x.id.name === n); assert.ok(f, n); return src.slice(f.start, f.end); }).join('\n');
const sched = new Function(`const tzOffMs = () => 3600000;
${pick(['eatNextMidnight', 'payoutDayStartMs', 'payoutDueAtMs', 'payoutsDueCount', 'payoutInstants'])}
return { payoutDueAtMs, payoutsDueCount, payoutInstants };`)();
const eat = s => Date.parse(s + '+01:00');
const iso = ms => new Date(ms + 3600000).toISOString().slice(0, 16).replace('T', ' ');
// Bought Friday 15:00: the earnings come at Saturday 00:00, Sunday 00:00, Monday 00:00 ... every local midnight, no rest.
const fri = eat('2026-10-16T15:00:00');
assert.deepEqual(sched.payoutInstants(fri, 5).map(iso), ['2026-10-17 00:00', '2026-10-18 00:00', '2026-10-19 00:00', '2026-10-20 00:00', '2026-10-21 00:00']);
assert.equal(iso(sched.payoutDueAtMs(fri, 1)), '2026-10-17 00:00');
assert.equal(iso(sched.payoutDueAtMs(fri, 3)), '2026-10-19 00:00');
// What is due, to the second: nothing before the first midnight, one at it, one more each midnight, never beyond the cycle.
assert.equal(sched.payoutsDueCount(fri, eat('2026-10-16T23:59:59'), 8), 0);
assert.equal(sched.payoutsDueCount(fri, eat('2026-10-17T00:00:00'), 8), 1);
assert.equal(sched.payoutsDueCount(fri, eat('2026-10-18T00:00:00'), 8), 2);
assert.equal(sched.payoutsDueCount(fri, eat('2026-10-19T20:00:00'), 8), 3);
assert.equal(sched.payoutsDueCount(fri, eat('2027-03-01T00:00:00'), 8), 8);
// Bought on a Sunday: the first earning comes at Monday 00:00 as on any other day.
assert.equal(iso(sched.payoutDueAtMs(eat('2026-10-18T09:00:00'), 1)), '2026-10-19 00:00');
// Gone everywhere.
const admin = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8'), member = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8'), html = fs.readFileSync(__dirname + '/user-src/index.html', 'utf8');
for (const [name, text] of [['server', src], ['admin', admin], ['app', member + html]]) {
  assert.ok(!/weekendCashbackPause|weekendWithdrawBlock|WEEKEND_CLOSED|weekendShut|weekendWithdrawShut|midnightPays/.test(text), name + ': no weekend rest or weekend withdrawal block');
  assert.ok(!/requireReferralCode|referralIsRequired|referralRequiredNow/.test(text), name + ': no old referral-required switch');
}
assert.ok(!/Rest products at the weekend|No withdrawals on Saturday and Sunday|Require a referral code to sign up/.test(admin), 'the three admin switches are gone');
console.log('PASS: no weekend rest, no weekend withdrawal block, referral code optional');

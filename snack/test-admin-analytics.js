#!/usr/bin/env node
// Exercise the actual read-only route with DB snapshots and the server's time helpers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const acorn = require('acorn');
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const ast = acorn.parse(src, { ecmaVersion: 'latest' });
const names = ['tsMillis', 'eatDayKey', 'eatNextMidnight', 'payoutDayStartMs', 'payoutDueAtMs', 'hourAnchorMs', 'hourDueAtMs', 'hoursMadeOf', 'payoutInstants', 'eatParts', 'bandOf', 'finiteMoney', 'round2', 'analyticsContractDay'];
const helpers = names.map(name => {
  const n = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
  assert.ok(n, name); return src.slice(n.start, n.end);
}).join('\n');
const routeStart = src.indexOf("app.post('/admin/analytics',");
const route = src.slice(routeStart, src.indexOf('// Owner-only visibility', routeStart));
let now = Date.parse('2026-10-04T08:30:00Z');
function Clock(...args) { return new Date(...(args.length ? args : [now])); }
Clock.prototype = Date.prototype;
Clock.now = () => now; Clock.parse = Date.parse;
const at = s => new Date(s);
const dep = (amount, createdAt, extra = {}) => ({ amount, createdAt: at(createdAt), status: 'matched', ...extra });
const wit = (net, createdAt, extra = {}) => ({ amount: net + 30, net, createdAt: at(createdAt), status: 'processed', ...extra });
let rows = {}, rewardFailure = false, cap = false;
const db = { collection(name) {
  let statusFilter;
  return { orderBy() { return this; }, where(field, op, value) { if (name === 'investments' && field === 'status') statusFilter = op === 'in' ? value : [value]; return this; }, limit() { return this; }, async get() {
    if (name === 'transactions' && rewardFailure) throw Error('offline fixture');
    const docs = (rows[name] || []).filter(data => !statusFilter || statusFilter.includes(data.status)).map((data, i) => ({ id: String(i), data: () => data }));
    return { docs: cap && name === 'users' ? { length: 10000 } : docs, forEach: fn => docs.forEach(fn) };
  } };
} };
let handler;
let testSettings = {};
new Function('app', 'db', 'Date', 'console', 'readTestSettings', `
const tzOffMs = () => 180 * 60000;

const DEFAULT_REGION_KEY = 'ug';
const HOUR_MS = 3600000;
const getSettings = async () => readTestSettings();   // earningsHourly is read live by the analytics route
const verifyAdmin = req => req.authorized !== false;
const adminRegionFilter = () => null;
const rowRegionKey = () => 'ug';
${helpers}\n${route}
`)({ post(path, fn) { handler = fn; } }, db, Clock, { error() {} }, () => testSettings);
async function read(body = {}, authorized = true) {
  let code = 200, data;
  await handler({ body, authorized }, { status(n) { code = n; return this; }, json(d) { data = d; } });
  assert.equal(code, authorized ? 200 : 401, JSON.stringify(data)); return data;
}
(async () => {
  rows = {
    pendingDeposits: [
      dep(100, '2026-10-01T12:00:00Z', { creditedAt: at('2026-10-03T21:00:00Z') }),
      dep(40, '2026-10-03T20:59:59Z', { creditedAt: at('2026-10-03T20:59:59Z') }),
      dep(200, '2026-10-04T01:00:00Z', { needsManualCredit: true }),
      dep(300, '2026-10-04T02:00:00Z', { needsManualCredit: true, walletCredited: true }),
      dep(50, '2026-10-04T03:00:00Z', { status: 'pending' }),
      dep(900, '2026-10-04T04:00:00Z', { status: 'failed' }),
      dep(70, '2026-09-01T10:00:00Z'),
    ],
    withdrawals: [
      wit(60, '2026-10-01T01:00:00Z', { processedAt: at('2026-10-03T21:00:00Z') }),
      wit(80, '2026-10-04T02:00:00Z', { status: 'processing' }),
      wit(0, '2026-10-04T02:00:00Z'),
      wit(500, '2026-10-04T02:00:00Z', { status: 'declined' }),
      wit(35, '2026-09-01T10:00:00Z'),
    ],
    users: [{ totalInvested: 50000 }, { totalInvested: 0 }],
    investments: [
      { status: 'active', userId: 'u1', tierKey: 'p1', tierLabel: 'Product', amount: 1000, expectedReturn: 3000, paidOut: 700 },
      { status: 'active', userId: 'u1', tierKey: 'p1', tierLabel: 'Product', amount: 2000, expectedReturn: 6000, paidOut: 1000 },
      { status: 'active', userId: 'u2', tierKey: '__proto__', amount: 10, expectedReturn: 20, paidOut: 5 },
    ], transactions: [{ amount: 25 }],
  };
  const a = await read({ days: 1 });
  assert.equal(a.today, '2026-10-04');
  assert.equal(a.kpis.depositsAmount, 400);
  assert.equal(a.kpis.withdrawalsAmount, 60);
  assert.equal(a.kpis.withdrawalsCount, 2); // Recorded zero net is not gross money paid.
  assert.equal(a.selectedDay.depositsOpenAmount, 250);
  assert.equal(a.selectedDay.withdrawalsOpenAmount, 80);
  assert.equal(a.byHour[0].depAmt, 100);
  assert.equal(a.byHour[0].witAmt, 60);
  assert.equal(a.byDay.reduce((sum, d) => sum + d.dep, 0), a.kpis.depositsAmount);
  assert.equal(a.kpis.activeInvestors, 2); // Distinct live owners, not all-time buyers.
  assert.equal(a.runningProducts.find(p => p.key === 'p1').remainingPayout, 7300);
  assert.equal(a.runningProducts.find(p => p.key === '__proto__').count, 1);
  assert.equal(a.forecast, undefined);
  const old = await read({ days: 1, day: '2026-09-01' });
  assert.equal(old.selectedDay.depositsCompletedAmount, 70);
  assert.equal(old.selectedDay.withdrawalsCompletedAmount, 35);
  assert.equal(old.kpis.depositsAmount, 400);
  const yesterday = await read({ days: 1, day: '2026-10-03' });
  assert.equal(yesterday.selectedDay.depositsCompletedAmount, 40);
  assert.equal((await read({ day: '2026-99-99' })).selectedDay.day, '2026-10-04');
  cap = true; assert.equal((await read()).truncated, true); cap = false;
  rewardFailure = true;
  const failed = await read();
  assert.equal(failed.rewardsUnavailable, true); assert.equal(failed.kpis.teamRewardsPaid, null);
  rewardFailure = false;
  await read({}, false);
  now = Date.parse('2026-10-04T21:00:00Z');
  assert.equal((await read()).selectedDay.day, '2026-10-05');
  const contractDay = new Function(`const tzOffMs = () => 10800000; const HOUR_MS = 3600000;  ${helpers}; return analyticsContractDay;`)();
  const start = Date.parse('2026-10-03T21:00:00Z');
  const end = start + 86400000;
  const base = { status: 'active', userId: '0', tierKey: 'p1', createdAt: at('2026-10-02T21:00:00Z'), payoutsTotal: 3, payoutsMade: 0, expectedReturn: 100, paidOut: 0 };
  // MATURITY MODE (earningsHourly off; contractDay's fifth argument is absent). A product bought at 00:00 local on the 3rd, 3 days: earnings are recorded at
  // midnight on the 4th, 5th and 6th, but ONLY the last one moves money (the whole payout is credited at maturity), so the cash a day needs is what matures on it: the 6th.
  const mature = start + 2 * 86400000;   // 00:00 local on the 6th
  assert.equal(contractDay(base, start, end, start).scheduled, 0);
  assert.equal(contractDay(base, start + 86400000, end + 86400000, start).scheduled, 0);
  assert.equal(contractDay(base, mature, mature + 86400000, start).scheduled, 100);
  assert.equal(contractDay(base, start - 86400000, start, start).scheduled, 0);
  assert.equal(contractDay(base, mature, mature + 86400000, start).matures, true);
  assert.equal(contractDay(base, start, end, start).matures, false);
  assert.equal(contractDay(base, mature, mature + 86400000, mature - 1).overdue, 0);
  assert.equal(contractDay(base, mature, mature + 86400000, mature).overdue, 100);
  assert.equal(contractDay({ ...base, payoutsMade: 1, paidOut: 33 }, mature, mature + 86400000, mature - 1).unpaid, 67);
  assert.equal(contractDay({ ...base, payoutsMade: 1, paidOut: 33 }, start, end, end).unpaid, 0);
  assert.equal(contractDay({ ...base, payoutsMade: 1, paidOut: 33 }, mature, mature + 86400000, mature).overdue, 67);
  assert.equal(contractDay({ ...base, status: 'matured', payoutsMade: 3, paidOut: 100 }, mature, mature + 86400000, mature).scheduled, 100);
  assert.equal(contractDay({ ...base, status: 'matured', payoutsMade: 3, paidOut: 100 }, mature, mature + 86400000, mature).unpaid, 0);
  assert.equal(contractDay({ ...base, createdAt: at('2026-10-03T08:30:00Z') }, mature, mature + 86400000, start).scheduled, 100);
  assert.equal(contractDay({ ...base, payoutsTotal: 0 }, start, end, start), null);
  assert.equal(contractDay({ ...base, createdAt: null }, start, end, start), null);
  rows.users = [{ status: 'active' }, { status: 'banned' }];
  rows.investments = [base, { ...base, userId: '1' }, { ...base, userId: 'missing' },
    { ...base, status: 'matured', payoutsMade: 3, paidOut: 100 }, { ...base, payoutsTotal: 0 }];
  // HOURLY MODE (the default): 72 steps over 3 days, one at each full hour after the hour of purchase (21:00Z on the 2nd): the cash a day needs is the steps falling in it.
  // 100 over 72 hours with cumulative rounding: 32 in the first 23 hours, then 33, 34 and the last 1.
  const D = (inv, a, b, n) => contractDay(inv, a, b, n, true);
  assert.equal(D(base, start - 86400000, start, start - 1).scheduled, 32);
  assert.equal(D(base, start, end, start - 1).scheduled, 33);
  assert.equal(D(base, start + 86400000, end + 86400000, start).scheduled, 34);
  assert.equal(D(base, mature, mature + 86400000, start).scheduled, 1);
  assert.equal(32 + 33 + 34 + 1, 100);
  assert.equal(D(base, start - 2 * 86400000, start - 86400000, start - 1).scheduled, 0);
  assert.equal(D(base, mature, mature + 86400000, start).matures, true);
  assert.equal(D(base, start, end, start).matures, false);
  assert.equal(D(base, start, end, start - 1).overdue, 32);   // 23 hours gone: 32 is due
  assert.equal(D(base, mature, mature + 86400000, start + 86400000).overdue, 67);
  assert.equal(D(base, mature, mature + 86400000, mature).overdue, 100);
  assert.equal(D({ ...base, payoutsMade: 1, paidOut: 33 }, start, end, end).unpaid, 32);   // 33 paid = 23 hours: the next steps 24..47 are worth 32 more
  assert.equal(D({ ...base, payoutsMade: 1, paidOut: 33 }, mature, mature + 86400000, mature).overdue, 67);
  assert.equal(D({ ...base, payoutsMade: 1, paidOut: 0 }, mature, mature + 86400000, start + 86400000).overdue, 67);   // days recorded, nothing paid: everything elapsed is due at once
  assert.equal(D({ ...base, status: 'matured', payoutsMade: 3, paidOut: 100 }, mature, mature + 86400000, mature).scheduled, 1);
  assert.equal(D({ ...base, status: 'matured', payoutsMade: 3, paidOut: 100 }, mature, mature + 86400000, mature).unpaid, 0);
  assert.equal(D({ ...base, status: 'matured', payoutsMade: 3, paidOut: 100 }, mature, mature + 86400000, mature).overdue, 0);
  assert.equal(D({ ...base, payoutsTotal: 0 }, start, end, start), null);
  testSettings = { earningsHourly: false };
  now = mature - 3600000;   // an hour before the maturity day starts
  const schedules = await read({ day: '2026-10-06' });
  assert.equal(schedules.schedule.scheduledAmount, 400);
  assert.equal(schedules.schedule.unpaidAmount, 100);
  assert.equal(schedules.schedule.pausedUnpaidAmount, 200);
  assert.equal(schedules.schedule.overdueNowAmount, 0);
  assert.equal(schedules.schedule.pausedOverdueAmount, 0);
  assert.equal(schedules.schedule.invalidContracts, 1);
  assert.equal(schedules.schedule.maturingCount, 4);
  now = mature + 60000;   // a minute after: still unpaid products are overdue
  const late = await read({ day: '2026-10-06' });
  assert.equal(late.schedule.overdueNowAmount, 100);
  assert.equal(late.schedule.pausedOverdueAmount, 200);
  testSettings = {};   // hourly mode through the route: the day of maturity holds only the very last step (1) of each product
  now = mature - 3600000;
  const hourly = await read({ day: '2026-10-06' });
  assert.equal(hourly.schedule.scheduledAmount, 4);
  assert.equal(hourly.schedule.unpaidAmount, 1);
  assert.equal(hourly.schedule.pausedUnpaidAmount, 2);
  assert.equal(hourly.schedule.overdueNowAmount, 99);
  assert.equal(hourly.schedule.pausedOverdueAmount, 198);
  assert.equal(hourly.schedule.invalidContracts, 1);
  assert.equal(hourly.schedule.maturingCount, 4);
  testSettings = { earningsHourly: false };
  now = start;
  const earlier = await read({ day: '2026-10-04' });
  assert.equal(earlier.schedule.scheduledAmount, 0);
  assert.equal(earlier.schedule.maturingCount, 0);
  rows.pendingDeposits.push(dep(11, '2026-09-01T10:00:00Z', { status: 'pending' }));
  rows.withdrawals.push(wit(12, '2026-09-01T10:00:00Z', { status: 'pending' }));
  const queues = await read({ day: '2026-10-04' });
  assert.equal(queues.openRequests.depositsAmount, 261);
  assert.equal(queues.openRequests.withdrawalsAmount, 92);
  assert.equal(queues.selectedDay.depositsOpenAmount, 250);
  const { JSDOM } = require('jsdom');
  const html = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
  const view = html.slice(html.indexOf('let _anPeriod ='), html.indexOf('// ── USERS ──'));
  const dom = new JSDOM('<div id="content"></div>', { runScripts: 'outside-only' });
  const calls = [];
  dom.window.api = async (path, body) => {
    if (path !== '/admin/analytics') return null;
    calls.push(body);
    return { ...a, selectedDay: { ...a.selectedDay, day: body.day || a.today } };
  };
  dom.window.eval(`const SESSION_ROLE = 'staff'; var ADMIN_UG = false;
    const $ = id => document.getElementById(id);
    const staleTab = () => false;
    const ugx = n => 'UGX ' + n;
    const esc = s => String(s ?? '');
    const fdate = n => String(n);
    ${view}`);
  await dom.window.renderAnalytics();
  assert.equal(dom.window.document.getElementById('analytics-day').value, '2026-10-04');
  assert.match(dom.window.document.getElementById('content').textContent, /Deposits credited/);
  const input = dom.window.document.getElementById('analytics-day');
  input.value = '2026-09-01'; input.dispatchEvent(new dom.window.Event('change'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.at(-1).day, '2026-09-01');
  dom.window.document.getElementById('analytics-today').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.at(-1).day, '');
  assert.equal(dom.window.document.getElementById('analytics-day').hasAttribute('max'), false);
  dom.window.close();
  console.log('PASS: analytics settlement dates, EAT midnight, historical day selection, unresolved credits, zero net, live contracts, caps, query failure, authorization and midnight rollover');
})().catch(e => { console.error(e); process.exitCode = 1; });

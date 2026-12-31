#!/usr/bin/env node
/** Closed-trade results in the runner: profit/price/reason from the deal history, retry window, idempotence, realisedToday for the daily lock,
 *  the stop-before-send guard, trades of stopped bots, and the notifications the runner fires. Real engine on synthetic candles, pretend broker. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { ObjectId } = require('mongodb');
const E = require('../engine/strategyEngine'); const sim = require('../engine/sim.testlib'); const { EXAMPLE_SPECS: S } = require('../engine/symbolSpecs');
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const { createRunner } = require('./runner'); const { createLink } = require('./broker-link'); const { createVault, generateKey } = require('./vault');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { info() {}, warn() {}, error() {} };
const SP = 0.00005; const up = sim.trending(); const MIN = 60000;
const runnerSpec = { ...S.EURUSD, currencies: ['EUR', 'USD'], leverage: 500, accountCurrency: 'USD' };
let at = -1; for (let i = 3700; i < up.length; i += 1) { const d = E.analyzeSymbol({ symbol: 'EURUSD', spec: runnerSpec, ...sim.snapshot(up, i), spread: SP, spreadHistory: [], mode: 'reversion' }); if (d.decision === 'enter') { at = i; break; } }
if (at < 0) { console.log('FAIL  no entry found on the synthetic uptrend'); process.exit(1); }
const snap = sim.snapshot(up, at); const fine = sim.withFine(snap.candles); const T0 = snap.now + 6000;

function fakeBroker() {
  const b = { calls: [], positions: [], orders: [], deals: [], seq: 0, dealsFail: false, info: { balance: 10000, equity: 10000, margin: 0, freeMargin: 10000, currency: 'USD', leverage: 500 }, mid: snap.candles.M15[snap.candles.M15.length - 1].close };
  const rec = (n) => b.calls.push(n);
  Object.assign(b, {
    async getAccountInfo() { rec('info'); return { ...b.info, accountType: 'demo' }; },
    async getPositions() { rec('positions'); return b.positions.map((p) => ({ ...p })); },
    async getSymbolSpec(id, sym) { rec('spec'); return { symbol: sym, digits: 5, tickSize: 0.00001, point: 0.00001, contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL', stopsLevel: 0 }; },
    async getPrice(id, sym) { rec('price'); return { symbol: sym, bid: b.mid, ask: b.mid + SP, spread: SP, lossTickValue: 1, profitTickValue: 1 }; },
    async getCandles(id, sym, tf, { limit, before }) { rec('candles:' + tf); return (fine[tf] || []).filter((c) => !before || c.time <= before).slice(-limit); },
    async placeOrder(id, o) { rec('place'); b.orders.push(o); const p = { id: 'P' + (++b.seq), symbol: o.symbol, side: o.side, volume: o.volume, openPrice: b.mid, stopLoss: o.stopLoss, takeProfit: o.takeProfit, profit: 0, clientId: o.clientId }; b.positions.push(p); return { orderId: p.id, positionId: p.id, code: 'TRADE_RETCODE_DONE' }; },
    async modifyPosition() { rec('modify'); return {}; },
    async closePosition(id, pid) { rec('close'); b.positions = b.positions.filter((x) => x.id !== pid); return {}; },
    async closePartial() { rec('partial'); return {}; },
    async getDeals(id, from, to) { rec('deals'); b.lastDealsRange = { from, to }; if (b.dealsFail) throw Object.assign(new Error('read deals: down'), { code: 'connector_unavailable' }); return b.deals.map((d) => ({ ...d })); },
  });
  return b;
}
const HOLD = { ...E, analyzeSymbol: () => ({ decision: 'hold', reasons: ['test: nothing to do'], blockedBy: [] }) };   // no new trades: these tests are about CLOSED ones
const cal = { check: () => ({ blocked: false, currencies: ['EUR', 'USD'] }), eventsForEngine: () => [] };
const settings = (o = {}) => async () => ({ runnerEnabled: true, runnerAllowReal: false, engineMode: 'reversion', engineConfig: null, riskMaxPercent: 1, riskDefaults: { riskPercent: 0.5 }, symbols: null, news: {}, ...o });
async function world({ broker = fakeBroker(), engine = HOLD, acct = {}, s = {} } = {}) {
  for (const n of ['users', 'brokerAccounts', 'botTrades', 'botState', 'botActivity']) await db.collection(n).deleteMany({});
  const userId = String(new ObjectId()); await db.collection('users').insertOne({ _id: new ObjectId(userId), name: 'U', subscriptionUntil: new Date(Date.UTC(2099, 0, 1)) });
  await db.collection('brokerAccounts').insertOne({ userId, status: 'connected', botRunning: true, connectorAccountId: 'acc1', login: '1', server: 'S', platform: 'mt5', info: { accountType: 'demo', currency: 'USD', ...broker.info }, mapping: { EURUSD: { status: 'mapped', broker: 'EURUSD' } }, botSettings: { free: false }, ...acct });
  const notes = []; const events = []; const clock = { t: T0 };
  const link = createLink({ getDb: () => db, connector: broker, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({}), symbolNames: ['EURUSD'], now: () => clock.t, publish: () => {}, log: quiet });
  const runner = createRunner({ getDb: () => db, connector: broker, engine, calendar: cal, link, getSettings: settings(s), publish: (ch, ev, d) => events.push({ ch, ev, d }), now: () => clock.t, log: quiet, entryDelayMs: 5000, notify: async (uid, p) => { notes.push({ uid, ...p }); } });
  const acc = async () => db.collection('brokerAccounts').findOne({ userId });
  const run = async () => runner.cycle(await acc(), await settings(s)(), clock.t);
  const rows = async () => db.collection('botTrades').find({ userId }).toArray();
  // an open trade of ours, at the broker as position P1
  const addOpen = async (extra = {}) => {
    broker.positions.push({ id: 'P1', symbol: 'EURUSD', side: 'buy', volume: 0.1, openPrice: 1.1, stopLoss: 1.09, takeProfit: 1.12, profit: 0, clientId: 'ppx1' });
    await db.collection('botTrades').insertOne({ userId, signalId: 'sig' + Math.random(), clientId: 'ppx1', symbol: 'EURUSD', brokerSymbol: 'EURUSD', side: 'buy', lots: 0.1, entry: 1.1, sl: 1.09, initialSl: 1.09, tp: 1.12, status: 'open', positionId: 'P1', createdAt: new Date(T0 - 3600000), openedAt: T0 - 3600000, ...extra });
  };
  // the broker closes it by itself
  const brokerCloses = (reason = 'DEAL_REASON_TP', profit = 100, extra = {}) => { broker.positions = []; broker.deals = [
    { id: 'i1', positionId: 'P1', type: 'DEAL_TYPE_BUY', entryType: 'DEAL_ENTRY_IN', volume: 0.1, price: 1.1, profit: 0, swap: 0, commission: -0.7, time: T0 - 3600000 },
    { id: 'o1', positionId: 'P1', type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', volume: 0.1, price: 1.12, profit, swap: -0.3, commission: 0, time: clock.t - 20000, reason, comment: '', ...extra }]; };
  return { userId, broker, runner, run, clock, rows, acc, notes, events, addOpen, brokerCloses, link };
}
(async () => {
  console.log('— a trade that the broker closes —');
  let w = await world(); await w.addOpen(); w.broker.positions = []; w.broker.calls.length = 0;
  await w.run(); let r = (await w.rows())[0];
  ck(r.status === 'closed' && r.profit === null && r.closePrice === null && r.closeReason === 'unknown' && typeof r.closedAt === 'number', 'a vanished trade is recorded as closed at once, result not known yet (profit null)');
  ck(w.broker.calls.includes('deals') && !w.broker.calls.some((c) => ['place', 'close', 'modify', 'partial'].includes(c)), 'the deal history was asked (read-only) and no order was changed');
  ck(!w.notes.some((n) => /closed/.test(n.title)), 'no "closed" notification while the result is unknown');
  w.clock.t += 20000; await w.run(); ck((await w.rows())[0].profit === null, 'still no deal: still null, and it is looked up again');
  w.brokerCloses('DEAL_REASON_TP', 100); w.clock.t += 20000; await w.run(); r = (await w.rows())[0];
  ck(r.status === 'closed' && r.profit === 99 && r.closePrice === 1.12 && r.closeReason === 'take_profit' && r.closedAt === w.broker.deals[1].time, 'the deal arrives: net profit 100 - 0.3 - 0.7 = 99, close price, reason take_profit, real close time');
  ck(w.notes.filter((n) => n.type === 'trade' && /closed/.test(n.title)).length === 1 && /\+99\.00/.test(w.notes.find((n) => /closed/.test(n.title)).title) && w.notes.find((n) => /closed/.test(n.title)).dedupeKey === 'trade_closed:' + String(r._id), 'one "trade closed" notification with the profit and a dedupe key');
  ck(w.events.some((e) => e.ev === 'trade' && e.d.profit === 99 && e.d.closeReason === 'take_profit'), 'the live trade event carries profit and reason');
  const before = JSON.stringify(await w.rows()); w.broker.deals[1].profit = 5000; w.clock.t += 20000; await w.run(); await w.run();
  ck(JSON.stringify(await w.rows()) === before && w.notes.filter((n) => /closed/.test(n.title)).length === 1, 'idempotent: running again (even with different deals) never changes or double-counts the result');

  w = await world(); await w.addOpen(); w.brokerCloses('DEAL_REASON_TP', 100); w.broker.positions = []; await w.run(); await db.collection('botTrades').updateOne({ userId: w.userId }, { $set: { status: 'closed', profit: null, closedAt: w.clock.t, closeReason: 'unknown' } }); w.notes.length = 0;
  const acct0 = await w.acc(); await Promise.all([w.runner.settleResults(acct0, w.userId, w.clock.t), w.runner.settleResults(acct0, w.userId, w.clock.t)]);
  ck(w.notes.filter((n) => /closed/.test(n.title)).length === 1 && (await w.rows())[0].profit === 99, 'two result lookups at the same moment (emergency stop and a pass): the result is written and announced once');

  console.log('— the 30 minute window —');
  w = await world(); await w.addOpen(); w.broker.positions = []; await w.run(); w.broker.calls.length = 0;
  w.clock.t += 29 * MIN; await w.run(); ck(w.broker.calls.includes('deals'), '29 minutes later it still looks');
  w.clock.t += 1 * MIN; await w.run(); w.broker.calls.length = 0; w.clock.t += 1 * MIN; await w.run(); ck(!w.broker.calls.includes('deals') && (await w.rows())[0].profit === null && (await w.rows())[0].status === 'closed', 'after 30 minutes it gives up: stays closed with profit null, no more broker calls');
  w = await world({ broker: Object.assign(fakeBroker(), { dealsFail: true }) }); await w.addOpen(); w.broker.positions = []; await w.run(); ck((await w.rows())[0].status === 'closed', 'deal history down: the trade is still recorded as closed, nothing crashes');

  console.log('— reasons —');
  w = await world(); await w.addOpen(); w.brokerCloses('DEAL_REASON_SL', -80); await w.run(); r = (await w.rows())[0]; ck(r.profit === -81 && r.closeReason === 'stop_loss', 'a stop-loss close: reason stop_loss, a loss');
  w = await world(); await w.addOpen(); w.brokerCloses('DEAL_REASON_MOBILE', 12); await w.run(); ck((await w.rows())[0].closeReason === 'manual', 'closed from the phone app: manual');
  w = await world(); await w.addOpen(); w.brokerCloses('DEAL_REASON_EXPERT', 12); await w.run(); ck((await w.rows())[0].closeReason === 'unknown', 'a close nobody can explain: unknown');
  const E2 = { ...HOLD, manageOpenTrade: () => [{ type: 'close', code: 'time_stop', reason: 'going nowhere' }] };
  w = await world({ engine: E2 }); await w.addOpen(); w.broker.positions[0].profit = 7; await w.run(); r = (await w.rows())[0];
  ck(r.status === 'closed' && r.closeReason === 'engine' && r.profit === null, 'closed by the engine\'s own exit rule: reason engine from the start');
  w.broker.deals = [{ id: 'i1', positionId: 'P1', entryType: 'DEAL_ENTRY_IN', volume: 0.1, price: 1.1, profit: 0, swap: 0, commission: -0.7, time: T0 - 3600000 }, { id: 'o1', positionId: 'P1', entryType: 'DEAL_ENTRY_OUT', volume: 0.1, price: 1.1007, profit: 7, swap: 0, commission: 0, time: w.clock.t, reason: 'DEAL_REASON_EXPERT' }];
  w.clock.t += 20000; await w.run(); r = (await w.rows())[0]; ck(r.profit === 6.3 && r.closeReason === 'engine', 'its result is filled in later and the reason stays engine');

  console.log('— realisedToday reaches the daily loss lock —');
  let seen = null; const spy = { ...E, riskGate: (a) => { seen = a.account; return E.riskGate(a); } };
  w = await world({ engine: spy }); const dayMs = Date.parse(new Date(T0).toISOString().slice(0, 10));
  await db.collection('botTrades').insertOne({ userId: w.userId, signalId: 'old1', status: 'closed', symbol: 'EURUSD', profit: -250, closedAt: dayMs + 3600000, createdAt: new Date() });
  await db.collection('botTrades').insertOne({ userId: w.userId, signalId: 'old2', status: 'closed', symbol: 'EURUSD', profit: 60, closedAt: dayMs + 7200000, createdAt: new Date() });
  await db.collection('botTrades').insertOne({ userId: w.userId, signalId: 'old3', status: 'closed', symbol: 'EURUSD', profit: -999, closedAt: dayMs - 3600000, createdAt: new Date() });   // yesterday
  await db.collection('botTrades').insertOne({ userId: w.userId, signalId: 'old4', status: 'closed', symbol: 'EURUSD', profit: null, closedAt: dayMs + 100, createdAt: new Date() });                // unknown result
  await w.run(); ck(seen && seen.realisedToday === -190, 'the gate is given what the bot\'s trades closed today (UTC): -250 + 60, not yesterday, not unknown results');
  w = await world({ engine: spy }); await db.collection('botTrades').insertOne({ userId: w.userId, signalId: 'big', status: 'closed', symbol: 'EURUSD', profit: -400, closedAt: dayMs + 3600000, createdAt: new Date() });
  await w.run(); ck(w.broker.orders.length === 0 && (await w.runner.decisionsOf(w.userId)).lock && (await w.runner.decisionsOf(w.userId)).lock.locked === true, 'a realised loss of 4 percent today locks new trades even though equity looks fine (a deposit cannot hide it)');
  w = await world({ engine: spy }); await w.run(); ck(w.broker.orders.length === 1, 'with no losses today the same signal trades normally');

  console.log('— a stopped bot sends nothing —');
  w = await world({ engine: E }); const stale = await w.acc(); await db.collection('brokerAccounts').updateOne({ userId: w.userId }, { $set: { botRunning: false } });
  const out = await w.runner.cycle(stale, await settings()(), w.clock.t); r = await w.rows();
  ck(w.broker.orders.length === 0 && !w.broker.calls.includes('place') && r.length === 1 && r[0].status === 'failed' && /stopped/.test(r[0].closeNote) && out.orders === 0, 'the Stop button pressed while a pass was already running: the order is NOT sent and the record says why');
  w = await world({ engine: E }); await w.run(); ck(w.broker.orders.length === 1, 'and a running bot still sends its one order');
  ck(w.notes.some((n) => n.type === 'trade' && /Trade opened: BUY EURUSD/.test(n.title) && n.dedupeKey && n.dedupeKey.startsWith('trade_open:') && n.data.symbol === 'EURUSD'), 'opening a trade tells the user (with a dedupe key)');

  console.log('— trades of a bot that is OFF —');
  w = await world({ acct: { botRunning: false } }); await w.addOpen(); w.brokerCloses('DEAL_REASON_SL', -50); w.broker.calls.length = 0;
  const tk = await w.runner.tick(); r = (await w.rows())[0];
  ck(r.status === 'closed' && r.profit === -51 && r.closeReason === 'stop_loss', 'a stopped bot\'s trade that the broker closed is still recorded, with its result');
  ck(w.broker.calls.every((c) => ['positions', 'deals'].includes(c)), 'that pass only READS (positions and deals): no order, no change, no analysis at the broker');
  w.broker.calls.length = 0; await w.runner.tick(); ck(w.broker.calls.length === 0, 'and it does not ask again within the minute');
  w = await world({ acct: { botRunning: false }, s: { runnerEnabled: false } }); await w.addOpen(); w.brokerCloses('DEAL_REASON_TP', 10); await w.runner.tick(); ck((await w.rows())[0].status === 'closed', 'also when the whole engine is switched off');
  w = await world({ acct: { botRunning: false } }); await w.addOpen(); w.broker.calls.length = 0; await w.runner.tick(); ck((await w.rows())[0].status === 'open' && !w.broker.calls.some((c) => ['place', 'close', 'modify', 'partial'].includes(c)), 'a trade that is still open at the broker is left alone');

  console.log(bad ? `\n${bad} check(s) failed` : '\nall runner result checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

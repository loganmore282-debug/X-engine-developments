#!/usr/bin/env node
/** The runner in the fast mode ("Aggressive"): 5-minute candles that end at any minute, smaller risk, its own exits, and the admin's switch. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { ObjectId } = require('mongodb'); const E = require('../engine/strategyEngine'); const sim = require('../engine/sim.testlib'); const { aggregate, rolling } = require('../engine/candles'); const { EXAMPLE_SPECS: S } = require('../engine/symbolSpecs');
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db); const { createRunner, modeOf } = require('./runner'); const { createLink } = require('./broker-link'); const { createVault, generateKey } = require('./vault');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); }; const quiet = { info() {}, warn() {}, error() {} }; const SP = 0.00005;
const m5 = sim.walk5({ n: 6200, seed: 3 }); const spec = { ...S.EURUSD, currencies: ['EUR', 'USD'], leverage: 500, accountCurrency: 'USD' }; let at = -1;
for (let i = 4820; i < m5.length; i++) { const s = sim.snapshot5(m5, i); if (s.now % 900000 && E.analyzeSymbol({ symbol: 'EURUSD', spec, ...s, spread: SP, spreadHistory: [], mode: 'turbo' }).decision === 'enter') { at = i; break; } }   // a moment between two 15-minute candles
if (at < 0) { console.log('FAIL  no entry found'); process.exit(1); }
const snap = sim.snapshot5(m5, at); const T0 = snap.now + 6000; const mid = snap.candles.M5[snap.candles.M5.length - 1].close;
const feed = { M1: sim.split(m5.slice(at - 1000), 5, 300000), M5: m5, M15: aggregate(m5, 'M15'), H1: aggregate(m5, 'H1'), H4: aggregate(m5, 'H4') }; const MS = { M1: 60000, M5: 300000, M15: 900000, H1: 3600000, H4: 14400000 };
const seen = (tf, t) => feed[tf].filter((c) => c.time + MS[tf] <= t);
// A moment BETWEEN two 5-minute candles at which the engine finds a trade.
let odd = null; for (let t = snap.now + 60000; t < snap.now + 40 * 3600000 && !odd; t += 60000) { if (t % 300000 === 0) continue; const M5 = rolling(seen('M1', t).slice(-2000), 'M5', t); if (E.analyzeSymbol({ symbol: 'EURUSD', spec, candles: { H1: seen('H1', t).slice(-400), M15: seen('M15', t).slice(-400), M5 }, now: t, spread: SP, spreadHistory: [], mode: 'turbo' }).decision === 'enter') odd = t; }
async function world({ s = {}, bs = { riskPercent: 2, mode: 'turbo', symbols: null }, trades = [] } = {}) {
  for (const n of ['users', 'brokerAccounts', 'botTrades', 'botState', 'botActivity']) await db.collection(n).deleteMany({});
  const b = { orders: [], positions: [], asked: new Set(), mid, closed: [], info: { balance: 10000, equity: 10000, margin: 0, freeMargin: 10000, currency: 'USD', leverage: 500 } };
  Object.assign(b, { getAccountInfo: async () => ({ ...b.info, accountType: 'demo' }), getPositions: async () => b.positions.map((p) => ({ ...p })), getPrice: async (id, sym) => ({ symbol: sym, bid: b.mid, ask: b.mid + SP, lossTickValue: 1, profitTickValue: 1, marginPerLot: b.perLot }),
    getSymbolSpec: async (id, sym) => ({ symbol: sym, digits: 5, tickSize: 0.00001, point: 0.00001, contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL', stopsLevel: 0 }), getCandles: async (id, sym, tf, { limit, before }) => { b.asked.add(tf); b.reads = (b.reads || 0) + (tf === 'M1' ? 1 : 0); return seen(tf, b.clock.t).filter((c) => !before || c.time <= before).slice(-limit); },
    placeOrder: async (id, o) => { b.orders.push(o); const p = { id: 'P' + b.orders.length, symbol: o.symbol, side: o.side, volume: o.volume, openPrice: o.side === 'buy' ? b.mid + SP : b.mid, stopLoss: o.stopLoss, takeProfit: o.takeProfit, profit: 0, clientId: o.clientId }; b.positions.push(p); return { orderId: p.id, positionId: p.id }; },
    modifyPosition: async (id, pid, o) => { b.positions.find((x) => x.id === pid).stopLoss = o.stopLoss; b.moved = o.stopLoss; return {}; }, closePosition: async (id, pid) => { b.closed.push(pid); b.positions = b.positions.filter((x) => x.id !== pid); return {}; } });
  const userId = String(new ObjectId()); await db.collection('users').insertOne({ _id: new ObjectId(userId), name: 'U', subscriptionUntil: new Date(Date.UTC(2099, 0, 1)) });
  await db.collection('brokerAccounts').insertOne({ userId, status: 'connected', botRunning: true, connectorAccountId: 'acc1', login: '1', server: 'S', info: { accountType: 'demo', ...b.info }, mapping: { EURUSD: { status: 'mapped', broker: 'EURUSD' } }, botSettings: bs });
  for (const t of trades) await db.collection('botTrades').insertOne({ userId, ...t });
  const clock = { t: T0 }; b.clock = clock; const get = async () => ({ runnerEnabled: true, engineMode: 'auto', engineConfig: null, riskMaxPercent: 2, riskDefaults: { riskPercent: 0.5 }, symbols: null, news: {}, ...s });
  const link = createLink({ getDb: () => db, connector: b, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: get, symbolNames: ['EURUSD'], now: () => clock.t, publish: () => {}, log: quiet });
  const runner = createRunner({ getDb: () => db, connector: b, engine: E, calendar: { check: () => ({ blocked: false, currencies: ['EUR', 'USD'] }), eventsForEngine: () => [] }, link, getSettings: get, publish: () => {}, now: () => clock.t, log: quiet });
  return { b, clock, link, userId, tick: () => runner.tick(), trades: () => db.collection('botTrades').find({ userId }).toArray(), look: async () => (await runner.decisionsOf(userId)).decisions.EURUSD };
}
(async () => {
  let w = await world(); await w.tick(); let tr = await w.trades(); const o = w.b.orders[0];
  ck(w.b.orders.length === 1 && tr[0].mode === 'turbo' && w.b.asked.has('M1') && !w.b.asked.has('H4'), 'it trades on a 5-minute candle, between two 15-minute ones'); ck(o.stopLoss > 0 && o.takeProfit > 0, 'with a stop-loss and a take-profit');
  ck(tr[0].riskPercent > 0.4 && tr[0].riskPercent <= 0.5, `a user who chose 2 percent risks 0.5 at most here (${tr[0].riskPercent})`); await w.tick(); ck(w.b.orders.length === 1, 'the same candle is not used twice');
  const p = w.b.positions[0]; const s = p.side === 'buy' ? 1 : -1; const R = Math.abs(p.openPrice - tr[0].initialSl); w.b.mid = p.openPrice + s * 0.8 * R - (s < 0 ? SP : 0); w.clock.t += 20000; await w.tick();
  ck(s * (p.stopLoss - p.openPrice) > 0.3 * R || (w.b.positions[0] && s * (w.b.positions[0].stopLoss - p.openPrice) > 0.3 * R), 'at 0.8 R a good part of the profit is locked in within one pass');
  // the admin switches the mode off while the trade is open
  await db.collection('botTrades').updateOne({ userId: w.userId }, { $set: { openedAt: T0 - 8 * 3600000 } }); const w2 = w; w2.b.mid = p.openPrice; w2.b.positions[0].stopLoss = tr[0].initialSl;
  w2.clock.t += 20000; await w2.tick(); ck(w2.b.closed.length === 1 && /stop|candles|closed/.test((await w2.trades())[0].closeNote), 'a trade that goes on for too long is closed');
  w = await world({ s: { turboEnabled: false } }); await w.tick(); ck(!w.b.asked.has('M1') && w.b.asked.has('H4') && w.b.orders.length === 0, 'switched off by the admin: those who chose it go on as Active');
  w = await world({ s: { turboEnabled: false }, trades: [{ signalId: 'x', clientId: 'c', symbol: 'EURUSD', brokerSymbol: 'EURUSD', side: 'buy', lots: 0.1, entry: mid, sl: mid - 0.002, initialSl: mid - 0.002, status: 'open', positionId: 'OLD', openedAt: T0 - 8 * 3600000, mode: 'turbo' }] });
  w.b.positions.push({ id: 'OLD', symbol: 'EURUSD', side: 'buy', volume: 0.1, openPrice: mid, stopLoss: mid - 0.002, takeProfit: mid + 0.003, profit: 0 }); await w.tick(); ck(w.b.closed[0] === 'OLD', 'a fast trade that is still open keeps its quick exits after the switch');
  w = await world({ trades: [{ signalId: 'y', symbol: 'EURUSD', status: 'closed', closedAt: T0 - 5 * 60000, openedAt: T0 - 3600000, profit: -5, mode: 'turbo' }] }); await w.tick(); ck(w.b.orders.length === 0 && (await w.look()).blockedBy[0] === 'resting', 'a pair rests for 15 minutes after its last trade');
  // how often it looks
  w = await world(); w.clock.t = odd + 6000; await w.tick(); ck(odd && w.b.orders.length === 1 && (await w.trades())[0].openedAt === odd + 6000, `it also finds trades between two 5-minute candles (minute ${new Date(odd).getUTCMinutes()})`);
  const often = async (mode, minutes) => { const x = await world({ bs: { riskPercent: 0.5, mode, symbols: null } }); const at_ = new Set(); for (let t = T0; t < T0 + minutes * 60000; t += 20000) { x.clock.t = t; await x.tick(); at_.add((await x.look()).at); } return [at_.size, x.b.reads || 0]; };
  const [n1, reads] = await often('turbo', 10); const [n2] = await often('auto', 10); ck(n1 >= 9 && n2 === 2, `Aggressive looks every minute, the other modes every 5 minutes (${n1} and ${n2} looks in 10 minutes)`); ck(reads <= n1 + 3, `and it reads the long history once only (${reads} reads)`);
  for (const status of ['failed', 'pending']) { w = await world({ trades: [{ signalId: 'f' + status, clientId: 'cf', symbol: 'EURUSD', status, ...(status === 'failed' ? { closedAt: T0 - 60000 } : {}), openedAt: T0 - 60000, side: 'buy', mode: 'turbo' }] }); await w.tick(); ck(w.b.orders.length === 0 && (await w.look()).blockedBy[0] === 'resting', `no second order a minute after one that is ${status === 'failed' ? 'refused' : 'still unanswered'}`); }
  // margin
  w = await world(); w.b.info.leverage = 1; await w.tick(); ck(w.b.orders.length === 1, 'an account that reports a leverage of 1:1 still trades');
  w = await world(); w.b.perLot = 50000; await w.tick(); ck(w.b.orders.length === 1 && w.b.orders[0].volume <= 0.16, `the broker's own margin counts, and the trade is made smaller to fit (${w.b.orders[0] && w.b.orders[0].volume} lots)`);
  const day0 = Date.parse(new Date(T0).toISOString().slice(0, 10)); w = await world({ trades: Array.from({ length: 40 }, (_, k) => ({ signalId: 'z' + k, symbol: 'GBPUSD', status: 'closed', closedAt: T0 - 3600000, openedAt: day0 + 1000 + k, profit: 0, mode: 'turbo' })) }); await w.tick(); ck(w.b.orders.length === 0 && (await w.look()).blockedBy[0] === 'enough_today', '40 trades a day are enough');
  w = await world({ trades: [{ signalId: 'big', symbol: 'XAUUSD', brokerSymbol: 'XAUUSD', side: 'buy', lots: 1, entry: 2000, initialSl: 1990, sl: 1990, status: 'open', positionId: 'BIG', openedAt: T0 - 600000, mode: 'auto', riskAmount: 270 }] });
  w.b.positions.push({ id: 'BIG', symbol: 'XAUUSD', side: 'buy', volume: 1, openPrice: 2000, stopLoss: 1990, takeProfit: 2020, profit: 0 }); await w.tick(); tr = (await w.trades()).find((x) => x.symbol === 'EURUSD'); ck(tr && tr.riskPercent > 0.2 && tr.riskPercent <= 0.3, `when little risk is left the trade is made smaller instead of skipped (${tr && tr.riskPercent})`);
  ck(modeOf({ mode: 'turbo' }, {}) === 'turbo' && modeOf({ mode: 'turbo' }, { turboEnabled: false }) === 'aggressive' && modeOf(null, { engineMode: 'turbo' }) === 'turbo' && modeOf({ mode: 'auto' }, { turboEnabled: false }) === 'auto', 'which mode counts');
  const no = await w.link.setBotSettings(w.userId, { mode: 'turbo' }, { turbo: false }); const yes = await w.link.setBotSettings(w.userId, { mode: 'turbo' }, { turbo: true }); ck(!no.ok && /switched off/.test(no.message) && yes.ok && yes.account.botSettings.mode === 'turbo', 'it can only be chosen while the admin allows it');
  console.log(bad ? bad + ' check(s) failed' : 'all fast-mode checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL  ' + (e && e.stack)); process.exit(1); });

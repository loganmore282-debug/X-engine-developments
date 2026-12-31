#!/usr/bin/env node
/** The strategy runner, with the REAL engine on synthetic candles and a pretend broker. Checks behaviour and safety, never profit. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { ObjectId } = require('mongodb');
const E = require('../engine/strategyEngine'); const sim = require('../engine/sim.testlib'); const { EXAMPLE_SPECS: S } = require('../engine/symbolSpecs');
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const { createRunner, marketClosed } = require('./runner'); const { createLink } = require('./broker-link'); const { createVault, generateKey } = require('./vault');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { info() {}, warn() {}, error() {} };
const SP = 0.00005; const up = sim.trending();

// the first candle at which the engine itself says "enter" (with the very spec the runner will build from the broker's figures)
const runnerSpec = { ...S.EURUSD, currencies: ['EUR', 'USD'], leverage: 500, accountCurrency: 'USD' };
let at = -1; for (let i = 3700; i < up.length; i += 1) { const d = E.analyzeSymbol({ symbol: 'EURUSD', spec: runnerSpec, ...sim.snapshot(up, i), spread: SP, spreadHistory: [], mode: 'reversion' }); if (d.decision === 'enter') { at = i; break; } }
if (at < 0) { console.log('FAIL  no entry found on the synthetic uptrend'); process.exit(1); }
const snap = sim.snapshot(up, at); const fine = sim.withFine(snap.candles); const T0 = snap.now + 6000;   // six seconds after that candle closed

function fakeBroker() {
  const b = { calls: [], positions: [], orders: [], seq: 0, now: T0, failPlace: null, lostAnswer: false, info: { balance: 10000, equity: 10000, margin: 0, freeMargin: 10000, currency: 'USD', leverage: 500 }, tickValue: 1, tradeMode: 'SYMBOL_TRADE_MODE_FULL', mid: snap.candles.M15[snap.candles.M15.length - 1].close };
  const rec = (n) => b.calls.push(n);
  Object.assign(b, {
    async getAccountInfo() { rec('info'); return { ...b.info, accountType: 'demo' }; },
    async getPositions() { rec('positions'); return b.positions.map((p) => ({ ...p })); },
    async getSymbolSpec(id, sym) { rec('spec'); return { symbol: sym, digits: 5, tickSize: 0.00001, point: 0.00001, contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: b.tradeMode, stopsLevel: 0 }; },
    async getPrice(id, sym) { rec('price'); return { symbol: sym, bid: b.mid, ask: b.mid + SP, spread: SP, lossTickValue: b.tickValue || undefined, profitTickValue: b.tickValue || undefined }; },
    async getCandles(id, sym, tf, { limit, before }) { rec('candles:' + tf); return (fine[tf] || []).filter((c) => !before || c.time <= before).slice(-limit); },
    async placeOrder(id, o) {
      rec('place'); b.orders.push(o);
      if (b.failPlace) throw b.failPlace;
      const p = { id: 'P' + (++b.seq), symbol: o.symbol, side: o.side, volume: o.volume, openPrice: o.side === 'buy' ? b.mid + SP : b.mid, stopLoss: o.stopLoss, takeProfit: o.takeProfit, profit: 0, clientId: o.clientId };
      b.positions.push(p);
      if (b.lostAnswer) throw Object.assign(new Error('place order: request timed out'), { code: 'timeout' });
      return { orderId: p.id, positionId: p.id, code: 'TRADE_RETCODE_DONE' };
    },
    async modifyPosition(id, pid, o) { rec('modify'); b.modified = { pid, ...o }; const p = b.positions.find((x) => x.id === pid); if (p) { p.stopLoss = o.stopLoss; if (o.takeProfit) p.takeProfit = o.takeProfit; } return {}; },
    async closePosition(id, pid) { rec('close'); b.positions = b.positions.filter((x) => x.id !== pid); return {}; },
    async closePartial(id, pid, v) { rec('partial'); b.partial = { pid, v }; const p = b.positions.find((x) => x.id === pid); if (p) p.volume = Number((p.volume - v).toFixed(2)); return {}; },
  });
  return b;
}
const cal = (over = {}) => ({ check: () => ({ blocked: false, currencies: ['EUR', 'USD'] }), eventsForEngine: () => [], ...over });
const settings = (o = {}) => async () => ({ runnerEnabled: true, runnerAllowReal: false, engineMode: 'reversion', engineConfig: null, riskMaxPercent: 1, riskDefaults: { riskPercent: 0.5 }, symbols: null, news: {}, ...o });
let uidN = 0;
async function world({ s = {}, broker = fakeBroker(), calendar = cal(), engine = E, acct = {}, user = {}, state = null } = {}) {
  for (const n of ['users', 'brokerAccounts', 'botTrades', 'botState', 'botActivity']) await db.collection(n).deleteMany({});
  const userId = String(new ObjectId()); await db.collection('users').insertOne({ _id: new ObjectId(userId), name: 'U' + (++uidN), subscriptionUntil: new Date(Date.UTC(2099, 0, 1)), ...user });
  await db.collection('brokerAccounts').insertOne({ userId, status: 'connected', botRunning: true, connectorAccountId: 'acc1', login: '1', server: 'S', platform: 'mt5', info: { accountType: 'demo', ...broker.info }, mapping: { EURUSD: { status: 'mapped', broker: 'EURUSD' }, XAUUSD: { status: 'missing', broker: null } }, ...acct, botSettings: { free: false, ...(acct.botSettings || {}) } });
  if (state) await db.collection('botState').insertOne({ userId, ...state });
  const events = []; const clock = { t: T0 };
  const link = createLink({ getDb: () => db, connector: broker, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({}), symbolNames: ['EURUSD'], now: () => clock.t, publish: () => {}, log: quiet });
  const runner = createRunner({ getDb: () => db, connector: broker, engine, calendar, link, getSettings: settings(s), publish: (ch, ev, d) => events.push({ ch, ev, d }), now: () => clock.t, log: quiet, entryDelayMs: 5000 });
  const acc = async () => db.collection('brokerAccounts').findOne({ userId });
  const run = async () => runner.cycle(await acc(), await settings(s)(), clock.t);
  const trades = async () => db.collection('botTrades').find({ userId }).toArray(); const acts = async () => db.collection('botActivity').find({ userId }).toArray();
  return { userId, broker, runner, run, events, clock, trades, acts, acc, link };
}
const forget = (w) => db.collection('botState').deleteMany({ userId: w.userId });   // as if a new candle had closed and the same signal came up again
(async () => {
  console.log('— a normal entry —');
  let w = await world(); let r = await w.run();
  let tr = await w.trades(); const o = w.broker.orders[0];
  ck(r.orders === 1 && w.broker.orders.length === 1 && tr.length === 1 && tr[0].status === 'open', 'a valid signal sends exactly one order and records it');
  ck(o && o.symbol === 'EURUSD' && o.side === 'buy' && o.stopLoss > 0 && o.takeProfit > o.stopLoss && o.stopLoss < w.broker.mid, 'a BUY with a stop-loss below price and a take-profit above');
  ck(o.volume > 0 && tr[0].riskPercent > 0.33 && tr[0].riskPercent <= 0.5 && tr[0].riskAmount <= 50.01, `sized to the default 0.5 percent risk (three quarters of it for a usual signal), lots rounded down (${tr[0].riskPercent}, ${o.volume} lots)`);
  ck(/^pp[0-9a-f]{22}$/.test(o.clientId) && o.clientId === tr[0].clientId, 'the order carries a client id that is stored');
  const A = await w.acts(); ck(A.some((x) => x.code === 'opened' && /Opened BUY EURUSD/.test(x.message) && /stop-loss/.test(x.message)), 'the user\'s activity feed says what happened in plain words');
  ck(w.events.some((e) => e.ev === 'trade' && e.ch === 'user:' + w.userId) && w.events.some((e) => e.ev === 'activity'), 'live "trade" and "activity" events reach the user');
  ck(tr[0].reasons.length > 0 && /of/.test(tr[0].confluence), 'the reasons and the confluence count are kept with the trade');
  await w.run(); ck(w.broker.orders.length === 1, 'running again on the same candle sends nothing');
  const st = (await w.runner.decisionsOf(w.userId)); ck(st.decisions.EURUSD && st.decisions.EURUSD.decision === 'enter' && st.dayStart && st.dayStart.balance === 10000, 'the last decision and the start-of-day figures are stored');
  await forget(w); await w.run(); ck(w.broker.orders.length === 1 && (await w.trades()).length === 1, 'even if the candle is looked at again, the same signal is never sent twice');
  ck(st.decisions.EURUSD.passed >= 2 && st.decisions.EURUSD.needed === 2 && st.decisions.EURUSD.side, 'and how many of the four signals agreed, for the dashboard');

  console.log('— things that must stop it —');
  w = await world({ s: { runnerEnabled: false } }); await w.runner.tick(); ck(w.broker.calls.length === 0, 'with the runner switched off (the default) nothing is read or sent');
  w = await world({ acct: { botRunning: false } }); await w.runner.tick(); ck(w.broker.calls.length === 0, 'a stopped bot is not touched');
  w = await world({ user: { subscriptionUntil: new Date(T0 - 1000) } }); r = await w.run(); ck(r.skipped === 'plan' && w.broker.calls.length === 0, 'an expired plan: no broker call at all');
  w = await world({ acct: { info: { accountType: 'real', balance: 10000, equity: 10000 } } }); r = await w.run(); ck(r.skipped === 'real_off' && w.broker.calls.length === 0 && /demo accounts/.test((await w.acc()).botNote), 'a real account does not trade until the owner allows it, and the user is told why');
  w = await world({ s: { runnerAllowReal: true }, acct: { info: { accountType: 'real', balance: 10000, equity: 10000 } } }); r = await w.run(); ck(r.orders === 1 && !(await w.acc()).botNote, 'once the owner allows real accounts it trades, and the note clears');
  w = await world({ acct: { info: { balance: 10000, equity: 10000 } } }); r = await w.run(); ck(r.skipped === 'real_off', 'an account whose type is unknown counts as real');
  w = await world({ acct: { mapping: { EURUSD: { status: 'ambiguous', broker: null, candidates: ['EURUSD', 'EURUSDm'] } } } }); r = await w.run(); ck(w.broker.orders.length === 0, 'a pair whose broker name is not settled is not traded');
  w = await world({ acct: { botSettings: { riskPercent: 0.5, mode: 'reversion', symbols: ['GBPUSD'] } } }); await w.run(); ck(w.broker.orders.length === 0, 'only the pairs the user chose are traded');

  console.log('— news —');
  w = await world({ calendar: cal({ check: () => ({ blocked: true, currencies: ['EUR', 'USD'], event: { id: 1, title: 'Non-Farm Payrolls', currency: 'USD', time: T0 + 10 * 60000 }, minutesUntil: 10, resumesAt: T0 + 40 * 60000, reason: 'Paused due to High-Impact News' }) }) });
  await w.run(); const na = await w.acts(); ck(w.broker.orders.length === 0 && !w.broker.calls.includes('candles:H1') && na.some((x) => x.code === 'news_pause' && /Paused due to High-Impact News/.test(x.message) && /Non-Farm Payrolls/.test(x.message)), '"Paused due to High-Impact News": no analysis, no order, and the user sees which event');
  w = await world({ calendar: cal({ check: () => ({ blocked: true, currencies: ['USD'], reason: 'News calendar unavailable: no new trades until it loads' }) }) }); await w.run(); ck(w.broker.orders.length === 0, 'an unknown calendar blocks new trades (fail closed)');
  w = await world({ calendar: cal({ eventsForEngine: () => [{ id: 7, time: T0 + 10 * 60000, currency: 'USD', impact: 'High', title: 'CPI', minutesBefore: 30, minutesAfter: 30 }] }) }); await w.run(); ck(w.broker.orders.length === 0, 'the engine also refuses on the same news list (two independent checks)');

  console.log('— unknown means no —');
  w = await world({ broker: Object.assign(fakeBroker(), { tickValue: 0 }) }); await w.run(); ck(w.broker.orders.length === 0 && (await w.acts()).some((x) => /tick value/.test(x.message)), 'no tick value from the broker: no trade, and it says why');
  w = await world({ broker: Object.assign(fakeBroker(), { tradeMode: 'SYMBOL_TRADE_MODE_CLOSEONLY' }) }); await w.run(); ck(w.broker.orders.length === 0 && (await w.acts()).some((x) => /closeonly/.test(x.message)), 'a pair the broker only lets you close: skipped');
  w = await world({ broker: Object.assign(fakeBroker(), { info: { balance: 100, equity: 100, margin: 0, freeMargin: 100, currency: 'USD', leverage: 500 } }), acct: { botSettings: { small: false } } }); await w.run(); ck(w.broker.orders.length === 0 && (await w.acts()).some((x) => x.code === 'no_size'), 'a $100 account with small account trades off: the smallest lot risks too much, so the signal is refused with the reason (not forced)');
  w = await world({ broker: Object.assign(fakeBroker(), { positions: [{ id: '9', symbol: 'GBPUSD', side: 'buy', volume: 0.01, openPrice: 1.3, stopLoss: null, takeProfit: null, profit: 0 }] }) }); await w.run(); ck(w.broker.orders.length === 0 && (await w.acts()).some((x) => x.code === 'gate_position_without_stop'), 'an open trade without a stop-loss on the account holds the bot back');
  const sat = Date.UTC(2024, 0, 6, 12); ck(marketClosed('EURUSD', sat) && marketClosed('XAUUSD', Date.UTC(2024, 0, 5, 23)) && !marketClosed('BTCUSD', sat) && !marketClosed('EURUSD', Date.UTC(2024, 0, 3, 12)) && !marketClosed('EURUSD', Date.UTC(2024, 0, 7, 22)), 'weekend closing hours (crypto never closes)');

  console.log('— the daily loss lock —');
  const dayStart = { day: new Date(T0).toISOString().slice(0, 10), balance: 10000, equity: 10000 };
  w = await world({ broker: Object.assign(fakeBroker(), { info: { balance: 10000, equity: 9600, margin: 0, freeMargin: 9600, currency: 'USD', leverage: 500 } }), state: { dayStart, lastM15: {}, decisions: {} } });
  await w.run(); let stt = await w.runner.decisionsOf(w.userId); ck(w.broker.orders.length === 0 && stt.lock && stt.lock.locked === true && (await w.acts()).some((x) => x.code === 'daily_lock'), 'down 4 percent today (limit 3): no new trade and the user is told');
  w.broker.info.equity = 10000; await forget(w); await db.collection('botState').insertOne({ userId: w.userId, dayStart, lockState: stt.lock, lastM15: {}, decisions: {} }); await w.run();
  ck(w.broker.orders.length === 0, 'the lock stays closed for the rest of the day even if equity recovers');
  w.clock.t += 86400000; await w.run(); stt = await w.runner.decisionsOf(w.userId); ck(stt.dayStart.day === new Date(T0 + 86400000).toISOString().slice(0, 10) && !stt.lock, 'a new UTC day starts with fresh figures and the lock is released');

  console.log('— orders that go wrong —');
  w = await world({ broker: Object.assign(fakeBroker(), { failPlace: Object.assign(new Error('place order: No money'), { stringCode: 'TRADE_RETCODE_NO_MONEY', numericCode: 10019 }) }) }); await w.run();
  tr = await w.trades(); ck(tr.length === 1 && tr[0].status === 'failed' && (await w.acc()).lastTradeError.title === 'Insufficient margin' && (await w.acts()).some((x) => /Insufficient margin/.test(x.message)), 'a refused order is recorded as failed and the user sees "Insufficient margin"');
  await forget(w); await w.run(); ck(w.broker.orders.length === 1, 'and it is NOT retried on the next look at the same signal');
  for (const [err, status, title] of [[{ numericCode: 10019 }, 'failed', 'Insufficient margin'], [{ numericCode: 10016 }, 'failed', 'Stop-loss too close'], [{ code: 'market_closed' }, 'failed', 'Market closed'], [{ numericCode: 10012 }, 'pending', null], [{ numericCode: 10031 }, 'pending', null], [{ code: 'timeout' }, 'pending', null]]) {
    w = await world({ broker: Object.assign(fakeBroker(), { failPlace: Object.assign(new Error('place order: x'), err) }) }); await w.run(); tr = await w.trades(); const lost = (await w.acts()).some((x) => /answer was lost/.test(x.message));
    ck(tr.length === 1 && tr[0].status === status && lost === (status === 'pending') && (!title || (await w.acc()).lastTradeError.title === title), `our own MT5 service: ${JSON.stringify(err)} is ${status === 'failed' ? `a refusal, shown as "${title}"` : 'an answer that was lost'}`);
  }
  w = await world({ broker: Object.assign(fakeBroker(), { lostAnswer: true }) }); await w.run();
  tr = await w.trades(); ck(w.broker.orders.length === 1 && tr[0].status === 'pending', 'an order whose answer was lost stays "pending" (it may have gone through)');
  w.broker.lostAnswer = false; await forget(w); await w.run(); tr = await w.trades(); ck(w.broker.orders.length === 1 && tr[0].status === 'open' && tr[0].positionId === 'P1', 'next pass it is found at the broker by its client id and adopted: never sent again');
  w = await world({ broker: Object.assign(fakeBroker(), { failPlace: Object.assign(new Error('place order: request timed out'), { code: 'timeout' }) }) }); w.broker.positions = []; await w.run();
  tr = await w.trades(); ck(tr[0].status === 'pending', 'a timeout with nothing at the broker: still pending'); w.broker.failPlace = null; w.clock.t += 11 * 60000; await w.run();
  tr = await w.trades(); ck(tr[0].status === 'failed' && w.broker.orders.length === 1, 'after 10 minutes with nothing at the broker it is dropped (and still not re-sent)');
  w = await world(); const both = await Promise.all([w.run(), w.run()]); ck(w.broker.orders.length === 1 && both.some((x) => x.skipped === 'busy'), 'two passes at the same moment send one order');

  console.log('— looking after open trades —');
  const E2 = (acts) => ({ ...E, manageOpenTrade: () => acts });
  const open1 = async (engine) => { const x = await world({ engine }); await x.run(); const p = x.broker.positions[0]; const sl0 = p.stopLoss; x.broker.calls.length = 0; return { x, p, sl0 }; };
  let h = await open1(E); h.x.broker.mid = h.p.openPrice + (h.p.openPrice - h.p.stopLoss) * 1.3; await h.x.run();
  ck(h.x.broker.modified && h.x.broker.modified.stopLoss >= h.p.openPrice - 1e-9 && h.x.broker.modified.takeProfit === h.p.takeProfit, 'at +1.3 R the real engine moves the stop to break-even and keeps the take-profit');
  ck((await h.x.trades())[0].sl === h.x.broker.modified.stopLoss && (await h.x.acts()).some((x) => x.code === 'stop_moved'), 'the new stop is recorded and shown to the user');
  const before = h.x.broker.positions[0].stopLoss; await h.x.run(); ck(h.x.broker.positions[0].stopLoss >= before, 'the stop never goes backwards');
  h = await open1(E2([{ type: 'moveStop', sl: 0.5, code: 'x', reason: 'bad' }])); await h.x.run(); ck(!h.x.broker.calls.includes('modify'), 'if anything asked for a LOOSER stop, the runner refuses to send it');
  const slBase = h.sl0; h = await open1(E2([{ type: 'moveStop', sl: slBase + 0.0005, code: 'trail_atr', reason: 'trailing' }])); await h.x.run(); ck(h.x.broker.modified && Math.abs(h.x.broker.modified.stopLoss - (h.sl0 + 0.0005)) < 1e-9, 'a tighter stop is sent');
  h = await open1(E2([{ type: 'close', code: 'time_stop', reason: 'going nowhere' }])); await h.x.run(); ck(h.x.broker.positions.length === 0 && (await h.x.trades())[0].status === 'closed' && /going nowhere/.test((await h.x.trades())[0].closeNote), 'an engine exit closes the trade and says why');
  h = await open1(E2([{ type: 'partial', code: 'partial', fraction: 0.5, reason: '1.5 R reached' }])); const vol0 = h.p.volume; await h.x.run();
  ck(h.x.broker.partial && h.x.broker.partial.v > 0 && h.x.broker.partial.v < vol0 && (await h.x.trades())[0].partialDone === true, 'a partial close takes a rounded part and is done only once'); h.x.broker.partial = null; await h.x.run(); ck(!h.x.broker.partial, 'and is not repeated');
  { h = await open1(E2([{ type: 'moveTarget', code: 'let_run', tp: 9, sl: 0.5, reason: 'x' }])); await h.x.run(); ck(!h.x.broker.calls.includes('modify'), 'a target never moves on without a stop that is in profit');
    const e = h.p.openPrice; const up = h.p.side === 'buy' ? 1 : -1; const acts = [{ type: 'moveTarget', code: 'let_run', tp: h.p.takeProfit + up * 0.002, sl: e + up * 0.0004, reason: 'strong' }]; h = await open1(E2(acts)); await h.x.run(); const tr1 = (await h.x.trades())[0];
    ck(h.p.takeProfit === acts[0].tp && h.p.stopLoss === acts[0].sl && tr1.extended === 1 && tr1.tp === acts[0].tp && tr1.sl === acts[0].sl && (await h.x.acts()).some((x) => x.code === 'target_moved'), 'a strong winner: target and stop move together, recorded and shown'); await h.x.run(); ck((await h.x.trades())[0].extended === 1, 'and the same step is not sent again');
    h = await open1(E2([])); const was = h.p.stopLoss; h.p.stopLoss = undefined; await h.x.run(); ck(h.p.stopLoss === was && (await h.x.acts()).some((x) => x.code === 'stop_restored'), 'a stop that is missing at the broker is put back');
    h = await open1(E2([{ type: 'partial', code: 'partial', fraction: 0.5, reason: '1 R' }])); const real = h.x.broker.closePartial; h.x.broker.closePartial = async (...z) => { await real.apply(h.x.broker, z); throw Object.assign(new Error('timed out'), { code: 'timeout' }); }; await h.x.run(); const left = h.p.volume; await h.x.run(); ck(h.p.volume === left && (await h.x.trades())[0].partialDone === true, 'a part is never closed twice when the answer gets lost');
    let asked = null; h = await open1({ ...E, manageOpenTrade: (q) => { asked = q; return []; } }); await h.x.run(); ck(asked.smart === true && asked.position.tp === h.p.takeProfit && asked.position.extended === 0, 'the professional care is on by default'); }
  h = await open1(E2([{ type: 'alert', code: 'missing_stop', reason: 'no stop' }])); await h.x.run(); ck((await h.x.acts()).some((x) => x.code === 'alert_missing_stop'), 'an engine alert is shown to the user');
  h = await open1(E); h.x.broker.positions = []; await h.x.run(); ck((await h.x.trades())[0].status === 'closed', 'a trade that is no longer at the broker (stop-loss, take-profit or by hand) is marked closed');
  h = await open1(E); h.x.broker.positions.push({ id: 'MANUAL', symbol: 'EURUSD', side: 'sell', volume: 1, openPrice: 1.3, stopLoss: 1.31, takeProfit: 1.29, profit: 0 }); h.x.broker.calls.length = 0; await h.x.run();
  ck(!h.x.broker.calls.includes('close') && !h.x.broker.calls.includes('modify') && h.x.broker.positions.some((p) => p.id === 'MANUAL' && p.stopLoss === 1.31), 'a trade the user opened by hand is never touched');
  h = await open1(E); h.x.clock.t += 3600000; h.x.broker.calls.length = 0; await db.collection('users').updateOne({ _id: new ObjectId(h.x.userId) }, { $set: { subscriptionUntil: new Date(0) } }); await h.x.run();
  ck(!h.x.broker.calls.some((c) => ['close', 'modify', 'partial', 'place'].includes(c)), 'when the plan has expired the runner changes nothing at the broker (stops and targets stay as they are)');

  console.log('— the clock, and what the user sees —');
  w = await world(); const tk = await w.runner.tick(); ck(tk.users === 1 && w.broker.orders.length === 1 && w.runner.status().ordersTotal === 1 && w.runner.status().enabled === true, 'a tick visits the running bot and trades');
  const tk2 = await w.runner.tick(); ck(w.broker.orders.length === 1 && tk2.users === 1, 'a user with an open trade is visited on every tick, but nothing more is sent');
  w = await world(); w.broker.positions = []; await w.run(); await db.collection('botTrades').deleteMany({}); w.broker.calls.length = 0; const idle = await w.runner.tick();
  ck(idle.users === 0 && w.broker.calls.length === 0, 'a user with nothing open is NOT visited again until the next candle closes (no broker calls)');
  w.clock.t += 900000; const nxt = await w.runner.tick(); ck(nxt.users === 1, 'and is visited again when the next 15-minute candle has closed');
  const wk = Date.UTC(2024, 0, 6, 12) + 6000; w = await world(); w.clock.t = Math.floor(wk / 900000) * 900000 + 6000; await w.run(); w.broker.calls.length = 0; const closedTick = await w.runner.tick();
  ck(closedTick.users === 0 && w.broker.orders.length === 0, 'at the weekend an idle user is looked at once per candle, not every 20 seconds');
  w = await world({ acct: { botSettings: { riskPercent: 5, mode: 'conservative', symbols: null } }, s: { riskMaxPercent: 0.2 } }); await w.run(); tr = await w.trades(); ck(tr.length === 0 || tr[0].riskPercent <= 0.21, 'a user cannot choose more risk than the owner allows');
  w = await world({ acct: { info: { accountType: 'demo', balance: 10000, equity: 10000 } }, broker: Object.assign(fakeBroker(), { info: { balance: 10250.5, equity: 10260, margin: 0, freeMargin: 10260, currency: 'USD', leverage: 500 } }) }); await w.run();
  ck((await w.acc()).info.balance === 10250.5, 'the dashboard figures are refreshed from the broker');
  const feed = await w.runner.activityOf(w.userId); const lst = await w.runner.tradesOf(w.userId); ck(feed.length > 0 && feed[0].message && lst.every((x) => x.symbol && !x.userId && !x.clientId && !('_id' in x)), 'the feed and trade list for the dashboard carry no internal ids');
  w = await world({ broker: Object.assign(fakeBroker(), { getAccountInfo: async () => { throw Object.assign(new Error('x'), { code: 'connection_lost' }); } }) }); const tkf = await w.runner.tick(); ck(tkf.users === 1 && w.runner.status().errorsTotal >= 1 && w.runner.status().lastError.code === 'connection_lost', 'a broker failure for one user is counted and does not crash the tick');

  w = await world({ broker: Object.assign(fakeBroker(), { getPrice: async () => { throw Object.assign(new Error('x'), { code: 'timeout' }); } }) }); r = await w.run(); let stf = await db.collection('botState').findOne({ userId: w.userId });
  ck(!stf.lastM15.EURUSD && stf.checkedM15 === undefined, 'a pair whose data could not be read is tried again on the next pass');
  w.clock.t += 61000; await w.run(); stf = await db.collection('botState').findOne({ userId: w.userId }); ck(stf.lastM15.EURUSD && stf.checkedM15, 'but is given up for this candle after a minute (no endless retrying)');

  console.log(bad ? `\n${bad} check(s) failed` : '\nall runner checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

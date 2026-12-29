#!/usr/bin/env node
/** The runner on top of the REAL MetaApi connector (over HTTP, against the pretend MetaApi): proves the connector's output is what the runner and the engine need. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { ObjectId } = require('mongodb');
const E = require('../engine/strategyEngine'); const sim = require('../engine/sim.testlib'); const { EXAMPLE_SPECS: S } = require('../engine/symbolSpecs');
const { startFake } = require('./metaapi-fake.testlib'); const { createMetaApiConnector } = require('./metaapi-connector');
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const { createRunner } = require('./runner'); const { createLink } = require('./broker-link'); const { createVault, generateKey } = require('./vault');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { info() {}, warn() {}, error() {} }; const SP = 0.00005; const up = sim.trending();
const spec = { ...S.EURUSD, currencies: ['EUR', 'USD'], leverage: 500, accountCurrency: 'USD' };
let at = -1; for (let i = 3700; i < up.length; i++) { if (E.analyzeSymbol({ symbol: 'EURUSD', spec, ...sim.snapshot(up, i), spread: SP, spreadHistory: [], mode: 'reversion' }).decision === 'enter') { at = i; break; } }
const snap = sim.snapshot(up, at); const T0 = snap.now + 6000;
const wire = (list, tf) => list.map((c) => ({ symbol: 'EURUSD', timeframe: tf, time: new Date(c.time).toISOString(), open: c.open, high: c.high, low: c.low, close: c.close, tickVolume: c.volume, spread: 5 }));
(async () => {
  const f = await startFake({ connectAfterPolls: 1 });
  f.st.autoPositions = true; f.st.tickValue = 1; f.st.info.balance = 10000; f.st.info.equity = 10000; f.st.info.freeMargin = 10000; f.st.positions = [];
  const last = snap.candles.M15[snap.candles.M15.length - 1].close; f.st.price = { bid: last, ask: last + SP };
  f.st.candlesByTf = { '5m': wire(sim.withFine(snap.candles).M5.slice(-1000), '5m'), '15m': wire(snap.candles.M15, '15m'), '1h': wire(snap.candles.H1, '1h'), '4h': wire(snap.candles.H4, '4h') };
  const connector = createMetaApiConnector({ token: f.token, hosts: f.hosts, sleep: async () => {}, log: quiet, pollMs: 1, now: () => T0 });
  const linked = await connector.connect({ login: '12345678', password: 'x', server: 'Pretend-Server', names: ['EURUSD'] });
  const userId = String(new ObjectId()); await db.collection('users').insertOne({ _id: new ObjectId(userId), subscriptionUntil: new Date(Date.UTC(2099, 0, 1)) });
  await db.collection('brokerAccounts').insertOne({ userId, status: 'connected', botRunning: true, connectorAccountId: linked.accountId, info: { accountType: 'demo', ...linked.info }, mapping: { EURUSD: { status: 'mapped', broker: 'EURUSD' } } });
  const clock = { t: T0 }; const settings = async () => ({ runnerEnabled: true, runnerAllowReal: false, engineMode: 'reversion', engineConfig: null, riskMaxPercent: 1, riskDefaults: { riskPercent: 0.5 }, symbols: null, news: {} });
  const link = createLink({ getDb: () => db, connector, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({}), symbolNames: ['EURUSD'], now: () => clock.t, publish: () => {}, log: quiet });
  const runner = createRunner({ getDb: () => db, connector, engine: E, calendar: { check: () => ({ blocked: false, currencies: ['EUR', 'USD'] }), eventsForEngine: () => [] }, link, getSettings: settings, publish: () => {}, now: () => clock.t, log: quiet });
  const cycle = async () => runner.cycle(await db.collection('brokerAccounts').findOne({ userId }), await settings(), clock.t);

  const r = await cycle(); const sent = f.st.trades || [];
  ck(r.orders === 1 && sent.length === 1, 'through the real connector, a valid signal reaches the (pretend) broker as one order');
  const o = sent[0]; ck(o && o.actionType === 'ORDER_TYPE_BUY' && o.symbol === 'EURUSD' && o.stopLoss > 0 && o.takeProfit > o.stopLoss && /^pp/.test(o.clientId) && o.magic === 20260101 && o.volume >= 0.01, 'a BUY with stop-loss, take-profit, the bot\'s client id and magic number');
  const rec = await db.collection('botTrades').findOne({ userId }); ck(rec.status === 'open' && rec.positionId && rec.positionId === f.st.positions[0].id, 'the position id from the broker is stored');
  ck(r.analysed === 1 && (await runner.decisionsOf(userId)).decisions.EURUSD.decision === 'enter', 'the candles, spec and tick value the connector delivered were enough for the engine to decide');
  const spreadSeen = f.st.requests.filter((x) => x.p.endsWith('/candles')).map((x) => x.query.limit); ck(spreadSeen.length >= 3 && spreadSeen.every((n) => Number(n) >= 300), 'it asked for enough history (H4, H1 and the small candles)');
  await cycle(); ck((f.st.trades || []).length === 1, 'a second pass sends nothing more');
  f.st.price = { bid: f.st.positions[0].openPrice + (f.st.positions[0].openPrice - o.stopLoss) * 1.3, ask: f.st.positions[0].openPrice + (f.st.positions[0].openPrice - o.stopLoss) * 1.3 + SP };
  await cycle(); const mod = (f.st.trades || []).find((x) => x.actionType === 'POSITION_MODIFY');
  ck(mod && mod.positionId === rec.positionId && mod.stopLoss >= f.st.positions[0].openPrice - 1e-9 && mod.takeProfit === o.takeProfit, 'at +1.3 R the stop is moved to break-even through POSITION_MODIFY, keeping the take-profit');
  f.st.positions = []; await cycle(); ck((await db.collection('botTrades').findOne({ userId })).status === 'closed', 'when the position is gone at the broker the trade is marked closed');
  await f.close(); console.log(bad ? `\n${bad} check(s) failed` : '\nall runner + connector checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

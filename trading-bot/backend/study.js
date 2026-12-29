// The nightly study: replays the broker's REAL past prices through the engine, describes every trade, adds the trades the bot really made, and lets
// engine/learning.js find out which kinds of trade earn or lose. The result goes to `botModels` (one row per mode); learner.js uses it while trading.
// Runs as its own low-priority process (learner.js starts it). Reads prices and old results only: it opens no trade and changes no setting.
'use strict';
const engine = require('../engine/strategyEngine'); const { runBacktest } = require('../engine/backtest'); const { train, featuresOf } = require('../engine/learning'); const { profileOf } = require('../engine/fast'); const { compareCare } = require('../engine/care'); const { compareLook } = require('../engine/evidence');
const { readPair, smallest, median } = require('./strategy-test'); const { engineConfigFor } = require('./instruments'); const { commissionBySymbol, commissionFor } = require('./trade-costs');
const DAYS = 180; const PAUSE = 150;   // a short rest between two requests, so that the terminal stays free for live trading
const FRAMES = ['H4', 'H1', 'M15']; const KEEP = { H4: 300 };   // the same amount of history the runner has (LIMITS in runner.js)

/** What the engine sees around one signal, as facts. The same function describes past and live signals, otherwise they could not be compared. */
function describe({ symbol, spec, decision, candles, now, spread, config, market }) {
  const context = engine.describeMarket({ symbol, spec, candles, now, config, market });
  return featuresOf({ symbol, decision, context, now, spread, spec });
}
/** Prices of the other pairs, for the strength of currencies: hourly where the mode reads hourly candles, else 15 minutes. */
const marketTf = (mode) => (((profileOf(mode) || {}).frames || FRAMES).includes('H1') ? 'H1' : 'M15');

async function study({ connector, account, settings, pairs, mode, own = [], days = DAYS, now = Date.now(), pauseMs, restMs = PAUSE, log = () => {} }) {
  const id = account.connectorAccountId; const info = await connector.getAccountInfo(id); const calm = { ...connector, getCandles: async (...a) => { if (restMs) await new Promise((r) => setTimeout(r, restMs)); return connector.getCandles(...a); } };
  let fees = {}; try { fees = commissionBySymbol(await connector.getDeals(id, new Date(now - 30 * 86400000).toISOString(), new Date(now).toISOString())); } catch (_) { /* unknown: the cautious estimate is used */ }
  const got = {}; const contracts = {}; let first = Infinity;
  for (const sym of pairs) {
    const m = (account.mapping || {})[sym]; if (!m || m.status !== 'mapped') continue;
    try { const x = await readPair({ connector: calm, id, sym, broker: m.broker, info, modes: [mode], days, now, pauseMs }); if (x.problem) { log(`${sym}: ${x.problem}`); continue; } got[sym] = { ...x, broker: m.broker }; contracts[m.broker] = x.spec.contractSize; } catch (e) { log(`${sym}: ${String((e && e.message) || e).replace(/\d{6,}/g, '***').slice(0, 100)}`); }
  }
  const tf = smallest(mode); const mTf = marketTf(mode); const frames = (profileOf(mode) || { frames: FRAMES }).frames; const config = engineConfigFor(settings.engineConfig, Object.keys(got)); const by = { smart: [], simple: [], deep: [] };
  const others = Object.fromEntries(Object.entries(got).map(([k, x]) => [k, mTf === 'H1' ? x.data.H1 : x.data.M15])); const step = mTf === 'H1' ? 3600000 : 900000;
  const upTo = (list, t) => { let a = 0; let b = list.length; while (a < b) { const c = (a + b) >> 1; if (list[c].time + step <= t) a = c + 1; else b = c; } return list.slice(Math.max(0, a - 300), a); };
  for (const [sym, x] of Object.entries(got)) {
    const bars = tf ? x.small[tf] : x.data.M15; if (!bars || bars.length < 1000) { log(`${sym}: too few candles`); continue; }
    const quick = tf ? { ...x.data, M5: x.small.M5, [tf]: bars } : null; if (quick && !quick.M5) delete quick.M5; const from = tf ? bars[400].time : x.start; first = Math.min(first, from);
    const fee = commissionFor(fees, x.broker, x.spec.contractSize, contracts); const known = fee !== null; const spec = known ? { ...x.spec, commissionPerLot: fee } : x.spec;
    const memo = new Map(); const run = (smart, deep) => runBacktest({ smart, deep, memo, symbol: sym, spec, data: quick || x.data, config, mode, costs: { slippage: known ? 0.1 * median(bars.map((c) => c.spread)) : x.slippage, commissionPerLot: known ? fee : 0 }, account: { balance: 10000, leverage: info.leverage > 1 ? info.leverage : 100 }, risk: { riskPercent: 0.2 }, from,
      describe: ({ decision, candles, now: at, spread }) => describe({ symbol: sym, spec, decision, at, now: at, spread, config, market: { timeframe: mTf, candles: Object.fromEntries(Object.entries(others).map(([k, l]) => [k, upTo(l, at)])) }, candles: Object.fromEntries(frames.map((k) => [k, (candles[k] || []).slice(-(KEEP[k] || 400))])) }) });
    // The same signals three times: with the professional care of open trades, without it, and with the second look as well. The signals are worked out only once.
    const done = (r) => r.trades.filter((t) => t.exitReason !== 'end_of_data'); for (const [k, r] of [['smart', done(run(true))], ['simple', done(run(false))], ['deep', done(run(true, true))]]) by[k].push(...r); await new Promise((ok) => setImmediate(ok));
  }
  const care = compareCare(by.smart, by.simple);
  const look = compareLook(by.smart, by.deep, compareCare); const plain = settings.smartCare === false ? 'simple' : care.use;
  const trades = by[plain === 'smart' && settings.secondLook !== false && look.use === 'on' ? 'deep' : plain].map((t) => ({ f: t.facts, r: t.r, openedAt: t.openedAt, closedAt: t.closedAt }));
  const model = train([...trades, ...own], { now }); return { ...model, care, look, mode, pairs: Object.keys(got).length, days: Number.isFinite(first) ? Math.round((now - first) / 86400000) : 0 };
}

/** Trades the bot really made in this mode, as { f, r }: money won or lost against the money at risk. */
const ownTrades = (rows) => rows.filter((t) => t.facts && Number.isFinite(t.profit) && t.riskAmount > 0).map((t) => ({ f: t.facts, r: t.profit / t.riskAmount, openedAt: Number(t.openedAt), closedAt: Number(t.closedAt), own: true }));
module.exports = { study, describe, marketTf, ownTrades };

/* c8 ignore start */
if (require.main === module) (async () => {
  const { MongoClient } = require('mongodb'); const { pairsOn } = require('./broker-link'); const { DEFAULTS } = require('./settings'); const { createOwnConnector } = require('./mt5-own-connector'); const { modeOf } = require('./modes');
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 }); await client.connect(); const db = client.db(); const settings = { ...DEFAULTS, ...((await db.collection('settings').findOne({ _id: 'app' })) || {}) };
  const linked = await db.collection('brokerAccounts').find({ status: 'connected', connectorAccountId: /^own-/ }).sort({ updatedAt: -1 }).toArray();
  for (const mode of process.argv.slice(2)) {
    const uses = (a) => (a.botRunning && modeOf(a.botSettings, settings) === mode ? 2 : 0) + (a.info && a.info.accountType === 'demo' ? 1 : 0); const account = [...linked].sort((a, b) => uses(b) - uses(a))[0]; if (!account) break;
    const own = ownTrades(await db.collection('botTrades').find({ mode, status: 'closed', facts: { $exists: true } }).sort({ closedAt: -1 }).limit(3000).toArray()); const t0 = Date.now();
    const model = await study({ connector: createOwnConnector({ socketPath: process.env.MT5_SOCKET }), account, settings, pairs: pairsOn(account), mode, own, log: (x) => console.log('[study] ' + x) });
    if (!model.pairs) { console.log(`[study] ${mode}: no prices could be read`); continue; }
    await db.collection('botModels').updateOne({ _id: mode }, { $set: model }, { upsert: true }); console.log(`[study] ${mode}: ${model.trades} trades, ${model.own} own, ${model.why}, care ${model.care.use} (${model.care.difference} on ${model.care.trades}), second look ${model.look.use} (left out ${model.look.left} at ${model.look.leftAverage}, kept ${model.look.kept} at ${model.look.keptAverage}), ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  await client.close(); process.exit(0);
})().catch((e) => { console.log('[study] stopped: ' + String(e && e.message).replace(/mongodb(\+srv)?:\/\/\S+/g, '<database>').slice(0, 200)); process.exit(1); });
/* c8 ignore stop */

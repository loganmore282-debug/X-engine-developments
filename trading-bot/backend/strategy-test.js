// "Do the strategies earn or lose?" Plays the last weeks of the broker's REAL prices through the same engine that trades. Started by strategy-test.sh.
// Only reads prices: it opens no trade and changes no setting. Prints no account number, name or key.
'use strict';
const engine = require('../engine/strategyEngine'); const { runBacktest, stats } = require('../engine/backtest'); const { atr } = require('../engine/indicators');
const { engineSpec } = require('./engine-spec'); const { engineConfigFor } = require('./instruments');
const PAGE = 1000; const ENOUGH = 30;
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };

// The newest `want` closed candles, oldest first, read a page at a time.
async function history(connector, id, sym, tf, want) {
  let all = []; let before;
  while (all.length < want) {
    const page = (await connector.getCandles(id, sym, tf, { limit: PAGE, before })).filter((c) => !c.forming && (!all.length || c.time < all[0].time));
    if (!page.length) break; all = [...page, ...all]; before = page[0].time - 1;
  }
  return all.slice(-want);
}

const pad = (s, n) => String(s).padEnd(n); const num = (s, n) => String(s).padStart(n); const r1 = (v) => (v > 0 ? '+' : '') + v.toFixed(1);
const verdict = (s) => (s.trades < ENOUGH ? 'too few to judge' : Math.abs(s.expectancyR) < 2 * s.standardErrorR ? 'could be luck' : s.expectancyR > 0 ? 'EARNED' : 'LOST');
const line = (name, trades) => { const s = stats(trades); return `${pad(name, 18)}${num(s.trades, 5)}${num(s.trades ? Math.round(s.winRate) + '%' : '-', 6)}${num(s.trades ? r1(s.totalR) : '-', 8)}  ${s.trades ? verdict(s) : 'no trades'}`; };

async function strategyTest({ connector, account, settings, pairs, mode, days = 45, out = console.log, now = Date.now() }) {
  const id = account.connectorAccountId; const info = await connector.getAccountInfo(id); const all = []; const bars = Math.round(days * 96); let from = Infinity;
  const used = mode || (account.botSettings || {}).mode || settings.engineMode || 'auto';
  for (const sym of pairs) {
    const m = (account.mapping || {})[sym]; if (!m || m.status !== 'mapped') { out(`${sym}: your broker does not have it, skipped`); continue; }
    try {
      const price = await connector.getPrice(id, m.broker); const s = await connector.getSymbolSpec(id, m.broker);
      const sp = engineSpec({ s, price, info, brokerSym: m.broker }); if (sp.problem) { out(`${sym}: skipped, ${sp.problem}`); continue; }
      const [m15, h1, h4] = [await history(connector, id, m.broker, 'M15', bars + 300), await history(connector, id, m.broker, 'H1', Math.ceil(bars / 4) + 1000), await history(connector, id, m.broker, 'H4', Math.ceil(bars / 16) + 1000)];
      if (m15.length < 1000) { out(`${sym}: skipped, only ${m15.length} candles of history`); continue; }
      const live = price.ask - price.bid; const data = { M15: m15.map((c) => ({ ...c, spread: c.spread > 0 ? c.spread * sp.point : live })), H1: h1, H4: h4 };
      // Accounts with almost no spread pay a commission instead, which MT5 does not tell. Every trade is charged at least a tenth of a normal candle.
      const a = median(atr(m15, 14).filter((v) => v !== null)); const spread = median(data.M15.map((c) => c.spread)); const slippage = 0.1 * spread + Math.max(0, 0.1 * a - spread) / 2;
      const start = m15[Math.min(300, m15.length - 1)].time; from = Math.min(from, start);
      const res = runBacktest({ symbol: sym, spec: sp.spec, data, config: engineConfigFor(settings.engineConfig, [sym]), mode: used, costs: { slippage }, account: { balance: 10000, leverage: info.leverage || 100 }, risk: { riskPercent: 0.5 }, from: start });
      all.push(...res.trades); out(`${pad(sym, 8)} ${res.trades.length} trades`);
    } catch (e) { out(`${sym}: skipped, ${String((e && e.message) || e).replace(/\d{6,}/g, '***').slice(0, 120)}`); }
  }
  if (!Number.isFinite(from)) { out('RESULT: no price history could be read.'); return []; }
  out(''); out(`From ${new Date(from).toISOString().slice(0, 10)} to ${new Date(now).toISOString().slice(0, 10)}, mode ${used}, costs included`);
  out(`${pad('Strategy', 18)}${num('trades', 5)}${num('won', 5)}${num('result', 8)}`);
  for (const x of engine.STRATEGIES) out(line(x.name, all.filter((t) => t.strategy === x.id)));
  out(line('ALL TOGETHER', all)); out('');
  for (const p of new Set(all.map((t) => t.symbol))) out(line(p, all.filter((t) => t.symbol === p)));
  out(''); out('Result +1.0 = won what one trade risks. News pauses are not included. Past weeks do not promise the next ones.');
  return all;
}
module.exports = { strategyTest, history, verdict };

if (require.main === module) (async () => {
  const { MongoClient } = require('mongodb'); const { pairsOn } = require('./broker-link'); const { DEFAULTS } = require('./settings'); const { createOwnConnector } = require('./mt5-own-connector');
  if (!process.env.MT5_SOCKET) { console.log('RESULT: MT5 is not set up on this server.'); process.exit(0); }
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 }); await client.connect(); const db = client.db();
  const settings = { ...DEFAULTS, ...((await db.collection('settings').findOne({ _id: 'app' })) || {}) };
  const rows = await db.collection('brokerAccounts').find({ status: 'connected' }).sort({ updatedAt: -1 }).toArray(); const account = rows.find((a) => /^own-/.test(String(a.connectorAccountId || '')) && a.info && a.info.accountType === 'demo') || rows.find((a) => /^own-/.test(String(a.connectorAccountId || '')));
  if (!account) console.log('RESULT: no connected MT5 account. Connect one in the app first.');
  else { console.log('Testing on real past prices. This takes a few minutes. No trade is opened.'); await strategyTest({ connector: createOwnConnector({ socketPath: process.env.MT5_SOCKET }), account, settings, pairs: pairsOn(account), mode: ['auto', 'conservative', 'aggressive'].includes(process.argv[2]) ? process.argv[2] : undefined }); }
  await client.close(); process.exit(0);
})().catch((e) => { console.log('RESULT: the test could not run: ' + String(e && e.message).replace(/mongodb(\+srv)?:\/\/\S+/g, '<database>').slice(0, 200)); process.exit(1); });

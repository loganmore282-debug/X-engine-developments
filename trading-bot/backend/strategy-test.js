// "Do the strategies earn or lose?" Plays the last weeks of the broker's REAL prices through the same engine that trades. Started by strategy-test.sh.
// Only reads prices: it opens no trade and changes no setting. Prints no account number, name or key.
'use strict';
const engine = require('../engine/strategyEngine'); const { runBacktest, stats } = require('../engine/backtest'); const { atr } = require('../engine/indicators');
const { engineSpec } = require('./engine-spec'); const { engineConfigFor } = require('./instruments');
const { MODES, modeOf } = require('./modes'); const { compareCare } = require('../engine/care'); const { replay } = require('../engine/growth'); const { compareLook } = require('../engine/evidence'); const { profileOf } = require('../engine/fast');
const FAST_DAYS = { M5: 60, M1: 13 };   // the quick modes read small candles, and MT5 keeps about 70 days (5 minutes) and 14 days (1 minute) of those here
const SWAP = 0.035;   // a careful guess: brokers differ, and one side is often cheaper
const PAGE = 1000; const ENOUGH = 30;
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };

// The newest `want` closed candles, oldest first, read a page at a time.
// MT5 may still be downloading older prices: then it answers with an error or with nothing, so it is asked again before that counts as the end.
async function history(connector, id, sym, tf, want, pauseMs = 4000) {
  let all = []; let before;
  while (all.length < want) {
    let page = []; let error = null;
    for (let i = 0; i < 4 && !page.length; i++) {
      if (i) await new Promise((r) => setTimeout(r, pauseMs)); error = null;
      try { page = (await connector.getCandles(id, sym, tf, { limit: PAGE, before })).filter((c) => !c.forming && (!all.length || c.time < all[0].time)); } catch (e) { error = e; }
    }
    if (!page.length) { if (error && !all.length) throw error; break; } all = [...page, ...all]; before = page[0].time - 1;
  }
  return all.slice(-want);
}

const pad = (s, n) => String(s).padEnd(n); const num = (s, n) => String(s).padStart(n); const r1 = (v) => (v > 0.05 ? '+' : '') + (Math.abs(v) < 0.05 ? 0 : v).toFixed(1);
const MODE_NAMES = Object.fromEntries(MODES.map((m) => [m.id, m.name.toUpperCase()]));   // as the website calls them
const smallest = (mode) => { const p = profileOf(mode); return p && FAST_DAYS[p.frames[2]] ? p.frames[2] : null; };
const isLong = (mode) => { const p = profileOf(mode); return !!p && p.frames[2] === 'H1'; }; const LONG_DAYS = 700;   // swing and trend trades are few and last for days: they need a longer past
/** The candles one mode is replayed on: { bars, data, from }, or null when there are too few. */
function playOf(mode, x) {
  const tf = smallest(mode); const bars = tf ? x.small[tf] : isLong(mode) ? x.long && x.long.H1 : x.data.M15; if (!bars || bars.length < 1000) return null;
  if (isLong(mode)) return { bars, data: x.long, from: bars[400].time }; if (!tf) return { bars, data: x.data, from: x.start };
  const data = { ...x.data, M5: x.small.M5, [tf]: bars }; if (!data.M5) delete data.M5; return { bars, data, from: bars[400].time };
}
// Judged on all trades; to count as earned both halves of the time must be up, because one lucky stretch is not proof.
const verdict = (s, older = 1, newer = 1) => (s.trades < ENOUGH ? 'too few' : Math.abs(s.expectancyR) < 2 * s.standardErrorR ? 'unclear' : s.expectancyR < 0 ? 'LOST' : older > 0 && newer > 0 ? 'EARNED' : 'unclear');
const half = (trades, middle) => { const sum = (l) => l.reduce((x, t) => x + t.r, 0); return [sum(trades.filter((t) => t.openedAt < middle)), sum(trades.filter((t) => t.openedAt >= middle))]; };
// 53 characters at most, so that it fits a phone.
const head = (name) => `${pad(name, 17)}${num('trades', 7)}${num('result', 7)}${num('older', 7)}${num('newer', 7)}`;
const line = (name, trades, middle) => { const s = stats(trades); const [o, n] = half(trades, middle); return s.trades ? `${pad(name, 17)}${num(s.trades, 7)}${num(r1(s.totalR), 7)}${num(r1(o), 7)}${num(r1(n), 7)} ${verdict(s, o, n)}` : `${pad(name, 17)}${num(0, 7)}`; };

/** One pair, ready to be replayed: its details at this broker, the candles with their spread, and careful costs. { problem } when it cannot be. */
async function readPair({ connector, id, sym, broker, info, modes, days, now = Date.now(), pauseMs }) {
  const bars = Math.round(days * 96); const price = await connector.getPrice(id, broker); const s = await connector.getSymbolSpec(id, broker);
  const sp = engineSpec({ s, price, info, brokerSym: broker }); if (sp.problem) return { problem: sp.problem };
  const [m15, h1, h4] = [await history(connector, id, broker, 'M15', bars + 300, pauseMs), await history(connector, id, broker, 'H1', Math.ceil(bars / 4) + 1000, pauseMs), await history(connector, id, broker, 'H4', Math.ceil(bars / 16) + 1000, pauseMs)];
  if (m15.length < 1000) return { problem: `only ${m15.length} candles of history` };
  const live = price.ask - price.bid; const priced = (l) => l.map((c) => ({ ...c, spread: c.spread > 0 ? c.spread * sp.point : live })); const data = { M15: priced(m15), H1: h1, H4: h4 };
  // Accounts with almost no spread pay a commission instead, which MT5 does not tell. Every trade is charged at least a tenth of a normal candle.
  const a = median(atr(m15, 14).filter((v) => v !== null)); const spread = median(data.M15.map((c) => c.spread)); const slippage = 0.1 * spread + Math.max(0, 0.1 * a - spread) / 2;
  const small = {}; for (const tf of new Set(modes.map(smallest).filter(Boolean))) small[tf] = priced(await history(connector, id, broker, tf, Math.round(Math.min(days, FAST_DAYS[tf]) * (tf === 'M1' ? 1440 : 288)) + 400, pauseMs));
  let long; if (modes.some(isLong)) { const n = Math.max(days, LONG_DAYS); const get = (tf, want) => history(connector, id, broker, tf, want, pauseMs); long = { H1: priced(await get('H1', Math.ceil(n * 17.2) + 400)), H4: await get('H4', Math.ceil(n * 4.3) + 400), D1: await get('D1', n + 300) }; if (!long.D1.length) delete long.D1; }
  return { spec: sp.spec, data, small, long, slippage, start: m15[Math.min(300, m15.length - 1)].time };
}

async function strategyTest({ connector, account, settings, pairs, modes, days = 180, out = console.log, now = Date.now(), pauseMs }) {
  const id = account.connectorAccountId; const info = await connector.getAccountInfo(id); const all = {}; const care = {}; let from = Infinity;
  const own = modeOf(account.botSettings, settings); const list = modes || [own]; for (const m of list) all[m] = []; let k = 0; let read = 0; const since = {};
  for (const sym of pairs) {
    k += 1; const m = (account.mapping || {})[sym]; if (!m || m.status !== 'mapped') { out(`${sym}: your broker does not have it, skipped`); continue; }
    try {
      const x = await readPair({ connector, id, sym, broker: m.broker, info, modes: list, days, now, pauseMs }); if (x.problem) { out(`${sym}: skipped, ${x.problem}`); continue; }
      const { spec, slippage, start } = x; from = Math.min(from, start);
      for (const mode of list) {
        const play = playOf(mode, x); if (!play) { out(`${sym}: too few candles, no ${MODE_NAMES[mode]}`); continue; } since[mode] = Math.min(since[mode] || Infinity, play.from);
        const memo = new Map(); const go = (smart, deep) => runBacktest({ smart, deep, memo, symbol: sym, spec, data: play.data, config: engineConfigFor(settings.engineConfig, [sym]), mode, costs: { slippage, swapPerYear: SWAP }, account: { balance: 10000, leverage: info.leverage > 1 ? info.leverage : 100 }, risk: { riskPercent: 0.5 }, from: play.from }).trades; const smart = go(true); const simple = go(false); const deep = go(true, true); (care[mode] = care[mode] || { smart: [], simple: [], deep: [] }).smart.push(...smart); care[mode].simple.push(...simple); care[mode].deep.push(...deep); all[mode].push(...(settings.smartCare === false ? simple : settings.secondLook === false ? smart : deep));
      }
      read += 1; out(`${k} of ${pairs.length}  ${pad(sym, 8)} done, ${Math.round((now - start) / 86400000)} days`); await new Promise((x) => setImmediate(x));
    } catch (e) { out(`${sym}: skipped, ${String((e && e.message) || e).replace(/\d{6,}/g, '***').slice(0, 120)}`); }
  }
  if (!Number.isFinite(from)) { out('RESULT: no price history could be read.'); return []; }
  const lost = []; const mid = (mode) => ((since[mode] || from) + now) / 2; const perDay = (mode) => all[mode].length / Math.max(1, (now - (since[mode] || from)) / 86400000);
  out(''); out(`${new Date(from).toISOString().slice(0, 10)} to ${new Date(now).toISOString().slice(0, 10)}, costs included`);
  for (const mode of list) {
    const middle = mid(mode); out(''); out(head(MODE_NAMES[mode] + (mode === own ? ' (yours)' : '')));
    for (const x of engine.STRATEGIES) { const t = all[mode].filter((y) => y.strategy === x.id); out(line(x.name, t, middle)); if (mode === own && t.length && verdict(stats(t), ...half(t, middle)) === 'LOST') lost.push(x.name); }
    out(line('ALL TOGETHER', all[mode], middle)); out(`About ${perDay(mode).toFixed(1)} trades a day over ${Math.round((now - (since[mode] || from)) / 86400000)} days.`);
    if (care[mode]) { const c = compareCare(care[mode].smart, care[mode].simple); if (c.trades > 1) out(`Trade care: ${c.difference >= 0 ? '+' : ''}${c.difference.toFixed(3)} a trade, give or take ${(2 * c.error).toFixed(3)}`); const l = compareLook(care[mode].smart, care[mode].deep, compareCare); const f = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`; if (l.left) out(`Second look: kept ${l.kept} (${f(l.keptAverage)}), left ${l.left} (${f(l.leftAverage)})`);
      if (all[mode].length > 1) { const list_ = all[mode].map((x) => ({ r: x.r, openedAt: x.openedAt, closedAt: x.closedAt, strong: x.points >= 3 })); const show = (n, g) => out(`${n} ${g.percent >= 0 ? '+' : ''}${g.percent.toFixed(1)}%, worst fall ${g.worstFall.toFixed(1)}%`); show('Growth plan:', replay(list_)); show('Fixed size: ', replay(list_, { plan: false })); } }
  }
  const shown = list.includes(own) ? own : list[0]; const mine = all[shown]; const middle = mid(shown); out(''); out(head('PAIRS')); for (const p of new Set(mine.map((t) => t.symbol))) out(line(p, mine.filter((t) => t.symbol === p), middle));
  out(''); out('+1.0 = won what one trade risks.'); out('older, newer = first and second half of the time.'); out('Live it looks more often, so it trades more.'); out('News pauses are not included.'); out('The past does not promise the future.');
  if (read < pairs.length) out(`Only ${read} of ${pairs.length} pairs could be read.`);
  if (lost.length) out(`RESULT: lost clearly in your mode: ${lost.join(', ')}`); else out('RESULT: no strategy lost clearly in your mode.');
  return all;
}
module.exports = { strategyTest, history, verdict, readPair, playOf, SWAP, median };

if (require.main === module) (async () => {
  const { MongoClient } = require('mongodb'); const { pairsOn } = require('./broker-link'); const { DEFAULTS } = require('./settings'); const { createOwnConnector } = require('./mt5-own-connector');
  if (!process.env.MT5_SOCKET) { console.log('RESULT: MT5 is not set up on this server.'); process.exit(0); }
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 }); await client.connect(); const db = client.db();
  const settings = { ...DEFAULTS, ...((await db.collection('settings').findOne({ _id: 'app' })) || {}) };
  const find = async () => { const rows = await db.collection('brokerAccounts').find({ status: 'connected', connectorAccountId: /^own-/ }).sort({ updatedAt: -1 }).toArray(); return rows.find((a) => a.info && a.info.accountType === 'demo') || rows[0]; };
  let account = await find(); if (!account) console.log('Waiting for the MT5 account to connect...');
  for (let i = 0; i < 40 && !account; i++) { await new Promise((r) => setTimeout(r, 10000)); account = await find(); }   // it reconnects by itself after an update
  if (!account) console.log('RESULT: no connected MT5 account. Connect one in the app first.');
  else { console.log('Testing on real past prices. No trade is opened.'); await strategyTest({ connector: createOwnConnector({ socketPath: process.env.MT5_SOCKET }), account, settings, pairs: pairsOn(account), modes: MODES.map((m) => m.id), days: Math.min(200, Math.max(20, Number(process.argv[2]) || 180)) }); }
  await client.close(); process.exit(0);
})().catch((e) => { console.log('RESULT: the test could not run: ' + String(e && e.message).replace(/mongodb(\+srv)?:\/\/\S+/g, '<database>').slice(0, 200)); process.exit(1); });

'use strict';
/**
 * The test bench: real past prices, realistic costs, the same engine that trades live (engine/backtest.js).
 *   PRICES=<folder made by prepare.py> node research/lab.js <mode> [learn|check] [pairs] [days]
 * "exam" needs EXAM=yes and is opened ONCE, by whoever decides at the end: every look at it makes it worth less.
 */
const fs = require('fs'); const path = require('path');
const { runBacktest } = require('../engine/backtest'); const { profileOf } = require('../engine/fast'); const { aggregate } = require('../engine/candles');
const PRICES = process.env.PRICES || ''; const DAY = 86400000;

// Raw-spread account: almost no spread, 7 dollars a lot for opening and closing. spread and slip (per fill) in price units, for normal hours.
const jpy = (spread) => ({ digits: 3, contract: 100000, rate: (x) => 1 / x, spread, slip: 0.001, fee: 7 }); const usd = (spread, rate = () => 1) => ({ digits: 5, contract: 100000, rate, spread, slip: 0.00001, fee: 7 });
const COSTS = {
  EURUSD: usd(0.00001), GBPUSD: usd(0.00003), AUDUSD: usd(0.00002), USDCAD: usd(0.00003, (x) => 1 / x), USDCHF: usd(0.00003, (x) => 1 / x), EURGBP: usd(0.00003, () => 1.3), EURCHF: usd(0.00005, () => 1.05),
  USDJPY: jpy(0.002), EURJPY: jpy(0.004), GBPJPY: jpy(0.007), AUDJPY: jpy(0.005),
  XAUUSD: { digits: 2, contract: 100, rate: () => 1, spread: 0.08, slip: 0.03, fee: 7 }, US30: { digits: 1, contract: 1, rate: () => 1, spread: 1.5, slip: 0.4, fee: 0.5 }, NAS100: { digits: 1, contract: 1, rate: () => 1, spread: 0.9, slip: 0.2, fee: 0.5 },
};
const CCY = { XAUUSD: ['XAU', 'USD'], US30: ['USD'], NAS100: ['USD'] };
/** The rate that turns profit into dollars is taken once, from the middle of the prices: results are in R, where it cancels out except for the fee. */
function specOf(sym, price) {
  const c = COSTS[sym]; const tickSize = Number((10 ** -c.digits).toFixed(c.digits)); const yen = c.digits === 3; const toUsd = yen ? 1 / (sym === 'USDJPY' ? price : price > 150 ? 160 : price > 130 ? 115 : 105) : c.rate(price);
  return { digits: c.digits, tickSize, tickValue: tickSize * c.contract * toUsd, contractSize: c.contract, minLot: 0.01, maxLot: 200, lotStep: 0.01, accountCurrency: 'USD', currencies: CCY[sym] || [sym.slice(0, 3), sym.slice(3)] };
}
const cache = new Map();
function read(part, sym, tf) {
  if (part === 'exam' && process.env.EXAM !== 'yes') throw new Error('the exam prices are locked');
  const f = path.join(PRICES, part, `${sym}.${tf}.bin`); if (cache.has(f)) return cache.get(f); if (!fs.existsSync(f)) return null;
  const b = fs.readFileSync(f); const n = b.length / 40; const v = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + n * 40)); const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = { time: v[5 * i], open: v[5 * i + 1], high: v[5 * i + 2], low: v[5 * i + 3], close: v[5 * i + 4] };
  cache.set(f, out); return out;
}
const pairsOf = (tf, part = 'learn') => fs.readdirSync(path.join(PRICES, part)).filter((f) => f.endsWith(`.${tf}.bin`)).map((f) => f.split('.')[0]);
const WARM = { M15: 90 * DAY, M1: 20 * DAY };

/** Candles for a mode. The quick modes are looked at once per closed trigger candle (5 minutes, scalper 1 minute), so live they trade somewhat more. */
function load(mode, sym, part = 'learn') {
  const p = profileOf(mode); const base = p && ['M1', 'M5'].includes(p.frames[2]) ? 'M1' : 'M15'; let fine = read(part, sym, base); if (!fine) return null;
  const daily = p && p.frames[0] === 'D1'; if (daily && part !== 'learn') { for (const q of part === 'exam' ? ['check', 'learn'] : ['learn']) fine = [...read(q, sym, base).filter((c) => c.time < fine[0].time), ...fine]; }   // the 200-day average needs a year of earlier prices
  const tf = p ? p.frames[2] : 'M15'; const data = { [tf]: tf === base ? fine : aggregate(fine, tf) };
  for (const k of ['M5', 'M15', 'H1', 'H4', 'D1']) if (!data[k] && !(base === 'M15' && k === 'M5')) data[k] = aggregate(fine, k);
  return { data, from: daily && part !== 'learn' ? read(part, sym, base)[0].time + WARM[base] : fine[0].time + (daily ? 320 * DAY : WARM[base]), to: fine[fine.length - 1].time, spec: specOf(sym, fine[fine.length >> 1].close) };
}
/** One pair, one mode. o: anything runBacktest takes (config, free, smart, deep, from, to ...); cost: 1 = normal costs, 0 = none, 2 = double. */
function run(mode, sym, part = 'learn', { cost = 1, days, ...o } = {}) {
  const x = load(mode, sym, part); if (!x) return null; const c = COSTS[sym]; const from = o.from || (days ? Math.max(x.from, x.to - days * DAY) : x.from);
  // Spreads are several times wider around the daily changeover of the banks.
  const spread = (k) => { const h = (k.time / 3600000) % 24; return cost * c.spread * (h >= 20.75 && h < 23 ? 5 : 1); };
  // A very large account, so that lot sizes never refuse or change a trade: with 10 dollars a trade 70 percent of the gold trades vanished silently.
  const r = runBacktest({ smart: true, deep: !o.free,   // live, the second look is skipped when there are no limits
     symbol: sym, mode, spec: { ...x.spec, commissionPerLot: cost * c.fee }, data: x.data, costs: { spread, slippage: cost * c.slip, commissionPerLot: cost * c.fee, swapPerYear: cost * 0.035 }, account: { balance: 1e7, leverage: 200000 }, risk: { riskPercent: 0.1 }, ...o, from });
  const trades = r.trades.filter((t) => t.exitReason !== 'end_of_data'); return { ...r, trades, days: ((o.to || x.to) - from) / DAY };
}
const sum = (a) => a.reduce((x, y) => x + y, 0);
/** Average R with its uncertainty. Trades of one day hang together, so whole days are what is counted, not trades. */
function score(trades) {
  const n = trades.length; if (!n) return { n: 0, avg: null, err: null, t: null, win: null, pf: null, worst: null }; const avg = sum(trades.map((t) => t.r)) / n; const day = new Map();
  for (const t of trades) { const k = Math.floor(t.openedAt / DAY); day.set(k, (day.get(k) || 0) + t.r - avg); }
  const err = Math.sqrt(sum([...day.values()].map((v) => v * v))) / n; const up = sum(trades.filter((t) => t.r > 0).map((t) => t.r)); const down = -sum(trades.filter((t) => t.r < 0).map((t) => t.r));
  let eq = 0; let peak = 0; let worst = 0; for (const t of [...trades].sort((a, b) => a.closedAt - b.closedAt)) { eq += t.r; peak = Math.max(peak, eq); worst = Math.max(worst, peak - eq); }
  return { n, avg, err, t: err ? avg / err : null, win: trades.filter((t) => t.r > 0).length / n, pf: down ? up / down : null, worst };
}
const f = (v, d = 3) => (v === null || v === undefined ? '-' : (v >= 0 ? '+' : '') + v.toFixed(d));
const line = (name, trades, days) => { const s = score(trades); return `${String(name).padEnd(26)} ${String(s.n).padStart(6)} trades ${days ? (s.n / days).toFixed(1).padStart(5) + '/day' : ''}  avg ${f(s.avg)} R  +/- ${s.err === null ? '-' : (2 * s.err).toFixed(3)}  t ${f(s.t, 1).padStart(5)}  win ${s.win === null ? '-' : Math.round(100 * s.win)}%  pf ${s.pf === null ? '-' : s.pf.toFixed(2)}`; };
const by = (trades, key) => { const m = new Map(); for (const t of trades) { const k = key(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); } return [...m.entries()].sort((a, b) => b[1].length - a[1].length); };
module.exports = { run, load, read, score, line, by, pairsOf, specOf, COSTS, DAY, WARM };

if (require.main === module) {
  const [mode, part = 'learn', only, days] = process.argv.slice(2); const list = only && only !== 'all' ? only.split(',') : pairsOf(profileOf(mode) && ['M1', 'M5'].includes(profileOf(mode).frames[2]) ? 'M1' : 'M15', part); const all = []; let span = 0; const t0 = Date.now();
  for (const sym of list) { const r = run(mode, sym, part, { free: process.env.FREE === '1', cost: Number(process.env.COST || 1), days: days ? Number(days) : undefined }); if (!r) continue; span = Math.max(span, r.days); all.push(...r.trades); console.log(line(sym, r.trades, r.days)); }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(all));
  console.log(line('ALL', all, span)); for (const [k, l] of by(all, (t) => t.strategy)) console.log(line('  ' + k, l)); console.log(`${Math.round((Date.now() - t0) / 1000)} s`);
}

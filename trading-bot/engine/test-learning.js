#!/usr/bin/env node
/** Learning from results: finds planted differences, keeps quiet about luck, never sees the future. */
'use strict';
const L = require('./learning'); const E = require('./strategyEngine'); const B = require('./backtest'); const sim = require('./sim.testlib'); const { EXAMPLE_SPECS: S } = require('./symbolSpecs');
const { ck, end } = sim.checker(); const STR = ['trend', 'range', 'quick', 'zone', 'sweep', 'burst']; const PAIRS = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'US30', 'BTCUSD', 'EURCAD', 'AUDUSD'];
const H = 3600000; const T = Date.UTC(2026, 0, 5);
// Trades with a known truth: `edge` 0 = every kind of trade is the same.
function made(seed, n, edge) {
  const r = sim.rng(seed); return Array.from({ length: n }, (_, i) => { const s = STR[Math.floor(r() * 6)]; const p = PAIRS[Math.floor(r() * 8)]; const v = Math.round((r() * 2 - 1) * 10) / 10; const mu = -0.06 + edge * ((s === 'zone' ? 0.15 : s === 'trend' ? -0.2 : 0) + (p === 'XAUUSD' ? 0.12 : p === 'EURCAD' ? -0.15 : 0) + 0.12 * v);
    return { f: { [`s:${s}`]: 1, [`p:${p}`]: 1, 'm:crossMarket': v }, r: r() < (1 + mu) / 2.5 ? 1.5 : -1, openedAt: T + i * H, closedAt: T + i * H + H / 2 }; });
}
const avg = (l) => l.reduce((a, t) => a + t.r, 0) / l.length;
{ let better = 0; let trust = 0; let noise = 0; const n = 12;
  for (let k = 1; k <= n; k++) { const all = made(k, 2500, 1.3); const m = L.train(all.slice(0, 1800)); const next = all.slice(1800); if (m.trusted) { trust++; if (avg(next.filter((t) => !L.judge(m, t.f).skip)) > avg(next)) better++; } if (L.train(made(100 + k, 1000, 0)).trusted) noise++; }
  ck(trust >= 9 && better >= trust - 1, `a real difference is found and helps on trades that came later (${trust} of ${n} found, ${better} helped)`); ck(noise <= 4, `differences that are only luck are mostly not believed (${noise} of ${n})`); }
{ const all = made(3, 1800, 1.6); const m = L.train(all, { now: 5 }); const o = L.standouts(m, 's'); ck(m.trusted && o.good.includes('zone') && o.weak[0] === 'trend' && L.standouts(m, 'p').weak.includes('EURCAD'), 'it can name what did better and worse');
  const shares = all.map((t) => L.judge(m, t.f)); const out = shares.filter((x) => x.skip).length / all.length; ck(out > 0.2 && out < 0.45 && shares.some((x) => x.grade === 'strong') && shares.some((x) => x.grade === 'fair'), `it leaves out about a third at most, never everything (${Math.round(100 * out)} percent)`);
  ck(m.picked.average > m.skipped.average && m.picked.trades + m.skipped.trades <= 0.6 * all.length + 3, 'its record counts only trades it had not learned from');
  ck(JSON.stringify(L.train(all, { now: 5 })) === JSON.stringify(m), 'the same trades give the same record'); const none = { skip: false, grade: null, expected: null };
  ck([null, { ...m, trusted: false }, { ...m, version: 0 }].every((x) => JSON.stringify(L.judge(x, all[0].f)) === JSON.stringify(none)) && !L.judge(m, null).skip, 'without a proven record there is no opinion'); ck(!L.judge(m, { 's:never_seen': 1 }).skip || m.base < m.cuts.weak, 'an unknown kind of trade is judged by the average only'); }
{ // what an unfinished or later trade did must not leak into the past
  const all = made(5, 600, 0).map((t, i) => ({ ...t, r: i < 240 ? 0.1 : t.r, closedAt: i < 240 ? T + 1e4 * H : t.closedAt })); const m = L.train(all); ck(m.picked.trades + m.skipped.trades < 360, 'a trade counts as known only after it has closed');
  ck(L.train(made(1, 99, 2)).why === 'too_few' && !L.train([]).trusted && L.train([null, { r: 1 }, { f: {}, r: NaN, openedAt: 1 }]).trades === 0, 'few or broken records teach nothing'); }
{ const good = made(9, 900, 0).map((t) => ({ ...t, r: 0.5 + (t.f['s:zone'] ? 0.5 : 0) })); const m = L.train(good); ck(good.every((t) => !L.judge(m, t.f).skip), 'a kind of trade that earns is never left out, even if others earn more'); }
{ // the facts are seen from the side of the trade
  const d = { side: 'buy', strategy: 'zone', entry: 1.1, sl: 1.099, regime: { state: 'trending' }, htf: { bias: 'up' }, confluence: { passed: 3 }, agree: ['trend'] }; const ctx = { ok: true, modules: { trendMap: { vote: 0.6 }, levels: { vote: null }, candles: { vote: 0 }, volatility: { vote: 0.5, atrPercentile: 75 } } }; const q = { symbol: 'EURUSD', context: ctx, now: Date.UTC(2026, 0, 5, 13), spread: 0.0001, spec: S.EURUSD };
  const a = L.featuresOf({ ...q, decision: d }); const b = L.featuresOf({ ...q, decision: { ...d, side: 'sell', sl: 1.101 } }); ck(a['m:trendMap'] === 0.6 && b['m:trendMap'] === -0.6 && a.with === 1 && b.with === -1 && a['t:both'] === 1 && a['s:zone'] === 1 && a['c:USD'] === 1 && a.busy === 0.5 && !('m:levels' in a) && !('m:candles' in a), 'votes count for or against the trade, whichever side it is on');
  const dear = L.featuresOf({ ...q, decision: d, spec: { ...S.EURUSD, commissionPerLot: 7 } }); ck(dear.cost > a.cost && Object.values(a).every((v) => Math.abs(v) <= 1), 'commission is part of the costs, and no fact is out of proportion'); }
{ // a replay hands every signal over and keeps what comes back
  const m5 = sim.walk5({ n: 3000, seed: 4 }); let calls = 0; const o = { symbol: 'EURUSD', spec: S.EURUSD, data: { M5: m5 }, mode: 'turbo', costs: { spread: 0.00002 } }; const plain = B.runBacktest(o);
  const r = B.runBacktest({ ...o, describe: ({ decision, candles, now, spread }) => { calls++; const c = Object.values(candles).every((l) => l.every((x) => x.time < now)); return L.featuresOf({ symbol: 'EURUSD', decision, context: E.describeMarket({ symbol: 'EURUSD', spec: S.EURUSD, candles, now }), now, spread, spec: S.EURUSD, past: c }); } });
  ck(calls >= r.trades.length && r.trades.length > 5 && r.trades.every((t) => t.facts && t.facts['p:EURUSD'] === 1 && Object.keys(t.facts).some((k) => k.startsWith('m:'))), `every replayed trade carries its facts (${r.trades.length} trades)`); ck(JSON.stringify(r.trades.map(({ facts, ...t }) => t)) === JSON.stringify(plain.trades), 'describing a trade changes nothing about it'); }
end('learning');

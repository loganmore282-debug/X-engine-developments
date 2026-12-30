#!/usr/bin/env node
/** Signal strength, early entries, and the person's own time for a trade. */
'use strict';
const E = require('./strategyEngine'); const { strengthOf, earlyEntry, FULL } = require('./strength'); const { validateConfig } = require('./config'); const { freeConfig } = require('./fast');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const cfg = validateConfig({}).config; const MIN = 60000; const spec = { digits: 5, tickSize: 0.00001, tickValue: 1, contractSize: 100000, minLot: 0.01, maxLot: 100, lotStep: 0.01, commissionPerLot: 7, currencies: ['EUR', 'USD'] };
const now = Date.UTC(2026, 5, 10, 13, 0); const TF = { M1: MIN, M5: 5 * MIN, M15: 15 * MIN, H1: 60 * MIN, H4: 240 * MIN, D1: 1440 * MIN };
let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
function walk(tf, drift, at = now, n = 500) { const ms = TF[tf]; const size = 0.0001 * Math.sqrt(ms / MIN); let p = 1.1 - drift * size * n; const end = Math.floor(at / ms) * ms; return Array.from({ length: n }, (_, i) => { const o = p; p += drift * size + rnd() * size; return { time: end - (n - i) * ms, open: o, close: p, high: Math.max(o, p) + 0.3 * size, low: Math.min(o, p) - 0.3 * size, volume: 1 }; }); }
const ask = (mode, drift, o = {}) => { const at = o.now || now; const f = E.profileOf(mode).frames; return E.analyzeSymbol({ symbol: 'EURUSD', spec, candles: Object.fromEntries(f.map((k) => [k, walk(k, drift, at)])), now: at, spread: 0.00001, config: cfg, mode, free: true, ...o }); };
const styles = ['scalp', 'day', 'swing', 'reversion', 'follow'];
for (const m of styles) {
  const fee = m === 'day' ? { spread: 0, spec: { ...spec, commissionPerLot: 1 } } : {};   // this pretend market moves little: at the usual commission day trading leaves it alone
  const up = ask(m, 0.25, { enterFrom: 1, ...fee }); const down = ask(m, -0.25, { enterFrom: 1, ...fee }); const s = (d) => (d.side === 'buy' ? 1 : -1);
  ck([up, down].every((d) => d.decision === 'enter' && d.strength > 0 && s(d) * (d.entry - d.sl) > 0 && s(d) * (d.tp - d.entry) > 0 && d.signalId), `${m}: from 1 percent on there is always an entry with a stop-loss and a target (${up.strength}, ${down.strength})`);
  if (m !== 'reversion' && up.early && down.early) ck(up.side === 'buy' && down.side === 'sell', `${m}: it goes the way the price leans`);
}
let same = true; let waits = 0; for (let i = 0; i < 30; i++) for (const m of styles) { const a = ask(m, rnd() * 0.3); same = same && (a.decision === 'enter') === (a.strength >= FULL) && a.strength >= 0 && a.strength <= 100 && !a.early; if (a.decision !== 'enter') waits++; } ck(same && waits > 20, '70 percent and more is exactly the style\'s own signal, and by default nothing is entered early');
let seen = 0; for (let i = 0; i < 40; i++) { const d = ask('swing', rnd() * 0.4, { enterFrom: 40 }); if (d.early) { seen++; if (d.strength < 40 || d.strength >= 70 || d.blockedBy.length || d.evidence.strong) same = false; } } ck(same && seen > 0, `an early entry has at least the chosen percentage (${seen})`);
{ let yes = 0; let no = 0; let good = true; for (let i = 0; i < 60; i++) { const d = ask('swing', rnd() * 0.4, { enterFrom: 35 }); if (d.strength >= 35 && d.strength < 70) { if (d.promising) { yes++; good = good && d.decision === 'enter'; } else { no++; good = good && d.decision === 'wait' && d.blockedBy.includes('not_promising'); } } } ck(good && yes > 0 && no > 0, `in the yellow only a promising chart is traded (${yes} yes, ${no} no)`); }
ck(ask('day', 0.25, { enterFrom: 1, free: false }).early === undefined, 'an account that keeps its limits never enters early');
{ const d = ask('day', 0.25, { enterFrom: 1 }); ck(d.decision === 'wait' && d.blockedBy[0] === 'costs_too_high', 'day: an early entry that is too dear is refused, and says so'); }
const late = ask('day', 0.25, { enterFrom: 1, now: Date.UTC(2026, 5, 10, 21, 30) }); const news = ask('day', 0.25, { enterFrom: 1, newsEvents: [{ time: now + 10 * MIN, currency: 'USD', impact: 'high', title: 'x' }] }); const wide = ask('day', 0.25, { enterFrom: 1, spread: 0.05 }); const none = E.analyzeSymbol({ symbol: 'EURUSD', spec, candles: {}, now, spread: 0, config: cfg, mode: 'day', free: true, enterFrom: 1 });
ck([late, news, wide, none].every((d) => d.decision === 'wait' && d.strength === 0), `not in the rollover hour, around news, with a wide spread or without prices (${[late, news, wide, none].map((d) => d.blockedBy[0])})`);
{ // Scalping asks for the 5-minute, 15-minute and 1-hour charts to agree
  const { trendSide } = require('./strength'); const { makeFrame, aggregate } = require('./candles'); const T = Date.UTC(2026, 0, 5); const n = 160 * 12; const path = (f) => Array.from({ length: n }, (_, i) => { const o = f(i); const c = f(i + 1); return { time: T + i * 5 * MIN, open: o, close: c, high: Math.max(o, c) + 0.0002, low: Math.min(o, c) - 0.0002 }; });
  const tell = (f) => { const c = path(f); return trendSide({ setup: makeFrame('M5', c.slice(-400), cfg), higher: makeFrame('M15', aggregate(c, 'M15').slice(-400), cfg) }, T + n * 5 * MIN, cfg); };
  const up = (i) => 1.1 + i * 0.00005; const dip = (i) => up(Math.min(i, n - 12)) - Math.max(0, i - n + 12) * 0.0003;
  ck(tell(up) === 'buy' && tell((i) => 2.2 - up(i)) === 'sell', 'all three charts point one way: that is the trend'); ck(tell(dip) === null, 'the small chart falls inside a rise: no agreement'); ck(tell(() => 1.1) === null, 'a flat market has no trend');
  // ADX and ATR: a market with no trend, or one that has gone to sleep, is left alone
  const { tooCalm } = require('./strength'); const lim = { adx: 15, atr: 0.6 }; const m15 = (g, h) => Array.from({ length: 300 }, (_, i) => { const o = g(i); const c2 = g(i + 1); return { time: T + i * 15 * MIN, open: o, close: c2, high: Math.max(o, c2) + h(i), low: Math.min(o, c2) - h(i) }; }); const calm = (g, h) => tooCalm({ higher: makeFrame('M15', m15(g, h), cfg) }, lim);
  const rise = (i) => 1.1 + i * 0.0003; const even = () => 0.0002; ck(calm(rise, even) === '' && calm((i) => 1.1 + (i % 2) * 0.0003, even) === 'weak_trend', 'a clear trend may be scalped, going to and fro may not (ADX)'); ck(calm((i) => (i < 270 ? rise(i) : rise(270) + (i - 270) * 0.00002), (i) => (i < 270 ? 0.0002 : 0.00001)) === 'too_quiet', 'far less movement than usual: too quiet (ATR)');
  const c = path(up); ck(trendSide({ setup: makeFrame('M5', c.slice(-400), cfg), higher: makeFrame('M15', aggregate(c, 'M15').slice(-60), cfg) }, T + n * 5 * MIN, cfg) === null, 'too few candles for the 1-hour chart: unknown, so no trade');
}
ck(strengthOf({ decision: 'enter', confluence: { passed: 4 }, side: 'buy' }, null, 'day').percent === 100, 'all four signals: 100 percent');
const dear = earlyEntry({ out: { symbol: 'X', strength: 40, reasons: [], trigger: { time: 1 } }, side: 'buy', close: 1.1, spread: 0.0003, atr: 0.0001, spec, cfg: freeConfig(cfg, 'scalp') }); ck(dear.entry - dear.sl > 0.0011 && dear.entry - dear.sl < 0.00125, 'dear to trade: the stop goes as far as the style allows, no further');
// time
const pos = { symbol: 'EURUSD', side: 'buy', entry: 1.1, sl: 1.09, initialSl: 1.09, tp: 1.12, lots: 0.1, openedAt: now, mode: 'scalp', commissionPrice: 0.00007 };
const at = (sec, bid, o = {}) => (E.manageOpenTrade({ position: { ...pos, ...o }, candles: walk('M1', 0, now + sec * 1000), timeframe: o.tf || 'M1', config: cfg, now: now + sec * 1000, price: { bid, ask: bid + 0.00001 }, spec, spread: 0.00001 }).find((x) => x.type === 'close') || {});
ck(!at(9, 1.1005, { seconds: 10 }).code && at(10, 1.1005, { seconds: 10 }).code === 'max_time' && at(1860, 1.1005).code === 'max_time' && !at(600, 1.1005).code, 'ten seconds when chosen, half an hour otherwise'); ck(!at(600, 1.0995, { seconds: 10 }).code && at(10, 1.0995, { seconds: 10, wait: false }).code === 'max_time', 'a losing trade waits, or is closed on time when waiting is switched off');
ck(!at(3000, 1.1005, { mode: 'day', seconds: 3600, tf: 'M5' }).code && /2 hours|60 minutes/.test(at(3600, 1.1005, { mode: 'day', seconds: 3600 }).reason), 'the other styles have their own time too');
ck(at(8 * 3600, 1.0995, { mode: 'day', wait: false }).code === 'day_end' && !at(8 * 3600, 1.0995, { mode: 'day' }).code && !at(8 * 3600, 1.0995, { mode: 'day', seconds: 86400 }).code, 'a chosen day lasts over the night');
console.log(bad ? bad + ' check(s) failed' : 'all strength checks pass'); process.exit(bad ? 1 : 0);

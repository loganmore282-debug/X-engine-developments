#!/usr/bin/env node
/** Trend, liquidity and momentum scalping on charts drawn by hand: each pattern is found, and the same chart with one part missing is not. */
'use strict';
const { evaluateTrendScalp, evaluateLiquidityScalp, evaluateMomentumScalp } = require('./strategies/scalps'); const { STRATEGIES } = require('./strategies'); const { makeFrame } = require('./candles'); const cfg = require('./config').validateConfig({}).config;
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); }; const T = Date.UTC(2026, 0, 5, 9); const MIN = 60000;
const frame = (list, tf = 'M1') => makeFrame(tf, list.map(([open, high, low, close], i) => ({ time: T + i * MIN, open, high, low, close })), cfg);
const flip = (l) => l.map(([o, h, lo, c]) => [200 - o, 200 - lo, 200 - h, 200 - c]);   // the same chart upside down
const both = (name, f, list, want = true) => { const a = f({ trigger: frame(list), setup: frame(list, 'M5') }); const b = f({ trigger: frame(flip(list)), setup: frame(flip(list), 'M5') }); const ok = (x, side) => (want ? !!x && x.side === side && x.setup.ok : !x || !x.setup.ok); ck(ok(a, 'buy') && ok(b, 'sell'), name + (want ? '' : ': no trade')); return a; };
const bar = (o, c, w = 0.2) => [o, Math.max(o, c) + w, Math.min(o, c) - w, c];

// EMA 9, 21, 50
const rise = Array.from({ length: 100 }, (_, i) => bar(100 + i * 0.1, 100.1 + i * 0.1)); const top = 110; const dip = [bar(top, top - 0.3), bar(top - 0.3, top - 0.6), bar(top - 0.6, top - 0.1, 0.05)];
{ const a = both('trend: the averages are in order, price dips to them and turns', evaluateTrendScalp, [...rise, ...dip]); ck(a && a.extreme < top - 0.6 && a.candle.ok, 'the stop goes behind the dip, the candle confirms');
  both('trend: price never came back to the averages', evaluateTrendScalp, [...rise, bar(top, top + 0.8), bar(top + 0.8, top + 1.6), bar(top + 1.6, top + 2.4), bar(top + 2.4, top + 3.2), bar(top + 3.2, top + 4)], false);
  both('trend: averages not in order after a deep fall', evaluateTrendScalp, [...rise, ...Array.from({ length: 12 }, (_, i) => bar(top - i * 0.5, top - 0.5 - i * 0.5)), bar(top - 6, top - 4, 0.05)], false); }

// liquidity sweep, break of structure, fair value gap
const calm = Array.from({ length: 60 }, (_, i) => { const w = [0, 0.3, 0.6, 0.3, 0, -0.3, -0.6, -0.3]; return bar(100 + w[i % 8], 100 + w[(i + 1) % 8], 0.1); });   // lows near 99.3, highs near 100.7
const start = calm[calm.length - 1][3]; const sweep = [[start, start + 0.05, 98.9, 99.6]]; const go = [bar(99.6, 99.9, 0.1), bar(99.9, 101.2, 0.05), bar(101.2, 101.5, 0.05)];
{ const a = both('liquidity: sweep, break of structure and an open gap', evaluateLiquidityScalp, [...calm, ...sweep, ...go]); ck(a && a.extreme === 98.9, 'the stop goes behind the sweep');
  both('liquidity: the low was not swept', evaluateLiquidityScalp, [...calm, [start, start + 0.05, 99.45, 99.6], ...go], false);
  both('liquidity: swept, but no break of structure', evaluateLiquidityScalp, [...calm, ...sweep, bar(99.6, 99.9, 0.1), bar(99.9, 100.3, 0.05), bar(100.3, 100.4, 0.05)], false);
  both('liquidity: broken in small steps, without a gap', evaluateLiquidityScalp, [...calm, ...sweep, ...Array.from({ length: 9 }, (_, i) => bar(99.6 + i * 0.16, 99.76 + i * 0.16, 0.12))], false);
  both('liquidity: price fell back below the sweep', evaluateLiquidityScalp, [...calm, ...sweep, bar(99.6, 99, 0.3), bar(99, 101.2, 0.05), bar(101.2, 101.5, 0.05)].map((x, i) => (i === 61 ? [99.6, 99.7, 98.5, 99] : x)), false);
  both('liquidity: price has already run far from the gap', evaluateLiquidityScalp, [...calm, ...sweep, ...go, bar(101.5, 103, 0.05), bar(103, 104.5, 0.05)], false); }

// RSI 14 and MACD 12, 26, 9
const flat = Array.from({ length: 80 }, (_, i) => bar(100 + (i % 2) * 0.1, 100 + ((i + 1) % 2) * 0.1)); const slide = Array.from({ length: 10 }, (_, i) => bar(100 - i * 0.05, 99.95 - i * 0.05));
{ const turn = [...flat, ...slide, bar(99.5, 99.8), bar(99.8, 100.2)]; const a = evaluateMomentumScalp({ trigger: frame(turn), setup: frame(rise, 'M5') }); const f = frame(turn);
  ck(a && a.side === 'buy' && a.setup.ok && f.rsi()[f.last] > 50 && f.macd().hist[f.last] > 0, `momentum: the MACD crosses up and RSI is above 50 (${a && a.setup.detail})`);
  const b = evaluateMomentumScalp({ trigger: frame(flip(turn)), setup: frame(flip(rise), 'M5') }); ck(b && b.side === 'sell' && b.setup.ok, 'and the same downwards');
  const c = evaluateMomentumScalp({ trigger: frame(turn), setup: frame(flip(rise), 'M5') }); ck(c && !c.setup.ok, 'momentum: the 5-minute RSI says the opposite: no trade');
  ck(evaluateMomentumScalp({ trigger: frame(rise), setup: frame(rise, 'M5') }) === null, 'momentum: the MACD did not cross just now: no trade'); }
const three = STRATEGIES.filter((x) => /_scalp$/.test(x.id)); ck(three.length === 3 && three.every((x) => x.modes.join() === 'scalp'), 'all three run only in Scalping');
ck([evaluateTrendScalp, evaluateLiquidityScalp, evaluateMomentumScalp].every((f) => f({ trigger: frame(calm.slice(0, 20)), setup: frame(calm.slice(0, 20)) }) === null), 'too few candles: no opinion');
console.log(bad ? `\n${bad} FAILED` : '\nall scalping strategy checks pass'); process.exit(bad ? 1 : 0);

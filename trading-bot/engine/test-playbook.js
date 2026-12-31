#!/usr/bin/env node
/** Scalping reads the market first, picks only strategies made for it, and never trades on one indicator. */
'use strict';
const P = require('./playbook'); const { makeFrame, aggregate } = require('./candles'); const { classifyRegime } = require('./regime'); const E = require('./strategyEngine'); const { STRATEGIES } = require('./strategies'); const { fastConfig } = require('./fast');
const cfg = fastConfig(require('./config').validateConfig({}).config, 'scalp'); let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const MIN = 60000; const T = Date.UTC(2026, 0, 5); const N = 6000; const now = T + N * MIN; let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
const chart = (f, wick = 0.0001, volume = () => 100) => Array.from({ length: N }, (_, i) => { const o = f(i); const c = f(i + 1); return { time: T + i * MIN, open: o, close: c, high: Math.max(o, c) + wick, low: Math.min(o, c) - wick, volume: volume(i) }; });
const framesOf = (m1) => ({ trigger: makeFrame('M1', m1.slice(-400), cfg), setup: makeFrame('M5', aggregate(m1, 'M5').slice(-400), cfg), higher: makeFrame('M15', aggregate(m1, 'M15').slice(-400), cfg) });
const read = (m1) => { const frames = framesOf(m1); const regime = classifyRegime(frames.setup, frames.trigger, cfg); return { frames, cond: P.conditionOf({ frames, regime, now, cfg, calm: { adx: 0, atr: 0.6 } }) }; };
const wave = (i, n, a) => Math.sin(i / n) * a; const up = (i) => 1.1 + i * 0.00002 + (i % 2) * 0.00006; const down = (i) => 2.3 - up(i); const flat = (i) => 1.1 + wave(i, 40, 0.0006) + wave(i, 9, 0.0002);

const a = read(chart(up)); const b = read(chart(down)); ck(a.cond.name === 'trend' && a.cond.side === 'buy' && b.cond.name === 'trend' && b.cond.side === 'sell', `a rising and a falling market are trends (${a.cond.why})`);
const c = read(chart(flat)); ck(['range', 'mixed'].includes(c.cond.name) && !P.PLAYBOOK[c.cond.name].length, `a market going to and fro is no trend and is not traded (${c.cond.name})`);
const q = read(chart((i) => (i < 5700 ? up(i) : up(5700) + wave(i, 7, 0.000002)), 0.00001)); ck(q.cond.name === 'quiet' && !P.leanOf(q.cond, q.frames).ok, 'a market that has gone to sleep is not traded');
{ const m = chart(up); m[N - 1] = { ...m[N - 1], high: m[N - 1].high + 0.02, close: m[N - 1].close + 0.015 }; ck(read(m).cond.name === 'shock', 'a sudden jump is a shock: nothing is traded'); }
{ const x = read(chart((i) => 1.1 + (i < 5400 ? wave(i, 60, 0.002) : i < 5970 ? wave(i, 9, 0.00015) : (i - 5970) * 0.00009), 0.00005)); ck(x.cond.name === 'breakout', `narrow bands that open are a breakout (${x.cond.name})`); }

const ids = new Set(STRATEGIES.map((x) => x.id)); ck(Object.values(P.PLAYBOOK).flat().every((x) => ids.has(x)) && P.PLAYBOOK.trend.length >= 8 && P.PLAYBOOK.breakout.join() !== P.PLAYBOOK.trend.join(), 'every market has its own strategies, and all of them exist');
const idea = (strategy, side) => ({ strategy, side }); ck(P.refuse(a.cond, idea('session', 'buy'), a.frames) === 'other_market' && P.refuse(c.cond, idea('trend', 'buy'), c.frames) === 'other_market', 'a strategy made for another market is refused'); ck(P.refuse(a.cond, idea('trend', 'sell'), a.frames) === 'trend_not_agreed', 'and so is one against the trend');

const r = P.readingsOf(a.frames, 'buy', false); ck(r.list.length === 5 && new Set(r.list.map((x) => x.name)).size === 5 && r.list.find((x) => x.name === 'activity').ok === null && r.known === 4, 'five different readings; without volume figures four are known');
ck(P.needOf('trend', 5) === 3 && P.needOf('trend', 4) === 3 && P.needOf('weak', 5) === 4 && P.needOf('trend', 5, true) === 4, 'three of five must agree, four in a weak trend or without a pattern');
{ const v = read(chart(up, 0.0001, (i) => (i === N - 1 ? 300 : 90 + (i % 7)))); const x = P.readingsOf(v.frames, 'buy', false); ck(x.known === 5 && x.list.find((y) => y.name === 'activity').ok === true, 'with volume figures the activity counts too'); }

{ const v = read(chart(up, 0.0001, (i) => (i === N - 1 ? 0 : i === N - 2 ? 300 : 90 + (i % 7)))); const x = P.readingsOf(v.frames, 'buy', false); ck(x.known === 5 && x.list.find((y) => y.name === 'activity').ok === true, 'a candle still being made has no volume yet: the last finished one is used'); }

// the whole engine: whatever it trades, at least three independent readings agree and the strategy fits the market
const spec = { digits: 5, tickSize: 0.00001, tickValue: 1, contractSize: 100000, minLot: 0.01, maxLot: 100, lotStep: 0.01, commissionPerLot: 0, currencies: ['EUR', 'USD'] }; let trades = 0; let early = 0; let good = true; const used = new Set(); const seen = new Set();
for (let k = 0; k < 160; k++) {
  const drift = [0.000012, -0.000012, 0, 0.000005][k % 4]; let p = 1.1; const m1 = Array.from({ length: 2400 }, (_, i) => { const o = p; p += drift + rnd() * 0.0002; return { time: now - (2400 - i) * MIN, open: o, close: p, high: Math.max(o, p) + 0.00003, low: Math.min(o, p) - 0.00003 }; });
  const d = E.analyzeSymbol({ symbol: 'EURUSD', spec, candles: { M1: m1.slice(-400), M5: aggregate(m1, 'M5'), M15: aggregate(m1, 'M15') }, now, spread: 0.000002, mode: 'scalp', free: true, enterFrom: 35 }); seen.add(d.condition && d.condition.name); if (d.decision !== 'enter') continue; trades++;
  if (d.early) { early++; const l = P.leanOf(d.condition, framesOf(m1)); if (!l.ok || l.passed < 4 || d.strength >= 70) good = false; } else { used.add(d.strategy); if (d.readings.passed < 3 || !P.PLAYBOOK[d.condition.name].includes(d.strategy)) good = false; } if (['range', 'mixed', 'quiet', 'shock'].includes(d.condition.name) || (d.condition.side && d.condition.side !== d.side)) good = false;
}
ck(good && trades >= 10 && used.size >= 3 && seen.size >= 3, `${trades} trades (${early} early) with ${used.size} strategies in different markets, never on fewer than three readings`);
{ const m = chart(flat); const d = E.analyzeSymbol({ symbol: 'EURUSD', spec, candles: { M1: m.slice(-400), M5: aggregate(m, 'M5').slice(-400), M15: aggregate(m, 'M15').slice(-400) }, now, spread: 0.000002, mode: 'scalp', free: true, enterFrom: 35 }); ck(d.decision === 'wait' && ['sideways', 'charts_disagree', 'rollover', 'off_session'].includes(d.blockedBy[0]), `a market without a direction says so (${d.blockedBy[0]})`); }
console.log(bad ? `\n${bad} FAILED` : '\nall playbook checks pass'); process.exit(bad ? 1 : 0);

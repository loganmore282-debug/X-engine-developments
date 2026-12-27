#!/usr/bin/env node
'use strict';
const { findSwings, structure, higherBias, buildZones, assignRoles, detectRange } = require('./levels');
const { classifyRegime } = require('./regime');
const { evaluateTrend } = require('./strategies/trend');
const { evaluateRange } = require('./strategies/meanReversion');
const { requiredSignals, buildConfluence } = require('./confluence');
const { makeFrame, aggregate, closedCandles } = require('./candles');
const { validateConfig } = require('./config');
const sim = require('./sim.testlib');
const { ck, near, end } = sim.checker();
const cfg = validateConfig({}).config; const frame = (c, tf = 'H1') => makeFrame(tf, c, cfg);
const bar = (high, low, i) => ({ time: sim.MONDAY + i * 3600000, open: (high + low) / 2, high, low, close: (high + low) / 2 });

const hl = [[10, 8], [12, 9], [15, 11], [13, 10], [11, 7], [12, 8], [14, 9]].map(([h, l], i) => bar(h, l, i)); const s = findSwings(hl, 2, 2);
ck(s.highs.length === 1 && s.highs[0].index === 2 && s.highs[0].confirmedAt === 4 && s.lows.length === 1 && s.lows[0].index === 4, 'swings are found and carry the candle at which they were confirmed');
ck(findSwings(hl.slice(0, 4), 2, 2).highs.length === 0, 'an unconfirmed swing is not reported');
ck(findSwings([[1, 0], [2, 0], [5, 1], [5, 1], [2, 0], [1, 0]].map(([h, l], i) => bar(h, l, i)), 2, 2).highs.length === 1, 'of two equal highs only one counts');
const pts = (h, l) => ({ highs: h.map((price) => ({ price })), lows: l.map((price) => ({ price })) });
ck(structure(pts([1, 2], [0, 1])) === 'up' && structure(pts([2, 1], [1, 0])) === 'down' && structure(pts([1, 2], [1, 0])) === 'mixed' && structure(pts([1], [1])) === 'mixed', 'swing structure up, down, mixed');

// Swings at 100, 100.4 (one zone at ATR 1), 110 alone and old, 105 the latest high.
const cs = Array.from({ length: 60 }, (_, i) => bar(120, 90, i)); const sw = { highs: [{ index: 5, price: 110 }, { index: 40, price: 105 }], lows: [{ index: 10, price: 100 }, { index: 30, price: 100.4 }] };
const z = buildZones(cs, sw, 1, cfg);
ck(z.length === 2 && z[0].touches === 2 && near(z[0].low, 100, 1e-9) && near(z[0].high, 100.4, 1e-9), 'near swings form one zone; a single old swing is dropped');
ck(z[1].touches === 1 && near(z[1].high - z[1].low, 0.2, 1e-9), 'the latest swing is kept even with one touch, with the minimum width');
const older = buildZones(cs, { highs: [], lows: [{ index: 1, price: 100 }, { index: 2, price: 100.4 }] }, 1, cfg); ck(older[0].strength < z[0].strength, 'older touches give a weaker zone');
const wide = buildZones(cs, { highs: [], lows: [0, 1, 2, 3, 4, 5].map((q) => ({ index: q, price: 100 + q * 0.3 })) }, 1, cfg); ck(wide.every((q) => q.high - q.low <= cfg.zones.widthAtr + 1e-9), 'a chain of near swings cannot grow into an endless zone');
const Z = [{ low: 99, high: 101 }];
ck(assignRoles(Z, 105, [105])[0].role === 'support' && assignRoles(Z, 95, [95])[0].role === 'resistance', 'below price = support, above = resistance');
ck(assignRoles(Z, 100, [105, 100.5, 100])[0].role === 'support' && assignRoles(Z, 100, [95, 100])[0].role === 'resistance' && assignRoles(Z, 100, [100, 100])[0].role === 'both', 'inside a zone the role depends on where price came from');

const h1 = (m15) => aggregate(m15, 'H1'); const h4 = (m15) => aggregate(m15, 'H4');
const up = sim.trending(); const down = sim.trending({ dir: -1, base: 2 }); const flat = sim.ranging();
const biasOf = (c) => { const f = frame(h4(c), 'H4'); return higherBias(f, findSwings(f.candles, 3, 3), cfg).bias; };
ck(biasOf(up) === 'up' && biasOf(down) === 'down', 'higher timeframe direction of an up and a down trend');
ck(biasOf(flat) === 'neutral', 'a sideways market has no direction');

const reg = (m15) => classifyRegime(frame(h1(m15)), frame(m15.slice(-1000), 'M15'), cfg);
ck(reg(up).state === 'trending' && reg(up).direction === 'up' && reg(down).direction === 'down', 'trending regime with direction');
ck(reg(flat).state === 'ranging', 'ranging regime');
const sp = reg(sim.withSpike(flat, flat.length - 1, 12)); ck(sp.state === 'spike', 'one huge candle = spike');
ck(reg(sim.withSpike(flat, flat.length - 2, 12)).state === 'spike', 'the spike state lasts for the next candles too');
const f = frame(h1(flat)); f.adx = () => { const d = makeFrame('H1', f.candles, cfg).adx(); return { ...d, adx: d.adx.map(() => 22) }; };
ck(classifyRegime(f, frame(flat.slice(-1000), 'M15'), cfg).state === 'unclear', 'ADX between the limits = unclear');
const dis = frame(h1(up)); dis.adx = () => { const q = dis.candles.map(() => 40); return { adx: q, plusDI: q.map(() => 5), minusDI: q.map(() => 40) }; };
ck(classifyRegime(dis, frame(up.slice(-1000), 'M15'), cfg).state === 'unclear', 'high ADX against the averages = unclear');
const quiet = sim.fromPath(5200, (i) => (i < 5000 ? 5.5 : 0.6) * Math.sin(2 * Math.PI * i / 56), { noise: 0.3 }); const sq = classifyRegime(frame(h1(quiet)), frame(quiet.slice(-1000), 'M15'), validateConfig({ regime: { adxRange: 30, adxTrend: 50 } }).config);
ck(sq.state === 'unclear' && sq.squeeze, 'bands at their narrowest = squeeze, no range trading');

const rf = frame(h1(flat)); const rg = detectRange(rf, findSwings(rf.candles, 3, 3), cfg);
ck(rg.ok && rg.touchesHigh >= 2 && rg.touchesLow >= 2 && rg.high > rg.low, 'a range with several touches on both sides is accepted');
const tf = frame(h1(up)); ck(!detectRange(tf, findSwings(tf.candles, 3, 3), cfg).ok, 'a trend is not a range');
const swr = findSwings(rf.candles, 3, 3); ck(!detectRange(rf, { highs: swr.highs.slice(-1), lows: swr.lows }, cfg).ok, 'one touch on a side is not enough');
const bo = sim.breakout({ at: 5190, slope: 2 }); const bf = frame(h1(bo)); ck(!detectRange(bf, findSwings(bf.candles, 3, 3), cfg).ok, 'after a close outside, the range is over');
ck(evaluateRange({ setup: rf, trigger: frame(flat.slice(-1000), 'M15'), regime: reg(flat), range: { ok: false, why: 'x' }, cfg }).side === null, 'mean reversion does nothing without a valid range');
const mid = { ok: true, low: flat[flat.length - 1].close - 0.005, high: flat[flat.length - 1].close + 0.005, why: '' };
ck(evaluateRange({ setup: rf, trigger: frame(flat.slice(-1000), 'M15'), regime: reg(flat), range: mid, cfg }).side === null, 'mean reversion does nothing in the middle');
const far = up.slice(-1000).map((c, i, a) => (i < a.length - 10 ? c : { ...c, open: c.open + 0.05, high: c.high + 0.05, low: c.low + 0.05, close: c.close + 0.05 }));
ck(!evaluateTrend({ setup: tf, trigger: frame(far, 'M15'), regime: { ...reg(up), direction: 'up' }, cfg }).setup.ok, 'trend following does not chase a price far from the averages');

const need = (mode, regime, atrFraction = 0.05) => requiredSignals({ mode, regime, atrFraction, cfg }).required;
const strong = { state: 'trending', adx: 35, atrRatio: 1 };
ck(need('conservative', strong) === 4 && need('aggressive', { state: 'trending', adx: 26, atrRatio: 2 }) === 3, 'conservative always 4, aggressive always 3');
ck(need('auto', strong) === 3 && need('auto', { ...strong, adx: 27 }) === 4 && need('auto', { ...strong, atrRatio: 1.8 }) === 4 && need('auto', strong, 0.13) === 4, 'auto needs 3 in clean conditions, 4 when the trend is weak, volatility high or spread wide');
ck(need('auto', { state: 'ranging', adx: 12, atrRatio: 1 }) === 3 && need('auto', { state: 'ranging', adx: 19, atrRatio: 1 }) === 4, 'auto in a quiet and in a less quiet range');
const conf = (o) => buildConfluence({ idea: { strategy: 'trend', side: 'buy', extreme: 1, setup: { ok: o.setup !== false, detail: '' }, momentum: { ok: o.mom !== false, detail: '' } }, bias: { bias: o.bias || 'up' }, zones: [], patterns: o.pat || [{ name: 'x', side: 'buy' }], regime: strong, mode: o.mode || 'aggressive', atrFraction: 0.05, cfg });
ck(conf({}).passed === 4 && conf({ mode: 'conservative' }).ok, '4 of 4');
ck(conf({ mom: false }).ok && !conf({ mom: false, mode: 'conservative' }).ok, '3 of 4 without momentum: enough for aggressive, not for conservative');
ck(!conf({ pat: [] }).ok && conf({ pat: [] }).passed === 3, '3 of 4 without a confirmation candle is refused even in aggressive mode');
ck(!conf({ setup: false }).ok, '3 of 4 without the setup is refused as well');
ck(!conf({ pat: [{ name: 'x', side: 'buy' }, { name: 'y', side: 'sell' }] }).ok, 'contradicting patterns do not confirm');
ck(!conf({ bias: 'neutral', mom: false }).ok, '2 of 4 is never enough');

const c1 = sim.trending({ n: 10 }); const T = c1[9].time;
ck(closedCandles(c1, 'M15', T + 899999, 100).candles.length === 9 && closedCandles(c1, 'M15', T + 900000, 100).candles.length === 10, 'a candle counts only from the moment it closes');
end('levels, regime, strategies, confluence');

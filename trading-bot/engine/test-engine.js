#!/usr/bin/env node
'use strict';
/** The whole decision, on synthetic markets. Checks behaviour, not profit. */
const E = require('./strategyEngine'); const { EXAMPLE_SPECS: S } = require('./symbolSpecs'); const sim = require('./sim.testlib'); const { closedCandles, aggregate } = require('./candles');
const { ck, end } = sim.checker(); const sp = 0.00005; const hist = Array(20).fill(sp);
// This file checks the shared rules through the two regime strategies; test-strategies.js runs all eight.
const TWO = Object.fromEntries(E.STRATEGIES.map(({ id }) => [id, id === 'trend' || id === 'range']));
const ask = (c, i, o = {}) => E.analyzeSymbol({ symbol: 'EURUSD', spec: S.EURUSD, ...sim.snapshot(c, i), spread: sp, spreadHistory: hist, ...o, config: o.config && typeof o.config === 'object' ? { strategies: TWO, ...o.config } : { strategies: TWO } });
const scan = (c, o = {}, from = 3700, step = 1) => { const out = []; for (let i = from; i < c.length; i += step) out.push([i, ask(c, i, o)]); return out; };
const up = sim.trending(); const down = sim.trending({ dir: -1, base: 2 }); const flat = sim.ranging(); const entries = (l) => l.filter(([, d]) => d.decision === 'enter'); const json = JSON.stringify;

const U = scan(up); const D = scan(down); const F = scan(flat); const eu = entries(U); const ed = entries(D); const ef = entries(F);
ck(eu.length > 0 && eu.every(([, d]) => d.side === 'buy' && d.strategy === 'trend' && d.regime.state === 'trending' && d.htf.bias === 'up'), `clean uptrend: only buys on pullbacks (${eu.length} signals)`);
ck(ed.length > 0 && ed.every(([, d]) => d.side === 'sell' && d.strategy === 'trend'), `clean downtrend: only sells (${ed.length})`);
ck(ef.some(([, d]) => d.side === 'buy') && ef.some(([, d]) => d.side === 'sell') && ef.every(([i, d]) => d.strategy === 'range' && (d.side === 'buy' ? flat[i].close < 1.1 : flat[i].close > 1.1)), `range: buys low and sells high (${ef.length})`);
const all = [...eu, ...ed, ...ef]; const s = (d) => (d.side === 'buy' ? 1 : -1);
ck(all.every(([, d]) => d.trigger.pattern && d.confluence.signals[3].ok && d.confluence.signals[1].ok && d.confluence.passed >= d.confluence.required), 'every entry has a confirmation candle, a setup and enough signals');
ck(all.every(([, d]) => s(d) * (d.entry - d.sl) >= 1.49 * d.atr - sp && d.rr >= 1.49 && s(d) * (d.tp - d.entry) > 0), 'every entry has a stop of at least 1.5 ATR and at least 1.5 R of target');
ck(all.every(([, d]) => [...d.htf.zones, ...d.htf.localZones].every((z) => z.role === (d.side === 'buy' ? 'support' : 'resistance') || s(d) * ((d.side === 'buy' ? z.low : z.high) - d.entry) >= 1.49 * Math.abs(d.entry - d.sl))), 'no entry has an opposing zone within 1.5 R');
const W = [3, 5, 8, 11].flatMap((seed) => scan(sim.randomWalk({ seed }), { mode: 'aggressive' })); const ew = entries(W);
ck(W.every(([, d]) => !['unclear', 'spike'].includes(d.regime.state) || d.decision === 'wait') && W.some(([, d]) => d.regime.state === 'unclear'), 'stands aside in every unclear or spike state');
ck(ew.every(([, d]) => d.htf.bias !== (d.side === 'buy' ? 'down' : 'up')), `never against the higher timeframe (${ew.length} entries on random walks)`);
ck(W.some(([, d]) => d.blockedBy.includes('into_opposing_zone')) && W.some(([, d]) => d.blockedBy.includes('no_room_to_target')), 'entries into zones do get refused');
const bo = sim.breakout({ at: 5000, slope: 1.2 }); ck(scan(bo, { mode: 'aggressive' }, 5004).every(([, d]) => d.decision === 'wait' || d.side === 'buy'), 'a steep breakout is not faded');

const [i, good] = eu[0]; const [fi] = ef[0];
const count = (o) => entries(scan(up, o)).length; const cons = entries(scan(up, { mode: 'conservative' })); const aggr = entries(scan(up, { mode: 'aggressive' }));
ck(cons.every(([, d]) => d.confluence.passed === 4) && aggr.length >= eu.length && eu.length >= cons.length && cons.length > 0, `conservative (${cons.length}) at most auto (${eu.length}) at most aggressive (${aggr.length})`);
ck(ask(up, i, { mode: 'nonsense' }).mode === 'auto' && ask(up, i, { config: { strategyMode: 'conservative' } }).mode === 'conservative', 'unknown mode falls back; the admin default applies');

const has = (d, code) => d.decision === 'wait' && d.blockedBy.join() === code;
ck(has(ask(up, i, { spread: 0.0004 }), 'spread_too_wide') && has(ask(up, i, { spread: undefined }), 'spread_unknown'), 'the same signal is refused during a spread spike or without a spread');
ck(has(ask(up, i, { newsEvents: [{ time: sim.snapshot(up, i).now + 600000, currency: 'USD', impact: 'high', title: 'Payrolls' }] }), 'news_blackout'), 'the same signal is refused around news');
const shift = (h) => { const sn = sim.snapshot(up, i); const mv = (l) => l.map((c) => ({ ...c, time: c.time + h * 3600000 })); return ask(up, i, { now: sn.now + h * 3600000, candles: { H4: mv(sn.candles.H4), H1: mv(sn.candles.H1), M15: mv(sn.candles.M15) } }); };
const hour = new Date(sim.snapshot(up, i).now).getUTCHours(); ck(shift(3 - hour).blockedBy.includes('off_session'), 'the same signal at 03:00 UTC is refused');
const spk = ask(sim.withSpike(up, i, 9), i, { spread: sp }); ck(spk.regime.state === 'spike' && spk.blockedBy.includes('volatility_spike'), 'a news-size candle stops trading');
const start = { day: new Date(sim.snapshot(up, i).now).toISOString().slice(0, 10), balance: 10000, equity: 10000 };
ck(!E.riskGate({ account: { balance: 9700, equity: 9700 }, dayStart: start, openPositions: [], now: sim.snapshot(up, i).now }).allowed && E.sizeOrder({ decision: good, account: { balance: 10000, equity: 10000, freeMargin: 10000, currency: 'USD' }, spec: S.EURUSD }).ok, 'the signal can be sized, and is stopped after a 3 percent daily loss');

// Look-ahead: same `now`, but with the future present in the data.
const future = (c, k, warp) => { const n = sim.snapshot(c, k); const rest = c.slice(k + 1, k + 60).map(warp); const m = c.slice(0, k + 1).concat(rest); return { now: n.now, candles: { M15: m.slice(k - 999 < 0 ? 0 : k - 999), H1: aggregate(m, 'H1'), H4: aggregate(m, 'H4') } }; };
const wild = (c) => ({ ...c, high: c.high * 1.5, low: c.low * 0.5, close: c.close * 1.3 }); let same = 0; let tried = 0;
for (const [c, l] of [[up, [i, i + 1, 4100, 4555, eu[eu.length - 1][0]]], [flat, [fi, fi + 3, 4200, 4777]]]) for (const k of l) for (const w of [(x) => x, wild]) for (const cfg of [undefined, { analysis: { report: true } }]) { tried++; const a = json(ask(c, k, { config: cfg })); const b = json(ask(c, k, { config: cfg, ...future(c, k, w) })); if (a === b) same++; }
ck(same === tried, `no look-ahead: adding real or absurd later candles changes nothing, context report included (${same} of ${tried})`);
const n0 = sim.snapshot(up, i); const forming = { ...n0.candles, M15: [...n0.candles.M15, { time: n0.now, open: 9, high: 99, low: 0.1, close: 50, forming: true }] }; ck(json(ask(up, i, { candles: forming })) === json(good), 'a candle marked forming is ignored');
ck(closedCandles([{ time: n0.now, open: NaN, forming: true }], 'M15', n0.now, 10).ok, 'a broken forming candle does no harm');
const input = { symbol: 'EURUSD', spec: S.EURUSD, ...n0, spread: sp, spreadHistory: hist, config: { analysis: { report: true } } }; const before = json(input); ck(json(E.analyzeSymbol(input)) === json(E.analyzeSymbol(JSON.parse(before))) && json(input) === before, 'same input, same bytes out, and the input is left untouched');

// Bad input.
const w = (o) => ask(up, i, o); const cs = n0.candles; const edit = (tf, f) => ({ candles: { ...cs, [tf]: f(cs[tf].map((c) => ({ ...c }))) } }); const bad = (o, code) => { const d = w(o); return d.decision === 'wait' && d.entry === null && d.blockedBy.join() === code; };
ck(bad(edit('M15', (c) => { c[500].close = NaN; return c; }), 'bad_candles') && bad(edit('H1', (c) => { c[10].high = c[10].low / 2; return c; }), 'bad_candles') && bad(edit('H4', (c) => c.reverse()), 'bad_candles') && bad(edit('M15', (c) => { c[5].time = c[4].time; return c; }), 'bad_candles') && bad(edit('M15', (c) => { c[7] = null; return c; }), 'bad_candles'), 'NaN, impossible, unsorted, repeated and null candles');
ck(bad({ candles: {} }, 'missing_timeframe') && bad({ candles: null }, 'missing_timeframe') && bad({ candles: { M15: cs.M15 } }, 'missing_timeframe') && bad(edit('M15', (c) => c.slice(-20)), 'not_enough_candles'), 'missing and short timeframes');
ck(bad({ spec: null }, 'bad_spec') && bad({ spec: { ...S.EURUSD, tickSize: 0 } }, 'bad_spec') && bad({ now: NaN }, 'bad_time') && bad({ now: 1e300 }, 'bad_time') && bad({ symbol: '' }, 'bad_symbol') && bad({ config: { stops: { slAtr: 'x' } } }, 'bad_config'), 'missing spec, time, symbol, broken config');
ck(bad({ now: n0.now + 3600000 }, 'stale_data') && bad(edit('H4', (c) => c.slice(0, -10)), 'stale_data'), 'old candles are recognised');
ck(bad(edit('M15', (c) => c.map((x) => ({ ...x, open: 1, high: 1, low: 1, close: 1 }))), 'no_volatility'), 'zero ATR');
ck([undefined, null, 5, {}, { candles: 7 }].every((x) => E.analyzeSymbol(x).decision === 'wait'), 'nonsense input never throws and never trades');
ck(w({ candles: { H1: cs.H1, M15: cs.M15 } }).htf.timeframe === 'H1' && w({ candles: { H4: cs.H4, H1: cs.H1, M5: sim.trending().slice(-1000).map((c, k) => ({ ...c, time: n0.now - (1000 - k) * 300000 })) } }).trigger.timeframe === 'M5', 'fallback to H1 for direction and M5 for the trigger');

// All eight symbols with their own scale, and speed.
const px = { EURUSD: [1.1, 0.0008], GBPUSD: [1.27, 0.001], USDJPY: [150, 0.12], GBPJPY: [190, 0.15], XAUUSD: [2400, 4], US30: [39000, 60], NAS100: [18000, 45], BTCUSD: [60000, 250] };
const long = Object.entries(px).map(([sym, [base, unit]], k) => { const c = sim.trending({ n: 16500, base, unit, digits: S[sym].digits, seed: k + 1, drift: 0.02 }); return [sym, unit, c]; }); const okSym = long.every(([sym, unit, c]) => { const sn = []; for (let k = 4000; k < 5200; k += 1) { const d = E.analyzeSymbol({ symbol: sym, spec: S[sym], ...sim.snapshot(c.slice(0, k + 1), k), spread: unit * 0.05, spreadHistory: Array(20).fill(unit * 0.05) }); if (d.decision === 'enter') { sn.push(Math.abs(d.entry - d.sl) / unit); if (sn.length > 2) break; } } return sn.length && sn.every((x) => x > 1 && x < 10); });
ck(okSym, 'all eight symbols give entries with a stop of a few of their own ATRs');
const inputs = long.map(([symbol, unit, c]) => ({ symbol, spec: S[symbol], ...sim.snapshot(c, c.length - 1), spread: unit * 0.05, spreadHistory: Array(20).fill(unit * 0.05) })); inputs.forEach((x) => { x.candles.M5 = x.candles.M15.map((c, k, a) => ({ ...c, time: x.now - (a.length - k) * 300000 })); });
const time = (extra) => { let best = Infinity; for (let r = 0; r < 6; r++) { const t = performance.now(); inputs.forEach((x) => E.analyzeSymbol({ ...x, ...extra })); best = Math.min(best, performance.now() - t); } return best; };
// About 30 to 60 ms on a free computer. The limit is far above that on purpose: this runs on the live server too, next to other sites, and a busy moment there must not stop an update.
const LIMIT = Number(process.env.ENGINE_SPEED_MS) || 1500;
const market = { timeframe: 'H1', candles: Object.fromEntries(inputs.map((x) => [x.symbol, x.candles.H1])) }; const t1 = time({}); const t2 = time({ config: { analysis: { report: true } }, market });
ck(inputs.every((x) => x.candles.H4.length === 1000 && x.candles.M5.length === 1000) && t1 < LIMIT, `8 symbols, 4 timeframes, 1,000 candles: ${t1.toFixed(1)} ms`); ck(t2 < LIMIT, `the same with the full context report: ${t2.toFixed(1)} ms`);

// Context filters: can only take trades away.
const rep = entries(scan(up, { config: { analysis: { report: true } } })); ck(json(rep.map((x) => x[0])) === json(eu.map((x) => x[0])) && rep[0][1].context.summary.length > 20, 'the report changes no decision');
const flt = entries(scan(up, { config: { analysis: { modules: Object.fromEntries(E.MODULES.map((m) => [m, 'filter'])) } } })); const base = new Set(eu.map((x) => x[0])); ck(flt.length < eu.length && flt.every((x) => base.has(x[0])), `all filters on: ${flt.length} of ${eu.length} entries remain, none is new`);
ck(entries(scan(up, { config: { analysis: { minScore: 100 } } })).length === 0 && count({ config: { analysis: { modules: Object.fromEntries(E.MODULES.map((m) => [m, 'off'])) } } }) === eu.length, 'minimum score works; switching all modules off gives the core engine');
end('engine');

#!/usr/bin/env node
'use strict';
const { manageOpenTrade } = require('./tradeManagement');
const { EXAMPLE_SPECS: S } = require('./symbolSpecs');
const { ck, near, end, M15, MONDAY } = { ...require('./sim.testlib'), ...require('./sim.testlib').checker() };
const T0 = MONDAY + 10 * 3600000; const bar = (i, high, low, close) => ({ time: T0 + i * M15, open: close, high, low, close });
const warm = Array.from({ length: 20 }, (_, i) => bar(i - 20, 1.1005, 1.0995, 1.1)); // ATR 0.001
const long = { id: 1, symbol: 'EURUSD', side: 'buy', entry: 1.1, sl: 1.098, initialSl: 1.098, tp: 1.104, lots: 0.1, openedAt: T0 };
const run = (bars, o = {}, p = {}) => manageOpenTrade({ position: { ...long, ...p }, candles: [...warm, ...bars], atr: 0.001, now: T0 + bars.length * M15, spec: S.EURUSD, spread: 0.0001, ...o });
const mirror = (b) => ({ ...b, open: 2.2 - b.open, high: 2.2 - b.low, low: 2.2 - b.high, close: 2.2 - b.close });

ck(run([bar(0, 1.1015, 1.0995, 1.101)]).length === 0, 'below 1 R nothing happens');
let a = run([bar(0, 1.1021, 1.0995, 1.1015)]); ck(a.length === 1 && a[0].type === 'moveStop' && a[0].code === 'break_even' && near(a[0].sl, 1.1001, 1e-9), 'at 1 R the stop goes to entry plus the spread');
a = run([bar(0, 1.1021, 1.0995, 1.1015)], {}, { commissionPrice: 0.00007 }); ck(near(a[0].sl, 1.10017, 1e-9), 'commission is added to the break-even buffer');
a = run([bar(0, 1.1021, 1.0995, 1.1)]); ck(a.length === 1 && a[0].code === 'trail_atr' && near(a[0].sl, 1.0996, 1e-9), 'price back at entry: no break-even stop in front of price (the broker would refuse it), only the trailing stop behind it');
a = run([bar(0, 1.106, 1.0995, 1.1055)]); ck(a[0].code === 'trail_atr' && near(a[0].sl, 1.1035, 1e-9), 'trailing stop 2.5 ATR behind the best price');
ck(run([bar(0, 1.106, 1.0995, 1.1055), bar(1, 1.1056, 1.104, 1.1045)], {}, { sl: 1.1035 }).length === 0, 'the stop never moves back when price falls');
ck(run([bar(0, 1.106, 1.0995, 1.1055)], { atr: 0.003 }, { sl: 1.1035 }).length === 0, 'the stop never moves back when ATR grows');
ck(run([bar(0, 1.10605, 1.0995, 1.1055)], {}, { sl: 1.1035 }).length === 0, 'tiny improvements are not sent');
let sl = 1.098; let mono = true; const path = []; for (let i = 0; i < 40; i++) { const m = 1.1 + 0.0003 * i + 0.001 * Math.sin(i); path.push(bar(i, m + 0.0005, m - 0.0005, m)); for (const x of run(path, {}, { sl })) if (x.type === 'moveStop') { if (x.sl <= sl) mono = false; sl = x.sl; } }
ck(mono && sl > 1.1, 'over 40 candles the stop only moves in favour of the trade');

const short = { side: 'sell', sl: 1.102, initialSl: 1.102, tp: 1.096 };
a = run([mirror(bar(0, 1.1023, 1.0995, 1.1015))], {}, short); ck(a.length === 1 && a[0].code === 'break_even' && near(a[0].sl, 1.0999, 1e-9), 'sell: break-even below entry');
ck(run([mirror(bar(0, 1.10205, 1.0995, 1.1015))], {}, short).length === 0, 'sell: 1 R is measured at ask, spread included');
a = run([mirror(bar(0, 1.106, 1.0995, 1.1055))], {}, short); ck(a[0].code === 'trail_atr' && near(a[0].sl, 1.0966, 1e-9), 'sell: trailing stop above the best price');
a = run([], { price: { bid: 1.1022, ask: 1.1023 }, now: T0 + 60000 }); ck(a.length === 1 && a[0].code === 'break_even', 'a live price can trigger break-even before the candle closes');
ck(run([{ ...bar(0, 1.2, 1.0995, 1.15), forming: true }]).length === 0, 'a forming candle is ignored');
ck(run([bar(0, 1.1021, 1.0995, 1.1015)], {}, { openedAt: T0 + 1000 }).length === 0, 'the candle in which the trade was opened is not used: its high may be older than the trade');

const st = [[1.102, 1.1015], [1.103, 1.102], [1.1025, 1.1012], [1.1035, 1.102], [1.1045, 1.103], [1.105, 1.104]].map(([h, l], i) => bar(i, h, l, h - 0.0002));
a = run(st, { config: { manage: { trailMode: 'structure' } } }); ck(a[0].code === 'trail_structure' && near(a[0].sl, 1.10095, 1e-9), 'structure mode: stop behind the last confirmed swing low');
a = run(st, { config: { manage: { trailMode: 'off' } } }); ck(a[0].code === 'break_even', 'trailing off leaves only break-even');

const idle = Array.from({ length: 48 }, (_, i) => bar(i, 1.1005, 1.0995, 1.1)); a = run(idle); ck(a.length === 1 && a[0].type === 'close' && a[0].code === 'time_stop', 'after 48 idle candles the trade is closed');
ck(!run(idle.slice(1).map((c) => ({ ...c, time: c.time - M15 }))).length, 'not one candle earlier');
ck(!run(idle.map((c) => ({ ...c, high: 1.1018, close: 1.1015 }))).some((x) => x.type === 'close'), 'a trade in decent profit is not closed by the time stop');
a = run([bar(0, 1.1021, 1.0995, 1.1015)], { config: { manage: { partialEnabled: true } } }); ck(a[0].type === 'partial' && a[0].fraction === 0.5 && a[1].type === 'moveStop', 'partial close at 1 R when switched on');
ck(run([bar(0, 1.1021, 1.0995, 1.1015)], { config: { manage: { partialEnabled: true } } }, { partialDone: true }).every((x) => x.type !== 'partial'), 'only once');
const news = { newsEvents: [{ time: T0 + M15, currency: 'USD', impact: 'high' }] }; const one = [bar(0, 1.1012, 1.0995, 1.101)];
a = run(one, { ...news, config: { news: { tightenStops: true } } }); ck(a.length === 1 && a[0].code === 'news_tighten' && near(a[0].sl, 1.1, 1e-9), 'stops are pulled closer around news when switched on');
ck(run(one, news).length === 0, 'and left alone when not');

const al = (o, p) => { const x = run([bar(0, 1.1021, 1.0995, 1.1015)], o, p); return x.length === 1 && x[0].type === 'alert' && x[0].code; };
ck(al({}, { sl: null }) === 'missing_stop' && al({}, { side: 'x' }) === 'bad_position' && al({ candles: null }) === 'missing_timeframe' && al({ now: NaN }) === 'bad_time' && al({ config: { manage: { trailAtr: 'x' } } }) === 'bad_config', 'unusable input gives an alert, never a guess');
ck(al({}, { initialSl: undefined, sl: 1.1005 }) === 'unknown_risk', 'without the opening stop 1 R is unknown');
ck(manageOpenTrade()[0].type === 'alert', 'no input at all');
{ // patience (Aggressive and Turbo): a losing trade gets time, and is closed only when no life is left in it
  const M5 = 300000; const c5 = (i, close, prev) => ({ time: T0 + i * M5, open: prev, high: Math.max(prev, close) + 0.0001, low: Math.min(prev, close) - 0.0001, close });
  const build = (path, side) => { const px = [...Array.from({ length: 150 }, (_, k) => 1.1 + 0.0004 * Math.sin(k / 5) - 0.0004 * Math.sin(150 / 5)), ...path]; const l = px.map((v, k) => c5(k - 150, v, k ? px[k - 1] : v)); return side === 'buy' ? l : l.map(mirror); };
  const go = (path, { side = 'buy', mode = 'turbo', smart = true, tp = 1.106, ...p } = {}) => { const m = (v) => (side === 'buy' ? v : 2.2 - v); return manageOpenTrade({ position: { id: 1, symbol: 'EURUSD', side, entry: m(1.1), sl: m(1.096), initialSl: m(1.096), tp: m(tp), lots: 0.1, openedAt: T0, mode, ...p }, candles: build(path, side), timeframe: 'M5', now: T0 + path.length * M5, spec: S.EURUSD, spread: 0.00001, smart }); };
  const code = (r) => (r[0] ? r[0].type + ':' + r[0].code : 'nothing'); const down = (n) => Array.from({ length: n }, (_, k) => 1.1 - 0.0001 * (k + 1) + 0.00015 * Math.sin(k));   // a slow fall
  for (const side of ['buy', 'sell']) {
    ck(code(go(down(17), { side })) === 'nothing', `${side}: a losing trade is left alone for the first 17 candles`);
    const n = Array.from({ length: 22 }, (_, k) => k + 18).find((k) => code(go(down(k), { side })) === 'close:no_life'); ck(n >= 18, `${side}: once no life is left it is closed before the full loss (after ${n} candles)`);
    const back = [...down(26), 1.0982, 1.0988, 1.0994]; ck(!/no_life/.test(code(go(back, { side }))), `${side}: not while price is coming back`);
  }
  const up = [...Array.from({ length: 12 }, (_, k) => 1.1 + 0.00018 * (k + 1)), ...Array.from({ length: 22 }, (_, k) => 1.10216 - 0.00009 * (k + 1))]; const seen = Array.from({ length: up.length - 17 }, (_, k) => code(go(up.slice(0, k + 18), { tp: 1.112 }))); ck(seen.includes('close:target_unlikely') && !seen.includes('close:no_life'), 'a winner that will not reach its target any more is closed in profit');
  ck(!/no_life|target_unlikely/.test(code(go(down(30), { mode: 'aggressive' }))) && !/no_life/.test(code(go(down(30), { smart: false }))), 'other modes, and the simple exits, do not judge life');
}
{ // TP1, TP2, TP3 (all five styles)
  const { targetsOf } = require('./tradeManagement');
  for (const side of ['buy', 'sell']) {
    const s = side === 'buy' ? 1 : -1; const t = { side, mode: 'day', sl: 1.1 - s * 0.002, initialSl: 1.1 - s * 0.002, tp: 1.1 + s * 0.006, lots: 1 }; const at = (r, o = {}) => { const v = 1.1 + s * 0.002 * r; return manageOpenTrade({ position: { ...long, ...t, ...o }, candles: warm, timeframe: 'M15', config: {}, now: T0 + 60000, price: { bid: v - (s > 0 ? 0 : 0.00001), ask: v + (s > 0 ? 0.00001 : 0) }, spread: 0.00001, spec: S.EURUSD, smart: true }); };
    const part = (l) => l.filter((x) => x.type === 'partial').map((x) => `${x.code} ${x.fraction}`).join(); const stop = (l) => { const x = l.find((y) => y.type === 'moveStop'); return x ? s * (x.sl - 1.1) / 0.002 : null; };
    ck(!at(0.45).length && part(at(0.52)) === 'tp1 0.5' && stop(at(0.52)) > 0 && stop(at(0.52)) < 0.2, `${side}: TP1 closes half and the stop goes to entry plus costs`);
    ck(part(at(1.4, { steps: 1 })) === '' && part(at(1.52, { steps: 1 })) === 'tp2 0.5' && Math.abs(stop(at(1.52, { steps: 1 })) - 0.5) < 0.01 && part(at(1.7, { steps: 2 })) === '', `${side}: TP2 closes half of the rest once, and the stop goes to TP1`);
    ck(stop(at(0.52, { lots: 0.01 })) > 0.2, `${side}: a trade too small to split keeps half of TP1 instead`);
    const [a1, a2] = targetsOf({ mode: 'day', side, entry: 1.1, initialSl: t.sl, spec: S.EURUSD }); ck(near(s * (a1 - 1.1), 0.001, 1e-9) && near(s * (a2 - 1.1), 0.003, 1e-9), `${side}: the prices of TP1 and TP2 for the screens`);
  }
  ck(targetsOf({ mode: 'turbo', side: 'buy', entry: 1.1, initialSl: 1.09 }) === null && targetsOf({ mode: 'day', side: 'buy', entry: 1.1, initialSl: 1.11 }) === null, 'trades of the old modes have one target');
}
end('trade management');

#!/usr/bin/env node
'use strict';
/** Indicators against published or hand-computed figures. The source of every expected number is given. */
const { ema, rsi, atr, adx, macd, bollinger, median } = require('./indicators');
const { checker, randomWalk } = require('./sim.testlib');
const { ck, near, end } = checker();
const ohlc = (rows) => rows.map(([high, low, close], i) => ({ time: i, open: close, high, low, close }));

// EMA: the 10-day example of StockCharts ChartSchool ("Moving Averages"), printed there with two decimals.
const e = ema([22.27, 22.19, 22.08, 22.17, 22.18, 22.13, 22.23, 22.43, 22.24, 22.29, 22.15, 22.39, 22.38, 22.61, 23.36, 24.05, 23.75, 23.83, 23.95, 23.63], 10);
ck(e[8] === null && near(e[9], 22.22, 0.006), 'EMA starts with the simple average of the first 10 values');
ck([22.21, 22.24, 22.27, 22.33, 22.52, 22.80, 22.97, 23.13, 23.28, 23.34].every((v, k) => near(e[10 + k], v, 0.006)), 'EMA(10) equals the published example');
ck(ema([1, 2], 3).every((v) => v === null), 'EMA with too little data is null');

// RSI: the QQQQ example of StockCharts ChartSchool ("Relative Strength Index"), 14 periods.
const r = rsi([44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.6140, 46.2820, 46.2820, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439], 14);
ck(r[13] === null && [70.53, 66.32, 66.55, 69.41, 66.36, 57.97].every((v, k) => near(r[14 + k], v, 0.06)), 'RSI(14) equals the published example');
// By hand, period 2, closes 10 11 10 12: gains 1,0 losses 0,1 -> 50; then gain (0.5+2)/2=1.25, loss 0.25 -> 83.333
const r2 = rsi([10, 11, 10, 12], 2);
ck(near(r2[2], 50, 1e-9) && near(r2[3], 250 / 3, 1e-9), 'RSI(2) equals the hand calculation');
ck(rsi([1, 2, 3, 4], 2)[3] === 100 && rsi([4, 3, 2, 1], 2)[3] === 0 && rsi([5, 5, 5, 5], 2)[3] === 50, 'RSI is 100 for only gains, 0 for only losses, 50 for no movement');

// By hand. True ranges: 2, 3, 4, 5, 3. ATR(3): (2+3+4)/3 = 3, (3*2+5)/3 = 11/3, (11/3*2+3)/3 = 31/9.
const c = ohlc([[10, 8, 9], [12, 9, 11], [11, 7, 8], [13, 8, 12], [14, 11, 13]]);
const a = atr(c, 3);
ck(a[1] === null && near(a[2], 3, 1e-9) && near(a[3], 11 / 3, 1e-9) && near(a[4], 31 / 9, 1e-9), 'ATR(3) with Wilder smoothing equals the hand calculation');
ck(near(atr(ohlc([[10, 9, 9], [15, 14, 14]]), 2)[1], (1 + 6) / 2, 1e-9), 'ATR counts the gap from the previous close');

// By hand, period 2. +DM 2,0,2,1  -DM 0,2,0,0  TR 3,4,5,3 (candles 1 to 4).
// Candle 2: sums 7/2/2 -> DX 0. Candle 3: 8.5/3/1 -> +DI 35.294, -DI 11.765, DX 50, ADX 25. Candle 4: 7.25/2.5/0.5 -> DX 66.667, ADX 45.833.
const d = adx(c, 2);
ck(near(d.plusDI[2], 200 / 7, 1e-9) && near(d.minusDI[2], 200 / 7, 1e-9) && d.adx[2] === null, 'DI starts at candle p, ADX not yet');
ck(near(d.plusDI[3], 300 / 8.5, 1e-9) && near(d.minusDI[3], 100 / 8.5, 1e-9) && near(d.adx[3], 25, 1e-9), 'ADX(2) first value equals the hand calculation');
ck(near(d.adx[4], (25 + 200 / 3) / 2, 1e-9), 'ADX(2) next value equals the hand calculation');
const ramp = ohlc(Array.from({ length: 60 }, (_, i) => [101 + i, 99 + i, 100 + i]));
// Every candle: +DM 1, TR 2 -> +DI 50, -DI 0, DX 100.
const dr = adx(ramp, 14);
ck(near(dr.adx[59], 100, 1e-9) && near(dr.plusDI[59], 50, 1e-9) && dr.minusDI[59] === 0 && dr.adx[26] === null && dr.adx[27] !== null, 'ADX(14) of a straight climb is 100, first value at candle 27');
// The same formulas written the slow way (full smoothed arrays), on 400 random candles.
const rw = randomWalk({ n: 400 }); const P = 14; const T = []; const U = []; const D = [];
for (let i = 1; i < rw.length; i++) { const up = rw[i].high - rw[i - 1].high; const dn = rw[i - 1].low - rw[i].low; U.push(up > dn && up > 0 ? up : 0); D.push(dn > up && dn > 0 ? dn : 0); T.push(Math.max(rw[i].high - rw[i].low, Math.abs(rw[i].high - rw[i - 1].close), Math.abs(rw[i].low - rw[i - 1].close))); }
const wilder = (x) => { const o = [x.slice(0, P).reduce((q, w) => q + w, 0)]; for (let i = P; i < x.length; i++) o.push(o[o.length - 1] * (1 - 1 / P) + x[i]); return o; };
const [wt, wu, wd] = [T, U, D].map(wilder); const dx = wt.map((t, i) => { const p = wu[i] / t; const q = wd[i] / t; return p + q ? 100 * Math.abs(p - q) / (p + q) : 0; });
let ref = dx.slice(0, P).reduce((q, w) => q + w, 0) / P; for (let i = P; i < dx.length; i++) ref = (ref * (P - 1) + dx[i]) / P;
ck(near(adx(rw, P).adx[399], ref, 1e-6), 'ADX(14) equals a second, independent implementation on random candles');

// MACD on a straight line: an EMA seeded with its own average trails by exactly (p-1)/2 steps, so with slope 1
// MACD = 12.5 - 5.5 = 7 at every candle, the signal is 7 as well and the histogram 0.
const line = Array.from({ length: 80 }, (_, i) => 100 + i); const m = macd(line);
ck(m.line[24] === null && near(m.line[25], 7, 1e-9) && near(m.line[79], 7, 1e-9), 'MACD line of a straight climb is exactly 7, first value at candle 25');
ck(m.signal[32] === null && near(m.signal[33], 7, 1e-9) && near(m.hist[79], 0, 1e-9), 'MACD signal starts at candle 33 and the histogram is 0');
// By hand, MACD(1,2,2) of 1 2 4 8: EMA1 = price; EMA2 = -,1.5,19/6,115/18 -> line .5, 5/6, 29/18; signal at 2 = 2/3, at 3 = 2/3 + 2/3*(29/18-2/3) = 35/27
const mh = macd([1, 2, 4, 8], 1, 2, 2);
ck(near(mh.line[3], 29 / 18, 1e-9) && near(mh.signal[2], 2 / 3, 1e-9) && near(mh.signal[3], 35 / 27, 1e-9), 'MACD(1,2,2) equals the hand calculation');

// Values 1 to 20: mean 10.5, population variance (20*20-1)/12 = 33.25.
const seq = Array.from({ length: 20 }, (_, i) => i + 1); const b = bollinger(seq, 20, 2); const sd = Math.sqrt(33.25);
ck(b.middle[18] === null && near(b.middle[19], 10.5, 1e-9) && near(b.upper[19], 10.5 + 2 * sd, 1e-9) && near(b.lower[19], 10.5 - 2 * sd, 1e-9), 'Bollinger(20,2) of 1 to 20 equals the closed formula');
ck(near(b.bandwidth[19], 4 * sd / 10.5, 1e-9) && near(b.percentB[19], (20 - (10.5 - 2 * sd)) / (4 * sd), 1e-9), 'bandwidth and %B follow from it');
const big = Array.from({ length: 3000 }, (_, i) => 40000 + Math.sin(i) * 0.01); const bb = bollinger(big, 20, 2); const tail = big.slice(-20); const mt = tail.reduce((x, y) => x + y) / 20; const sdt = Math.sqrt(tail.reduce((x, y) => x + (y - mt) ** 2, 0) / 20);
ck(near(bb.upper[2999] - bb.middle[2999], 2 * sdt, 1e-7), 'the running sums stay exact on large prices with tiny moves');
ck(bollinger(new Array(25).fill(5), 20, 2).percentB[24] === 0.5, 'flat prices give %B 0.5, not NaN');
ck(median([3, 1, 2]) === 2 && median([4, 1, 2, 3]) === 2.5 && median([]) === null, 'median');
end('indicators');

'use strict';
/**
 * "Smart money" ideas reduced to rules a computer can check. The names suggest knowledge of what institutions do; the
 * code knows nothing of the kind, it only sees these candle shapes. All distances are in ATR.
 */
const K = { equal: 0.15, sweepMin: 0.05, sweepMemory: 5, displacement: 1.5, obSearch: 5, fvgMin: 0.2, lookback: 150, maxLevels: 20 };

/** Two or more confirmed swing highs (or lows) at the same price that no later close has crossed: stops rest there. */
function equalLevels(candles, swings, atr) {
  const out = [];
  for (const [list, s, name] of [[swings.highs, 1, 'equal highs'], [swings.lows, -1, 'equal lows']]) {
    const used = new Set(); const l = list.slice(-K.maxLevels);
    for (let i = l.length - 1; i >= 0; i--) {
      if (used.has(i)) continue; const g = [l[i]]; for (let k = i - 1; k >= 0; k--) if (!used.has(k) && Math.abs(l[k].price - l[i].price) <= K.equal * atr) { g.push(l[k]); used.add(k); }
      if (g.length < 2) continue; const price = s > 0 ? Math.max(...g.map((p) => p.price)) : Math.min(...g.map((p) => p.price)); const first = Math.min(...g.map((p) => p.index)); let intact = true;
      for (let k = first + 1; k < candles.length && intact; k++) if (s * (candles[k].close - price) > 0) intact = false;
      if (intact) out.push({ kind: name, price, touches: g.length, index: Math.max(...g.map((p) => p.confirmedAt)) });
    }
  }
  return out;
}

/**
 * Liquidity sweep: a wick through a level that had not been traded through before, and a close back on the old side.
 * levels: { price, side: 'high' | 'low', from (first candle index at which it was known), kind }.
 */
function sweeps(candles, levels, atr) {
  const out = []; const n = candles.length;
  for (const l of levels) {
    const s = l.side === 'high' ? 1 : -1; const ext = (c) => (s > 0 ? c.high : c.low); let i = Math.max(0, l.from + 1);
    while (i < n && s * (ext(candles[i]) - l.price) <= 0) i++; // the first candle that reaches beyond it decides
    if (i >= n || i < n - K.sweepMemory) continue; const c = candles[i];
    if (s * (ext(c) - l.price) >= K.sweepMin * atr && s * (c.close - l.price) < 0) out.push({ side: s > 0 ? 'sell' : 'buy', level: l.price, kind: l.kind, time: c.time, age: n - 1 - i });
  }
  return out.sort((a, b) => a.age - b.age || a.level - b.level);
}

/**
 * Order block / supply-demand zone: the last opposite candle before a displacement (a body of at least 1.5 ATR that also
 * closes beyond that candle). fresh = not revisited, tested = revisited and held, broken = closed through.
 */
function orderBlocks(candles, atrs) {
  const out = []; const n = candles.length;
  for (let j = Math.max(2, n - K.lookback); j < n; j++) {
    const c = candles[j]; const A = atrs[j - 1]; if (!(A > 0) || Math.abs(c.close - c.open) < K.displacement * A) continue; const s = c.close > c.open ? 1 : -1; let k = j - 1; while (k >= 0 && k >= j - K.obSearch && s * (candles[k].close - candles[k].open) >= 0) k--;
    if (k < 0 || k < j - K.obSearch) continue; const o = candles[k]; if (s > 0 ? c.close <= o.high : c.close >= o.low) continue; if (out.length && out[out.length - 1].time === o.time) continue;
    let status = 'fresh'; for (let m = j + 1; m < n; m++) { const x = candles[m]; if (s > 0 ? x.close < o.low : x.close > o.high) { status = 'broken'; break; } if (s > 0 ? x.low <= o.high : x.high >= o.low) status = 'tested'; }
    out.push({ kind: s > 0 ? 'demand' : 'supply', side: s > 0 ? 'buy' : 'sell', low: o.low, high: o.high, time: o.time, status });
  }
  return out;
}

/** Fair-value gap: three candles whose outer two do not overlap. filled = share of the gap price has come back through. */
function fairValueGaps(candles, atrs) {
  const out = []; const n = candles.length;
  for (let i = Math.max(2, n - K.lookback); i < n; i++) {
    const a = candles[i - 2]; const c = candles[i]; const A = atrs[i - 1]; if (!(A > 0)) continue; const s = c.low > a.high ? 1 : c.high < a.low ? -1 : 0; if (!s) continue;
    const low = s > 0 ? a.high : c.high; const high = s > 0 ? c.low : a.low; if (high - low < K.fvgMin * A) continue; let f = 0;
    for (let m = i + 1; m < n && f < 1; m++) f = Math.max(f, Math.min(1, s > 0 ? (high - candles[m].low) / (high - low) : (candles[m].high - low) / (high - low)));
    out.push({ side: s > 0 ? 'buy' : 'sell', low, high, time: candles[i - 1].time, filled: Math.max(0, f), status: f >= 1 ? 'filled' : f > 0 ? 'partly filled' : 'open' });
  }
  return out;
}

/** Where price stands between the last confirmed swing low (0) and swing high (1). */
function premiumDiscount(swings, close) {
  const h = swings.highs[swings.highs.length - 1]; const l = swings.lows[swings.lows.length - 1]; if (!h || !l || h.price <= l.price) return null;
  const position = (close - l.price) / (h.price - l.price); return { high: h.price, low: l.price, position, zone: position > 0.55 ? 'premium' : position < 0.45 ? 'discount' : 'equilibrium' };
}

module.exports = { equalLevels, sweeps, orderBlocks, fairValueGaps, premiumDiscount };

'use strict';
/** Oscillators and divergence. */
const blank = (n) => new Array(n).fill(null);

/** Slow stochastic (14, 3, 3). */
function stochastic(candles, p = 14, smooth = 3, d = 3) {
  const n = candles.length; const raw = blank(n);
  for (let i = p - 1; i < n; i++) { let h = -Infinity; let l = Infinity; for (let k = i - p + 1; k <= i; k++) { if (candles[k].high > h) h = candles[k].high; if (candles[k].low < l) l = candles[k].low; } raw[i] = h > l ? 100 * (candles[i].close - l) / (h - l) : 50; }
  const sma = (x, q) => x.map((v, i) => { if (i < q - 1) return null; let s = 0; for (let k = i - q + 1; k <= i; k++) { if (x[k] === null) return null; s += x[k]; } return s / q; });
  const k = sma(raw, smooth); return { k, d: sma(k, d) };
}

function cci(candles, p = 20) {
  const n = candles.length; const out = blank(n); const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  for (let i = p - 1; i < n; i++) { let m = 0; for (let k = i - p + 1; k <= i; k++) m += tp[k]; m /= p; let dev = 0; for (let k = i - p + 1; k <= i; k++) dev += Math.abs(tp[k] - m); dev /= p; out[i] = dev > 0 ? (tp[i] - m) / (0.015 * dev) : 0; }
  return out;
}

const roc = (closes, p = 10) => closes.map((c, i) => (i < p ? null : 100 * (c / closes[i - p] - 1)));

/** Close beyond the extreme of the previous p candles (the present one not included). */
function donchian(candles, p = 20) {
  const i = candles.length - 1; if (i < p) return null; let high = -Infinity; let low = Infinity;
  for (let k = i - p; k < i; k++) { if (candles[k].high > high) high = candles[k].high; if (candles[k].low < low) low = candles[k].low; }
  const c = candles[i].close; return { high, low, breakout: c > high ? 'buy' : c < low ? 'sell' : null };
}

const D = { priceAtr: 0.2, rsi: 2, maxSpan: 60, fresh: 10 };
/**
 * Divergence between the last two confirmed swings and an oscillator read at the same candles.
 * Regular (a possible turn): price makes a new extreme, the oscillator does not.
 * Hidden (a possible continuation): the oscillator makes a new extreme, price does not.
 * Only while fresh: ten candles after confirmation the information is used up.
 */
function divergence(candles, swings, osc, atr, minDiff, name) {
  const out = []; const last = candles.length - 1;
  for (const [list, s] of [[swings.lows, 1], [swings.highs, -1]]) {
    if (list.length < 2) continue;
    const [p, q] = list.slice(-2); const a = osc[p.index]; const b = osc[q.index];
    if (a === null || b === null || q.index - p.index > D.maxSpan || last - q.confirmedAt > D.fresh) continue;
    const price = s * (q.price - p.price); const o = s * (b - a); const side = s > 0 ? 'buy' : 'sell'; const pivots = [p, q].map((x) => ({ time: candles[x.index].time, price: x.price, value: osc[x.index] }));
    if (price <= -D.priceAtr * atr && o >= minDiff) out.push({ type: 'regular', side, indicator: name, pivots }); else if (price >= D.priceAtr * atr && o <= -minDiff) out.push({ type: 'hidden', side, indicator: name, pivots });
  }
  return out;
}

/** In a trend an overbought oscillator is a sign of strength, not a reason to sell. */
function oscillatorState(value, low, high, trend) {
  if (value === null) return 'unknown'; if (value >= high) return trend === 'up' ? 'strong (normal in an uptrend)' : 'overbought'; if (value <= low) return trend === 'down' ? 'weak (normal in a downtrend)' : 'oversold'; return 'neutral';
}

module.exports = { stochastic, cci, roc, donchian, divergence, oscillatorState, RSI_DIFF: D.rsi };

'use strict';
/**
 * Indicators, each one pass over the data. Every function returns an array as long as its input, with null until the
 * indicator has enough data, so value[i] always belongs to candle[i] and only uses candles 0..i.
 *
 * ATR, RSI and ADX use Wilder's smoothing. Note: the ATR built into MT5 is a SIMPLE average, so its figure differs a little.
 */
const blank = (n) => new Array(n).fill(null);

/** Exponential average seeded with the simple average of the first `p` values. Leading nulls are skipped. */
function ema(values, p) {
  const out = blank(values.length);
  let start = 0; while (start < values.length && values[start] === null) start++;
  if (values.length - start < p) return out;
  let sum = 0; for (let i = start; i < start + p; i++) sum += values[i];
  let e = sum / p; const k = 2 / (p + 1);
  out[start + p - 1] = e;
  for (let i = start + p; i < values.length; i++) { e += (values[i] - e) * k; out[i] = e; }
  return out;
}

function rsi(closes, p = 14) {
  const out = blank(closes.length);
  if (closes.length <= p) return out;
  let g = 0; let l = 0;
  // No movement at all is neither strong nor weak: 50.
  const val = () => (g === 0 && l === 0 ? 50 : 100 * g / (g + l));
  for (let i = 1; i <= p; i++) { const d = closes[i] - closes[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= p; l /= p; out[p] = val();
  for (let i = p + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (p - 1) + (d > 0 ? d : 0)) / p; l = (l * (p - 1) + (d < 0 ? -d : 0)) / p; out[i] = val();
  }
  return out;
}

const trueRange = (c, i) => (i === 0 ? c[0].high - c[0].low : Math.max(c[i].high, c[i - 1].close) - Math.min(c[i].low, c[i - 1].close));

function atr(candles, p = 14) {
  const out = blank(candles.length);
  if (candles.length < p) return out;
  let a = 0; for (let i = 0; i < p; i++) a += trueRange(candles, i);
  a /= p; out[p - 1] = a;
  for (let i = p; i < candles.length; i++) { a = (a * (p - 1) + trueRange(candles, i)) / p; out[i] = a; }
  return out;
}

/** Wilder's ADX with +DI and -DI. DI starts at index p, ADX at 2p-1. */
function adx(candles, p = 14) {
  const n = candles.length; const plusDI = blank(n); const minusDI = blank(n); const out = blank(n);
  let tr = 0; let pdm = 0; let mdm = 0; let dxSum = 0; let a = null;
  for (let i = 1; i < n; i++) {
    const up = candles[i].high - candles[i - 1].high; const down = candles[i - 1].low - candles[i].low;
    const pd = up > down && up > 0 ? up : 0; const md = down > up && down > 0 ? down : 0; const t = trueRange(candles, i);
    if (i <= p) { tr += t; pdm += pd; mdm += md; } else { tr += t - tr / p; pdm += pd - pdm / p; mdm += md - mdm / p; }
    if (i < p) continue;
    const pdi = tr > 0 ? 100 * pdm / tr : 0; const mdi = tr > 0 ? 100 * mdm / tr : 0;
    plusDI[i] = pdi; minusDI[i] = mdi;
    const dx = pdi + mdi > 0 ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
    if (i < 2 * p - 1) dxSum += dx;
    else if (i === 2 * p - 1) { a = (dxSum + dx) / p; out[i] = a; } else { a = (a * (p - 1) + dx) / p; out[i] = a; }
  }
  return { adx: out, plusDI, minusDI };
}

function macd(closes, fast = 12, slow = 26, signal = 9) {
  const f = ema(closes, fast); const s = ema(closes, slow);
  const line = closes.map((_, i) => (s[i] === null || f[i] === null ? null : f[i] - s[i]));
  const sig = ema(line, signal);
  return { line, signal: sig, hist: line.map((v, i) => (sig[i] === null ? null : v - sig[i])) };
}

/** Bollinger Bands with the population standard deviation (Bollinger's definition). */
function bollinger(closes, p = 20, mult = 2) {
  const n = closes.length; const middle = blank(n); const upper = blank(n); const lower = blank(n); const bandwidth = blank(n); const percentB = blank(n);
  // Differences from the first value keep the running sums small, so prices such as 40,000 lose no precision.
  const base = n ? closes[0] : 0; let s = 0; let s2 = 0;
  for (let i = 0; i < n; i++) {
    const x = closes[i] - base; s += x; s2 += x * x;
    if (i >= p) { const y = closes[i - p] - base; s -= y; s2 -= y * y; }
    if (i < p - 1) continue;
    const m = s / p; const sd = Math.sqrt(Math.max(0, s2 / p - m * m));
    middle[i] = m + base; upper[i] = middle[i] + mult * sd; lower[i] = middle[i] - mult * sd;
    bandwidth[i] = (upper[i] - lower[i]) / middle[i];
    percentB[i] = sd > 0 ? (closes[i] - lower[i]) / (upper[i] - lower[i]) : 0.5;
  }
  return { middle, upper, lower, bandwidth, percentB };
}

function median(values) {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y); const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

module.exports = { ema, rsi, atr, adx, macd, bollinger, median, trueRange };

'use strict';
/**
 * Candlestick library for the last closed candle. A shape alone means nothing, so each pattern is reported with
 * `valid`: a reversal pattern needs a move it can reverse AND a level at its extreme; a continuation pattern must not run
 * against the move before it; indecision patterns have no side and never count.
 */
const S = { trendBars: 10, trendAtr: 1.5, doji: 0.1, bigBody: 0.6, smallBody: 0.3, tweezer: 0.1, levelAtr: 0.5 };

/** Direction of the moves BEFORE the pattern: change over ten candles, in ATR. */
function priorTrend(candles, end, atr) { const a = candles[end - S.trendBars]; if (end < 0 || !a) return 'flat'; const d = (candles[end].close - a.close) / atr; return d >= S.trendAtr ? 'up' : d <= -S.trendAtr ? 'down' : 'flat'; }

/** levels: list of { low, high } to test the location against (zones, confluence zones). */
function detectCandles(candles, atr, levels = []) {
  const i = candles.length - 1; if (i < 3 || !(atr > 0)) return [];
  const [a, b, c] = [candles[i - 2], candles[i - 1], candles[i]]; const body = (k) => Math.abs(k.close - k.open); const range = (k) => k.high - k.low; const up = (k) => k.close > k.open; const dn = (k) => k.close < k.open; const top = (k) => Math.max(k.open, k.close); const bot = (k) => Math.min(k.open, k.close);
  const R = range(c); const B = body(c); const uw = c.high - top(c); const lw = bot(c) - c.low; const out = []; const add = (name, side, bars, type) => out.push({ name, side, bars, type });
  const t1 = priorTrend(candles, i - 1, atr); const t2 = priorTrend(candles, i - 2, atr);

  if (R >= 0.3 * atr && B <= S.doji * R) {
    if (lw >= 0.7 * R && uw <= 0.1 * R) add('dragonfly doji', 'buy', 1, 'reversal'); else if (uw >= 0.7 * R && lw <= 0.1 * R) add('gravestone doji', 'sell', 1, 'reversal');
    else add(uw >= 0.3 * R && lw >= 0.3 * R && R >= 0.8 * atr ? 'long-legged doji' : 'doji', null, 1, 'indecision');
  } else if (R >= 0.7 * atr) {
    // The same shape has two names and two meanings, depending on what came before.
    if (lw >= 2 * B && uw <= 0.15 * R && t1 !== 'flat') add(t1 === 'down' ? 'hammer' : 'hanging man', t1 === 'down' ? 'buy' : 'sell', 1, 'reversal');
    if (uw >= 2 * B && lw <= 0.15 * R && t1 !== 'flat') add(t1 === 'up' ? 'shooting star' : 'inverted hammer', t1 === 'up' ? 'sell' : 'buy', 1, 'reversal');
    if (B >= 0.9 * R && R >= 0.8 * atr) add(up(c) ? 'bullish marubozu' : 'bearish marubozu', up(c) ? 'buy' : 'sell', 1, 'continuation');
  }
  if (c.high < b.high && c.low > b.low) add('inside bar', null, 2, 'indecision');
  if (c.high > b.high && c.low < b.low) add('outside bar', c.close > b.high ? 'buy' : c.close < b.low ? 'sell' : null, 2, 'reversal');
  if (body(b) >= S.bigBody * atr && B > 0 && B <= 0.6 * body(b) && top(c) <= top(b) && bot(c) >= bot(b)) { if (dn(b) && up(c)) add('bullish harami', 'buy', 2, 'reversal'); if (up(b) && dn(c)) add('bearish harami', 'sell', 2, 'reversal'); }
  if (Math.abs(b.high - c.high) <= S.tweezer * atr && up(b) && dn(c) && t2 === 'up') add('tweezer top', 'sell', 2, 'reversal');
  if (Math.abs(b.low - c.low) <= S.tweezer * atr && dn(b) && up(c) && t2 === 'down') add('tweezer bottom', 'buy', 2, 'reversal');
  // The textbook gap between the candles hardly exists in FX, so the small middle body only has to sit at the end of the first.
  if (body(a) >= S.bigBody * atr && body(b) <= S.smallBody * atr) {
    const mid = (a.open + a.close) / 2;
    if (dn(a) && up(c) && c.close > mid && top(b) <= mid) add('morning star', 'buy', 3, 'reversal'); if (up(a) && dn(c) && c.close < mid && bot(b) >= mid) add('evening star', 'sell', 3, 'reversal');
  }
  const three = [a, b, c]; const big = three.every((k) => body(k) >= 0.5 * atr);
  if (big && three.every(up) && b.close > a.close && c.close > b.close && b.open >= a.open && c.open >= b.open && three.every((k) => k.high - k.close <= 0.3 * body(k))) add('three white soldiers', 'buy', 3, 'continuation');
  if (big && three.every(dn) && b.close < a.close && c.close < b.close && b.open <= a.open && c.open <= b.open && three.every((k) => k.close - k.low <= 0.3 * body(k))) add('three black crows', 'sell', 3, 'continuation');

  return out.map((p) => {
    const used = candles.slice(i - p.bars + 1); const trend = p.bars === 1 ? t1 : p.bars === 2 ? t2 : priorTrend(candles, i - 3, atr);
    const lo = Math.min(...used.map((k) => k.low)); const hi = Math.max(...used.map((k) => k.high)); const tol = S.levelAtr * atr;
    // Touched from the right side: a buy pattern needs a level at its low, a sell pattern one at its high.
    const atLevel = p.side !== null && levels.some((z) => (p.side === 'buy' ? lo <= z.high + tol && lo >= z.low - tol && c.close > z.low : hi >= z.low - tol && hi <= z.high + tol && c.close < z.high));
    const place = p.type === 'reversal' ? trend === (p.side === 'buy' ? 'down' : 'up') : trend !== (p.side === 'buy' ? 'down' : 'up');
    return { ...p, trend, atLevel, valid: p.side !== null && (p.type === 'reversal' ? place && atLevel : place) };
  });
}

module.exports = { detectCandles, priorTrend };

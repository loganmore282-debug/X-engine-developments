'use strict';
/**
 * The setups made for Scalping (the first three are the owner's; engine/playbook.js says in which market each one is used). They run only there, on the 1-minute chart, and the usual rules come after them (bigger trend, costs, news).
 *   trend_scalp      EMA 9, 21 and 50 in order, price dips to the 9 or 21 and closes back with the trend
 *   liquidity_scalp  liquidity sweep, then a break of structure (BOS) the other way that leaves a fair value gap (FVG)
 *   momentum_scalp   the MACD (12, 26, 9) turns across its signal line while the RSI (14) is on the same side of 50, on the 5-minute chart too
 */
const { sign, farPoint, turning, pushing, tail } = require('./common'); const { findSwings } = require('../levels'); const { fairValueGaps } = require('../analysis/smartMoney');
// Fixed on purpose, like the other strategies. Distances are in ATR of the trigger, the rest are candles.
const Q = { touch: 4, chase: 1.5, body: 0.2, close: 0.4, look: 60, swing: 2, sweepAge: 15, pierce: 0.05, bosAge: 5, near: 1, cross: 3, hot: 75, vwap: 240 };
/** A candle that closes with the trade. */
function firm(trigger, side) {
  const c = trigger.candles[trigger.last]; const s = sign(side); const range = c.high - c.low; const ok = s * (c.close - c.open) >= Q.body * trigger.atr()[trigger.last] && (s > 0 ? c.high - c.close : c.close - c.low) <= Q.close * range;
  return { ok, detail: ok ? `firm ${trigger.tf} candle with the ${side}` : 'no firm candle' };
}

function evaluateTrendScalp({ trigger }) {
  const j = trigger.last; const atr = trigger.atr()[j]; const [a, b, c] = [9, 21, 50].map((p) => trigger.ema(p)[j]); if (!(atr > 0) || a === null || b === null || c === null) return null;
  const side = a > b && b > c ? 'buy' : a < b && b < c ? 'sell' : null; if (!side) return null;
  const s = sign(side); const close = trigger.closes[j]; const dipped = s * (farPoint(trigger.candles, Q.touch, side) - a) <= 0; const back = s * (close - a) > 0; if (!dipped || !back) return null;
  const chased = s * (close - a) > Q.chase * atr;
  return { strategy: 'trend_scalp', side, extreme: farPoint(trigger.candles, Q.touch + 2, side), target: null, candle: firm(trigger, side), setup: { ok: !chased, detail: chased ? 'price has already run away from EMA 9' : `EMA 9, 21 and 50 point ${s > 0 ? 'up' : 'down'}, price came back from the dip` }, momentum: turning(trigger, side) };
}

function evaluateLiquidityScalp({ trigger }) {
  const { candles, atrs } = tail(trigger, Q.look); const n = candles.length; const atr = atrs[n - 1]; if (n < Q.look || !(atr > 0)) return null;
  const swings = findSwings(candles, Q.swing, Q.swing); const gaps = fairValueGaps(candles, atrs); const close = candles[n - 1].close; let best = null;
  for (const side of ['buy', 'sell']) {
    const s = sign(side); const stopsAt = s > 0 ? swings.lows : swings.highs; const walls = s > 0 ? swings.highs : swings.lows; const ext = (c) => (s > 0 ? c.low : c.high);
    for (let i = n - 2; i >= Math.max(1, n - 1 - Q.sweepAge); i--) {
      // 1. the sweep: a wick beyond a swing that was known and untouched, and a close back inside
      const c = candles[i]; const swept = stopsAt.filter((p) => p.confirmedAt < i && s * (p.price - ext(c)) >= Q.pierce * atr && s * (c.close - p.price) > 0 && candles.slice(p.index + 1, i).every((x) => s * (ext(x) - p.price) >= 0)); if (!swept.length) continue;
      if (candles.slice(i + 1).some((x) => s * (ext(x) - ext(c)) < 0)) break;   // the low (or high) of the sweep must hold
      // 2. the break of structure: a close beyond the last swing on the other side
      const wall = walls.filter((p) => p.confirmedAt <= i).pop(); if (!wall) continue; const b = candles.findIndex((x, k) => k > i && s * (x.close - wall.price) > 0); if (b < 0 || n - 1 - b > Q.bosAge) continue;
      // 3. the gap that move left behind, still open, with price close to it
      const gap = gaps.filter((g) => g.side === side && g.status !== 'filled' && g.time > c.time).pop(); if (!gap) continue; const edge = s > 0 ? gap.high : gap.low; const near = s * (close - edge) <= Q.near * atr;
      const age = n - 1 - b; if (!best || age < best.age) best = { age, idea: { strategy: 'liquidity_scalp', side, extreme: ext(c), target: null, candle: firm(trigger, side), setup: { ok: near, detail: near ? 'liquidity sweep, break of structure and a fair value gap' : 'price has already left the fair value gap behind' }, momentum: turning(trigger, side) } };
      break;
    }
  }
  return best && best.idea;
}

function evaluateMomentumScalp({ setup, trigger }) {
  const j = trigger.last; const h = trigger.macd().hist; const r = trigger.rsi(); if (j < Q.cross + 1 || h[j - Q.cross] === null || r[j] === null || !(trigger.atr()[j] > 0)) return null;
  const side = h[j] > 0 ? 'buy' : 'sell'; const s = sign(side); let crossed = false; for (let k = j; k > j - Q.cross; k--) if (s * h[k] > 0 && s * h[k - 1] <= 0) crossed = true;
  if (!crossed || s * (r[j] - 50) <= 0) return null; const big = setup.rsi()[setup.last]; const hot = s > 0 ? r[j] > Q.hot : r[j] < 100 - Q.hot; const agrees = big !== null && s * (big - 50) > 0;
  return { strategy: 'momentum_scalp', side, extreme: farPoint(trigger.candles, 6, side), target: null, candle: firm(trigger, side), setup: { ok: !hot && agrees, detail: hot ? `RSI ${r[j].toFixed(0)}: the move is already stretched` : agrees ? `MACD crossed and RSI is ${r[j].toFixed(0)}` : `the ${setup.tf} RSI does not agree` }, momentum: pushing(trigger, side) };
}
/** Average price of the last candles weighted by their volume (all the same when there are no volume figures), and how far price usually strays from it. */
function vwapOf(candles, n = Q.vwap) {
  const l = candles.slice(-n); if (l.length < 60) return null; const vol = l.some((c) => c.volume > 0); let w = 0; let sum = 0; let sq = 0;
  for (const c of l) { const v = vol ? c.volume || 0 : 1; const p = (c.high + c.low + c.close) / 3; w += v; sum += v * p; sq += v * p * p; } if (!(w > 0)) return null;
  const price = sum / w; return { price, sd: Math.sqrt(Math.max(0, sq / w - price * price)) };
}
module.exports = { vwapOf, evaluateTrendScalp, evaluateLiquidityScalp, evaluateMomentumScalp };

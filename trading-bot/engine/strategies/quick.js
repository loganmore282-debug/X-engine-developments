'use strict';
/**
 * Quick moves: only for the quick modes (fast.js). It needs no trend and no range, so it also trades in untidy markets: price dips to its
 * short average, turns, and the trade joins for a short move. Many small trades, so costs matter more here than anywhere else.
 */
const { sign, farPoint, turning } = require('./common');
// Fixed on purpose, like the other strategies.
const Q = { fast: 9, slow: 21, touch: 4, far: 6, chase: 1.5, body: 0.3, close: 0.35, edge: 0.85 };

function evaluateQuick({ setup, trigger, regime }) {
  const j = trigger.last; const f = trigger.ema(Q.fast); const g = trigger.ema(Q.slow); const atr = trigger.atr()[j]; if (f[j] === null || g[j] === null || !(atr > 0)) return null;
  const side = f[j] > g[j] ? 'buy' : 'sell'; const s = sign(side); const c = trigger.candles[j]; const far = farPoint(trigger.candles, Q.touch, side);
  const touched = s * (far - f[j]) <= 0; const back = s * (c.close - f[j]) > 0; const chased = s * (c.close - f[j]) > Q.chase * atr;
  if (!touched || !back) return null;
  // Without a trend, buying at the upper band (or selling at the lower one) is buying the end of the move.
  const b = setup.bb(); const i = setup.last; const pB = (c.close - b.lower[i]) / (b.upper[i] - b.lower[i]); const late = regime.state !== 'trending' && (s > 0 ? pB > Q.edge : pB < 1 - Q.edge);
  const range = c.high - c.low; const candle = s * (c.close - c.open) >= Q.body * atr && (s > 0 ? c.high - c.close : c.close - c.low) <= Q.close * range;
  return {
    strategy: 'quick', side, extreme: farPoint(trigger.candles, Q.far, side), target: null, candle: { ok: candle, detail: candle ? `firm ${trigger.tf} candle with the ${side}` : 'no firm candle' },
    setup: { ok: !chased && !late, detail: chased ? 'price has already run away from its short average' : late ? 'price is already at the edge of its band' : `dipped to the ${trigger.tf} short average and turned` }, momentum: turning(trigger, side),
  };
}
module.exports = { evaluateQuick };

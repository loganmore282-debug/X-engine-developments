'use strict';
/** Small pieces shared by the strategies. s = 1 for a buy, -1 for a sell. */
const sign = (side) => (side === 'buy' ? 1 : -1);
/** The furthest point AGAINST the trade in the last n trigger candles: the stop goes beyond it. */
function farPoint(candles, n, side) { const r = candles.slice(-n); return side === 'buy' ? Math.min(...r.map((c) => c.low)) : Math.max(...r.map((c) => c.high)); }
/** Momentum has turned towards the trade on the trigger timeframe. */
function turning(trigger, side) {
  const h = trigger.macd().hist; const j = trigger.last; const ok = h[j] !== null && h[j - 1] !== null && sign(side) * (h[j] - h[j - 1]) > 0;
  return { ok, detail: `MACD histogram on ${trigger.tf} ${ok ? 'turning with' : 'not turning with'} the ${side}` };
}
/** Momentum pushes in the direction of a break: MACD on the right side of zero and RSI on the right side of the middle. */
function pushing(trigger, side) {
  const j = trigger.last; const h = trigger.macd().hist[j]; const r = trigger.rsi()[j]; const s = sign(side); const ok = h !== null && r !== null && s * h > 0 && s * (r - 50) >= 5;
  return { ok, detail: `${trigger.tf} momentum ${ok ? 'pushes with' : 'does not push with'} the ${side}${r === null ? '' : ` (RSI ${r.toFixed(0)})`}` };
}
/** The last candles of a frame, with matching ATR values, so that long histories cost nothing. */
const tail = (frame, n) => ({ candles: frame.candles.slice(-n), atrs: frame.atr().slice(-n) });

module.exports = { sign, farPoint, turning, pushing, tail };

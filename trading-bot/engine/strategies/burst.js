'use strict';
/**
 * Momentum bursts: only for "Turbo" and "Scalper". Price leaves the last hour's worth of trigger candles with one strong candle, and the trade joins at
 * once instead of waiting for a retest. Early means more false starts, so the stop goes behind the candle that started the move.
 */
const { sign, farPoint, pushing } = require('./common');
const Q = { back: 12, body: 0.8, share: 0.6, close: 0.25, chase: 3.5 };   // fixed on purpose, like the other strategies

function evaluateBurst({ trigger }) {
  const j = trigger.last; const atr = trigger.atr()[j - 1]; const avg = trigger.ema(21)[j]; const c = trigger.candles[j]; if (j < Q.back + 1 || !(atr > 0) || avg === null) return null;
  const side = c.close > c.open ? 'buy' : 'sell'; const s = sign(side); const before = trigger.candles.slice(j - Q.back, j); const edge = s > 0 ? Math.max(...before.map((x) => x.high)) : Math.min(...before.map((x) => x.low));
  if (s * (c.close - edge) <= 0) return null;
  const range = c.high - c.low; const body = s * (c.close - c.open); const strong = body >= Q.body * atr && body >= Q.share * range && (s > 0 ? c.high - c.close : c.close - c.low) <= Q.close * range;
  const chased = s * (c.close - avg) > Q.chase * atr;
  return {
    strategy: 'burst', side, extreme: farPoint(trigger.candles, 2, side), target: null, candle: { ok: strong, detail: strong ? `strong ${trigger.tf} candle with the ${side}` : 'the candle is not strong enough' },
    setup: { ok: !chased, detail: chased ? 'price has already run too far' : `price breaks the last ${Q.back} ${trigger.tf} candles` }, momentum: pushing(trigger, side),
  };
}
module.exports = { evaluateBurst };

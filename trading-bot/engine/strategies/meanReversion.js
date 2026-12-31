'use strict';
/**
 * Mean reversion: in a proven range, buy near the lower edge and sell near the upper edge, only when RSI shows the push
 * to the edge is exhausted. Nothing is done in the middle, where neither side has an advantage.
 */
function evaluateRange({ setup, trigger, regime, range, cfg }) {
  const r = cfg.range; const j = trigger.last; const close = trigger.closes[j]; const recent = trigger.candles.slice(-r.edgeCandles);
  const none = (detail, side = null) => ({ strategy: 'range', side, extreme: null, target: null, setup: { ok: false, detail }, momentum: { ok: false, detail: 'RSI not judged: no valid range edge' } });
  if (!range.ok) return none(`no valid range: ${range.why}`);
  const atr = regime.atr; const near = r.nearEdgeAtr * atr;
  const pos = (close - range.low) / (range.high - range.low);
  const side = pos <= 1 / 3 ? 'buy' : pos >= 2 / 3 ? 'sell' : null;
  if (!side) return none('price is in the middle of the range');
  const extreme = side === 'buy' ? Math.min(...recent.map((c) => c.low)) : Math.max(...recent.map((c) => c.high));
  const touched = side === 'buy' ? extreme <= range.low + near : extreme >= range.high - near;
  // The present price against the last closed bands of the setup timeframe.
  const bb = setup.bb(); const i = setup.last; const pB = (close - bb.lower[i]) / (bb.upper[i] - bb.lower[i]);
  const bandOk = side === 'buy' ? pB <= r.percentB : pB >= 1 - r.percentB;

  // The confirmation candle itself lifts RSI, so the extreme is looked for in the recent candles, not only the last.
  const rs = trigger.rsi().slice(-r.edgeCandles).filter((v) => v !== null);
  const ext = side === 'buy' ? Math.min(...rs) : Math.max(...rs);
  const rsiOk = side === 'buy' ? ext < r.rsiOversold : ext > r.rsiOverbought;
  return {
    strategy: 'range', side, extreme,
    // The opposite edge is an obstacle and the natural target, so it joins the zones.
    target: side === 'buy' ? { low: range.high, high: range.high + near, touches: range.touchesHigh, timeframe: setup.tf, role: 'resistance', inside: false } : { low: range.low - near, high: range.low, touches: range.touchesLow, timeframe: setup.tf, role: 'support', inside: false },
    setup: { ok: touched && bandOk, detail: !touched ? `price has not reached the ${side === 'buy' ? 'lower' : 'upper'} edge` : !bandOk ? `%B ${pB.toFixed(2)} is not at an extreme` : `at the ${side === 'buy' ? 'lower' : 'upper'} edge; ${range.why}; %B ${pB.toFixed(2)}` },
    momentum: { ok: rsiOk, detail: `RSI reached ${ext.toFixed(1)}, needs ${side === 'buy' ? 'below ' + r.rsiOversold : 'above ' + r.rsiOverbought}`, rsi: rs[rs.length - 1], rsiExtreme: ext },
  };
}

module.exports = { evaluateRange };

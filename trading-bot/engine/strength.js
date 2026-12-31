'use strict';
/**
 * How strong the signal on a pair is right now, 0 to 100, and the entry for people who do not want to wait for a full signal.
 *   0 to 34    no direction worth naming        35 to 69   price leans one way, but the style's rules are not all met
 *   70 to 100  the style's own signal is there: at 70 and above the engine says "enter"
 * It counts how much agrees. It is NOT the chance of winning: on real past prices early entries did no better than full ones.
 * An early entry (`earlyEntry`) exists only on demo accounts without limits. It has the style's own stop-loss and target, and it never happens in
 * a price shock, around big news, in the rollover hour, at the weekend, with a wide spread or with old prices.
 */
const { roundPrice, isNum } = require('./stops'); const { median } = require('./indicators'); const { aggregate, closedCandles, makeFrame } = require('./candles');
const FULL = 70; const LEAN = 35;
// What no percentage gets past.
const HARD = /^(bad_|internal_error|missing_timeframe|not_enough_candles|stale_data|no_volatility|volatility_spike|news|spread|weekend|friday_cutoff|rollover|off_session)/;

/** -1 (down) to 1 (up): where price and its averages stand on the three timeframes, the trigger counting least. */
function leanOf(frames) {
  return 0.4 * partOf(frames.higher) + 0.35 * partOf(frames.setup) + 0.25 * partOf(frames.trigger);
}
function partOf(f) {
    const i = f.last; const a = f.atr()[i]; const quick = f.ema(9)[i]; const slow = f.ema(21)[i]; const back = f.ema(21)[i - 5]; if (!(a > 0) || slow === null || back == null) return 0;
    const clip = (v) => Math.max(-1, Math.min(1, v)); return (clip((f.closes[i] - slow) / a) + clip(2 * (quick - slow) / a) + clip(2 * (slow - back) / a)) / 3;
}
/**
 * The direction in which the 5-minute, 15-minute and 1-hour charts all point, or null when they do not agree (or the 1-hour one cannot be told).
 * On real past prices scalps that went with all three lost clearly less than the others, on both parts of the prices. Day trades did not, so only Scalping asks for it.
 */
function trendSide(frames, now, cfg) {
  const h1 = closedCandles(aggregate(frames.higher.candles, 'H1'), 'H1', now, 500); if (!h1.ok || h1.candles.length < 27) return null;
  const v = [partOf(frames.setup), partOf(frames.higher), partOf(makeFrame('H1', h1.candles, cfg))]; return v.every((x) => x > 0.2) ? 'buy' : v.every((x) => x < -0.2) ? 'sell' : null;
}
/**
 * Is there too little going on to scalp? ATR far below its usual size on the 15-minute chart, or an ADX that says there is no trend at all. Returns a code or ''.
 * On real past prices the quiet market lost clearly more on both parts (-0.22 and -0.21 R), no trend a little more. Too few candles = not known = no objection.
 */
function tooCalm(frames, lim) {
  const f = frames.higher; const i = f.last; const l = f.atr(); const usual = l.slice(Math.max(0, i - 200), i + 1).filter((v) => v !== null); const adx = f.adx().adx[i];
  if (usual.length >= 60 && l[i] < lim.atr * median(usual)) return 'too_quiet'; return adx !== null && adx < lim.adx ? 'weak_trend' : '';
}
/** For a style that trades back to the middle: far above the average means down. */
function stretchOf({ setup }) { const i = setup.last; const a = setup.atr()[i]; const e = setup.ema(21)[i]; return a > 0 && e !== null ? Math.max(-1, Math.min(1, (e - setup.closes[i]) / (2.5 * a))) : 0; }

/**
 * Is the chart promising, although the style's rules are not all met? All of these must hold:
 *   the three timeframes point the same way, the last candle closed that way, the short average is still moving, and price has not run away from it.
 */
function promising(frames, side, mode) {
  if (!frames) return false; const s = side === 'buy' ? 1 : -1; const f = frames.trigger; const i = f.last; const a = f.atr()[i]; const e = f.ema(9); if (!(a > 0) || e[i - 3] == null) return false; const c = f.candles[i];
  const candle = s * (c.close - c.open) > 0 && s * (c.close - (c.high + c.low) / 2) > 0; const room = s * (c.close - e[i]) < 1.5 * a;
  if (mode === 'reversion') return candle && s * stretchOf(frames) > 0.5;
  return candle && room && s * (e[i] - e[i - 3]) > 0 && ['higher', 'setup', 'trigger'].every((k) => s * partOf(frames[k]) > 0.15);
}
/** Returns { percent, side }. `out` is the engine's finished answer. */
function strengthOf(out, frames, mode) {
  if (out.decision === 'enter') return { percent: Math.min(100, FULL + Math.round(7.5 * out.confluence.passed)), side: out.side };
  if (!frames || out.blockedBy.some((c) => HARD.test(c))) return { percent: 0, side: null };
  const v = mode === 'reversion' ? stretchOf(frames) : leanOf(frames); const own = v >= 0 ? 'buy' : 'sell'; const size = Math.abs(v);
  const side = out.side || own; const agrees = side === own ? size : 0; const c = out.confluence; const signals = out.side ? Math.min(1, c.passed / Math.max(1, c.required)) : 0;
  return { percent: Math.min(FULL - 1, Math.round(100 * (0.62 * agrees + 0.25 * signals))), side };
}

/** The same stop and target rules as every other entry of the style, without a chart level behind them. */
function earlyEntry({ out, side, close, spread, atr, spec, cfg }) {
  const st = cfg.stops; const s = side === 'buy' ? 1 : -1; const sp = isNum(spread) && spread > 0 ? spread : 0; const entry = roundPrice(side === 'buy' ? close + sp : close, spec);
  const costs = sp + (spec.commissionPerLot > 0 ? spec.commissionPerLot * spec.tickSize / spec.tickValue : 0); const risk = Math.max(st.slAtr * atr, Math.min(st.minCostMultiple * costs / st.rewardRisk, st.maxSlAtr * atr), isNum(spec.minStopDistance) ? 1.5 * spec.minStopDistance : 0);
  if (st.maxCostPart > 0 && costs > st.maxCostPart * risk) return null;   // dear for a move this small: the same rule as for full signals
  const sl = roundPrice(entry - s * risk, spec, -s); const tp = roundPrice(entry + s * st.rewardRisk * risk, spec); if (!(sl > 0) || !(tp > 0) || s * (entry - sl) <= 0 || s * (tp - entry) <= 0) return null;
  return { ...out, decision: 'enter', early: true, strategy: 'early', side, entry, sl, tp, rr: Number((Math.abs(tp - entry) / Math.abs(entry - sl)).toFixed(4)), blockedBy: [], reasons: [`${out.strength} percent: price leans ${side === 'buy' ? 'up' : 'down'}, taken early as you chose`, ...out.reasons], signalId: `${out.symbol}:${side}:${out.trigger.time}`, evidence: { points: 0, strong: false, ride: false, checks: [] } };
}
module.exports = { FULL, LEAN, strengthOf, earlyEntry, leanOf, promising, trendSide, tooCalm, partOf };

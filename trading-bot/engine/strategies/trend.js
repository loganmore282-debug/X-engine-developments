'use strict';
/**
 * Trend following: do not chase the move, wait for a pullback into the 21/50 average area and join when momentum
 * turns back with the trend. Entering on the pullback puts the stop near and the old extreme ahead as room.
 */
function evaluateTrend({ setup, trigger, regime, cfg }) {
  const t = cfg.trend; const i = setup.last; const j = trigger.last; const side = regime.direction === 'up' ? 'buy' : 'sell'; const s = side === 'buy' ? 1 : -1;
  const fast = setup.ema(t.emaFast)[i]; const slow = setup.ema(t.emaSlow)[i]; const long = setup.ema(t.emaLong)[i]; const atr = setup.atr()[i];
  const close = trigger.closes[j]; const recent = trigger.candles.slice(-t.pullbackCandles);
  // The far point of the pullback; the stop goes beyond it.
  const extreme = side === 'buy' ? Math.min(...recent.map((c) => c.low)) : Math.max(...recent.map((c) => c.high));

  const aligned = s * (setup.closes[i] - long) > 0 && s * (slow - long) > 0;
  const touched = s * (extreme - fast) <= t.zoneTolAtr * atr;
  const held = s * (close - slow) >= -t.failAtr * atr;
  const near = s * (close - fast) <= t.maxExtensionAtr * atr;
  const why = !aligned ? `price and EMA${t.emaSlow} are not on the ${side} side of EMA${t.emaLong}`
    : !touched ? `no pullback into the EMA${t.emaFast}/EMA${t.emaSlow} area yet`
      : !held ? `the pullback went through EMA${t.emaSlow}`
        : !near ? 'price has already run away from the averages' : `pullback into the EMA${t.emaFast}/EMA${t.emaSlow} area with EMA${t.emaLong} behind it`;

  const h = trigger.macd().hist; const line = setup.macd().line[i];
  const turning = h[j - 1] !== null && s * (h[j] - h[j - 1]) > 0; const withTrend = s * line > 0;
  return {
    strategy: 'trend', side, extreme, target: null,
    setup: { ok: aligned && touched && held && near, detail: why },
    momentum: { ok: turning && withTrend, detail: `MACD: ${trigger.tf} histogram ${turning ? 'turning with' : 'not turning with'} the trend, ${setup.tf} line ${withTrend ? 'on' : 'not on'} the ${side} side of zero`, macdHist: h[j], macdHistPrev: h[j - 1], macdLine: line },
  };
}

module.exports = { evaluateTrend };

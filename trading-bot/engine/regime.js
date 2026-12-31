'use strict';
/**
 * What kind of market is this? Trend rules lose in a range and range rules lose in a trend, so the first job is to
 * tell them apart and to do nothing when the answer is unclear.
 *   trending: ADX high and the averages agree on a direction
 *   ranging:  ADX low, no squeeze, price not walking outside the bands
 *   spike:    volatility far above normal (stops get jumped, spreads widen)
 *   unclear:  everything else
 */
const { median, trueRange } = require('./indicators');

function classifyRegime(setup, trigger, cfg) {
  const r = cfg.regime; const i = setup.last;
  const d = setup.adx(); const bb = setup.bb(); const atrs = setup.atr();
  const adx = d.adx[i]; const plusDI = d.plusDI[i]; const minusDI = d.minusDI[i]; const bandwidth = bb.bandwidth[i]; const percentB = bb.percentB[i]; const atr = atrs[i];
  const out = { state: 'unclear', direction: null, timeframe: setup.tf, adx, plusDI, minusDI, bandwidth, bandwidthPercentile: null, percentB, squeeze: false, atr, atrRatio: null, why: '' };
  if (adx === null || bandwidth === null || !(atr > 0)) { out.why = 'not enough data or no movement'; return out; }

  const bw = bb.bandwidth.slice(Math.max(0, i - r.bandwidthLookback + 1), i + 1).filter((v) => v !== null);
  let below = 0; for (const v of bw) if (v < bandwidth) below++;
  out.bandwidthPercentile = 100 * below / bw.length; out.squeeze = out.bandwidthPercentile < r.squeezePercentile;
  out.atrRatio = atr / median(atrs.slice(Math.max(0, i - r.atrMedianLookback + 1), i + 1).filter((v) => v !== null));

  // Each recent trigger candle is compared with the ATR from BEFORE it, so the shock cannot hide in its own average.
  const ta = trigger.atr();
  for (let k = Math.max(1, trigger.last - r.spikeCandleMemory + 1); k <= trigger.last; k++) {
    if (ta[k - 1] > 0 && trueRange(trigger.candles, k) >= r.spikeCandleAtr * ta[k - 1]) { out.state = 'spike'; out.why = `a ${trigger.tf} candle was ${(trueRange(trigger.candles, k) / ta[k - 1]).toFixed(1)} times the normal size`; return out; }
  }
  if (out.atrRatio >= r.spikeAtrRatio) { out.state = 'spike'; out.why = `ATR is ${out.atrRatio.toFixed(1)} times its median`; return out; }

  if (adx >= r.adxTrend) {
    const f = setup.ema(cfg.trend.emaFast)[i]; const s = setup.ema(cfg.trend.emaSlow)[i];
    const dir = f > s ? 'up' : 'down'; const against = dir === 'up' ? minusDI - plusDI : plusDI - minusDI;
    // In a normal pullback the DI lines may cross slightly. A large disagreement means ADX is measuring a move the other way.
    if (against > r.diConflict) { out.why = `ADX ${adx.toFixed(1)} is high but its direction disagrees with the averages`; return out; }
    out.state = 'trending'; out.direction = dir; out.why = `ADX ${adx.toFixed(1)} and averages pointing ${dir}`; return out;
  }
  if (adx <= r.adxRange) {
    if (out.squeeze) { out.why = `ADX ${adx.toFixed(1)} is low but the bands are squeezed, a breakout may follow`; return out; }
    const o = (k) => bb.percentB[k] > 1 || bb.percentB[k] < 0;
    if (o(i) && o(i - 1)) { out.why = 'two closes in a row outside the bands, the range may be breaking'; return out; }
    out.state = 'ranging'; out.why = `ADX ${adx.toFixed(1)} is low`; return out;
  }
  out.why = `ADX ${adx.toFixed(1)} is between ${r.adxRange} and ${r.adxTrend}: transition`;
  return out;
}

module.exports = { classifyRegime };

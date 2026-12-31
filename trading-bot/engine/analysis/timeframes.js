'use strict';
/** All timeframes: building higher ones from lower ones, and the top-down trend map. */
const { TF_MS, bucketStart, closeTime } = require('../candles');
const { trendState } = require('./structure');

const ORDER = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN'];

/**
 * Build candles of a higher timeframe. The last one is flagged `forming` until its period is over (judged by `now`, or by
 * the end of the source when now is not given). The first is flagged `partial` when the source begins in its middle.
 * `count` = source candles inside, so that a sliver (for example one Sunday hour) can be recognised.
 */
function resample(candles, fromTf, toTf, { sessionOpenUtc = 0, now } = {}) {
  if (!TF_MS[fromTf] || !TF_MS[toTf]) throw new RangeError('unknown timeframe');
  if (TF_MS[toTf] <= TF_MS[fromTf]) throw new RangeError('can only build a higher timeframe from a lower one');
  if (!Number.isInteger(sessionOpenUtc) || sessionOpenUtc < 0 || sessionOpenUtc > 23) throw new RangeError('sessionOpenUtc must be an hour from 0 to 23');
  const out = []; let g = null; let end = -Infinity;
  for (const c of candles) {
    if (!g || c.time >= end) {
      const time = bucketStart(c.time, toTf, sessionOpenUtc); end = closeTime(time, toTf);
      g = { time, open: c.open, high: c.high, low: c.low, close: c.close, volume: 0, count: 0 };
      if (!out.length && c.time > time) g.partial = true;
      out.push(g);
    }
    if (c.high > g.high) g.high = c.high; if (c.low < g.low) g.low = c.low;
    g.close = c.close; g.volume += c.volume || 0; g.count++;
  }
  if (g) { const l = candles[candles.length - 1]; if (l.forming || (now === undefined ? closeTime(l.time, fromTf) : now) < end) g.forming = true; }
  return out;
}

/**
 * Trend state of every timeframe, highest first, and how far they agree: +100 = all up, -100 = all down. Every
 * timeframe with enough data counts the same; there is no evidence here for any other weighting.
 */
function trendMap(frames, cfg) {
  const states = []; let sum = 0; let known = 0;
  for (const tf of [...ORDER].reverse()) {
    if (!frames[tf]) continue;
    const t = trendState(frames[tf], cfg); states.push({ timeframe: tf, ...t });
    if (t.state !== 'unknown') { known++; sum += t.state === 'up' ? 1 : t.state === 'down' ? -1 : 0; }
  }
  return { states, known, alignment: known ? Math.round(100 * sum / known) : 0 };
}

module.exports = { ORDER, resample, trendMap };

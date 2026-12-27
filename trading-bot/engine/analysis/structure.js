'use strict';
/** Trend of one timeframe: Dow structure, moving-average ribbon, Supertrend, Ichimoku, combined into one number. */
const { findSwings, structure } = require('../levels');
const { atr: atrOf } = require('../indicators');

/**
 * Walk through the candles and note every close beyond the last confirmed swing. In the direction of the trend it is a
 * break of structure (bos, continuation), against it a change of character (choch, first sign of a turn).
 */
function structureEvents(candles, swings) {
  const events = []; let trend = null; let hi = null; let lo = null; let a = 0; let b = 0;
  for (let i = 0; i < candles.length; i++) {
    while (a < swings.highs.length && swings.highs[a].confirmedAt < i) hi = swings.highs[a++];
    while (b < swings.lows.length && swings.lows[b].confirmedAt < i) lo = swings.lows[b++];
    const c = candles[i].close;
    if (hi && c > hi.price) { events.push({ type: trend === 'down' ? 'choch' : 'bos', side: 'buy', index: i, time: candles[i].time, level: hi.price }); trend = 'up'; hi = null; } else if (lo && c < lo.price) { events.push({ type: trend === 'up' ? 'choch' : 'bos', side: 'sell', index: i, time: candles[i].time, level: lo.price }); trend = 'down'; lo = null; }
  }
  return { trend, last: events[events.length - 1] || null, events: events.slice(-5) };
}

/** Supertrend(10, 3), Wilder ATR. dir 1 = up, -1 = down. */
function supertrend(candles, p = 10, mult = 3) {
  const a = atrOf(candles, p); const n = candles.length; const dir = new Array(n).fill(null); const line = new Array(n).fill(null); let up = 0; let dn = 0; let d = 1;
  for (let i = 0; i < n; i++) {
    if (a[i] === null) continue;
    const mid = (candles[i].high + candles[i].low) / 2; const u = mid + mult * a[i]; const l = mid - mult * a[i]; const c = candles[i].close;
    if (i === 0 || a[i - 1] === null) { up = u; dn = l; d = c >= mid ? 1 : -1; } else {
      const prev = candles[i - 1].close; const pu = up; const pl = dn;
      up = u < pu || prev > pu ? u : pu; dn = l > pl || prev < pl ? l : pl; // bands only tighten until price crosses them
      if (d === 1 && c < pl) d = -1; else if (d === -1 && c > pu) d = 1;
    }
    dir[i] = d; line[i] = d === 1 ? dn : up;
  }
  return { dir, line };
}

/**
 * Ichimoku(9, 26, 52) at the last candle. The cloud over today was computed 26 candles ago; the future cloud uses only
 * today's data. The chikou line is left out: it compares today with the past, which adds nothing here.
 */
function ichimoku(candles) {
  const n = candles.length; if (n < 78) return null;
  const mid = (end, p) => { let h = -Infinity; let l = Infinity; for (let i = end - p + 1; i <= end; i++) { if (candles[i].high > h) h = candles[i].high; if (candles[i].low < l) l = candles[i].low; } return (h + l) / 2; };
  const spans = (i) => { const t = mid(i, 9); const k = mid(i, 26); return { tenkan: t, kijun: k, a: (t + k) / 2, b: mid(i, 52) }; };
  const now = spans(n - 1); const cloud = spans(n - 27); const c = candles[n - 1].close; const top = Math.max(cloud.a, cloud.b); const bottom = Math.min(cloud.a, cloud.b);
  const position = c > top ? 'above' : c < bottom ? 'below' : 'inside';
  return { tenkan: now.tenkan, kijun: now.kijun, cloudTop: top, cloudBottom: bottom, position, twist: Math.sign(cloud.a - cloud.b) !== Math.sign(now.a - now.b), vote: position === 'above' && now.tenkan >= now.kijun ? 1 : position === 'below' && now.tenkan <= now.kijun ? -1 : 0 };
}

/** Order of the averages 21, 50, 100 and (if there is enough history) 200, and the slope of the 50. */
function ribbon(frame) {
  const i = frame.last; const v = [21, 50, 100, 200].map((p) => frame.ema(p)[i]).filter((x) => x !== null); const a = frame.atr()[i];
  if (v.length < 3 || !(a > 0)) return null;
  const sorted = (s) => v.every((x, k) => k === 0 || s * (v[k - 1] - x) > 0); const old = frame.ema(50)[i - 10];
  return { order: sorted(1) ? 1 : sorted(-1) ? -1 : 0, averages: v.length, slopeAtr: old === null || old === undefined ? null : (v[1] - old) / a };
}

/**
 * strength: -100 (everything says down) to 100 (everything says up) = mean of the votes that could be computed.
 * These votes overlap (all follow price), so 100 means "clear", not "certain".
 */
function trendState(frame, cfg) {
  const i = frame.last; if (i < 59) return { state: 'unknown', strength: 0, votes: {} };
  const sw = findSwings(frame.candles, cfg.zones.swingLeft, cfg.zones.swingRight); const st = structure(sw); const ev = structureEvents(frame.candles, sw);
  const rb = ribbon(frame); const sup = supertrend(frame.candles); const ich = ichimoku(frame.candles); const d = frame.adx(); const adx = d.adx[i];
  const votes = {
    structure: st === 'up' ? 1 : st === 'down' ? -1 : 0, ribbon: rb && rb.order, slope: rb && rb.slopeAtr !== null ? (rb.slopeAtr > 0.3 ? 1 : rb.slopeAtr < -0.3 ? -1 : 0) : null,
    supertrend: sup.dir[i], ichimoku: ich && ich.vote, directional: adx === null ? null : adx >= cfg.regime.adxRange ? Math.sign(d.plusDI[i] - d.minusDI[i]) : 0,
  };
  const k = Object.values(votes).filter((v) => v !== null); const strength = Math.round(100 * k.reduce((s, v) => s + v, 0) / k.length);
  return { state: strength >= 50 ? 'up' : strength <= -50 ? 'down' : 'range', strength, votes, adx, structure: st, lastBreak: ev.last, supertrend: sup.line[i], ichimoku: ich };
}

module.exports = { structureEvents, supertrend, ichimoku, ribbon, trendState };

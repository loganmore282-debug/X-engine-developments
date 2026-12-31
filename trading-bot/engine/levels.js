'use strict';
/** Swings, support/resistance zones, higher-timeframe direction and trading ranges. */

/**
 * Swing highs and lows. A swing at candle i is only KNOWN at i+right, so candles without `right` successors yield
 * nothing: the engine never acts on a swing before a trader could have seen it.
 */
function findSwings(candles, left, right) {
  const highs = []; const lows = [];
  for (let i = left; i < candles.length - right; i++) {
    let hi = true; let lo = true; const h = candles[i].high; const l = candles[i].low;
    for (let k = i - left; k <= i + right && (hi || lo); k++) {
      if (k === i) continue;
      // Strict on the left only: of two equal highs the first one is the swing.
      if (k < i ? candles[k].high >= h : candles[k].high > h) hi = false;
      if (k < i ? candles[k].low <= l : candles[k].low < l) lo = false;
    }
    if (hi) highs.push({ index: i, price: h, confirmedAt: i + right });
    if (lo) lows.push({ index: i, price: l, confirmedAt: i + right });
  }
  return { highs, lows };
}

/** Higher highs and higher lows = up; lower highs and lower lows = down; anything else = mixed. */
function structure({ highs, lows }) {
  if (highs.length < 2 || lows.length < 2) return 'mixed';
  const [h1, h2] = highs.slice(-2); const [l1, l2] = lows.slice(-2);
  if (h2.price > h1.price && l2.price > l1.price) return 'up';
  if (h2.price < h1.price && l2.price < l1.price) return 'down';
  return 'mixed';
}

/**
 * Overall direction: position against EMA200, slope of EMA200, and swing structure must not contradict each other.
 * Structure may be "mixed" (a normal pullback breaks one leg of it) but not opposite.
 */
function higherBias(frame, swings, cfg) {
  const i = frame.last; const e = frame.ema(cfg.htf.emaPeriod); const a = frame.atr()[i]; const back = e[i - cfg.htf.slopeLookback];
  const st = structure(swings);
  if (!(a > 0) || e[i] === null || back === null || back === undefined) return { bias: 'neutral', structure: st, ema: e[i], slopeAtr: null };
  const slopeAtr = (e[i] - back) / a; const min = cfg.htf.minSlopeAtr; const close = frame.closes[i];
  let bias = 'neutral';
  if (close > e[i] && slopeAtr >= min && st !== 'down') bias = 'up';
  else if (close < e[i] && slopeAtr <= -min && st !== 'up') bias = 'down';
  return { bias, structure: st, ema: e[i], slopeAtr };
}

/** Cluster swings into zones. Highs and lows go together, because broken resistance often becomes support. */
function buildZones(candles, swings, atr, cfg) {
  const z = cfg.zones; const lastHigh = swings.highs[swings.highs.length - 1]; const lastLow = swings.lows[swings.lows.length - 1];
  const pts = [...swings.highs, ...swings.lows].sort((a, b) => a.price - b.price || a.index - b.index);
  const zones = []; let g = [];
  const flush = () => {
    if (!g.length) return;
    const latest = g.includes(lastHigh) || g.includes(lastLow);
    if (g.length >= z.minTouches || latest) {
      const lo = g[0].price; const hi = g[g.length - 1].price; const mid = (lo + hi) / 2; const half = Math.max((hi - lo) / 2, z.minWidthAtr * atr / 2);
      const strength = g.reduce((s, p) => s + Math.pow(0.5, (candles.length - 1 - p.index) / z.recencyHalfLife), 0);
      zones.push({ low: mid - half, high: mid + half, touches: g.length, strength, lastTouch: candles[Math.max(...g.map((p) => p.index))].time, timeframe: null });
    }
    g = [];
  };
  for (const p of pts) { if (g.length && p.price - g[0].price > z.widthAtr * atr) flush(); g.push(p); }
  flush();
  return zones;
}

/**
 * Which way each zone works for the present price. A zone below price is support, above is resistance. When price is
 * INSIDE a zone its role depends on where price came from: from above it is being tested as support, from below as
 * resistance. If that cannot be told, the role is 'both' and it blocks either side.
 */
function assignRoles(zones, price, closes) {
  return zones.map((z) => {
    let role = 'both';
    if (price > z.high) role = 'support'; else if (price < z.low) role = 'resistance';
    else for (let i = closes.length - 1; i >= 0; i--) { if (closes[i] > z.high) { role = 'support'; break; } if (closes[i] < z.low) { role = 'resistance'; break; } }
    return { ...z, role, inside: price >= z.low && price <= z.high };
  });
}

const nearestZones = (zones, price, n) => {
  const above = zones.filter((z) => (z.low + z.high) / 2 >= price).sort((a, b) => a.low - b.low).slice(0, n);
  const below = zones.filter((z) => (z.low + z.high) / 2 < price).sort((a, b) => b.high - a.high).slice(0, n);
  return [...below.reverse(), ...above];
};

/** The largest group of prices within `tol`; among equals the most extreme one. */
function bestCluster(points, tol, upper) {
  const a = [...points].sort((x, y) => x.price - y.price || x.index - y.index); let best = null; let s = 0;
  for (let e = 0; e < a.length; e++) {
    while (a[e].price - a[s].price > tol) s++;
    const g = a.slice(s, e + 1);
    if (!best || g.length > best.length || (g.length === best.length && upper)) best = g;
  }
  return best;
}

/**
 * Is price moving sideways between two edges that were BOTH respected several times? Low ADX alone is not enough:
 * a market can lack direction without having edges worth trading.
 */
function detectRange(frame, swings, cfg) {
  const r = cfg.range; const c = frame.candles; const from = c.length - r.lookback; const atr = frame.atr()[frame.last];
  const no = (why) => ({ ok: false, why });
  if (!(atr > 0)) return no('no ATR');
  const tol = r.toleranceAtr * atr;
  const hi = bestCluster(swings.highs.filter((p) => p.index >= from), tol, true);
  const lo = bestCluster(swings.lows.filter((p) => p.index >= from), tol, false);
  if (!hi || !lo || hi.length < r.minTouches || lo.length < r.minTouches) return no(`edges not confirmed: ${hi ? hi.length : 0} touches above, ${lo ? lo.length : 0} below, ${r.minTouches} needed on each side`);
  const mean = (g) => g.reduce((s, p) => s + p.price, 0) / g.length;
  const high = mean(hi); const low = mean(lo); const heightAtr = (high - low) / atr;
  if (heightAtr < r.minHeightAtr || heightAtr > r.maxHeightAtr) return no(`range height ${heightAtr.toFixed(1)} ATR is outside ${r.minHeightAtr} to ${r.maxHeightAtr}`);
  const first = Math.min(...hi.map((p) => p.index), ...lo.map((p) => p.index)); const n = c.length - first;
  if (n < r.minCandles) return no(`range is only ${n} candles old, ${r.minCandles} needed`);
  let out = 0; for (let i = first; i < c.length; i++) if (c[i].close > high + tol || c[i].close < low - tol) out++;
  const outsidePercent = 100 * out / n; const close = c[c.length - 1].close;
  if (outsidePercent > r.maxOutsidePercent) return no(`${outsidePercent.toFixed(0)} percent of closes are outside the edges`);
  if (close > high + tol || close < low - tol) return no('price has closed outside the range');
  return { ok: true, high, low, touchesHigh: hi.length, touchesLow: lo.length, candles: n, heightAtr, why: `range ${n} candles old, ${hi.length} touches above and ${lo.length} below` };
}

module.exports = { findSwings, structure, higherBias, buildZones, assignRoles, nearestZones, detectRange };

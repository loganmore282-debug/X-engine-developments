'use strict';
/** How much the market moves, compared with its own habit, and what the sessions did today. */
const { trueRange } = require('../indicators');
const { inWindow } = require('../sessions');
const { asianRange } = require('./keyLevels');
const DAY = 86400000;

/** Share (0 to 100) of the last n values that are below the present one. */
function percentile(values, n = 500) { const v = values.slice(-n).filter((x) => x !== null); if (v.length < 50) return null; const x = v[v.length - 1]; let b = 0; for (const y of v) if (y < x) b++; return 100 * b / v.length; }

/** Bollinger inside Keltner (EMA20 plus and minus 1.5 ATR) = compression. The first candle outside again = expansion. */
function compression(frame) {
  const i = frame.last; const bb = frame.bb(); const e = frame.ema(20); const a = frame.atr();
  const inside = (k) => (k < 0 || bb.upper[k] === null || e[k] === null || a[k] === null ? null : bb.upper[k] < e[k] + 1.5 * a[k] && bb.lower[k] > e[k] - 1.5 * a[k]); if (inside(i) === null) return null;
  let bars = 0; while (inside(i - bars)) bars++; let recent = false; for (let k = 1; k <= 3; k++) if (inside(i - k)) recent = true;
  return { state: bars ? 'compressed' : recent ? 'expanding' : 'normal', bars, keltnerUpper: e[i] + 1.5 * a[i], keltnerLower: e[i] - 1.5 * a[i] };
}

/** Average candle range per session, compared with the average over all candles. */
function sessionProfile(candles, cfg) {
  const names = [{ name: 'Asia', start: cfg.analysis.asiaStart, end: cfg.analysis.asiaEnd }, ...cfg.sessions.windows]; let all = 0; const sums = names.map(() => [0, 0]);
  for (const c of candles) { const r = c.high - c.low; all += r; const m = Math.floor((c.time % DAY) / 60000); names.forEach((w, k) => { if (inWindow(m, w.start, w.end)) { sums[k][0] += r; sums[k][1]++; } }); }
  const avg = all / candles.length; return names.map((w, k) => ({ name: w.name, relativeRange: sums[k][1] && avg > 0 ? sums[k][0] / sums[k][1] / avg : null }));
}

/** Jumps between one close and the next open of at least half an ATR, and whether price came back to close them. */
function gaps(candles, atrs, tfMs, lookback = 200) {
  const out = []; const n = candles.length;
  for (let i = Math.max(1, n - lookback); i < n; i++) {
    const a = candles[i - 1].close; const d = candles[i].open - a; if (!(atrs[i - 1] > 0) || Math.abs(d) < 0.5 * atrs[i - 1]) continue; let filled = false;
    for (let k = i; k < n && !filled; k++) filled = d > 0 ? candles[k].low <= a : candles[k].high >= a; out.push({ time: candles[i].time, from: a, to: candles[i].open, side: d > 0 ? 'up' : 'down', afterBreak: candles[i].time - candles[i - 1].time > 3 * tfMs, filled });
  }
  return out;
}

/** Candles of news size: range at least `mult` times the ATR before them. */
function shockCandles(candles, atrs, mult, lookback = 100) { const out = []; for (let i = Math.max(1, candles.length - lookback); i < candles.length; i++) { const x = atrs[i - 1] > 0 ? trueRange(candles, i) / atrs[i - 1] : 0; if (x >= mult) out.push({ time: candles[i].time, size: x, side: candles[i].close >= candles[i].open ? 'up' : 'down' }); } return out; }

/** Asian range, the first close outside it since London opened, and the opening price of New York. */
function sessionStory(candles, tfMs, now, cfg) {
  const asia = asianRange(candles, tfMs, now, cfg); const day = Math.floor(now / DAY) * DAY; const [h, m] = cfg.analysis.newYorkOpen.split(':').map(Number); const nyAt = day + (h * 60 + m) * 60000; let breakout = null; let ny = null;
  for (const c of candles) { if (c.time < day) continue; if (asia && !breakout && c.time >= asia.endsAt && (c.close > asia.high || c.close < asia.low)) breakout = { side: c.close > asia.high ? 'buy' : 'sell', time: c.time }; if (ny === null && c.time >= nyAt) ny = c.open; }
  const last = candles[candles.length - 1].close; const holds = breakout && (breakout.side === 'buy' ? last > asia.high : last < asia.low);
  return { asianRange: asia, londonBreakout: breakout ? { ...breakout, holds } : null, newYorkOpen: ny };
}

module.exports = { percentile, compression, sessionProfile, gaps, shockCandles, sessionStory };

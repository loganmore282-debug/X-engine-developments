'use strict';
/** Price levels many traders watch, and the places where several of them coincide. */
const { inWindow } = require('../sessions');
const DAY = 86400000;

/** Last finished period and the opening price of the running one. Slivers and partial periods are not used. */
function periodLevels(buckets, name) {
  const minCount = Math.max(0, ...buckets.map((b) => b.count || 0)) / 4; const full = buckets.filter((b) => !b.partial && !(b.count < minCount && !b.forming)); const cur = full[full.length - 1]; const out = [];
  const prev = cur && cur.forming ? full[full.length - 2] : cur;
  if (prev) out.push({ price: prev.high, kind: `previous ${name} high`, group: `${name}` }, { price: prev.low, kind: `previous ${name} low`, group: `${name}` }, { price: prev.close, kind: `previous ${name} close`, group: `${name}` });
  if (cur && cur.forming) out.push({ price: cur.open, kind: `${name} open`, group: 'opens' });
  return { levels: out, previous: prev || null, currentStart: cur && cur.forming ? cur.time : null };
}

/** Classic, Fibonacci and Camarilla pivots from one finished period. */
function pivots({ high: H, low: L, close: C }) {
  const P = (H + L + C) / 3; const R = H - L; const cam = (d) => R * 1.1 / d;
  return {
    classic: { P, R1: 2 * P - L, S1: 2 * P - H, R2: P + R, S2: P - R, R3: H + 2 * (P - L), S3: L - 2 * (H - P) },
    fibonacci: { P, R1: P + 0.382 * R, S1: P - 0.382 * R, R2: P + 0.618 * R, S2: P - 0.618 * R, R3: P + R, S3: P - R },
    camarilla: { R1: C + cam(12), S1: C - cam(12), R2: C + cam(6), S2: C - cam(6), R3: C + cam(4), S3: C - cam(4), R4: C + cam(2), S4: C - cam(2) },
  };
}

const FIAT = new Set(['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD', 'CAD']);
/**
 * Round numbers around price. FX: every 50 pips (00 and 50); everything else: every 100. Coarser steps are used until
 * one step is at least 4 ATR, otherwise price would always be "at a round number".
 */
function roundNumbers(price, currencies, spec, atr) {
  const fx = currencies && currencies.length === 2 && currencies.every((c) => FIAT.has(c)); const base = fx ? 500 * spec.tickSize : 100;
  const step = base * ([1, 2, 10, 20, 100].find((m) => base * m >= 4 * atr) || 100); const n = Math.floor(price / step);
  return [n - 1, n, n + 1, n + 2].filter((k) => k > 0).map((k) => ({ price: Number((k * step).toFixed(spec.digits)), kind: 'round number', group: 'round' }));
}

/** Range of the most recent finished Asian session of the present UTC day; null before it ends. */
function asianRange(candles, tfMs, now, cfg) {
  const day = Math.floor(now / DAY) * DAY; const a = cfg.analysis; const m = Math.floor((now - day) / 60000);
  const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3)); if (toMin(a.asiaStart) >= toMin(a.asiaEnd) || m < toMin(a.asiaEnd)) return null;
  let high = -Infinity; let low = Infinity; let n = 0;
  for (let i = candles.length - 1; i >= 0 && candles[i].time >= day; i--) { const c = candles[i]; if (!inWindow(Math.floor((c.time - day) / 60000), a.asiaStart, a.asiaEnd)) continue; n++; if (c.high > high) high = c.high; if (c.low < low) low = c.low; }
  // Half of the session missing (a feed gap, a Monday start) would give a range that never existed.
  return n >= 0.5 * (toMin(a.asiaEnd) - toMin(a.asiaStart)) * 60000 / tfMs ? { high, low, endsAt: day + toMin(a.asiaEnd) * 60000 } : null;
}

/** Highs and lows in turn; of neighbouring swings of the same kind the more extreme stays. */
function alternate(swings) {
  const all = [...swings.highs.map((p) => ({ ...p, type: 'H' })), ...swings.lows.map((p) => ({ ...p, type: 'L' }))].sort((a, b) => a.confirmedAt - b.confirmedAt || a.index - b.index || (a.type < b.type ? -1 : 1)); const out = [];
  for (const p of all) { const l = out[out.length - 1]; if (l && l.type === p.type) { if (p.type === 'H' ? p.price > l.price : p.price < l.price) out[out.length - 1] = p; } else out.push(p); }
  return out;
}

const RETRACE = [0.382, 0.5, 0.618, 0.786]; const EXTEND = [1.272, 1.618]; const MIN_IMPULSE_ATR = 3;
/** Retracements and extensions of the latest swing-to-swing move of at least 3 ATR whose start has not been broken. */
function fibonacci(candles, swings, atr) {
  const z = alternate(swings); const close = candles[candles.length - 1].close;
  for (let i = z.length - 1; i > 0; i--) {
    const a = z[i - 1]; const b = z[i]; const size = b.price - a.price; if (Math.abs(size) < MIN_IMPULSE_ATR * atr) continue;
    if (size > 0 ? close < a.price : close > a.price) return null;
    const at = (r) => b.price - r * size; const ext = (r) => a.price + r * size;
    return { side: size > 0 ? 'buy' : 'sell', from: a.price, to: b.price, fromTime: candles[a.index].time, toTime: candles[b.index].time, retraced: (b.price - close) / size,
      levels: [...RETRACE.map((r) => ({ price: at(r), kind: `${r} retracement`, group: 'fibonacci' })), ...EXTEND.map((r) => ({ price: ext(r), kind: `${r} extension`, group: 'fibonacci' }))] };
  }
  return null;
}

/**
 * Cluster all levels within `tol`. Points = number of DIFFERENT groups, not of levels: three pivot formulas fed with the
 * same yesterday are one opinion, not three. With some thirty levels around, two meeting is often chance.
 */
function confluenceZones(levels, zones, price, tol) {
  const pts = [...levels, ...zones.map((z) => ({ price: (z.low + z.high) / 2, low: z.low, high: z.high, kind: `${z.timeframe || ''} support/resistance (${z.touches} touches)`.trim(), group: 'zones' }))].filter((l) => l.price > 0).sort((a, b) => a.price - b.price || (a.kind < b.kind ? -1 : 1));
  const out = []; let g = [];
  const flush = () => { if (!g.length) return; const groups = [...new Set(g.map((x) => x.group))].sort(); const low = Math.min(...g.map((x) => (x.low === undefined ? x.price : x.low))); const high = Math.max(...g.map((x) => (x.high === undefined ? x.price : x.high))); out.push({ low, high, points: groups.length, groups, sources: g.map((x) => x.kind), role: price > high ? 'support' : price < low ? 'resistance' : 'at price', distance: price > high ? price - high : price < low ? low - price : 0 }); g = []; };
  for (const p of pts) { if (g.length && p.price - g[0].price > tol) flush(); g.push(p); }
  flush();
  return out.sort((a, b) => b.points - a.points || a.distance - b.distance || a.low - b.low);
}

module.exports = { periodLevels, pivots, roundNumbers, asianRange, alternate, fibonacci, confluenceZones };

'use strict';
/**
 * SYNTHETIC candles for tests. They have the shape a rule needs (a trend with pullbacks, a range ...), nothing more.
 * Results on them say whether the CODE works, never whether the strategy makes money.
 */
const { aggregate } = require('./candles');
const M15 = 900000; const MONDAY = Date.UTC(2024, 0, 1);

/** Small seeded generator, so that every run gives the same candles. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Opening times on weekdays only, like the forex market. */
function times(n, start = MONDAY, step = M15) { const out = []; for (let t = start; out.length < n; t += step) { const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) out.push(t); } return out; }

/**
 * Candles around a path. path(i) gives the close of candle i in "units"; one unit is about one M15 ATR.
 * noise is in units; price = base + unit * path.
 */
function fromPath(n, path, { base = 1.1, unit = 0.0008, noise = 0.35, wick = 0.35, seed = 1, digits = 5, start = MONDAY } = {}) {
  const r = rng(seed); const g = () => r() + r() + r() - 1.5; const f = (v) => Number(v.toFixed(digits)); const ts = times(n, start); const out = []; let prev = path(0);
  for (let i = 0; i < n; i++) {
    const c = path(i) + g() * noise; const hi = Math.max(prev, c) + r() * wick; const lo = Math.min(prev, c) - r() * wick;
    out.push({ time: ts[i], open: f(base + unit * prev), high: f(base + unit * hi), low: f(base + unit * lo), close: f(base + unit * c), volume: 100 + Math.floor(r() * 100) }); prev = c;
  }
  return out;
}

const DEFAULT_N = 5200; // enough M15 candles for more than 220 H4 candles
/** Steady drift with regular pullbacks. dir 1 up, -1 down. */
function trending({ n = DEFAULT_N, dir = 1, drift = 0.09, swing = 6, period = 160, ...o } = {}) { return fromPath(n, (i) => dir * (drift * i + swing * Math.sin(2 * Math.PI * i / period)), { noise: 0.9, ...o }); }
/** Sideways between two edges, with a slower and a faster wave so that both edges are touched repeatedly. */
function ranging({ n = DEFAULT_N, height = 11, period = 56, ...o } = {}) { return fromPath(n, (i) => (height / 2) * Math.sin(2 * Math.PI * i / period), { noise: 0.9, ...o }); }
/** A range that ends in a steep move at candle `at`. */
function breakout({ n = DEFAULT_N, at = n - 60, slope = 0.8, height = 11, period = 56, ...o } = {}) { const edge = (height / 2) * Math.sin(2 * Math.PI * at / period); return fromPath(n, (i) => (i < at ? (height / 2) * Math.sin(2 * Math.PI * i / period) : edge + slope * (i - at)), { noise: 0.9, ...o }); }
/** Any candles, with one huge candle at index `at` that keeps its gain. */
function withSpike(candles, at, units, unit = 0.0008) { return candles.map((c, i) => { if (i < at) return c; const s = units * unit; return i === at ? { ...c, high: Math.max(c.open, c.close + s) + unit * 0.2, close: c.close + s, low: Math.min(c.low, c.open, c.close + s) } : { ...c, open: c.open + s, high: c.high + s, low: c.low + s, close: c.close + s }; }); }
/** Random walk without any pattern. */
function randomWalk({ n = DEFAULT_N, seed = 7, step = 0.8, ...o } = {}) { const r = rng(seed); const p = [0]; for (let i = 1; i < n; i++) p.push(p[i - 1] + (r() - 0.5) * 2 * step); return fromPath(n, (i) => p[i], { seed: seed + 1, noise: 0.2, ...o }); }

/** What a live runner would hold after M15 candle i has closed: all timeframes, only closed candles. */
function snapshot(m15, i, keep = 1000) {
  const upTo = m15.slice(0, i + 1); const now = m15[i].time + M15;
  const done = (tf, ms) => aggregate(upTo, tf).filter((c) => c.time + ms <= now).slice(-keep);
  return { now, candles: { H4: done('H4', 14400000), H1: done('H1', 3600000), M15: upTo.slice(-keep) } };
}

/** Test helpers in the style of the other test files of this repo. */
function checker() { let bad = 0; let n = 0; return { ck: (ok, label) => { n++; if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + label); }, near: (a, b, tol) => typeof a === 'number' && Math.abs(a - b) <= tol, end: (name) => { console.log(`\n${name}: ${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0); } }; }

module.exports = { rng, times, fromPath, trending, ranging, breakout, withSpike, randomWalk, snapshot, checker, M15, MONDAY, DEFAULT_N };

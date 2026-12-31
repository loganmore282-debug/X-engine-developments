'use strict';
/**
 * Classical chart patterns with fixed rules. All tolerances are in ATR as it was when the pattern was completed.
 *
 * No repainting: the search walks forward through the swings in the order in which they were CONFIRMED. A pattern is
 * recorded with the swings known at that moment and its geometry never changes later; only its status moves on:
 *   forming -> broken (close beyond the breakout line) -> retested (came back to the line and held)
 * Exception: a flag or pennant has no confirmed swings inside; while it is forming its lines follow the pause, and it is
 * dropped if the pause gets too long or too deep. From its break on it is fixed like the others.
 *   failed: closed beyond the invalidation line, or back through the breakout line after the break.
 *
 * The tolerances are constants on purpose, not settings: every adjustable number is one more way to fit noise.
 */
const T = { equal: 0.7, minDepth: 2, minSpan: 8, headAbove: 0.8, shoulder: 1.2, flat: 0.75, fit: 0.5, parallel: [0.8, 1.25], converge: 0.7, breakBuffer: 0.1, retest: 0.25, backInside: 0.5, poleAtr: 4, poleBars: 10, flagMin: 5, flagMax: 20, flagDepth: 0.5 };
const LOOKBACK = 120; // a pattern whose last swing is older than this many candles is history

const lineOf = (a, b) => { const m = (b.price - a.price) / (b.index - a.index); return { slope: m, at: (i) => a.price + m * (i - a.index) }; };
const flat = (price) => ({ slope: 0, at: () => price });
/** Least squares line through points, with the largest deviation. */
function fitLine(pts) {
  const n = pts.length; const mx = pts.reduce((s, p) => s + p.index, 0) / n; const my = pts.reduce((s, p) => s + p.price, 0) / n;
  const den = pts.reduce((s, p) => s + (p.index - mx) ** 2, 0); const m = den ? pts.reduce((s, p) => s + (p.index - mx) * (p.price - my), 0) / den : 0; const at = (i) => my + m * (i - mx);
  return { slope: m, at, dev: Math.max(...pts.map((p) => Math.abs(p.price - at(p.index)))) };
}

/** Follow a pattern from candle `from`. side null = a break either way decides. */
function follow(candles, from, p) {
  let status = 'forming'; let side = p.side; let brokenAt = null; let target = null; let targetHit = false; const A = p.atr;
  for (let i = from; i < candles.length; i++) {
    const c = candles[i];
    if (status === 'forming') {
      const up = c.close > p.upper.at(i) + T.breakBuffer * A; const dn = c.close < p.lower.at(i) - T.breakBuffer * A;
      if (!up && !dn) { if (i - from > 60) { status = 'failed'; break; } continue; } // nothing came of it
      const s = up ? 'buy' : 'sell'; if (side && s !== side) { status = 'failed'; break; }
      side = s; status = 'broken'; brokenAt = i; const line = up ? p.upper : p.lower; target = p.target ? p.target(s, i) : line.at(i) + (up ? 1 : -1) * p.height; continue;
    }
    const s = side === 'buy' ? 1 : -1; const line = (side === 'buy' ? p.upper : p.lower).at(i);
    if (s * (side === 'buy' ? c.high - target : c.low - target) >= 0) { targetHit = true; break; }
    if (s * (c.close - line) < -T.backInside * A) { status = 'failed'; break; }
    if (s * ((side === 'buy' ? c.low : c.high) - line) <= T.retest * A && s * (c.close - line) > 0) status = 'retested';
  }
  return { status, side, brokenAt, target, targetHit };
}

/** Patterns completed by the newest swing of z (alternating swings). */
function match(z, atr) {
  const out = []; const n = z.length; if (!(atr > 0) || n < 4) return out; const q = (k) => z[n - k]; const last = q(1); const s = last.type === 'H' ? 1 : -1; const near = (a, b, t) => Math.abs(a - b) <= t * atr; const add = (name, side, pts, o) => out.push({ name, side, points: pts.map((p) => ({ index: p.index, price: p.price, type: p.type })), atr, ...o });
  const rev = s > 0 ? 'sell' : 'buy'; const word = s > 0 ? 'top' : 'bottom';
  const guard = (neck, extreme) => { const stop = flat(extreme + s * T.breakBuffer * atr); return s > 0 ? { lower: neck, upper: stop } : { upper: neck, lower: stop }; };

  // Double: two equal extremes, a real valley between, and a move into the first one that is worth reversing.
  const [p1, v1, p0, v0] = [q(1), q(2), q(3), q(4)]; const ext = (...p) => (s > 0 ? Math.max : Math.min)(...p.map((x) => x.price));
  let triple = false;
  if (n >= 6) {
    const pm = q(5); const vm = q(4); const start = q(6); const neckP = (s > 0 ? Math.min : Math.max)(v1.price, vm.price); const depth = s * (ext(p1, p0, pm) - neckP);
    if (near(p1.price, p0.price, T.equal) && near(p0.price, pm.price, T.equal) && near(p1.price, pm.price, T.equal) && near(v1.price, vm.price, 1.5) && depth >= T.minDepth * atr && s * (vm.price - start.price) > 0) { triple = true; add(`triple ${word}`, rev, [pm, vm, p0, v1, p1], { ...guard(flat(neckP), ext(p1, p0, pm)), height: depth }); }
    // Head and shoulders: the middle extreme clearly beyond two similar shoulders; the neckline may slope a little.
    const over = Math.min(s * (p0.price - p1.price), s * (p0.price - pm.price)); const neck = lineOf(vm, v1); const head = s * (p0.price - neck.at(p0.index));
    if (over >= T.headAbove * atr && near(p1.price, pm.price, T.shoulder) && head >= T.minDepth * atr && Math.abs(v1.price - vm.price) <= 0.35 * head && s * (p1.price - neck.at(p1.index)) >= 0.5 * atr && s * (vm.price - start.price) > 0) add(s > 0 ? 'head and shoulders' : 'inverse head and shoulders', rev, [pm, vm, p0, v1, p1], { ...guard(neck, p1.price), height: head });
  }
  const depth = s * (ext(p1, p0) - v1.price);
  if (!triple && near(p1.price, p0.price, T.equal) && depth >= T.minDepth * atr && p1.index - p0.index >= T.minSpan && s * (v1.price - v0.price) >= 0.5 * depth) add(`double ${word}`, rev, [p0, v1, p1], { ...guard(flat(v1.price), ext(p1, p0)), height: depth });

  // Two converging or parallel lines through the last five swings.
  if (n >= 5) {
    const five = z.slice(-5); const H = fitLine(five.filter((p) => p.type === 'H')); const L = fitLine(five.filter((p) => p.type === 'L')); const i0 = five[0].index; const i1 = last.index; const span = i1 - i0; const w0 = H.at(i0) - L.at(i0); const w1 = H.at(i1) - L.at(i1); const dH = H.slope * span / atr; const dL = L.slope * span / atr; const ratio = w1 / w0;
    if (span >= 12 && w0 >= T.minDepth * atr && w1 > 0 && H.dev <= T.fit * atr && L.dev <= T.fit * atr) {
      const lines = { upper: H, lower: L, height: w0 }; const f = (d) => Math.abs(d) <= T.flat; const rise = (d) => d > T.flat; const fall = (d) => d < -T.flat;
      if (ratio <= T.converge) {
        if (f(dH) && rise(dL)) add('ascending triangle', 'buy', five, lines);
        else if (fall(dH) && f(dL)) add('descending triangle', 'sell', five, lines);
        else if (fall(dH) && rise(dL)) add('symmetrical triangle', null, five, lines);
        else if (rise(dH) && rise(dL)) add('rising wedge', 'sell', five, lines);
        else if (fall(dH) && fall(dL)) add('falling wedge', 'buy', five, lines);
      } else if (ratio >= T.parallel[0] && ratio <= T.parallel[1]) {
        if (f(dH) && f(dL)) add('rectangle', null, five, lines); else if (rise(dH) && rise(dL)) add('rising channel', null, five, lines); else if (fall(dH) && fall(dL)) add('falling channel', null, five, lines);
      }
    }
  }
  return out;
}

const publish = (candles, p, from, detectedAt) => {
  const f = follow(candles, from, p); const at = f.brokenAt === null ? candles.length - 1 : f.brokenAt; const up = p.upper.at(at); const lo = p.lower.at(at); const side = f.side;
  return { id: `${p.name}:${p.points.map((q) => candles[q.index].time).join('-')}`, name: p.name, side, status: f.status, targetHit: f.targetHit, detectedAt: candles[detectedAt].time, brokenAt: f.brokenAt === null ? null : candles[f.brokenAt].time, age: candles.length - 1 - (f.brokenAt === null ? detectedAt : f.brokenAt),
    points: p.points.map((q) => ({ ...q, time: candles[q.index].time })), upperLine: up, lowerLine: lo, breakout: side === 'buy' ? up : side === 'sell' ? lo : null, invalidation: side === 'buy' ? lo : side === 'sell' ? up : null,
    target: f.target !== null ? f.target : side === 'buy' ? up + p.height : side === 'sell' ? lo - p.height : null };
};

/** Flag or pennant: a steep pole, then a small pause that gives back at most half of it. */
function findFlags(candles, atrs) {
  const out = []; const n = candles.length;
  for (const s of [1, -1]) {
    const hi = (i) => (s > 0 ? candles[i].high : -candles[i].low); const lo = (i) => (s > 0 ? candles[i].low : -candles[i].high);
    for (let e = Math.max(T.poleBars + 14, n - LOOKBACK); e < n - T.flagMin; e++) {
      // The pole ends at an extreme that the next five candles do not exceed.
      let top = true; for (let k = e - T.poleBars; k <= e + T.flagMin && top; k++) if (k !== e && hi(k) > hi(e)) top = false; if (!top) continue;
      let b = e; for (let k = e - T.poleBars; k < e; k++) if (lo(k) < lo(b)) b = k;
      const A = atrs[b]; const pole = hi(e) - lo(b); if (!(A > 0) || pole < T.poleAtr * A || b === e) continue;
      let deepest = Infinity; let found = null; let j = e + T.flagMin; for (let k = e + 1; k <= j; k++) deepest = Math.min(deepest, lo(k));
      while (hi(e) - deepest <= T.flagDepth * pole) {
        const idx = Array.from({ length: j - e }, (_, k) => e + 1 + k); const U = fitLine(idx.map((k) => ({ index: k, price: hi(k) }))); const D = fitLine(idx.map((k) => ({ index: k, price: lo(k) }))); const w0 = U.at(e + 1) - D.at(e + 1); const w1 = U.at(j) - D.at(j);
        // Drifting on in the direction of the pole is a continuing trend, not a pause.
        const slope = (U.slope + D.slope) / 2 * (j - e) / A; const kind = w0 > 0 && w1 > 0 && slope <= T.flat ? (w1 / w0 <= 0.6 ? 'pennant' : w1 / w0 <= 1.4 ? 'flag' : null) : null;
        const nextClose = j + 1 < n ? s * candles[j + 1].close : null; const breaks = nextClose !== null && nextClose > U.at(j + 1) + T.breakBuffer * A;
        if (kind && (breaks || j === n - 1)) { found = { kind, U, D, j }; break; }
        if (breaks || j + 1 >= n || j - e >= T.flagMax) break;
        j++; deepest = Math.min(deepest, lo(j));
      }
      if (!found) continue;
      const line = (l) => ({ slope: s * l.slope, at: (i) => s * l.at(i) }); const pts = [{ index: b, price: s * lo(b), type: s > 0 ? 'L' : 'H' }, { index: e, price: s * hi(e), type: s > 0 ? 'H' : 'L' }];
      const p = { name: `${s > 0 ? 'bull' : 'bear'} ${found.kind}`, side: s > 0 ? 'buy' : 'sell', points: pts, atr: A, upper: s > 0 ? line(found.U) : line(found.D), lower: s > 0 ? line(found.D) : line(found.U), height: pole };
      out.push(publish(candles, p, found.j + 1, found.j));
    }
  }
  return out;
}

/** All patterns, newest first. swings must come from findSwings on the same candles. */
function detectChartPatterns(candles, swings, atrs) {
  const all = [...swings.highs.map((p) => ({ ...p, type: 'H' })), ...swings.lows.map((p) => ({ ...p, type: 'L' }))].sort((a, b) => a.confirmedAt - b.confirmedAt || a.index - b.index || (a.type < b.type ? -1 : 1));
  const z = []; const found = new Map(); const n = candles.length;
  for (const p of all) {
    const l = z[z.length - 1];
    if (l && l.type === p.type) { if (p.type === 'H' ? p.price <= l.price : p.price >= l.price) continue; z[z.length - 1] = p; } else z.push(p);
    if (p.confirmedAt < n - LOOKBACK) continue;
    for (const m of match(z, atrs[p.confirmedAt])) { const r = publish(candles, m, p.index + 1, p.confirmedAt); if (!found.has(r.id)) found.set(r.id, r); }
  }
  return [...found.values(), ...findFlags(candles, atrs)].sort((a, b) => a.age - b.age || (a.id < b.id ? -1 : 1));
}

module.exports = { detectChartPatterns, fitLine };

'use strict';
/**
 * Learning from results. Every trade is described by a few facts known BEFORE it was opened (strategy, pair, time of day, what each context module says,
 * costs ...). A small Bayesian linear model estimates from past trades how much a trade like this one earns on average, in R (multiples of the risk).
 *
 * Built to distrust itself, because with few trades luck looks exactly like skill:
 *   - every effect starts at zero and only moves away from it as far as the number of trades justifies (the prior);
 *   - it is judged only on trades LATER than those it learned from (walk forward). Unless the trades it would have skipped did clearly worse there than the
 *     ones it would have taken, `trusted` is false and it changes nothing;
 *   - it can only leave trades out. It never causes one, never makes one larger, never touches a stop.
 */
const { symbolCurrencies } = require('./sessions');
const VERSION = 2;   // raise it when the facts change: older models are then ignored
const MODULES = ['trendMap', 'levels', 'chartPatterns', 'candles', 'momentum', 'smartMoney', 'volatility', 'crossMarket'];
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v)); const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

const dayPart = (now) => { const h = new Date(now).getUTCHours(); return h < 7 || h >= 22 ? 'asia' : h < 12 ? 'europe' : h < 16 ? 'both' : 'america'; };

/** The facts about one signal: { name: number }, all about -1 to 1. Positive votes speak FOR the trade, whichever side it is on. */
function featuresOf({ symbol, decision: d, context, now, spread, spec }) {
  const s = d.side === 'buy' ? 1 : -1; const f = { [`s:${d.strategy}`]: 1, [`p:${symbol}`]: 1, [`x:${d.strategy}|${symbol}`]: 1, [`t:${dayPart(now)}`]: 1, [`g:${(d.regime && d.regime.state) || 'unknown'}`]: 1 };
  for (const c of symbolCurrencies(symbol, spec) || []) f[`c:${c}`] = 1;
  const bias = d.htf && d.htf.bias; f.with = bias === 'up' ? s : bias === 'down' ? -s : 0;
  f.signals = ((d.confluence && d.confluence.passed) || 0) / 2 - 1; f.agree = d.agree && d.agree.length ? 1 : 0;
  const risk = Math.abs(d.entry - d.sl); const fee = spec && isNum(spec.commissionPerLot) ? spec.commissionPerLot * spec.tickSize / spec.tickValue : 0;
  if (risk > 0 && isNum(spread)) f.cost = clamp(((spread + fee) / risk - 0.1) * 5);
  for (const c of (d.evidence && d.evidence.checks) || []) if (c.name !== 'big' && c.name !== 'others') f[`e:${c.name}`] = c.v;   // those two are `with` and `agree` already
  if (context && context.ok) {
    for (const m of MODULES) { const x = context.modules[m]; if (x && isNum(x.vote) && x.vote) f[`m:${m}`] = clamp(s * x.vote); }
    const v = context.modules.volatility; if (v && isNum(v.atrPercentile)) f.busy = v.atrPercentile / 50 - 1;
  }
  for (const k of Object.keys(f)) if (!isNum(f[k])) delete f[k]; else f[k] = Math.round(f[k] * 1000) / 1000;
  return f;
}

// How far an effect may reasonably be from zero, in R. The narrower a fact, the less it is believed.
const PRIOR = { s: 0.1, p: 0.08, x: 0.06, t: 0.06, g: 0.06, c: 0.05, m: 0.08, e: 0.08 };
const priorOf = (k) => PRIOR[k.split(':')[0]] || 0.08;
const yOf = (t) => clamp(t.r, -1.5, 3);   // one lucky or terrible trade must not decide everything

/** Cholesky factor of a symmetric positive matrix (array of rows). */
function cholesky(A) { const n = A.length; const L = A.map(() => new Float64Array(n)); for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = A[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j]; } return L; }
function solve(L, b) { const n = L.length; const y = new Float64Array(n); for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; } const x = new Float64Array(n); for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; } return x; }

/** trades: [{ f, r, weight? }] -> { base, w: { fact: effect }, sd: { fact: uncertainty } }. */
function fit(trades) {
  const names = []; const at = new Map(); const seen = {}; for (const t of trades) for (const k of Object.keys(t.f)) seen[k] = (seen[k] || 0) + 1;
  for (const k of Object.keys(seen).sort()) if (seen[k] >= 5) { at.set(k, names.length + 1); names.push(k); }
  const n = names.length + 1; const A = Array.from({ length: n }, () => new Float64Array(n)); const b = new Float64Array(n);
  const ys = trades.map(yOf); const m = mean(ys); const noise = Math.max(0.05, mean(ys.map((y) => (y - m) ** 2)));
  trades.forEach((t, i) => {
    const wt = (t.weight || 1) / noise; const row = [[0, 1]]; for (const [k, v] of Object.entries(t.f)) if (v && at.has(k)) row.push([at.get(k), v]);
    for (const [p, u] of row) { b[p] += wt * u * ys[i]; for (const [q, v] of row) A[p][q] += wt * u * v; }
  });
  // Small effects are assumed (PRIOR). Only when the trades themselves make larger ones clearly more likely (the evidence of the model, which already
  // charges for the extra freedom) may they be 2 or 4 times as large.
  A[0][0] += 1; let L; let x; let best = -Infinity;
  for (const scale of [1, 2, 4]) {
    const M = A.map((row) => Float64Array.from(row)); let free = 0; names.forEach((k, i) => { const v = (priorOf(k) * scale) ** 2; M[i + 1][i + 1] += 1 / v; free += Math.log(v); });
    const l = cholesky(M); const s = solve(l, b); let ev = -free; for (let i = 0; i < n; i++) ev += b[i] * s[i] - 2 * Math.log(l[i][i]);
    if (ev / 2 > best + (scale > 1 ? 2 : 0)) { best = ev / 2; L = l; x = s; }
  }
  const w = {}; const sd = {};
  names.forEach((k, i) => { const e = new Float64Array(n); e[i + 1] = 1; w[k] = Number(x[i + 1].toFixed(5)); sd[k] = Number(Math.sqrt(solve(L, e)[i + 1]).toFixed(5)); });
  return { base: Number(x[0].toFixed(5)), w, sd };
}
const predict = (m, f) => { let v = m.base; for (const [k, x] of Object.entries(f || {})) if (Object.hasOwn(m.w, k)) v += m.w[k] * x; return v; };

const SKIP = 0.35; const STRONG = 0.7;   // the weakest third is left out; the best third is called strong
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };
/** Never skips a trade that is expected to earn, however good the others are. */
const cutsOf = (m, trades) => { const p = trades.map((t) => predict(m, t.f)); return { weak: Number(Math.min(0, quantile(p, SKIP)).toFixed(5)), strong: Number(quantile(p, STRONG).toFixed(5)) }; };
const sum = (l) => { const n = l.length; const rs = l.map(yOf); const m = mean(rs); return { trades: n, average: n ? Number(m.toFixed(4)) : null, won: n ? Number((l.filter((t) => t.r > 0).length / n).toFixed(3)) : null, error: n > 1 ? Number(Math.sqrt(rs.reduce((a, r) => a + (r - m) ** 2, 0) / (n - 1) / n).toFixed(4)) : null }; };

const MIN_TRADES = 100; const MIN_TESTED = 60; const MIN_SKIPPED = 20;
/** trades: [{ f, r, openedAt, closedAt, own? }]. Learns from all of them, and says how well the same recipe did on trades it had not seen yet. */
function train(trades, { now = 0 } = {}) {
  const all = (trades || []).filter((t) => t && t.f && isNum(t.r) && isNum(t.openedAt)).map((t) => ({ ...t, weight: t.own ? 2 : 1 })).sort((a, b) => a.openedAt - b.openedAt);
  const out = { version: VERSION, at: now, trades: all.length, own: all.filter((t) => t.own).length, from: all.length ? all[0].openedAt : null, trusted: false, why: '', picked: null, skipped: null, base: 0, w: {}, sd: {}, cuts: { weak: 0, strong: 0 }, counts: {} };
  if (all.length < MIN_TRADES) { out.why = 'too_few'; return out; }
  const picked = []; const skipped = [];
  for (const [a, b] of [[0.4, 0.6], [0.6, 0.8], [0.8, 1]]) {
    const test = all.slice(Math.floor(a * all.length), Math.floor(b * all.length)); if (!test.length) continue;
    const start = test[0].openedAt; const past = all.slice(0, Math.floor(a * all.length)).filter((t) => (isNum(t.closedAt) ? t.closedAt : t.openedAt) <= start);   // only results that were known by then
    if (past.length < 30) continue; const m = fit(past); const c = cutsOf(m, past); for (const t of test) (predict(m, t.f) < c.weak ? skipped : picked).push(t);
  }
  out.picked = sum(picked); out.skipped = sum(skipped);
  const better = picked.length && skipped.length ? out.picked.average - out.skipped.average : 0; const luck = Math.hypot(out.picked.error || 0, out.skipped.error || 0);
  if (picked.length + skipped.length < MIN_TESTED || skipped.length < MIN_SKIPPED) out.why = 'too_few'; else if (!(better > 1.3 * luck)) out.why = 'no_difference'; else { out.trusted = true; out.why = 'proven'; }
  const m = fit(all); Object.assign(out, m, { cuts: cutsOf(m, all) });
  for (const t of all) for (const k of Object.keys(t.f)) if (/^[sp]:/.test(k)) out.counts[k] = (out.counts[k] || 0) + 1;
  return out;
}

/** What the record says about a new signal. Without a trusted record: no opinion, and nothing is skipped. */
function judge(model, f) {
  if (!model || model.version !== VERSION || !model.trusted || !f) return { skip: false, grade: null, expected: null };
  const v = predict(model, f); if (!isNum(v)) return { skip: false, grade: null, expected: null };
  return { skip: v < model.cuts.weak, grade: v < model.cuts.weak ? 'weak' : v >= model.cuts.strong ? 'strong' : 'fair', expected: Number(v.toFixed(3)) };
}
/** The strategies (s) or pairs (p) that stand out, best first, and only those that stand out by more than their uncertainty. */
function standouts(model, kind, minTrades = 15) {
  const l = Object.keys((model && model.w) || {}).filter((k) => k.startsWith(kind + ':') && (model.counts[k] || 0) >= minTrades && Math.abs(model.w[k]) > model.sd[k]).map((k) => ({ id: k.slice(2), effect: model.w[k] })).sort((a, b) => b.effect - a.effect);
  return { good: l.filter((x) => x.effect > 0).map((x) => x.id), weak: l.filter((x) => x.effect < 0).reverse().map((x) => x.id) };
}

module.exports = { VERSION, featuresOf, fit, predict, train, judge, standouts, dayPart };

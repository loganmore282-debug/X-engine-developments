'use strict';
/**
 * Professional care of open trades: settings laid over a mode's own exits, and what concerns all open trades together.
 * With it a trade is looked after in stages:
 *   1. wrong idea   Auto and Active: a losing trade is closed at half its risk when the chart has clearly turned (structure broken and both averages against it)
 *                   Aggressive and Turbo: it gets time first (90 and 60 minutes), then it is closed only when no life is left in it
 *   2. bank half    at 1 R half is closed, the stop goes to entry plus costs: from here the trade cannot cost much any more
 *   3. follow       the trailing stop comes closer the further price has run
 *   4. let it run   close to the target, with strong momentum, the target moves on and the stop follows into the profit
 *   5. calendar     a winner is protected before big news, nothing is kept over the weekend (coins excepted)
 * It never adds to a trade, never moves a stop back and never raises the risk. Adding to losers (martingale, grid) is left out on purpose: that empties accounts.
 */
const { validateConfig } = require('./config');
const USUAL = {
  manage: { partialEnabled: true, partialAtR: 1, partialFraction: 0.5, trailTightenPerR: 0.5, trailMinAtr: 1.2, cutLossR: 0.5, extendMax: 2, extendAtPart: 0.85, extendByR: 1, extendLock: 0.6, weekendCloseMinutes: 30, maxSpreadR: 0.3 },
  news: { tightenStops: true, tightenMinR: 0.3 },
};
const QUICK = { ...USUAL, manage: { ...USUAL.manage, trailTightenPerR: 0.4, trailMinAtr: 1 } };
// Patient: a losing trade gets time and is closed only when five signs agree that no life is left in it; a winner that will not reach its target is taken (tradeManagement.js).
const patient = (candles) => ({ ...QUICK, manage: { ...QUICK.manage, patienceCandles: candles, lifeSigns: 5 } });
// The styles. A trend trade is not cut in half and not taken early: its few large winners pay for the many small losses. Swing and trend trades stay over the weekend.
const HOLD = { ...USUAL, manage: { ...USUAL.manage, weekendCloseMinutes: 0, cutLossR: 0 } };
const STYLES = { scalp: { manage: { weekendCloseMinutes: 30, maxSpreadR: 0.3 } }, day: patient(48), swing: { ...HOLD, manage: { ...HOLD.manage, patienceCandles: 48, lifeSigns: 5, trailTightenPerR: 0 } }, reversion: { ...USUAL, manage: { ...USUAL.manage, cutLossR: 0, patienceCandles: 32, lifeSigns: 5, extendMax: 0 } }, follow: { manage: { weekendCloseMinutes: 0, maxSpreadR: 0.3 } } };
const CARE = { ...STYLES, turbo: patient(18), rapid: patient(12), scalper: { manage: { weekendCloseMinutes: 30 } } };   // a scalp ends after seconds: there is nothing to look after
const memo = new WeakMap();
// A strong setup with the move behind it: an ordinary pause is no reason to leave. The quick modes otherwise take profit at the first turn.
const PATIENT = { lockFromR: 1, lockFraction: 0.4, turnExitR: 1, partialAtR: 1.2 };
function careConfig(cfg, mode, ride = false) {
  if (!memo.has(cfg)) memo.set(cfg, {}); const of = memo.get(cfg); const key = Object.hasOwn(CARE, mode) ? mode : 'usual'; const at = ride && !['scalper', 'scalp', 'follow', 'reversion'].includes(key) ? key + ':ride' : key; if (of[at]) return of[at];
  const c = JSON.parse(JSON.stringify(cfg)); for (const [k, v] of Object.entries(CARE[key] || USUAL)) c[k] = { ...c[k], ...v };
  if (at !== key) for (const [k, v] of Object.entries(PATIENT)) if (c.manage[k] > 0) c.manage[k] = v;
  return (of[at] = validateConfig(c).config);
}

/**
 * All open trades together. Several trades often win and lose at the same time; when they were well ahead as a group and much of it is gone,
 * the winners are closed. state = what the last call returned. trades = [{ id, lots, profit }]. Returns { state, close: [ids], best, now }.
 */
function manageTogether({ trades, balance, state, fromPercent = 1, giveBack = 0.4 }) {
  const ok = Array.isArray(trades) && trades.every((t) => Number.isFinite(t.profit)); if (!ok || trades.length < 2 || !(balance > 0)) return { state: null, close: [] };
  const key = trades.map((t) => `${t.id}:${t.lots}`).sort().join(); const now = trades.reduce((n, t) => n + t.profit, 0);
  const best = Math.max(now, state && state.key === key ? state.best : now);   // another set of trades starts again: a closed trade has taken its profit along
  const close = best >= balance * fromPercent / 100 && now > 0 && now <= best * (1 - giveBack) ? trades.filter((t) => t.profit > 0).map((t) => t.id) : [];
  return { state: { key, best }, close, best, now };
}
/** Did the professional care help? Only trades with the same entry are compared. It is given up only when it did clearly worse. */
function compareCare(smart, simple) {
  const key = (t) => t.symbol + '|' + t.id; const old = new Map(simple.map((t) => [key(t), t.r])); const d = smart.filter((t) => old.has(key(t))).map((t) => t.r - old.get(key(t))); const n = d.length; if (!n) return { use: 'smart', trades: 0, difference: null, error: null };
  const mean = d.reduce((a, x) => a + x, 0) / n; const error = n > 1 ? Math.sqrt(d.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) / n) : null;
  return { use: n >= 60 && error !== null && mean < -1.3 * error ? 'simple' : 'smart', trades: n, difference: Number(mean.toFixed(4)), error: error === null ? null : Number(error.toFixed(4)) };
}

module.exports = { careConfig, manageTogether, compareCare };

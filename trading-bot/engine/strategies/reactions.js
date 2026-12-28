'use strict';
/**
 * Strategies that enter where price is expected to react.
 *   sweep:      price ran through an obvious high or low, took the stops there and closed back inside
 *   zone:       pullback inside a higher-timeframe trend into a place where at least two methods agree
 *               (supply/demand block, fair-value gap, Fibonacci 0.5 to 0.786, tested support/resistance)
 *   divergence: price makes a new extreme and the oscillator does not (or the reverse, inside a trend)
 */
const { findSwings } = require('../levels');
const K = require('../analysis/keyLevels'); const SM = require('../analysis/smartMoney'); const M = require('../analysis/momentum');
const { resample } = require('../analysis/timeframes');
const { TF_MS } = require('../candles');
const { sign, farPoint, turning, tail } = require('./common');

const R = { bars: 300, sweepAge: 3, swings: 6, touch: 8, near: 0.1, minMethods: 2, late: 1.5 };
/** Trading against a trend that is running is how reversal rules lose. */
const againstTrend = (regime, side) => regime.state === 'trending' && regime.direction !== (side === 'buy' ? 'up' : 'down');

function evaluateSweep({ setup, trigger, regime, now, cfg }) {
  const c = trigger.candles.slice(-R.bars); const atr = trigger.atr()[trigger.last]; const levels = [];
  const add = (price, side, knownAt, kind) => { let k = c.findIndex((q) => q.time + TF_MS[trigger.tf] >= knownAt); if (k < 0) return; if (knownAt <= c[0].time) k = 0; levels.push({ price, side, from: k, kind }); };
  const w = tail(setup, R.bars); const sw = findSwings(w.candles, cfg.zones.swingLeft, cfg.zones.swingRight); const known = (i) => w.candles[i].time + TF_MS[setup.tf];
  sw.highs.slice(-R.swings).forEach((p) => add(p.price, 'high', known(p.confirmedAt), `${setup.tf} swing high`)); sw.lows.slice(-R.swings).forEach((p) => add(p.price, 'low', known(p.confirmedAt), `${setup.tf} swing low`));
  const day = K.periodLevels(resample(w.candles, setup.tf, 'D1', { sessionOpenUtc: cfg.analysis.dayOpenUtcHour, now }), 'day');
  if (day.previous && day.currentStart !== null) { add(day.previous.high, 'high', day.currentStart, 'previous day high'); add(day.previous.low, 'low', day.currentStart, 'previous day low'); }
  const asia = cfg.sessions.always ? null : K.asianRange(trigger.candles, TF_MS[trigger.tf], now, cfg); if (asia) { add(asia.high, 'high', asia.endsAt, 'Asian high'); add(asia.low, 'low', asia.endsAt, 'Asian low'); }
  const hit = SM.sweeps(c, levels, atr).find((q) => q.age < R.sweepAge && sign(q.side) * (trigger.closes[trigger.last] - q.level) > 0); if (!hit) return null;
  const against = againstTrend(regime, hit.side);
  return { strategy: 'sweep', side: hit.side, extreme: farPoint(trigger.candles, hit.age + 2, hit.side), target: null, setup: { ok: !against, detail: against ? 'a sweep against a running trend is not traded' : `stops beyond the ${hit.kind} were taken and price closed back` }, momentum: turning(trigger, hit.side) };
}

function evaluateZone({ setup, trigger, regime, bias, zones, cfg }) {
  if (bias.bias === 'neutral') return null; const side = bias.bias === 'up' ? 'buy' : 'sell'; const s = sign(side); const close = trigger.closes[trigger.last]; const atr = regime.atr; const pad = R.near * atr;
  const w = tail(setup, R.bars); const sw = findSwings(w.candles, cfg.zones.swingLeft, cfg.zones.swingRight); const far = farPoint(trigger.candles, R.touch, side);
  // Touched on the pullback, and not closed through.
  const at = (z) => s * (far - (s > 0 ? z.high : z.low)) <= pad && s * (close - (s > 0 ? z.low : z.high)) > 0; const found = [];
  const block = SM.orderBlocks(w.candles, w.atrs).filter((o) => o.side === side && o.status !== 'broken' && at(o)).pop(); if (block) found.push([block.kind === 'demand' ? 'demand zone' : 'supply zone', block]);
  const gap = SM.fairValueGaps(w.candles, w.atrs).filter((g) => g.side === side && g.status !== 'filled' && at(g)).pop(); if (gap) found.push(['fair-value gap', gap]);
  const sr = zones.find((z) => z.role === (s > 0 ? 'support' : 'resistance') && at(z)); if (sr) found.push([s > 0 ? 'support' : 'resistance', sr]);
  const fib = K.fibonacci(w.candles, sw, atr); const deep = fib && fib.side === side ? (fib.to - far) / (fib.to - fib.from) : null; if (deep !== null && deep >= 0.5 && deep <= 0.8) found.push([`Fibonacci ${deep.toFixed(2)}`, null]);
  if (!found.length) return null; const enough = found.length >= R.minMethods;
  return { strategy: 'zone', side, extreme: far, target: null, setup: { ok: enough, detail: `pullback into ${found.map((f) => f[0]).join(' and ')}${enough ? '' : ', one method alone is not enough'}` }, momentum: turning(trigger, side) };
}

function evaluateDivergence({ setup, trigger, regime, cfg }) {
  const w = tail(setup, R.bars); const sw = findSwings(w.candles, cfg.zones.swingLeft, cfg.zones.swingRight); const close = trigger.closes[trigger.last]; const atr = regime.atr;
  const all = [...M.divergence(w.candles, sw, setup.rsi().slice(-R.bars), atr, M.RSI_DIFF, 'RSI'), ...M.divergence(w.candles, sw, setup.macd().line.slice(-R.bars), atr, 0, 'MACD')];
  // Regular = a turn, so not against a running trend. Hidden = a continuation, so only inside one.
  const d = all.find((q) => (q.type === 'regular' ? !againstTrend(regime, q.side) : regime.state === 'trending' && !againstTrend(regime, q.side))); if (!d) return null;
  const s = sign(d.side); const pivot = d.pivots[1].price; const run = s * (close - pivot); const both = all.filter((q) => q.side === d.side && q.type === d.type).length > 1;
  return { strategy: 'divergence', side: d.side, extreme: s > 0 ? Math.min(pivot, farPoint(trigger.candles, 4, d.side)) : Math.max(pivot, farPoint(trigger.candles, 4, d.side)), target: null, setup: { ok: run > 0 && run <= R.late * atr, detail: run <= 0 ? 'the turning point has been broken' : run > R.late * atr ? 'the turn has already run too far to join' : `${d.type} divergence on ${setup.tf} (${both ? 'RSI and MACD' : d.indicator})` }, momentum: turning(trigger, d.side) };
}

module.exports = { evaluateSweep, evaluateZone, evaluateDivergence };

'use strict';
/**
 * Strategies that join a move as it leaves a balanced area. All three wait for a CLOSE outside (a wick is not a break),
 * act only while the break is fresh and refuse to chase one that has already run.
 *   breakout: out of a tight box on the setup timeframe
 *   session:  out of the Asian range during the London morning
 *   pattern:  out of a finished chart pattern (double top, head and shoulders, triangle, wedge, flag ...)
 */
const { findSwings } = require('../levels');
const { asianRange } = require('../analysis/keyLevels');
const { detectChartPatterns } = require('../analysis/chartPatterns');
const { TF_MS } = require('../candles');
const { sign, farPoint, pushing, tail } = require('./common');

// Fixed on purpose, not settings: every adjustable number is one more way to fit noise.
const B = { fresh: 4, box: 20, minBox: 1.5, maxBox: 4, buffer: 0.1, chase: 1, sessionHours: 5, patternAge: 6, patternBars: 300 };

/** Which edge of [low, high] did the last candle close beyond, and how many candles ago did that begin? */
function freshBreak(trigger, low, high) {
  const j = trigger.last; const c = trigger.closes; const buf = B.buffer * trigger.atr()[j]; const side = c[j] > high + buf ? 'buy' : c[j] < low - buf ? 'sell' : null; if (!side) return null;
  const s = sign(side); const edge = side === 'buy' ? high : low; let k = j; while (k > 0 && s * (c[k - 1] - edge) > 0) k--;
  return { side, edge, age: j - k };
}
function idea(strategy, { trigger, atr, side, edge, target = null, ok, detail }) {
  const s = sign(side); const far = farPoint(trigger.candles, B.fresh, side);
  const run = s * (trigger.closes[trigger.last] - edge); const chased = run > B.chase * atr;
  return { strategy, side, extreme: s > 0 ? Math.min(far, edge) : Math.max(far, edge), target, setup: { ok: ok && !chased, detail: chased ? 'the break has already run too far to join' : detail }, momentum: pushing(trigger, side) };
}

function evaluateBreakout({ setup, trigger, regime }) {
  // The box is measured on candles that had closed before the break could begin.
  const cut = trigger.candles[trigger.last].time + TF_MS[trigger.tf] - B.fresh * TF_MS[trigger.tf]; let e = setup.candles.length; while (e > 0 && setup.candles[e - 1].time + TF_MS[setup.tf] > cut) e--;
  const box = setup.candles.slice(Math.max(0, e - B.box), e); if (box.length < B.box) return null;
  const high = Math.max(...box.map((c) => c.high)); const low = Math.min(...box.map((c) => c.low)); const size = (high - low) / regime.atr; if (size < B.minBox || size > B.maxBox) return null;
  const b = freshBreak(trigger, low, high); if (!b || b.age >= B.fresh) return null;
  return idea('breakout', { trigger, atr: regime.atr, ...b, ok: true, detail: `closed ${b.side === 'buy' ? 'above' : 'below'} a ${box.length}-candle ${setup.tf} box only ${size.toFixed(1)} ATR tall` });
}

function evaluateSession({ trigger, regime, now, cfg }) {
  if (cfg.sessions.always) return null; // a market that never closes has no opening move
  const a = asianRange(trigger.candles, TF_MS[trigger.tf], now, cfg); if (!a || now > a.endsAt + B.sessionHours * 3600000) return null;
  const size = (a.high - a.low) / regime.atr; if (!(size >= 1) || size > B.maxBox) return null;
  const b = freshBreak(trigger, a.low, a.high); if (!b || b.age >= B.fresh) return null;
  // Both sides already broken this morning: the range no longer means anything.
  const since = trigger.candles.filter((c) => c.time >= a.endsAt); const other = since.some((c) => (b.side === 'buy' ? c.close < a.low : c.close > a.high));
  return idea('session', { trigger, atr: regime.atr, ...b, ok: !other, detail: other ? 'the Asian range was broken on both sides' : `closed ${b.side === 'buy' ? 'above' : 'below'} the Asian range in the London morning` });
}

function evaluatePattern({ setup, trigger, regime, cfg }) {
  const w = tail(setup, B.patternBars); const list = detectChartPatterns(w.candles, findSwings(w.candles, cfg.zones.swingLeft, cfg.zones.swingRight), w.atrs); const close = trigger.closes[trigger.last]; const oldest = w.candles[w.candles.length - 1].time - B.patternAge * TF_MS[setup.tf];
  const p = list.find((q) => ['broken', 'retested'].includes(q.status) && !q.targetHit && q.side && q.brokenAt >= oldest && sign(q.side) * (close - q.breakout) > 0 && sign(q.side) * (q.target - close) > 0); if (!p) return null;
  const pad = 0.2 * regime.atr; const target = p.side === 'buy' ? { low: p.target, high: p.target + pad, role: 'resistance' } : { low: p.target - pad, high: p.target, role: 'support' };
  return idea('pattern', { trigger, atr: regime.atr, side: p.side, edge: p.breakout, target: { ...target, touches: 1, timeframe: setup.tf, inside: false }, ok: true, detail: `${p.name} on ${setup.tf} ${p.status === 'retested' ? 'broken and retested' : 'broken'}` });
}

module.exports = { evaluateBreakout, evaluateSession, evaluatePattern, freshBreak };

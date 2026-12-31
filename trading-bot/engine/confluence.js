'use strict';
/**
 * The four confluence signals and how many each mode needs. Two are MANDATORY in every mode, because a trade without
 * them would break a rule of the system: "setup" (price is at the pullback area or range edge) and "price action"
 * (a confirmation candle). So 3 of 4 may only miss "higher timeframe" or "momentum".
 */
const { profileOf } = require('./fast');
const MANDATORY = ['setup', 'price_action'];
// Strategies that need the higher timeframe behind them; the others react at a level and only must not fight it.
const FOLLOW = new Set(['trend', 'breakout', 'session', 'pattern', 'zone', 'trend_scalp', 'momentum_scalp']);

/**
 * conservative: always 4. aggressive: always 3. the styles and quick modes: the number in fast.js.
 * auto: 3 while conditions are clean (clear regime, normal volatility, cheap spread), otherwise 4.
 */
function requiredSignals({ mode, regime, atrFraction, cfg }) {
  if (mode === 'conservative') return { required: 4, why: 'conservative mode' };
  if (mode === 'aggressive') return { required: 3, why: 'aggressive mode' };
  const p = profileOf(mode); if (p) return { required: p.signals, why: `the ${mode} style` };
  const a = cfg.auto; const doubts = [];
  if (regime.state === 'trending' && regime.adx < a.strongAdx) doubts.push('trend not strong');
  if (regime.state === 'ranging' && regime.adx > a.quietAdx) doubts.push('range not quiet');
  if (regime.state !== 'trending' && regime.state !== 'ranging') doubts.push('regime unclear');
  if (!(regime.atrRatio <= a.maxAtrRatio)) doubts.push('volatility raised');
  if (!(atrFraction <= a.maxSpreadUse * cfg.spread.maxAtrFraction)) doubts.push('spread not cheap');
  return doubts.length ? { required: 4, why: `auto mode: ${doubts.join(', ')}` } : { required: 3, why: 'auto mode: clean conditions' };
}

/** Signal 1 for a trend: the higher timeframe points the same way. Neutral does not count. */
function higherTimeframeSignal({ idea, bias, zones, regime, cfg }) {
  const side = idea.side; const want = side === 'buy' ? 'up' : 'down';
  if (!side) return { ok: false, detail: `higher timeframe is ${bias.bias}; no side to compare` };
  if (FOLLOW.has(idea.strategy)) return { ok: bias.bias === want, detail: `higher timeframe is ${bias.bias}, ${side} wants ${want}` };
  // For a range: the direction must not be against it, and a higher-timeframe zone must back the edge.
  const against = bias.bias === (side === 'buy' ? 'down' : 'up'); const tol = cfg.range.toleranceAtr * regime.atr;
  const backed = zones.some((z) => z.role === (side === 'buy' ? 'support' : 'resistance') && idea.extreme !== null && idea.extreme <= z.high + tol && idea.extreme >= z.low - tol);
  // A sweep or divergence may also simply go with the higher timeframe.
  if (idea.strategy !== 'range' && bias.bias === want) return { ok: true, detail: `higher timeframe is ${bias.bias}, ${side} wants ${want}` };
  return { ok: !against && backed, detail: `higher timeframe is ${bias.bias}; the edge is ${backed ? '' : 'not '}backed by a higher-timeframe zone` };
}

function priceActionSignal(side, patterns) {
  const mine = patterns.filter((p) => p.side === side); const other = patterns.filter((p) => side && p.side !== side);
  if (!side) return { ok: false, detail: patterns.length ? patterns.map((p) => p.name).join(', ') + ', but no side to confirm' : 'no confirmation candle' };
  // A candle that says both things says nothing.
  if (mine.length && other.length) return { ok: false, detail: 'the candle gives contradicting signals' };
  return { ok: mine.length > 0, detail: mine.length ? mine.map((p) => p.name).join(' and ') : 'no confirmation candle' };
}

/** What a mode cannot do without. A quick mode may name its own list (`must`). */
const mandatoryFor = (mode) => (profileOf(mode) || {}).must || MANDATORY;
function buildConfluence({ idea, bias, zones, patterns, regime, mode, atrFraction, cfg }) {
  const signals = [
    { name: 'higher_timeframe', ...higherTimeframeSignal({ idea, bias, zones, regime, cfg }) },
    { name: 'setup', ...idea.setup },
    { name: 'momentum', ...idea.momentum },
    { name: 'price_action', ...(idea.candle && idea.candle.ok ? idea.candle : priceActionSignal(idea.side, patterns)) },
  ];
  const must = mandatoryFor(mode); const need = requiredSignals({ mode, regime, atrFraction, cfg });
  const passed = signals.filter((s) => s.ok).length; const missing = signals.filter((s) => !s.ok && must.includes(s.name)).map((s) => s.name);
  return { passed, required: need.required, requiredWhy: need.why, mandatory: [...must], ok: passed >= need.required && !missing.length, missingMandatory: missing, signals };
}

module.exports = { buildConfluence, requiredSignals, MANDATORY };

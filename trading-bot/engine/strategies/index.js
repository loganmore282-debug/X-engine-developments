'use strict';
/**
 * All strategies. The first two depend on the regime and always give the engine something to report. The others look
 * for one particular event and return null when it is not there. Every idea, whoever had it, then has to pass the same
 * four signals, the same stop and target rules and the same filters.
 */
const { evaluateTrend } = require('./trend'); const { evaluateRange } = require('./meanReversion');
const { evaluateBreakout, evaluateSession, evaluatePattern } = require('./breakouts'); const { evaluateSweep, evaluateZone, evaluateDivergence } = require('./reactions'); const { evaluateQuick } = require('./quick'); const { evaluateBurst } = require('./burst'); const { evaluateTrendScalp, evaluateLiquidityScalp, evaluateMomentumScalp } = require('./scalps');

/** The three scalping patterns count only when they are complete. */
const whole = (f) => (ctx) => { const i = f(ctx); return i && i.setup.ok ? i : null; };
const STRATEGIES = [
  { id: 'trend', name: 'Trend pullback' }, { id: 'range', name: 'Range edges' },
  { id: 'breakout', name: 'Breakout', run: evaluateBreakout }, { id: 'session', name: 'London breakout', run: evaluateSession },
  { id: 'pattern', name: 'Chart patterns', run: evaluatePattern }, { id: 'sweep', name: 'Liquidity sweep', run: evaluateSweep },
  { id: 'zone', name: 'Supply and demand', run: evaluateZone }, { id: 'divergence', name: 'Divergence', run: evaluateDivergence },
  { id: 'quick', name: 'Quick moves', run: evaluateQuick, modes: ['scalp', 'day', 'turbo', 'rapid', 'scalper'] }, { id: 'burst', name: 'Momentum bursts', run: evaluateBurst, modes: ['scalp', 'day', 'rapid', 'scalper'] },
  { id: 'trend_scalp', name: 'Trend scalping', run: whole(evaluateTrendScalp), modes: ['scalp'] }, { id: 'liquidity_scalp', name: 'Liquidity scalping', run: whole(evaluateLiquidityScalp), modes: ['scalp'] }, { id: 'momentum_scalp', name: 'Momentum scalping', run: whole(evaluateMomentumScalp), modes: ['scalp'] },
];
const aside = (why) => { const d = { ok: false, detail: why }; return { strategy: null, side: null, extreme: null, target: null, setup: d, momentum: { ...d } }; };

/** The idea that fits the regime. */
function regimeIdea(ctx) {
  const { regime, cfg } = ctx; const id = regime.state === 'trending' ? 'trend' : regime.state === 'ranging' ? 'range' : null;
  if (!id) return aside(`standing aside: ${regime.why}`);
  if (!cfg.strategies[id]) return aside(`the ${id} strategy is switched off`);
  return id === 'trend' ? evaluateTrend(ctx) : evaluateRange(ctx);
}
/** The event strategies. Without a confirmation candle none of them could trade, so then the search is skipped. */
function eventIdeas(ctx) {
  if (ctx.regime.state === 'spike' || !(ctx.regime.atr > 0) || (!ctx.patterns.length && !ctx.fast)) return [];
  return STRATEGIES.filter((x) => x.run && ctx.cfg.strategies[x.id] && (!x.modes || x.modes.includes(ctx.mode))).map((x) => x.run(ctx)).filter((i) => i && (i.candle ? i.candle.ok : ctx.patterns.some((p) => p.side === i.side)));
}

module.exports = { STRATEGIES, regimeIdea, eventIdeas };

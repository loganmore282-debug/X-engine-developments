'use strict';
/**
 * The trading styles people choose: scalp = Scalping, day = Day Trading, swing = Swing Trading, reversion = Mean Reversion, follow = Trend Following.
 * (turbo, rapid and scalper are the quick modes from before the styles. Nobody can choose them any more; they stay for trades still open and for comparison.)
 * Every style keeps what makes the engine SAFE: a stop loss on every trade, spread and cost limits, abnormal spikes, news, rollover, daily loss lock.
 * loose: true also lifts what makes it PATIENT: it trades in unclear markets and against the bigger trend.
 *
 *  frames   direction, setup, trigger    from: the small candles the runner builds the trigger from (rolling() in candles.js)
 *  everyMs  how often the runner looks   live: the unfinished candle counts too, so a move is seen while it happens
 *  maxRisk  percent per trade, whatever the user chose: many trades at 2 percent would hit the daily limit after two losses
 *  ideas    the strategies that belong to the style; missing = all
 *  hours    when it opens trades; missing = all day except the rollover hour, the weekend and Friday evening
 *  restMs   on a demo without limits: how long a pair rests after a closed trade (missing = a minute)
 *  together false = its winners are not closed when the open profit of all trades falls back (care.js manageTogether)
 *  playbook true = reads the market first and picks only strategies made for it, with several independent readings agreeing (playbook.js)
 *  trend    true = only in the direction in which the 5-minute, 15-minute and 1-hour charts all point (strength.js trendSide)
 *  calm     no trades when the 15-minute ADX is below `adx` or its ATR below `atr` times the usual size (strength.js tooCalm)
 *  first    these strategies are used before all others when their pattern is there
 *  open     true = levels in the way do not limit the target (a trend is meant to break them)
 */
const { validateConfig } = require('./config');
const MIN = 60000;
const BUSY = [{ name: 'London and New York', start: '07:00', end: '19:00' }];
// The owner's rule for all five styles: the target is three times the stop, taken in three parts. TP1 at half the risk closes half and takes the risk off,
// TP2 at 1.5 closes half of the rest and moves the stop to TP1, TP3 is the target at the broker. On real past prices 62 to 67 percent of the trades won
// this way and about 30 percent with one target at three times the stop; the average was about the same, a little below zero after costs.
const FULL_TARGET = { rewardRisk: 3, minRewardRisk: 1, fullTarget: true };
const LADDER = { holdLosers: true, tp1R: 0.5, tp1Part: 0.5, tp2R: 1.5, tp2Part: 0.5, breakEvenR: 0.5, trailMode: 'off', lockFraction: 0, turnExitR: 0 };
const PROFILES = {
  scalp: {
    frames: ['M15', 'M5', 'M1'], from: 'M1', everyMs: 5000, live: true, loose: true, maxRisk: 0.2, cooldownMs: MIN, restMs: 5000, maxPerDay: 200, signals: 1, must: [], hours: BUSY, together: false, playbook: true, calm: { adx: 0, atr: 0.6 },
    over: {
      // Costs weigh most here: the stop is at least ten times spread plus commission, and maxCostAtr leaves the dear pairs out on accounts with limits.
      stops: { ...FULL_TARGET, slAtr: 2, maxSlAtr: 12, minCostMultiple: 30, maxCostAtr: 0.35 }, spread: { maxAtrFraction: 0.35, hardAtrFraction: 0.5 },
      regime: { spikeAtrRatio: 3, spikeCandleAtr: 5 }, zones: { minTouches: 3, minDistanceAtr: 0.3 }, data: { maxStaleCandles: 5 },
      risk: { maxOpenTrades: 8, maxCorrelated: 2, maxOpenRiskPercent: 3 },
      manage: { ...LADDER, timeStopCandles: 0, maxCandles: 30, flatAtMinute: 1230 },
    },
  },
  // Day trades whose spread and commission ate more than 4 percent of the risk lost -0.14 R on real past prices, the others about nothing.
  day: {
    frames: ['H1', 'M15', 'M5'], from: 'M1', everyMs: MIN, live: false, loose: true, maxRisk: 0.5, cooldownMs: 15 * MIN, maxPerDay: 40, signals: 2, hours: BUSY,
    over: {
      stops: { ...FULL_TARGET, slAtr: 2, maxSlAtr: 12, minCostMultiple: 45, maxCostPart: 0.04 }, spread: { maxAtrFraction: 0.25, hardAtrFraction: 0.35 },
      risk: { maxOpenTrades: 6, maxCorrelated: 2, maxOpenRiskPercent: 3 }, manage: { ...LADDER, timeStopCandles: 0, maxCandles: 0, flatAtMinute: 1230, flatWaits: true },
    },
  },
  swing: {
    frames: ['D1', 'H4', 'H1'], from: 'M15', everyMs: 15 * MIN, live: false, loose: false, maxRisk: 1, cooldownMs: 240 * MIN, maxPerDay: 6, signals: 3, ideas: ['trend', 'breakout', 'pattern', 'sweep', 'zone', 'divergence'],
    over: {
      stops: { ...FULL_TARGET, slAtr: 4, maxSlAtr: 10, minCostMultiple: 20 }, risk: { maxOpenTrades: 5, maxCorrelated: 2, maxOpenRiskPercent: 4 },
      manage: { ...LADDER, timeStopCandles: 240, timeStopMinR: 0.3, maxCandles: 480 },
    },
  },
  reversion: {
    frames: ['H4', 'H1', 'M15'], from: 'M5', everyMs: 5 * MIN, live: false, loose: false, maxRisk: 0.5, cooldownMs: 60 * MIN, maxPerDay: 12, signals: 2, ideas: ['range', 'sweep', 'zone', 'divergence'],
    over: {
      stops: { ...FULL_TARGET, slAtr: 2.5, maxSlAtr: 7, minCostMultiple: 20 }, risk: { maxOpenTrades: 5, maxCorrelated: 2, maxOpenRiskPercent: 3 },
      manage: { ...LADDER, timeStopCandles: 0, maxCandles: 192 },
    },
  },
  follow: {
    frames: ['D1', 'H4', 'H1'], from: 'M15', everyMs: 15 * MIN, live: false, loose: false, maxRisk: 1, cooldownMs: 240 * MIN, maxPerDay: 6, signals: 3, ideas: ['trend', 'breakout', 'pattern'], open: true, together: false,
    over: {
      stops: { ...FULL_TARGET, slAtr: 4, maxSlAtr: 10, minCostMultiple: 20 }, risk: { maxOpenTrades: 5, maxCorrelated: 2, maxOpenRiskPercent: 4 },
      manage: { ...LADDER, timeStopCandles: 240, timeStopMinR: 0, maxCandles: 1000 },
    },
  },
  turbo: {
    frames: ['H1', 'M15', 'M5'], from: 'M1', everyMs: MIN, live: false, loose: true, maxRisk: 0.5, cooldownMs: 15 * MIN, maxPerDay: 40, signals: 2,
    over: {
      // A 5-minute candle is small, so the stop needs more of them and the spread weighs more.
      stops: { slAtr: 2, maxSlAtr: 5, rewardRisk: 1.5, minRewardRisk: 1, minCostMultiple: 8 }, spread: { maxAtrFraction: 0.25, hardAtrFraction: 0.35 },
      risk: { maxOpenTrades: 6, maxCorrelated: 2, maxOpenRiskPercent: 3 },
      // Take what the market gives: half of the best profit is locked in, a turn closes a winner, and nothing stays open for long.
      manage: { breakEvenR: 0.6, trailStartR: 1, trailAtr: 2, trailMode: 'atr', timeStopCandles: 24, timeStopMinR: 0.2, maxCandles: 72, lockFromR: 0.6, lockFraction: 0.5, turnExitR: 0.3 },
    },
  },
  rapid: {
    frames: ['H1', 'M15', 'M5'], from: 'M1', everyMs: 15000, live: true, loose: true, maxRisk: 0.3, cooldownMs: 5 * MIN, maxPerDay: 80, signals: 2,
    over: {
      stops: { slAtr: 2, maxSlAtr: 6, rewardRisk: 1.5, minRewardRisk: 1, minCostMultiple: 8 }, spread: { maxAtrFraction: 0.3, hardAtrFraction: 0.45 },
      regime: { spikeAtrRatio: 3, spikeCandleAtr: 5 },   // it wants to be there when price starts to run; a real shock still stops it
      zones: { minTouches: 3, minDistanceAtr: 0.3 },
      risk: { maxOpenTrades: 8, maxCorrelated: 2, maxOpenRiskPercent: 3 },
      manage: { breakEvenR: 0.6, trailStartR: 1, trailAtr: 2, trailMode: 'atr', timeStopCandles: 12, timeStopMinR: 0.2, maxCandles: 36, lockFromR: 0.6, lockFraction: 0.5, turnExitR: 0.3 },
    },
  },
  scalper: {
    frames: ['M15', 'M5', 'M1'], from: 'M1', everyMs: 5000, live: true, loose: true, maxRisk: 0.2, cooldownMs: MIN, maxPerDay: 200, signals: 1, must: [],   // any one of the four is enough (owner's request)
    over: {
      // In and out within a minute (owner's request). In that time price moves about half an M1 ATR, so only pairs whose spread and commission are
      // much smaller than that can be scalped at all (maxCostAtr); on the others every trade would lose its costs. The target is near enough to be
      // reached in that time; the stop is further away and is there for a sudden jump, the clock ends most trades.
      stops: { slAtr: 2, maxSlAtr: 8, rewardRisk: 0.4, minRewardRisk: 0.2, minCostMultiple: 4, maxCostAtr: 0.5 }, spread: { maxAtrFraction: 0.35, hardAtrFraction: 0.5 },
      regime: { spikeAtrRatio: 3, spikeCandleAtr: 5 }, zones: { minTouches: 3, minDistanceAtr: 0.3 }, data: { maxStaleCandles: 5 },
      risk: { maxOpenTrades: 8, maxCorrelated: 2, maxOpenRiskPercent: 3 },
      manage: { breakEvenR: 0.6, trailStartR: 1, trailAtr: 2.5, trailMode: 'atr', timeStopCandles: 0, maxSeconds: 45, maxCandles: 0, lockFraction: 0, turnExitR: 0 },
    },
  },
};
const profileOf = (mode) => (Object.hasOwn(PROFILES, mode) ? PROFILES[mode] : null);
const DAY = [{ name: 'All day', start: '22:15', end: '20:45' }];   // the rollover hour, weekends and Friday evening stay closed
const memo = new WeakMap();
/** The settings a mode really uses. Takes and returns a VALIDATED config; the usual modes get it back unchanged. */
function fastConfig(cfg, mode) {
  const p = profileOf(mode); if (!p) return cfg;
  const of = (k) => { if (!memo.has(k)) memo.set(k, {}); return memo.get(k); };
  if (of(cfg)[mode]) return of(cfg)[mode];
  const c = JSON.parse(JSON.stringify(cfg)); for (const [k, v] of Object.entries(p.over)) c[k] = { ...c[k], ...v }; c.sessions.windows = p.hours || DAY; if (p.ideas) for (const k of Object.keys(c.strategies)) c.strategies[k] = c.strategies[k] && p.ideas.includes(k);
  const out = validateConfig(c).config; of(cfg)[mode] = out; of(out)[mode] = out; return out;
}
const freed = new WeakMap();
/**
 * "No limits", for DEMO accounts only (the runner decides who gets it): nothing is refused because it is dear, late, tight or crowded. What stays: a stop loss on
 * every trade, no trade in the thin rollover hour or a price shock, the news pause, and a target that is worth more than the spread and commission: where costs
 * are high, stop and target are moved further away (and the lots get smaller) instead of refusing the trade.
 */
function freeConfig(cfg, mode) {
  const base = fastConfig(cfg, mode); if (!freed.has(base)) freed.set(base, {}); const seen = freed.get(base); if (seen[mode]) return seen[mode];
  const c = JSON.parse(JSON.stringify(base)); const p = profileOf(mode); const scalper = mode === 'scalper'; const own = mode === 'scalp' || mode === 'day';   // measured with a target far above the costs: worth keeping
  Object.assign(c.stops, { maxCostAtr: 0, capCosts: true, minCostMultiple: own ? base.stops.minCostMultiple : scalper ? 3 : 4, maxSlAtr: 12, minRewardRisk: Math.min(base.stops.minRewardRisk, scalper ? 0.2 : 0.5) }); Object.assign(c.spread, { maxAtrFraction: 1, hardAtrFraction: 2 });
  c.zones.minDistanceAtr = p && p.loose ? 0.1 : 0.25; c.sessions.windows = DAY; c.sessions.fridayCutoff = '20:30';   // all day: the owner is tired of a bot that waits
  return (seen[mode] = validateConfig(c).config);
}
module.exports = { PROFILES, profileOf, fastConfig, freeConfig };

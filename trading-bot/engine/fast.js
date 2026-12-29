'use strict';
/**
 * The three quick modes. Ids and the names people see: turbo = "Aggressive", rapid = "Turbo", scalper = "Scalper" (the first id is older than the names).
 * They lift what makes the engine PATIENT (clean markets, 3 of 4 signals, the bigger trend) and keep what makes it SAFE: a stop loss on every trade,
 * spread and cost limits, abnormal spikes, news, rollover, weekend, daily loss lock.
 *
 *  frames   direction, setup, trigger    from: the small candles the runner builds the trigger from (rolling() in candles.js)
 *  everyMs  how often the runner looks   live: the unfinished candle counts too, so a move is seen while it happens
 *  maxRisk  percent per trade, whatever the user chose: many trades at 2 percent would hit the daily limit after two losses
 */
const { validateConfig } = require('./config');
const MIN = 60000;
const PROFILES = {
  turbo: {
    frames: ['H1', 'M15', 'M5'], from: 'M1', everyMs: MIN, live: false, maxRisk: 0.5, cooldownMs: 15 * MIN, maxPerDay: 40, signals: 2,
    over: {
      // A 5-minute candle is small, so the stop needs more of them and the spread weighs more.
      stops: { slAtr: 2, maxSlAtr: 5, rewardRisk: 1.5, minRewardRisk: 1, minCostMultiple: 8 }, spread: { maxAtrFraction: 0.25, hardAtrFraction: 0.35 },
      risk: { maxOpenTrades: 6, maxCorrelated: 2, maxOpenRiskPercent: 3 },
      // Take what the market gives: half of the best profit is locked in, a turn closes a winner, and nothing stays open for long.
      manage: { breakEvenR: 0.6, trailStartR: 1, trailAtr: 2, trailMode: 'atr', timeStopCandles: 24, timeStopMinR: 0.2, maxCandles: 72, lockFromR: 0.6, lockFraction: 0.5, turnExitR: 0.3 },
    },
  },
  rapid: {
    frames: ['H1', 'M15', 'M5'], from: 'M1', everyMs: 15000, live: true, maxRisk: 0.3, cooldownMs: 5 * MIN, maxPerDay: 80, signals: 2,
    over: {
      stops: { slAtr: 2, maxSlAtr: 6, rewardRisk: 1.5, minRewardRisk: 1, minCostMultiple: 8 }, spread: { maxAtrFraction: 0.3, hardAtrFraction: 0.45 },
      regime: { spikeAtrRatio: 3, spikeCandleAtr: 5 },   // it wants to be there when price starts to run; a real shock still stops it
      zones: { minTouches: 3, minDistanceAtr: 0.3 },
      risk: { maxOpenTrades: 8, maxCorrelated: 2, maxOpenRiskPercent: 3 },
      manage: { breakEvenR: 0.6, trailStartR: 1, trailAtr: 2, trailMode: 'atr', timeStopCandles: 12, timeStopMinR: 0.2, maxCandles: 36, lockFromR: 0.6, lockFraction: 0.5, turnExitR: 0.3 },
    },
  },
  scalper: {
    frames: ['M15', 'M5', 'M1'], from: 'M1', everyMs: 5000, live: true, maxRisk: 0.2, cooldownMs: MIN, maxPerDay: 200, signals: 1, must: [],   // any one of the four is enough (owner's request)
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
  const c = JSON.parse(JSON.stringify(cfg)); for (const [k, v] of Object.entries(p.over)) c[k] = { ...c[k], ...v }; c.sessions.windows = DAY;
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
  const c = JSON.parse(JSON.stringify(base)); const p = profileOf(mode); const scalper = mode === 'scalper';
  Object.assign(c.stops, { maxCostAtr: 0, minCostMultiple: scalper ? 3 : 4, maxSlAtr: 12, minRewardRisk: scalper ? 0.2 : 0.5 }); Object.assign(c.spread, { maxAtrFraction: 1, hardAtrFraction: 2 });
  c.zones.minDistanceAtr = p ? 0.1 : 0.25; c.sessions.windows = DAY; c.sessions.fridayCutoff = '20:30';
  return (seen[mode] = validateConfig(c).config);
}
module.exports = { PROFILES, profileOf, fastConfig, freeConfig };

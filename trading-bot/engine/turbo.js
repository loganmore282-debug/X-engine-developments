'use strict';
/**
 * The fast mode (`turbo`; people see it as "Aggressive"). One step quicker on every timeframe (H1 direction, M15 setup, M5 trigger; the runner looks every minute, see rolling() in candles.js), 2 of 4 signals,
 * trades in unclear markets and against the bigger trend, smaller risk per trade, and quick exits. It lifts what makes the engine PATIENT and keeps
 * what makes it SAFE: stop loss, spread limits, abnormal spikes, news, rollover, weekend, daily loss lock.
 */
const { validateConfig } = require('./config');
const FRAMES = { H4: 'H1', H1: 'M15', M15: 'M5' };
const MAX_RISK = 0.5;                 // percent per trade, whatever the user chose: many trades at 2 percent would hit the daily limit after two losses
const COOLDOWN_MS = 15 * 60000;       // a pair rests this long after a trade on it has closed
const MAX_PER_DAY = 40;               // trades per account and UTC day
const over = {
  // A 5-minute candle is small, so the stop needs more of them and the spread weighs more.
  stops: { slAtr: 2, maxSlAtr: 5, rewardRisk: 1.5, minRewardRisk: 1 }, spread: { maxAtrFraction: 0.25, hardAtrFraction: 0.35 },
  risk: { maxOpenTrades: 6, maxCorrelated: 2, maxOpenRiskPercent: 3 },
  // Take what the market gives: half of the best profit is locked in, a turn closes a winner, and nothing stays open for long.
  manage: { breakEvenR: 0.6, trailStartR: 1, trailAtr: 2, trailMode: 'atr', timeStopCandles: 24, timeStopMinR: 0.2, maxCandles: 72, lockFromR: 0.6, lockFraction: 0.5, turnExitR: 0.3 },
};
const DAY = [{ name: 'All day', start: '22:15', end: '20:45' }];   // the rollover hour, weekends and Friday evening stay closed
const memo = new WeakMap();
/** The settings the fast mode really uses. Takes and returns a VALIDATED config. */
function turboConfig(cfg) {
  if (memo.has(cfg)) return memo.get(cfg);
  const c = JSON.parse(JSON.stringify(cfg)); for (const [k, v] of Object.entries(over)) c[k] = { ...c[k], ...v }; c.sessions.windows = DAY;
  const out = validateConfig(c).config; memo.set(cfg, out); memo.set(out, out); return out;
}
module.exports = { turboConfig, FRAMES, MAX_RISK, COOLDOWN_MS, MAX_PER_DAY };

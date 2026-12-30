'use strict';
/**
 * Scalping reads the market first and only then picks a strategy: a rule made for a trend loses in a range and the other way round.
 *   1. conditionOf   what kind of market is this right now: trend, weak trend, breakout, range, mixed, quiet or shock
 *   2. PLAYBOOK      which strategies are made for it. Nothing at all in a range and wherever the charts disagree: strategies made for a range were
 *                    tried on real past prices, looked fine on the first part (+0.006 R) and lost clearly on the second (-0.165 R)
 *   3. readingsOf    five independent readings of the chart, each speaks for the trade or not:
 *                      averages (EMA 9 and 21), momentum (MACD and RSI), place (Bollinger bands and VWAP), activity (tick volume), candle
 *                    so no trade ever rests on one indicator. NEED says how many have to agree.
 * On real past prices this did as well as the Scalping before it (about -0.03 R, 68 to 69 percent won), not better: it is NOT proof of a profit.
 * Pure functions, no memory.
 */
const { vwapOf } = require('./strategies/scalps'); const { trendSide, tooCalm, partOf } = require('./strength');
const PLAYBOOK = {
  trend: ['trend', 'trend_scalp', 'momentum_scalp', 'zone', 'quick', 'burst', 'pattern', 'sweep', 'liquidity_scalp', 'divergence'],
  breakout: ['breakout', 'session', 'pattern', 'burst', 'momentum_scalp'],
  weak: ['trend', 'trend_scalp', 'momentum_scalp', 'zone', 'liquidity_scalp', 'sweep', 'pattern'],
  range: [], mixed: [], quiet: [], shock: [],
};
const NEED = { trend: 0.6, breakout: 0.6, weak: 0.8 };   // part of the readings that must agree: 3 of 5, in a mixed market 4 of 5
const ALONE = 0.8;   // without any strategy's pattern (an early entry the person allowed) 4 of 5 must agree in every market
const TURNS = new Set(['range', 'sweep', 'liquidity_scalp', 'divergence']);   // these trade the end of a move, the others join one
const C = { squeeze: 20, since: 6, adx: 20, flat: 25 };

function conditionOf({ frames, regime, now, cfg, calm }) {
  if (regime.state === 'spike') return { name: 'shock', side: null, why: regime.why };
  if (calm && tooCalm(frames, calm) === 'too_quiet') return { name: 'quiet', side: null, why: 'the market moves far less than usual (ATR)' };
  const side = trendSide(frames, now, cfg); const s = frames.setup; const i = s.last; const adx = s.adx().adx[i]; const big = frames.higher.adx().adx[frames.higher.last];
  // A squeeze that opens: the bands were among their narrowest a moment ago and are getting wider now.
  const bw = s.bb().bandwidth; const old = bw.slice(Math.max(0, i - 120), i + 1).filter((v) => v !== null).sort((a, b) => a - b); const low = old[Math.floor(old.length * C.squeeze / 100)];
  if (old.length >= 60 && bw[i] > bw[i - 1] && bw[i] > low && bw.slice(i - C.since, i).some((v) => v !== null && v <= low)) return { name: 'breakout', side, why: 'the bands were narrow and are opening' };
  if (side && (adx >= C.adx || big >= C.adx)) return { name: 'trend', side, adx: Math.max(adx, big), why: `all charts point ${side === 'buy' ? 'up' : 'down'}, ADX ${Math.max(adx, big).toFixed(0)}` };
  if (!side && adx !== null && adx < C.flat && big !== null && big < C.flat) return { name: 'range', side: null, why: `no direction, ADX ${adx.toFixed(0)}` };
  if (side) return { name: 'weak', side, why: 'the charts agree on a direction, but the trend is weak' };
  return { name: 'mixed', side, why: 'the charts do not agree on what this is' };
}

/** What five different kinds of indicator say about one side. ok: true, false, or null when it cannot be known (no volume figures). */
function readingsOf(frames, side, turn) {
  const s = side === 'buy' ? 1 : -1; const { higher, setup, trigger } = frames; const j = trigger.last; const i = setup.last; const c = trigger.candles[j]; const atr = trigger.atr()[j]; const out = []; const say = (name, ok) => out.push({ name, ok });
  const h = trigger.macd().hist; const rsi = trigger.rsi(); const now = rsi[j]; const last = rsi.slice(-6).filter((v) => v !== null);
  const bb = setup.bb(); const wide = bb.upper[i] - bb.lower[i]; const pB = wide > 0 ? (c.close - bb.lower[i]) / wide : 0.5; const at = s > 0 ? pB : 1 - pB; const v = vwapOf(trigger.candles); const off = v ? s * (c.close - v.price) / atr : 0;
  if (turn) {
    say('averages', s * partOf(higher) > -0.5);
    say('momentum', h[j - 1] !== null && s * (h[j] - h[j - 1]) > 0 && last.length > 0 && (s > 0 ? Math.min(...last) < 35 : Math.max(...last) > 65));
    say('place', at <= 0.3 || off <= -1.5);
  } else {
    say('averages', s * partOf(setup) > 0.2 && s * partOf(higher) > 0);
    say('momentum', h[j] !== null && now !== null && s * h[j] > 0 && s * (now - 50) > 0 && (s > 0 ? now < 80 : now > 20));
    say('place', off > 0 && at < 1.1);
  }
  // The candle that is still being made has no volume figure yet (live prices): then the last finished one counts.
  const all = trigger.candles; const done = !(all[j].volume > 0) && j > 0 && all[j - 1].volume > 0 ? all.slice(0, j) : all; const vol = done.slice(-21).map((q) => q.volume || 0); const usual = vol.slice(0, -1).reduce((a, b) => a + b, 0) / 20; const known = vol.length === 21 && usual > 0 && !vol.every((x) => x === vol[0]);
  say('activity', known ? vol[20] >= usual : null);
  const range = c.high - c.low; say('candle', range > 0 && s * (c.close - c.open) > 0 && (s > 0 ? c.close - c.low : c.high - c.close) / range >= 0.6);
  const seen = out.filter((x) => x.ok !== null); return { list: out, passed: seen.filter((x) => x.ok).length, known: seen.length };
}
const needOf = (name, known, alone = false) => Math.ceil(Math.max(alone ? ALONE : 0, NEED[name] || 1) * known - 1e-9);
/** May this idea be traded in this market? Returns '' or the reason. */
function refuse(cond, idea, frames) {
  if (!PLAYBOOK[cond.name].includes(idea.strategy)) return 'other_market';
  if (cond.side ? idea.side !== cond.side : cond.name !== 'breakout') return 'trend_not_agreed';
  const r = readingsOf(frames, idea.side, TURNS.has(idea.strategy)); return r.passed >= needOf(cond.name, r.known) ? '' : 'too_few_agree';
}
/** The side most readings are for, when no strategy has a trade: only for people who chose a percentage below a full signal. */
function leanOf(cond, frames) {
  if (!PLAYBOOK[cond.name].length) return { side: null, passed: 0, known: 0, ok: false };
  const [a, b] = ['buy', 'sell'].map((side) => ({ side, ...readingsOf(frames, side, false) })); const x = a.passed === b.passed ? null : a.passed > b.passed ? a : b; if (!x) return { side: null, passed: a.passed, known: a.known, ok: false };
  return { side: x.side, passed: x.passed, known: x.known, ok: x.passed >= needOf(cond.name, x.known, true) && (!cond.side || cond.side === x.side) };
}
module.exports = { PLAYBOOK, TURNS, conditionOf, readingsOf, needOf, refuse, leanOf };

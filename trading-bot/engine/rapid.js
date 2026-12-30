'use strict';
/**
 * Rapid scalping (demo accounts without limits): many small trades at once, on many pairs, buys and sells mixed, without stop-loss and take-profit at the
 * broker. The bot watches the price several times a second and closes by itself: a trade as soon as it is ahead after its costs, a losing one when it falls
 * back, and in between when its time is up. A new trade takes the free place at once. Pure functions, no memory: backend/rapid.js keeps the prices.
 *
 * Everything is measured in the COST of one trade (spread plus commission), because that is what a trade must earn back first: right after opening it stands at
 * minus one cost. The direction comes from the signal of the Scalping style (backend/runner.js scalpLean): one side per pair. On real past prices that signal was
 * right about the next minute half of the time, so it does not beat the costs either. What costs least: trade only where price moves far for its cost (`dear`) and
 * only with the bigger trend (playbook.js). HOW a trade is closed makes no difference to the average: 17 rules were tried on real past prices in steps of two
 * seconds, with a random market as the control, and every one cost about one cost per trade. So the owner's wish decides: a profit is taken at once. That wins 64
 * percent instead of 50, and 9 percent instead of 23 are ahead at some point and still closed behind. (An older note said that taking every small profit lost more:
 * that came from assuming the worst order of prices inside each minute.) Quick exits must not mean more trades, because each one pays the costs: `restMs`.
 */
const RAPID = {
  arm: 0.5,           // ahead by this many costs, everything paid: the profit is taken
  give: 0,            // how much of its best profit a winner may give back first (0 = nothing, it is closed at once)
  winTimes: 1,        // a trade in profit may live this many times longer than holdMs
  cut: 6,             // behind by this many costs: closed
  quiet: 1.5,         // price must have moved at least this many costs within the last minute: below that no trade can earn its cost back in time
  dear: 2,            // a usual minute must move price at least this many costs, or the pair is too expensive to scalp
  leanMs: 5000, leanOld: 30000,   // how often the signal is read again, and how old it may be
  run: 0.5,           // price moved this many costs in the last 3 seconds = it is running
  holdMs: 180000,     // a trade that is not in profit is closed after this time (the person can choose another one)
  gapMs: 1000,        // two trades on the same side of a pair are at least this far apart, so they do not all start at one price
  restMs: 30000,      // a closed trade keeps its place for this long, so quick exits do not turn into twice as many trades and costs
  spreadMax: 2.5,     // no new trade while the spread is this many times its usual size (news, the broker's changeover)
  asleepMs: 30000,    // a price that has not moved for this long is not a market
  keepMs: 60000,      // how long prices are remembered
  alike: 2,           // pairs that move alike (the same currency, or two share indices) open the same way at once
  each: 3,            // buys and sells that may be open on one pair, unless the person chose
  open: 60, per10s: 20,   // for the whole account; counted over 10 seconds, so it never uses up a minute and then sits still
  lossPercent: 0.005, // automatic lots: a trade that is cut costs about this much of the account
  marginPercent: 50,  // at most this much of the equity is tied up as margin
};
/** What the last prices say. `list`: { t, bid, ask } oldest first, the newest is now. */
function readPrices(list, now, rules = RAPID) {
  const q = list[list.length - 1]; if (!q || !(q.bid > 0) || !(q.ask >= q.bid)) return null;
  const mid = (x) => (x.bid + x.ask) / 2; const back = (ms) => { for (let i = list.length - 1; i >= 0; i--) if (now - list[i].t >= ms) return list[i]; return list[0]; };
  const spreads = list.map((x) => x.ask - x.bid).sort((a, b) => a - b); let i = list.length - 1; while (i > 0 && list[i - 1].bid === q.bid && list[i - 1].ask === q.ask) i--;
  const mids = list.map(mid);
  return { range: Math.max(...mids) - Math.min(...mids), bid: q.bid, ask: q.ask, spread: q.ask - q.bid, usual: spreads[Math.floor(spreads.length / 2)], move1: mid(q) - mid(back(1000)), move3: mid(q) - mid(back(3000)), asleep: now - list[i].t > rules.asleepMs, age: now - list[0].t };
}
// Never zero: some accounts have no spread at all for hours, and a trade measured in nothing would never be closed.
const costOf = (q, commission) => Math.max(q.spread, q.usual, (q.bid + q.ask) / 2 * 1e-5) + (commission > 0 ? commission : 0);
/** How far price moves in a usual minute: the average of the last hour. */
function minuteMove(candles) { const l = (candles || []).slice(-60); return l.length >= 20 ? l.reduce((n, c) => n + c.high - c.low, 0) / l.length : null; }
/** What a trade earns per unit of price if it is closed now, commission taken off. */
const netOf = (side, entry, q, commission) => (side === 'buy' ? q.bid - entry : entry - q.ask) - (commission > 0 ? commission : 0);
/** Should this trade be closed now? '' = keep it. */
function judge({ side, entry, openedAt, holdMs, peak = -Infinity }, q, commission, now, rules = RAPID) {
  const cost = costOf(q, commission);
  const net = netOf(side, entry, q, commission) / cost; const top = Math.max(peak, net);
  if (net > 0 && top >= rules.arm && net <= top * (1 - rules.give)) return { code: 'scalp_win', net, top };
  if (net <= -rules.cut) return { code: 'scalp_cut', net, top };
  const age = now - openedAt; const hold = holdMs || rules.holdMs; if (net > 0 ? age >= rules.winTimes * hold : age >= hold) return { code: net > 0 ? 'scalp_win' : 'scalp_time', net, top };
  return { code: '', net, top };
}
/** May a trade be opened on this side of the pair? Returns { ok, score } (score: how much price is going its way) or { ok: false, why }. */
function mayOpen({ side, open, max, lastAt, move = null }, q, commission, now, rules = RAPID) {
  if (!(max > 0)) return { ok: false, why: 'side_off' }; if (open >= max) return { ok: false, why: 'full' };
  if (q.asleep) return { ok: false, why: 'no_answer' }; if (q.spread > rules.spreadMax * q.usual) return { ok: false, why: 'spread' };
  if (lastAt && now - lastAt < rules.gapMs) return { ok: false, why: 'full' };
  const cost = costOf(q, commission); if (move !== null && move < rules.dear * cost) return { ok: false, why: 'costs_too_high' }; if (q.age >= 20000 && q.range < rules.quiet * cost) return { ok: false, why: 'no_volatility' };
  const score = cost > 0 ? (side === 'buy' ? 1 : -1) * q.move3 / cost : 0;
  return score <= -rules.run ? { ok: false, why: 'running_away' } : { ok: true, score };
}
/** Lots for the automatic size: small, because there will be hundreds of trades. */
function rapidLots({ equity, spec, cost, rules = RAPID }) {
  const step = spec.lotStep || 0.01; const perLot = rules.cut * cost / spec.tickSize * spec.tickValue; const want = perLot > 0 ? equity * rules.lossPercent / 100 / perLot : 0;
  return Number(Math.min(spec.maxLot || 100, Math.max(spec.minLot, Math.floor(want / step + 1e-9) * step)).toFixed(8));
}
module.exports = { RAPID, readPrices, minuteMove, costOf, netOf, judge, mayOpen, rapidLots };

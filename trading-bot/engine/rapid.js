'use strict';
/**
 * Rapid scalping (demo accounts without limits): many small trades at once, on many pairs, buys and sells mixed, without stop-loss and take-profit at the
 * broker. The bot watches the price several times a second and closes by itself: a trade as soon as it is ahead after its costs, a losing one when it falls
 * back, and in between when its time is up. A new trade takes the free place at once. Pure functions, no memory: backend/rapid.js keeps the prices.
 *
 * Everything is measured in the COST of one trade (spread plus commission), because that is what a trade must earn back first: right after opening it stands at
 * minus one cost. The direction comes from the signal of the Scalping style (backend/runner.js scalpLean): one side per pair. On real past prices that signal was
 * right about the next minute half of the time, so it does not beat the costs either. HOW a trade is closed hardly changes the average (about one cost lost per trade),
 * but it decides the size of wins and losses. Taking every small profit and cutting only at six costs won 64 percent with an average win of 1.5 and an average loss
 * of 6 costs: the owner saw exactly that. So now: at most 10 seconds, out as soon as price goes the wrong way by one more cost, and a winner runs until it gives back
 * a third. Past prices (paths inside a minute are drawn, there are no ticks): 29 to 31 percent won, average win 2.5 to 2.9, average loss 2.2 to 2.3.
 * In 10 seconds only a pair that moves far for its cost can earn anything (`dear`), and only strong trends are joined (`strong`).
 */
const RAPID = {
  arm: 1,             // ahead by this many costs, everything paid: from here on the profit is guarded
  give: 0.3,          // a guarded winner is closed when it has given back this part of its best profit
  cut: 2,             // behind by this many costs: closed (a trade starts one cost behind, so price went one more the wrong way)
  quiet: 1.5,         // price must have moved at least this many costs within the last minute: below that no trade can earn its cost back in time
  dear: 5,            // a usual minute must move price at least this many costs, or the pair is too expensive to scalp
  leanMs: 5000, leanOld: 30000,   // how often the signal is read again, and how old it may be
  run: 0.5,           // price moved this many costs in the last 3 seconds = it is running
  adx: 25,            // a trend is strong from this ADX on (5 or 15 minutes)
  holdMs: 10000,      // no trade lives longer, ahead or behind (the person can choose less)
  leadMs: 700,        // closing starts this much earlier, because the order needs a moment
  gapMs: 1000,        // two trades on the same side of a pair are at least this far apart, so they do not all start at one price
  restMs: 30000,      // a closed trade keeps its place for this long, so quick exits do not turn into twice as many trades and costs
  spreadMax: 1.2,     // no new trade while the spread is wider than usual: it is the main thing a scalp loses
  push: 0.2,          // price must have moved this many costs the trade's way in the last 3 seconds (not measured on real ticks)
  asleepMs: 30000,    // a price that has not moved for this long is not a market
  keepMs: 60000,      // how long prices are remembered
  alike: 2,           // pairs that move alike (the same currency, or two share indices) open the same way at once
  each: 3,            // buys and sells that may be open on one pair, unless the person chose
  open: 60, per10s: 20,   // for the whole account; counted over 10 seconds, so it never uses up a minute and then sits still
  lossPercent: 0.0017, // automatic lots: a trade that is cut costs about this much of the account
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
  const hold = Math.min(holdMs || rules.holdMs, rules.holdMs); if (now - openedAt >= Math.max(hold - rules.leadMs, hold * 0.8)) return { code: net > 0 ? 'scalp_win' : 'scalp_time', net, top };
  return { code: '', net, top };
}
/** Only a strong trend is joined. condition: what playbook.js says about the market. */
const strong = (condition, rules = RAPID) => !!condition && condition.name === 'trend' && condition.adx >= rules.adx;
/** May a trade be opened on this side of the pair? Returns { ok, score } (score: how much price is going its way) or { ok: false, why }. */
function mayOpen({ side, open, max, lastAt, move = null }, q, commission, now, rules = RAPID) {
  if (!(max > 0)) return { ok: false, why: 'side_off' }; if (open >= max) return { ok: false, why: 'full' };
  if (q.asleep) return { ok: false, why: 'no_answer' }; if (q.spread > rules.spreadMax * q.usual) return { ok: false, why: 'spread' };
  if (lastAt && now - lastAt < rules.gapMs) return { ok: false, why: 'full' };
  const cost = costOf(q, commission); if (move !== null && move < rules.dear * cost) return { ok: false, why: 'costs_too_high' }; if (q.age >= 20000 && q.range < rules.quiet * cost) return { ok: false, why: 'no_volatility' };
  const score = cost > 0 ? (side === 'buy' ? 1 : -1) * q.move3 / cost : 0;
  if (score <= -rules.run) return { ok: false, why: 'running_away' };
  return score < rules.push ? { ok: false, why: 'no_push' } : { ok: true, score };
}
/** Lots for the automatic size: small, because there will be hundreds of trades. */
function rapidLots({ equity, spec, cost, rules = RAPID }) {
  const step = spec.lotStep || 0.01; const perLot = rules.cut * cost / spec.tickSize * spec.tickValue; const want = perLot > 0 ? equity * rules.lossPercent / 100 / perLot : 0;
  return Number(Math.min(spec.maxLot || 100, Math.max(spec.minLot, Math.floor(want / step + 1e-9) * step)).toFixed(8));
}
module.exports = { RAPID, strong, readPrices, minuteMove, costOf, netOf, judge, mayOpen, rapidLots };

'use strict';
/**
 * Growing the balance: how big the next trade may be. An account grows when the good setups get the full size and a bad stretch costs little, because
 * a fall is hard to win back (minus 20 percent needs plus 25). So the size
 *   - follows the balance: it is a percentage, so it grows with every profit that stays in the account (engine/risk.js);
 *   - is full for a strong setup and three quarters for the others;
 *   - shrinks while the bot is below its own best result, and comes back by itself as that is won back;
 *   - is halved for the rest of a day on which a good profit has been half given back.
 * It only ever makes a trade SMALLER than the user's setting. It never raises the risk to win something back, and there is no profit target to chase.
 * Measured on the bot's own results, so money paid in or taken out does not look like a profit or a loss.
 */
const FREE = 2; const DEEP = 8; const LEAST = 0.4; const FAIR = 0.75;      // percent below the best result: up to FREE full size, from DEEP the smallest
const GOOD_DAY = 1; const GIVEN_BACK = 0.5; const DAY = 86400000; const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const sizeAt = (fall) => 1 - (1 - LEAST) * Math.min(1, Math.max(0, (fall - FREE) / (DEEP - FREE)));

/** closed: the bot's closed trades on this account [{ profit, closedAt (ms) }]. floating: the open profit; only an open LOSS counts, a profit is not made until it is closed. */
function growthOf({ closed = [], balance, floating = 0, now }) {
  const l = closed.filter((x) => x && isNum(x.profit) && isNum(x.closedAt)).sort((a, b) => a.closedAt - b.closedAt); const today = Math.floor(now / DAY) * DAY;
  let sum = 0; let best = 0; let day = 0; let dayBest = 0; l.forEach((x, i) => { const last = !l[i + 1] || l[i + 1].closedAt !== x.closedAt;   // closed at the same moment = one step
    sum += x.profit; if (last) best = Math.max(best, sum); if (x.closedAt >= today) { day += x.profit; if (last) dayBest = Math.max(dayBest, day); } });
  const start = balance - sum; if (!isNum(balance) || !(balance > 0) || !(start > 0)) return null; const loss = Math.min(0, isNum(floating) ? floating : 0);
  const fall = 100 * Math.max(0, best - sum - loss) / (start + best); const kept = !(100 * dayBest / (balance - day) >= GOOD_DAY && day + loss <= dayBest * (1 - GIVEN_BACK));
  const size = sizeAt(fall) * (kept ? 1 : 0.5);
  return { trades: l.reduce((n, x) => n + (x.trades || 1), 0), start, gain: sum, gainPercent: 100 * sum / start, best, fallPercent: fall, size, state: !kept ? 'guard' : size < 1 ? 'careful' : 'full' };
}
/** The risk for one trade, in percent. strong: did the second look find a strong setup? */
const riskFor = (riskPercent, g, strong) => riskPercent * (strong ? 1 : FAIR) * (g ? g.size : 1);

/** What a list of trades (result in R, when opened and closed) would have done to an account, with the plan or with one fixed size. */
function replay(trades, { riskPercent = 0.5, plan = true } = {}) {
  const open = [...trades].sort((a, b) => a.openedAt - b.openedAt); const waiting = []; const closed = []; let balance = 100; let top = 100; let worst = 0;
  const settle = (t) => { waiting.sort((a, b) => a.closedAt - b.closedAt); while (waiting.length && waiting[0].closedAt <= t) { const x = waiting.shift(); balance += x.profit; closed.push(x); top = Math.max(top, balance); worst = Math.max(worst, 100 * (top - balance) / top); } };
  for (const t of open) { settle(t.openedAt); if (!(balance > 1)) break; const pct = plan ? riskFor(riskPercent, growthOf({ closed, balance, now: t.openedAt }), t.strong) : riskPercent; waiting.push({ closedAt: t.closedAt, profit: balance * pct / 100 * t.r }); }
  settle(Infinity); return { percent: balance - 100, worstFall: worst };
}
module.exports = { growthOf, riskFor, replay, sizeAt, FAIR, LEAST };

#!/usr/bin/env node
/** The rules of rapid scalping: when a trade is closed, when a new one may open, and how large it is. */
'use strict';
const R = require('./rapid'); let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const sp = 1; const line = (mids, step = 1000) => mids.map((m, i) => ({ t: i * step, bid: m - sp / 2, ask: m + sp / 2 })); const at = (mids) => { const l = line(mids); return [R.readPrices(l, l[l.length - 1].t), l[l.length - 1].t]; };
let [q, t] = at([100, 100, 100, 100, 103]); const buy = { side: 'buy', entry: 100.5, openedAt: 0 }; const sell = { side: 'sell', entry: 99.5, openedAt: 0 };
ck(R.costOf(q, 0.5) === 1.5 && Math.abs(R.netOf('buy', 100.5, q, 0.5) - 1.5) < 1e-9, 'costs are spread and commission, and a result counts after both');
ck(R.judge(buy, q, 0, t).code === 'scalp_win' && R.judge(sell, q, 0, t).code === 'scalp_cut', 'price jumps up: the buy takes its profit, the sell is cut');
[q, t] = at([100, 100, 101.1, 101.3, 101.4]); ck(R.judge(buy, q, 0, t).code === '', 'a small winner whose price still runs may grow'); [q, t] = at([100, 101.4, 101.4, 101.4, 101.4]); ck(R.judge(buy, q, 0, t).code === 'scalp_win', 'as soon as it stands still it is taken');
[q, t] = at([100, 100, 99, 98.9, 98.9]); ck(R.judge(buy, q, 0, t).code === '', 'a small loss gets a moment'); ck(R.judge({ ...buy, holdMs: 2000 }, q, 0, t).code === 'scalp_time', 'but not longer than its time');
[q, t] = at([100, 100, 101.5, 101.5, 100.9]); ck(R.judge({ ...buy, peak: 0.6 }, q, 5e-1, t).code === '' && R.judge({ side: 'buy', entry: 100.2, openedAt: 0, peak: 0.6 }, q, 0, t).code === 'scalp_win', 'a winner that turns is taken before it is a loser');
[q, t] = at([100, 100, 100, 101, 102]); const o = (x) => R.mayOpen({ side: 'buy', open: 0, max: 3, ...x }, q, 0, t);
ck(o({}).ok && o({ side: 'sell' }).why === 'running_away', 'no trade against a running price'); ck(o({ open: 3 }).why === 'full' && o({ max: 0 }).why === 'side_off' && !o({ lastAt: t - 500 }).ok && o({ lastAt: t - 1000 }).ok, 'the number per side, and a second between two');
const wide = line([100, 100, 101, 100, 101]); wide[4].ask += 3; ck(R.mayOpen({ side: 'buy', open: 0, max: 3 }, R.readPrices(wide, 4000), 0, 4000).why === 'spread', 'not while the spread is far too wide');
const still = line(Array(40).fill(100)); ck(R.mayOpen({ side: 'buy', open: 0, max: 3 }, R.readPrices(still, 39000), 0, 39000).why === 'no_answer', 'not on a price that stands still'); const dull = line(Array.from({ length: 40 }, (_, i) => 100 + (i % 2) * 0.2)); ck(R.mayOpen({ side: 'buy', open: 0, max: 3 }, R.readPrices(dull, 39000), 0, 39000).why === 'no_volatility', 'not in a market that moves less than a trade costs');
const spec = { minLot: 0.01, maxLot: 100, lotStep: 0.01, tickSize: 0.01, tickValue: 1 }; ck(R.rapidLots({ equity: 1e5, spec, cost: 0.1 }) === 0.16 && R.rapidLots({ equity: 20, spec, cost: 0.1 }) === 0.01, 'lots follow the account, never below the smallest');
{ const c = Array.from({ length: 60 }, () => ({ high: 103, low: 100 })); ck(R.minuteMove(c) === 3 && R.minuteMove(c.slice(0, 5)) === null, 'how far price moves in a usual minute'); [q, t] = at([100, 100, 100, 101, 102]); const m = (move) => R.mayOpen({ side: 'buy', open: 0, max: 3, move }, q, 0, t); ck(m(1.9).why === 'costs_too_high' && m(2).ok && m(null).ok, 'a pair whose usual minute is less than twice the cost is too expensive'); }
ck(R.readPrices([], 0) === null, 'no prices: no opinion'); console.log(bad ? `\n${bad} FAILED` : '\nall rapid rule checks pass'); process.exit(bad ? 1 : 0);

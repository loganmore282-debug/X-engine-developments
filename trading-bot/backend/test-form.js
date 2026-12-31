#!/usr/bin/env node
/** Learning from the latest results (form.js) and protecting the profit (own-size.js floorOf). */
'use strict';
const { judge, createForm, RULE } = require('./form'); const { floorOf, ownOf, readOwn } = require('./own-size');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); }; const T = Date.UTC(2026, 11, 29, 12); const M = 60000; const H = 3600000;
const rows = (n, f, o = {}) => Array.from({ length: n }, (_, i) => ({ userId: 'u', acct: 'a', status: 'closed', symbol: 'XAUUSD', mode: 'scalp', rapid: true, by: 'momentum_scalp', lots: 0.1, profit: f(i), closedAt: T - (n - i) * M / 2, ...o }));
const losing = (i) => (i % 4 ? -1.2 : 1); const luck = (i) => (i % 2 ? -1.1 : 1); const key = 'scalp|XAUUSD';
ck(judge(rows(40, losing), T).get(key).momentum_scalp > T, 'a strategy that clearly loses on a pair rests there'); ck(!judge(rows(39, losing), T).size, 'not before there are enough trades');
ck(!judge(rows(60, luck), T).size, 'a little behind is not proof'); ck(!judge(rows(60, () => 1), T).size, 'a winning one goes on');
ck(!judge(rows(60, losing), T + RULE.fast.restMs + M).size, 'after its rest it may trade again');
{ const l = [...rows(60, losing).map((x) => ({ ...x, closedAt: x.closedAt - 2 * H })), ...rows(20, losing)]; ck(!judge(l, T).size, 'and is judged on what it does from then on'); }
{ const l = [...rows(40, losing), ...rows(40, () => 1, { by: 'trend_scalp' }), ...rows(40, () => 1, { symbol: 'US30' })]; const j = judge(l, T); ck(j.size === 1 && Object.keys(j.get(key)).join() === 'momentum_scalp', 'only that strategy, only on that pair'); }
{ const l = rows(15, losing, { rapid: undefined, by: undefined, mode: 'day', strategy: 'breakout' }); ck(judge(l, T).get('day|XAUUSD').breakout === l[14].closedAt + RULE.slow.restMs, 'slower styles need 15 trades and rest six hours'); }
ck(!judge([...rows(40, losing, { folded: 3 }), ...rows(40, losing, { by: null }), ...rows(40, () => null)], T).size, 'sums, unnamed ones and unknown results do not count');
(async () => {
  let asked = 0; let t = T; const f = createForm({ now: () => t, col: () => ({ find: (q) => { asked += 1; return { toArray: async () => rows(40, losing).filter((x) => x.acct === q.acct) }; } }) });
  ck((await f('u', 'a', 'scalp', 'XAUUSD')).join() === 'momentum_scalp' && !(await f('u', 'a', 'scalp', 'US30')).length && asked === 1, 'read once a minute'); ck(!(await f('u', 'b', 'scalp', 'XAUUSD')).length, 'another account starts fresh'); t += 61000; await f('u', 'a', 'scalp', 'XAUUSD'); ck(asked === 3, 'then again');
  const near = (a, b) => Math.abs(a - b) < 1e-9; ck(floorOf(0.99, 70) === null && near(floorOf(1, 70), 0.5) && near(floorOf(10, 70), 7) && near(floorOf(10, 80), 8) && near(floorOf(10, 50), 5) && floorOf(10, 0) === null, 'the protected part grows with the best result');
  ck(floorOf(1.4, 70, true) === null && near(floorOf(1.5, 70, true), 0.5) && near(floorOf(3, 70, true), 2) && near(floorOf(10, 70, true), 7), 'a small account gets more room at first'); for (let b = 1; b < 60; b += 0.1) if (!(floorOf(b, 70) > 0 && floorOf(b + 0.1, 70) >= floorOf(b, 70))) { ck(false, 'never below zero, never lower again: ' + b); break; }
  ck(ownOf({}, 'day', true).keep === 70 && ownOf({ keepProfit: 0 }, 'day', false).keep === 0 && ownOf({ keepProfit: 55 }, 'day', true).keep === 70, 'on from the start, and it can be switched off'); ck(readOwn({ keepProfit: 80 }, {}, true, 'day').set.keepProfit === 80 && readOwn({ keepProfit: 80 }, {}, true, 'day').set.limitsAt === undefined && /50, 70 or 80/.test(readOwn({ keepProfit: 60 }, {}, true, 'day').message) && readOwn({ lots: 1 }, { keepProfit: 50 }, true, 'day').set.keepProfit === 50, 'saved, checked, kept');
  console.log(bad ? bad + ' check(s) failed' : 'all form checks pass'); process.exit(bad ? 1 : 0);
})();

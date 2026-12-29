#!/usr/bin/env node
'use strict';
/** Own lots: the chart's stop, brought closer when it would cost more than the chosen loss, and a trade that is behind is left alone. */
const { ownOrder, split, OWN } = require('./ownsize'); const { EXAMPLE_SPECS: S } = require('./symbolSpecs'); const { manageOpenTrade } = require('./tradeManagement'); const sim = require('./sim.testlib'); const { ck, end } = sim.checker();
const acc = (b, o = {}) => ({ balance: b, equity: b, freeMargin: b, currency: 'USD', leverage: 500, ...o }); const spec = { ...S.EURUSD, commissionPerLot: 7 }; const buy = { decision: 'enter', side: 'buy', entry: 1.1, sl: 1.099, tp: 1.1005 }; const sell = { decision: 'enter', side: 'sell', entry: 1.1, sl: 1.101, tp: 1.0995 };
const ask = (o) => ownOrder({ decision: buy, account: acc(10000), spec, lots: 1, count: 1, lossPercent: 30, config: {}, ...o });
for (const d of [buy, sell]) for (const [lots, count, loss] of [[1, 1, 30], [0.5, 4, 30], [16, 2, 30], [3.3, 2, 5]]) {
  const r = ask({ decision: d, lots, count, lossPercent: loss }); const s = d.side === 'buy' ? 1 : -1; const lost = (Math.abs(1.1 - r.sl) / spec.tickSize * spec.tickValue + 7) * r.lots * r.count;
  ck(r.ok && r.count === count && s * (1.1 - r.sl) > 0 && lost <= 100 * loss + 0.01 && Math.abs(1.1 - r.sl) < 0.001 + 1e-9 && (lost > 100 * loss * 0.97) === (lots > 3) && (lots > 3 || Math.abs(Math.abs(1.1 - r.sl) - 0.001) < 1e-9) && Math.abs(lost - r.riskAmount) < 0.02, `${d.side} ${count} x ${lots} lots: the chart's stop, closer where it would cost more than ${loss} percent of the account together (${lost.toFixed(2)})`);
}
ck(ask({ lots: 0.01 }).sl === 1.099, 'very small lots: the stop stays where the chart puts it');
ck(ask({ lots: 60 }).blockedBy[0] === 'lots_too_large' || ask({ lots: 60 }).blockedBy[0] === 'insufficient_margin', 'lots far too large for the account are refused'); ck(ask({ lots: 80, account: acc(10000, { leverage: 5000 }) }).blockedBy[0] === 'lots_too_large', 'also when the margin would allow them');
ck(ask({ lots: 0.004 }).blockedBy[0] === 'lots_too_small' && ask({ lots: 1e6 }).blockedBy[0] === 'lots_too_large', 'below the smallest and above the largest lot of the broker');
ck(ask({ lossPercent: 90 }).riskPercent <= OWN.loss + 0.01 && ask({ count: 50, lots: 0.01 }).count === OWN.entries, '30 percent and ten trades are the most, whatever is asked');
{ const r = ask({ lots: 1, count: 10, account: acc(10000, { freeMargin: 1000 }) }); ck(r.ok && r.count === 3, `as many trades as the free margin carries (${r.count})`); }
ck(['bad_own', 'bad_account', 'no_decision'].every((c, i) => [ask({ lots: NaN }), ask({ account: null }), ask({ decision: { decision: 'wait' } })][i].blockedBy[0] === c), 'unreadable figures are refused');
{ const a = split(0.2, 4, spec); const b = split(0.02, 5, spec); const c = split(0.07, 3, spec); ck(a.count === 4 && a.lots === 0.05 && b.count === 2 && b.lots === 0.01 && c.count * c.lots <= 0.07 && c.lots === 0.02 && split(1, 1, spec).lots === 1, 'one trade shared between several is never larger together'); }
// waiting while behind
const T = Date.UTC(2026, 5, 10, 9, 0); const bars = (n, to, ms) => Array.from({ length: n }, (_, i) => ({ time: to - (n - i) * ms, open: 1.1, high: 1.1002, low: 1.0998, close: 1.1, volume: 1 }));
const look = (mode, minutes, bid, o = {}) => { const now = T + minutes * 60000; const [tf, ms] = mode === 'scalp' ? ['M1', 60000] : ['M5', 300000]; return manageOpenTrade({ position: { id: '1', symbol: 'EURUSD', side: 'buy', entry: 1.1, sl: 1.07, initialSl: 1.098, tp: 1.103, lots: 1, openedAt: T, mode, commissionPrice: 0.00007, ...o }, candles: bars(300, now, ms), timeframe: tf, config: {}, now, spread: 0.00001, price: { bid, ask: bid + 0.00001 }, spec: S.EURUSD, smart: true }).filter((x) => x.type === 'close').map((x) => x.code).join(); };
ck(look('scalp', 20, 1.099) === '' && look('scalp', 300, 1.095) === '', 'a scalp that is behind is not closed by the clock'); ck(look('scalp', 20, 1.10005) === '' && look('scalp', 40, 1.1003) === 'max_time', 'one that is ahead after its costs is, after half an hour'); ck(look('scalp', 20, 1.1003) === '', 'and not before');
ck(look('scalp', 700, 1.095) === 'day_end' && look('day', 700, 1.095) === 'day_end', 'both are closed in the evening, also when they are behind'); ck(look('day', 600, 1.0985) === '', 'a day trade that is behind keeps waiting');
ck(look('scalper', 60, 1.095) === 'max_time', 'a trade of the old Scalper keeps its own exit');
end('own lots');

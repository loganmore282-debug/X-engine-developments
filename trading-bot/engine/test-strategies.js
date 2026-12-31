#!/usr/bin/env node
'use strict';
/** All eight strategies, each alone and all together, on synthetic markets. Checks behaviour, not profit. */
const E = require('./strategyEngine'); const { EXAMPLE_SPECS: S } = require('./symbolSpecs'); const sim = require('./sim.testlib'); const { aggregate } = require('./candles'); const { freshBreak } = require('./strategies/breakouts');
const { ck, end } = sim.checker(); const sp = 0.00005; const json = JSON.stringify; const IDS = E.STRATEGIES.map((x) => x.id).filter((x) => !['quick', 'burst'].includes(x) && !/_scalp$/.test(x));   // those: test-fast.js, test-scalps.js
const ask = (c, i, o = {}) => E.analyzeSymbol({ symbol: 'EURUSD', spec: S.EURUSD, ...sim.snapshot(c, i), spread: sp, spreadHistory: Array(20).fill(sp), mode: 'aggressive', ...o });
const only = (...ids) => ({ strategies: Object.fromEntries(IDS.map((id) => [id, ids.includes(id)])) }); const s = (d) => (d.side === 'buy' ? 1 : -1);
const up = (seed) => sim.trending({ seed, period: 120 + seed * 20 }); const down = sim.trending({ seed: 1, period: 140, dir: -1, base: 2 });
const M = { base: sim.trending(), up1: up(1), up2: up(2), up3: up(3), up6: up(6), brk2: sim.breakout({ at: 4400, slope: 0.3, seed: 2 }), brk3: sim.breakout({ at: 4400, slope: 0.3, seed: 3 }), flat: sim.ranging({ seed: 1, period: 72, height: 10 }) };
const scan = (c, from, to, o) => { const out = []; for (let i = from; i < to; i++) out.push([i, ask(c, i, o), c]); return out; };

// Windows in which each strategy is known to find something.
const where = { breakout: [['up6', 3800, 3816]], session: [['up1', 4730, 4738], ['up2', 4440, 4456]], pattern: [['up1', 4090, 4115]], sweep: [['brk2', 3788, 3796], ['up2', 4740, 4748]], zone: [['up1', 4475, 4486], ['up2', 4150, 4166]], divergence: [['brk3', 4350, 4360], ['up1', 5140, 5156]], trend: [['base', 3700, 3850]], range: [['flat', 3700, 4000]] };
const hits = [];
for (const id of IDS) {
  const seen = where[id].flatMap(([m, a, b]) => scan(M[m], a, b, { config: only(id) })); const got = seen.filter(([, d]) => d.decision === 'enter'); hits.push(...got.map((x) => [id, ...x]));
  ck(got.length > 0 && seen.every(([, d]) => d.strategy === null || d.strategy === id), `${id}: opens trades on its own (${got.length}) and nobody else does`);
}
ck(hits.every(([, , d]) => d.confluence.signals[1].ok && d.confluence.signals[3].ok && d.confluence.passed >= d.confluence.required && d.htf.bias !== (d.side === 'buy' ? 'down' : 'up')), 'every strategy needs its setup, a confirmation candle, enough signals and never fights the higher timeframe');
ck(hits.every(([, , d]) => s(d) * (d.entry - d.sl) >= 1.49 * d.atr - sp && s(d) * (d.entry - d.sl) <= 4.1 * d.atr + sp && d.rr >= 1.49 && s(d) * (d.tp - d.entry) > 0), 'every strategy trades with a stop of 1.5 to 4 ATR and at least 1.5 R of target');

// Mirror: the same rules work for selling.
const sells = scan(down, 3700, 4300, { config: only('zone', 'session', 'pattern', 'divergence', 'breakout', 'sweep') }).filter(([, d]) => d.decision === 'enter'); ck(sells.length > 0 && sells.every(([, d]) => d.side === 'sell'), `event strategies only sell in a downtrend (${sells.length})`);

// Together.
const walk = sim.randomWalk({ seed: 11 }); const all = [...scan(M.up1, 4000, 4300), ...scan(walk, 3700, 4500)]; const ent = all.filter(([, d]) => d.decision === 'enter');
ck(ent.length > 0 && new Set(ent.map(([, d]) => d.strategy)).size > 1 && all.every(([, d]) => d.agree.every((x) => x !== d.strategy) && !d.blockedBy.includes('internal_error')), `all together: ${ent.length} trades by ${[...new Set(ent.map(([, d]) => d.strategy))].join(', ')}`);
ck(all.filter(([, d]) => d.regime.state === 'spike').every(([, d]) => d.decision === 'wait'), 'nothing trades while price is jumping');
ck(hits.every(([, i, , c]) => { const d = ask(c, i); return d.decision === 'enter' || d.blockedBy.join() === 'strategies_disagree'; }), 'a signal of one strategy is never lost because others are on, unless they contradict each other');
const none = ask(M.up1, 4095, { config: only() }); ck(none.decision === 'wait' && none.strategy === null, 'with every strategy off nothing trades');
ck(ask(M.up1, 4095, { config: { strategies: { trend: 'yes' } } }).blockedBy.includes('bad_config'), 'a switch must be true or false');
const [, ni, nd, nc] = hits.find((h) => h[0] === 'zone'); const at = sim.snapshot(nc, ni).now;
ck(ask(nc, ni, { config: only('zone'), spread: 0.0004 }).blockedBy.includes('spread_too_wide') && ask(nc, ni, { config: only('zone'), newsEvents: [{ time: at + 600000, currency: 'USD', impact: 'high', title: 'Payrolls' }] }).blockedBy.includes('news_blackout') && nd.signalId.includes('EURUSD'), 'spread and news filters apply to the new strategies too');

// Look-ahead: same moment, but later candles are already in the data. The answer must not change.
const wild = (c) => ({ ...c, high: c.high * 1.5, low: c.low * 0.5, close: c.close * 1.3 }); let same = 0; let tried = 0;
for (const [id, i, d, c] of IDS.map((x) => hits.find((h) => h[0] === x))) for (const w of [(x) => x, wild]) {
  const m = c.slice(0, i + 1).concat(c.slice(i + 1, i + 60).map(w)); const o = { config: only(id), now: sim.snapshot(c, i).now, candles: { M15: m.slice(i - 999), H1: aggregate(m, 'H1'), H4: aggregate(m, 'H4') } };
  const r = ask(c, i, o); tried++; if (json([r.decision, r.side, r.sl, r.tp, r.confluence]) === json([d.decision, d.side, d.sl, d.tp, d.confluence])) same++; else console.log('      differs:', id, r.decision, r.blockedBy.join());
}
ck(same === tried, `no look-ahead in any strategy (${same} of ${tried})`);

// A break counts only on a close, and only while fresh.
const fr = (closes) => ({ last: closes.length - 1, closes, atr: () => closes.map(() => 1) });
ck(freshBreak(fr([5, 5, 5, 11]), 0, 10).age === 1 - 1 && freshBreak(fr([5, 5, 11, 12]), 0, 10).age === 1 && freshBreak(fr([5, 5, 5, 10.05]), 0, 10) === null && freshBreak(fr([5, 5, -2]), 0, 10).side === 'sell', 'a break is a close beyond the edge, and its age is counted');
end('strategies');

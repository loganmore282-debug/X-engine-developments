#!/usr/bin/env node
'use strict';
const { sizeOrder, riskGate, checkSpread, dailyLock } = require('./risk');
const { buildStops, roundPrice } = require('./stops');
const { validateConfig } = require('./config');
const { EXAMPLE_SPECS: S } = require('./symbolSpecs');
const { ck, near, end } = require('./sim.testlib').checker();
const cfg = validateConfig({}).config;

// ---- stops and targets
const st = (o) => buildStops({ side: 'buy', close: 1.1, spread: 0.0001, atr: 0.001, extreme: 1.0995, zones: [], cfg, spec: S.EURUSD, ...o });
let r = st({}); ck(r.ok && near(r.entry, 1.1001, 1e-9) && near(r.sl, 1.0986, 1e-9) && near(r.tp, 1.1031, 1e-9) && r.rr === 2, 'buy at ask, stop 1.5 ATR, target 2 R');
r = st({ extreme: 1.098 }); ck(r.ok && near(r.sl, 1.09775, 1e-9), 'a deeper wick puts the stop beyond it plus 0.25 ATR');
r = st({ side: 'sell', extreme: 1.102 }); ck(r.ok && r.entry === 1.1 && near(r.sl, 1.10235, 1e-9), 'sell at bid, stop beyond the wick plus buffer plus spread');
ck(st({ extreme: 1.095 }).code === 'stop_too_wide', 'a structure too far away is refused');
const res = (low, high, inside = false) => ({ low, high, role: 'resistance', inside }); const sup = (low, high, inside = false) => ({ low, high, role: 'support', inside });
ck(st({ zones: [res(1.1004, 1.101)] }).code === 'into_opposing_zone', 'never buy right under resistance');
ck(st({ zones: [res(1.0998, 1.101, true)] }).code === 'into_opposing_zone', 'never buy inside resistance');
ck(st({ side: 'sell', extreme: 1.1005, zones: [sup(1.099, 1.0996)] }).code === 'into_opposing_zone', 'never sell right above support');
ck(st({ zones: [res(1.102, 1.103)] }).code === 'no_room_to_target', 'less than 1.5 R of room is refused');
r = st({ zones: [res(1.103, 1.104)] }); ck(r.ok && near(r.tp, 1.10275, 1e-9) && r.rr >= 1.5 && r.rr < 2, 'the target is pulled in front of the zone');
r = st({ zones: [sup(1.0984, 1.0988)] }); ck(r.ok && near(r.sl, 1.09815, 1e-9), 'a stop inside a support zone moves behind it');
ck(st({ spec: { ...S.EURUSD, minStopDistance: 0.01 } }).code === 'stop_too_close_for_broker', "the broker's minimum stop distance is respected");
const px = { XAUUSD: [2400, 4], US30: [39000, 60], NAS100: [18000, 45], BTCUSD: [60000, 250], GBPJPY: [190, 0.15], EURUSD: [1.1, 0.0008], GBPUSD: [1.27, 0.001], USDJPY: [150, 0.12] };
for (const [sym, [close, atr]] of Object.entries(px)) {
  const o = { side: 'buy', close, spread: atr * 0.05, atr, extreme: close - atr, zones: [], cfg, spec: S[sym] }; const b = buildStops(o); const s = buildStops({ ...o, side: 'sell', extreme: close + atr });
  ck(b.ok && s.ok && b.sl < b.entry && b.tp > b.entry && s.sl > s.entry && s.tp < s.entry && near((b.entry - b.sl) / atr, 1.5, 0.03) && near(b.rr, 2, 0.02), `${sym}: stop distance ${(b.entry - b.sl).toFixed(S[sym].digits)} for an ATR of ${atr}`);
}
ck(roundPrice(1.100004, S.EURUSD, 1) === 1.10001 && roundPrice(1.10001, S.EURUSD, 1) === 1.10001 && roundPrice(1.100009, S.EURUSD, -1) === 1.1, 'price rounding up and down');

// ---- spread
const hist = (v) => Array(20).fill(v); const A = 0.001; const sp = (s, h) => checkSpread(s, h, A, cfg).ok;
ck(sp(0.0001, hist(0.0001)), 'normal spread passes');
ck(!sp(0.00025, hist(0.0001)), 'expensive and abnormal spread is blocked');
ck(sp(0.00012, hist(0.00004)), 'three times the median but still cheap against ATR passes');
ck(sp(0.00018, hist(0.00016)), 'above the ATR fraction but normal for the symbol passes');
ck(!sp(0.00035, hist(0.00033)), 'above the hard limit is blocked even if normal for the symbol');
ck(!sp(0.00018, []) && sp(0.0001, []), 'without history the ATR fraction decides');
ck(!sp(undefined, hist(0.0001)) && !sp(NaN, hist(0.0001)) && !sp(-1, hist(0.0001)) && !checkSpread(0.0001, [], 0, cfg).ok, 'unknown spread or ATR is blocked');

// ---- size. EURUSD, 20 pips = 200 ticks of 1 dollar = 200 dollars per lot.
const acc = (o = {}) => ({ balance: 10000, equity: 10000, freeMargin: 10000, currency: 'USD', leverage: 100, ...o }); const dec = (entry, sl) => ({ decision: 'enter', entry, sl });
const size = (o) => sizeOrder({ decision: dec(1.1, 1.098), account: acc(), spec: S.EURUSD, risk: { riskPercent: 1 }, ...o });
let q = size({}); ck(q.ok && q.lots === 0.5 && near(q.riskAmount, 100, 1e-6) && near(q.marginRequired, 550, 0.01), '1 percent of 10,000 with a 20 pip stop = 0.5 lots, margin 550 at 1:100');
q = size({ risk: { riskPercent: 0.99 } }); ck(q.lots === 0.49 && q.riskAmount <= 99, 'lots are rounded down, never up');
q = size({ decision: dec(2400, 2390), spec: S.XAUUSD }); ck(q.lots === 0.1 && near(q.riskAmount, 100, 1e-6), 'gold: 10 dollar stop = 0.1 lots');
q = size({ decision: dec(150, 150.3), spec: S.USDJPY }); ck(near(q.lots, 0.5, 1e-9), 'USDJPY sell: 30 pips at tick value 0.667 = 0.5 lots');
q = size({ spec: { ...S.EURUSD, commissionPerLot: 50 } }); ck(q.lots === 0.4, 'commission is part of the risk');
q = size({ account: acc({ balance: 100, equity: 100, freeMargin: 100 }) }); ck(!q.ok && q.blockedBy[0] === 'min_lot_too_risky' && q.lots === 0, 'a 100 dollar account: smallest lot risks 2 percent when 1 is allowed, refused');
q = size({ account: acc({ balance: 100, equity: 100, freeMargin: 100 }), risk: { riskPercent: 2 } }); ck(q.ok && q.lots === 0.01, 'the same trade is possible at exactly 2 percent');
q = size({ account: acc({ freeMargin: 600 }) }); ck(q.ok && q.lots === 0.43 && q.marginRequired <= 480 && q.riskAmount < 100, 'little free margin: the trade is made smaller'); ck(size({ account: acc({ freeMargin: 5 }) }).blockedBy[0] === 'insufficient_margin', 'not enough for the smallest lot is refused');
ck(near(size({ account: acc({ leverage: 1 }) }).marginRequired, 1833.33, 0.01), 'a reported leverage of 1:1 is not believed');
q = size({ account: acc({ leverage: undefined }) }); ck(near(q.marginRequired, 1833.33, 0.01) && q.reasons.some((x) => /assumed/.test(x)), 'unknown leverage: 1:30 is assumed and said');
ck(size({ risk: { riskPercent: 25 } }).riskPercent <= 2, 'more than 2 percent risk is impossible');
ck(size({ account: acc({ equity: 5000 }) }).lots === 0.25, 'with open losses the equity counts');
ck(size({ spec: { ...S.EURUSD, maxLot: 0.2 } }).lots === 0.2, 'the largest lot of the broker is respected');
ck(size({ spec: { ...S.EURUSD, minLot: 0.1, lotStep: 0.1 }, risk: { riskPercent: 0.95 } }).lots === 0.4, 'a lot step of 0.1');
ck(size({ account: acc({ currency: 'EUR' }) }).blockedBy[0] === 'currency_mismatch', 'tick value in another currency is refused');
for (const [bad, o] of [['no spec', { spec: null }], ['zero tick value', { spec: { ...S.EURUSD, tickValue: 0 } }], ['no balance', { account: {} }], ['NaN risk', { risk: { riskPercent: NaN } }], ['negative risk', { risk: { riskPercent: -1 } }], ['a wait decision', { decision: { decision: 'wait', entry: 1, sl: 2 } }], ['stop = entry', { decision: dec(1.1, 1.1) }], ['empty account', { account: acc({ balance: 0 }) }]]) { const x = size(o); ck(!x.ok && x.lots === 0 && x.blockedBy.length === 1, `size refuses: ${bad}`); }
ck(!sizeOrder().ok && size({ risk: null }).ok, 'no input is refused; no risk given uses the config');

// ---- daily lock and gate
const now = Date.UTC(2024, 0, 2, 10); const day = '2024-01-02'; const start = { day, balance: 1000, equity: 1000 };
const gate = (o = {}) => riskGate({ account: { balance: 1000, equity: 1000 }, dayStart: start, openPositions: [], now, ...o });
ck(gate().allowed && !gate().locked, 'a fresh day is open');
ck(gate({ account: { balance: 1000, equity: 970.1 } }).allowed && gate({ account: { balance: 1000, equity: 970 } }).locked, 'the lock closes at exactly 3 percent');
ck(gate({ account: { balance: 1000, equity: 1000, realisedToday: -20, floatingPnl: -10 } }).locked, 'realised plus floating loss counts even if a deposit hides it');
const locked = gate({ account: { balance: 970, equity: 965 } }); const after = gate({ lockState: locked.lockState });
ck(after.locked && !after.allowed, 'it stays closed after equity recovers');
const next = gate({ lockState: locked.lockState, now: now + 86400000, dayStart: { ...start, day: '2024-01-03' } }); ck(next.allowed && next.lockState.day === '2024-01-03', 'it opens again on the next UTC day');
ck(gate({ now: now + 86400000 }).blockedBy[0] === 'day_start_unknown' && gate({ dayStart: undefined }).blockedBy[0] === 'day_start_unknown', 'an old or missing start-of-day balance closes the gate');
ck(gate({ dayStart: undefined, lockState: { day, locked: true } }).locked, 'a stored lock holds even when the start-of-day balance is lost');
ck(dailyLock({ account: { equity: NaN }, dayStart: start, now }).locked, 'unreadable figures lock');
const pos = (symbol, side, riskAmount = 5, o = {}) => ({ symbol, side, entry: 1.1, sl: side === 'buy' ? 1.09 : 1.11, lots: 0.01, riskAmount, ...o });
ck(gate({ openPositions: [pos('EURUSD', 'buy'), pos('XAUUSD', 'buy'), pos('US30', 'buy')] }).blockedBy.includes('max_open_trades'), 'maximum number of trades');
ck(gate({ openPositions: [pos('XAUUSD', 'buy', 25)], candidate: { symbol: 'EURUSD', side: 'buy', riskAmount: 6 } }).blockedBy.join() === 'max_open_risk' && gate({ openPositions: [pos('XAUUSD', 'buy', 25)], candidate: { symbol: 'EURUSD', side: 'buy', riskAmount: 5 } }).allowed, 'total open risk of 3 percent, new trade included');
ck(gate({ openPositions: [pos('XAUUSD', 'buy', 25, { sl: 1.101 })], candidate: { symbol: 'EURUSD', side: 'buy', riskAmount: 10 } }).allowed, 'a trade at break-even no longer uses risk');
ck(gate({ openPositions: [{ symbol: 'EURUSD', side: 'buy', entry: 1.1, sl: 1.09, lots: 0.03 }], specs: S }).blockedBy.join() === 'max_open_risk', 'open risk is worked out from the spec when it is not given');
ck(gate({ openPositions: [pos('XAUUSD', 'buy', 5, { sl: null })] }).blockedBy.includes('position_without_stop'), 'an open trade without a stop closes the gate');
const cand = (symbol, side) => ({ symbol, side, riskAmount: 5 });
ck(gate({ openPositions: [pos('EURUSD', 'buy')], candidate: cand('eurusd', 'sell') }).blockedBy.join() === 'symbol_already_open', 'one trade per symbol');
ck(gate({ openPositions: [pos('EURUSD', 'buy')], candidate: cand('GBPUSD', 'buy') }).blockedBy.join() === 'correlated_exposure', 'EURUSD and GBPUSD in the same direction is refused');
ck(gate({ openPositions: [pos('EURUSD', 'buy')], candidate: cand('GBPUSD', 'sell') }).allowed && gate({ openPositions: [pos('EURUSD', 'buy')], candidate: cand('XAUUSD', 'buy') }).allowed, 'opposite directions and unrelated symbols are fine');
{ const two = validateConfig({ risk: { maxCorrelated: 2, maxOpenTrades: 9, maxOpenRiskPercent: 6 }, correlationGroups: [{ name: 'usd', symbols: { EURUSD: 1, GBPUSD: 1, AUDUSD: 1 } }] }).config; const E1 = pos('EURUSD', 'buy'); const g = (o, free = true) => gate({ free, config: two, openPositions: o, candidate: cand('AUDUSD', 'buy') }); ck(g([E1, E1, E1]).allowed && !g([E1, E1, E1], false).allowed, 'without limits several trades of one pair count as one'); ck(g([E1, E1, pos('GBPUSD', 'buy')]).blockedBy.join() === 'correlated_exposure', 'but a third pair that moves alike is refused there too'); }
const inv = validateConfig({ correlationGroups: [{ name: 'usd', symbols: { EURUSD: 1, USDJPY: -1 } }] }).config;
ck(!gate({ config: inv, openPositions: [pos('EURUSD', 'buy')], candidate: cand('USDJPY', 'sell') }).allowed && gate({ config: inv, openPositions: [pos('EURUSD', 'buy')], candidate: cand('USDJPY', 'buy') }).allowed, 'inverse correlation is understood');
ck(!gate({ openPositions: undefined }).allowed && !gate({ openPositions: [null] }).allowed && !gate({ account: null }).allowed && !gate({ now: NaN }).allowed && !riskGate().allowed && !gate({ config: { risk: { riskPercent: 'x' } } }).allowed, 'missing or unreadable input closes the gate');
end('risk');

#!/usr/bin/env node
/** The server tool that plays past broker prices through the engine: pages of history, costs, honest words, and no trade ever sent. */
'use strict';
const sim = require('../engine/sim.testlib'); const { aggregate, TF_MS } = require('../engine/candles'); const { strategyTest, history, verdict } = require('./strategy-test'); const { byStrategy } = require('./trade-stats');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
(async () => {
  const m15 = sim.trending({ n: 5600 }); const all = { M15: m15, H1: aggregate(m15, 'H1'), H4: aggregate(m15, 'H4'), D1: aggregate(m15, 'D1') }; const calls = []; const end = m15[m15.length - 1].time + 900000;
  const connector = new Proxy({
    getAccountInfo: async () => ({ currency: 'USD', leverage: 200, name: 'Private Person', login: 12345678 }),
    getPrice: async () => ({ bid: 1.2, ask: 1.20008, lossTickValue: 1 }), getSymbolSpec: async (id, n) => { if (n === 'BADm') throw new Error('no symbol for 12345678'); return { digits: 5, point: 0.00001, tickSize: 0.00001, contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01 }; },
    getCandles: async (id, n, tf, { limit, before }) => all[tf].filter((c) => !before || c.time <= before).slice(-Math.min(limit, 1000)).map((c) => ({ ...c, spread: 8, forming: c.time + TF_MS[tf] > end })),
  }, { get: (o, k) => { calls.push(k); return o[k] || (async () => { throw new Error('must not be called: ' + String(k)); }); } });
  const h = await history(connector, 'own-1', 'EURUSDm', 'M15', 2500); ck(h.length === 2500 && h.every((c, i) => !i || c.time - h[i - 1].time >= 900000) && h[2499].time === m15[5599].time, 'history longer than one page is joined without gaps or repeats');
  ck((await history(connector, 'own-1', 'EURUSDm', 'H4', 99999)).length === all.H4.length, 'it stops when the broker has no more');
  { let n = 0; const old = m15[m15.length - 1500].time; const c = { getCandles: async (id, s, tf, o) => { n += 1; if (o.before && o.before < old) throw new Error('read candles: Terminal: Call failed (-1)'); if (n === 1) throw new Error('downloading'); return connector.getCandles(id, s, tf, o); } };
    const got = await history(c, 'own-1', 'EURUSDm', 'M15', 5000, 1); ck(got.length >= 1500 && got.length < 5000, `a refusal for older prices keeps what was read, and a slow start is asked again (${got.length})`);
    ck(await history({ getCandles: async () => { throw new Error('no'); } }, 'own-1', 'X', 'M15', 5000, 1).then(() => false, () => true), 'a pair with no prices at all is reported'); }
  const lines = []; const account = { connectorAccountId: 'own-1', botSettings: { mode: 'reversion' }, mapping: { EURUSD: { status: 'mapped', broker: 'EURUSDm' }, XAUUSD: { status: 'missing' }, US30: { status: 'mapped', broker: 'BADm' } } };
  const trades = await strategyTest({ connector, account, settings: {}, pairs: ['EURUSD', 'XAUUSD', 'US30'], days: 15, pauseMs: 1, modes: ['swing', 'reversion'], out: (x) => lines.push(x) }); const text = lines.join('\n');
  ck(Array.isArray(trades.swing) && trades.reversion.length > 0 && /ALL TOGETHER/.test(text) && ['Trend pullback', 'Liquidity sweep', 'Divergence'].every((n) => text.includes(n)) && /^MEAN REVERSION/m.test(text) && /\(yours\)/.test(text) && /^SWING TRADING  /m.test(text) && /^RESULT: /m.test(text), 'every strategy gets a line in each mode, and the user\'s own mode is marked');
  ck(/XAUUSD: your broker does not have it/.test(text) && /US30: skipped/.test(text) && /Only 1 of 3 pairs/.test(text), 'pairs that cannot be tested are named and do not stop the rest');
  ck(!/12345678|Private Person/.test(text) && lines.filter((l) => !/skipped|RESULT/.test(l)).every((l) => l.length <= 53), 'no account number or name is printed, and the table fits a phone');
  ck(!calls.some((k) => /order|modify|close|position/i.test(String(k))), 'no order function is ever touched');
  const good = { trades: 200, expectancyR: 0.4, standardErrorR: 0.1 }; ck(verdict({ trades: 12 }) === 'too few' && verdict({ trades: 50, expectancyR: 0.1, standardErrorR: 0.2 }) === 'unclear' && verdict(good, 40, 40) === 'EARNED' && verdict(good, -10, 90) === 'unclear' && verdict({ ...good, expectancyR: -0.4 }, -40, -40) === 'LOST', 'words are careful: few trades, luck, and one good half only are not called earnings');
  const b = byStrategy([{ symbol: 'EURUSD', strategy: 'zone', profit: 5 }, { symbol: 'XAUUSD', strategy: 'zone', profit: -2 }, { symbol: 'XAUUSD', strategy: 'sweep', profit: 9 }, { symbol: 'XAUUSD', profit: 1 }].map((t) => ({ ...t, status: 'closed' })));
  ck(b.length === 2 && b[0].strategy === 'sweep' && b[1].trades === 2 && b[1].profit === 3 && b[1].winRate === 0.5 && !('symbol' in b[0]), 'results are added up per strategy');
  { // Day Trading: 5-minute prices, its own (shorter) time, trades per day
    const m5 = sim.walk5({ n: 5200, seed: 3 }); const set = { M5: m5, M15: aggregate(m5, 'M15'), H1: aggregate(m5, 'H1'), H4: aggregate(m5, 'H4') }; const stop = m5[m5.length - 1].time + 300000; const asked = new Set(); const words = [];
    const c = { getAccountInfo: connector.getAccountInfo, getPrice: connector.getPrice, getSymbolSpec: connector.getSymbolSpec, getCandles: async (id, n, tf, { limit, before }) => { asked.add(tf); return set[tf].filter((x) => !before || x.time <= before).slice(-Math.min(limit, 1000)).map((x) => ({ ...x, spread: 5 })); } };
    const a = { connectorAccountId: 'own-1', botSettings: { mode: 'day' }, mapping: { EURUSD: { status: 'mapped', broker: 'EURUSDm' } } };
    const got = await strategyTest({ connector: c, account: a, settings: {}, pairs: ['EURUSD'], days: 14, pauseMs: 1, now: stop, modes: ['reversion', 'day'], out: (x) => words.push(x) }); const say = words.join('\n');
    ck(asked.has('M5') && got.day.length > got.reversion.length && got.day.every((x) => x.mode === 'day') && /DAY TRADING \(yours\)/.test(say) && /Quick moves/.test(say) && /About \d+\.\d trades a day/.test(say) && /Trade care: [+-]\d/.test(say) && words.every((l) => l.length <= 53), `Day Trading is tested on 5-minute prices and trades more often (${got.day.length} against ${got.reversion.length})`); }
  { // every mode people can choose, the quickest on 1-minute prices
    const m5 = sim.walk5({ n: 4400, seed: 3 }); const m1 = sim.split(m5.slice(-460), 5, 300000); const set = { M1: m1, M5: m5, M15: aggregate(m5, 'M15'), H1: aggregate(m5, 'H1'), H4: aggregate(m5, 'H4'), D1: aggregate(m5, 'D1') }; const words = [];
    const c = { getAccountInfo: connector.getAccountInfo, getSymbolSpec: connector.getSymbolSpec, getPrice: async () => ({ bid: 1.2, ask: 1.20002, lossTickValue: 1 }), getCandles: async (id, n, tf, { limit, before }) => set[tf].filter((x) => !before || x.time <= before).slice(-Math.min(limit, 1000)).map((x) => ({ ...x, spread: 2 })) };
    const { MODES } = require('./modes'); const got = await strategyTest({ connector: c, account: { connectorAccountId: 'own-1', botSettings: { mode: 'scalp' }, mapping: { EURUSD: { status: 'mapped', broker: 'EURUSDm' } } }, settings: {}, pairs: ['EURUSD'], days: 12, pauseMs: 1, now: m5[m5.length - 1].time + 300000, modes: MODES.map((m) => m.id), out: (x) => words.push(x) }); const say = words.join('\n');
    ck(Object.keys(got).join() === 'scalp,day,swing,reversion,follow' && got.scalp.length > 0 && got.scalp.every((x) => x.mode === 'scalp') && /SCALPING \(yours\)/.test(say) && /^SWING TRADING /m.test(say) && words.every((l) => l.length <= 53), `all five styles are tested (${MODES.map((m) => m.name + ' ' + got[m.id].length).join(', ')})`); }
  console.log(bad ? bad + ' check(s) failed' : 'all strategy-test checks pass'); process.exit(bad ? 1 : 0);
})();

#!/usr/bin/env node
/** Deal history from the connector (over real HTTP against the pretend MetaApi), closed-trade results, and the dashboard statistics. */
'use strict';
const { startFake } = require('./metaapi-fake.testlib'); const { createMetaApiConnector } = require('./metaapi-connector');
const R = require('./trade-results'); const S = require('./trade-stats');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { info() {}, warn() {}, error() {} };
(async () => {
  console.log('— connector.getDeals —');
  const fake = await startFake({ connectAfterPolls: 1 }); const conn = createMetaApiConnector({ token: fake.token, hosts: fake.hosts, sleep: async () => {}, pollMs: 1, log: quiet });
  fake.st.accounts.set('acc1', { id: 'acc1', state: 'DEPLOYED', connectionStatus: 'CONNECTED', login: '1', server: 'S', password: 'x' });
  const t0 = Date.UTC(2026, 3, 1, 10, 0, 0);
  const D = (o) => ({ id: String(Math.random()).slice(2, 8), positionId: '500', type: 'DEAL_TYPE_BUY', entryType: 'DEAL_ENTRY_IN', symbol: 'EURUSD', time: new Date(t0).toISOString(), volume: 0.1, price: 1.1, profit: 0, swap: 0, commission: -0.7, comment: '', clientId: 'ppabc', ...o });
  fake.st.deals = [D({}), D({ id: 'out1', type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', time: new Date(t0 + 3600000).toISOString(), price: 1.105, profit: 50, swap: -0.2, commission: 0, comment: '[tp 1.10500]', reason: 'DEAL_REASON_TP' }), D({ id: 'late', time: new Date(t0 + 10 * 86400000).toISOString() })];
  let deals = await conn.getDeals('acc1', new Date(t0 - 1000).toISOString(), new Date(t0 + 86400000).toISOString());
  ck(deals.length === 2 && deals[1].entryType === 'DEAL_ENTRY_OUT' && deals[1].profit === 50 && deals[1].time === t0 + 3600000 && deals[1].positionId === '500' && deals[1].reason === 'DEAL_REASON_TP' && deals[0].clientId === 'ppabc', 'deals inside the time window come back normalised (numbers, ms times, strings)');
  const req = fake.st.requests.filter((q) => q.p.includes('/history-deals/time/')).pop();
  ck(/\/users\/current\/accounts\/acc1\/history-deals\/time\/[^/]+\/[^/]+$/.test(req.p) && req.headers['auth-token'] === fake.token && req.query.limit === '1000' && req.query.offset === '0', 'it calls GET .../accounts/{id}/history-deals/time/{start}/{end} on the client host with the token');
  fake.st.dealsShape = 'array'; deals = await conn.getDeals('acc1', new Date(t0 - 1000).toISOString(), new Date(t0 + 86400000).toISOString()); ck(deals.length === 2, 'a bare array answer is understood too');
  fake.st.dealsShape = 'object';
  fake.st.deals = [{ id: 5, positionId: 77, entryType: 'DEAL_ENTRY_OUT', profit: 'abc', swap: null, volume: '0.1', time: 'not a date' }, { foo: 1 }, null, 'x', { time: new Date(t0).toISOString() }];
  deals = await conn.getDeals('acc1', new Date(t0 - 1000).toISOString(), new Date(t0 + 1000).toISOString());
  ck(deals.length === 1 && deals[0].id === '5' && deals[0].positionId === '77' && deals[0].profit === null && deals[0].swap === null && deals[0].volume === 0.1 && deals[0].time === null, 'odd or missing fields never throw: they become null, unusable rows are dropped');
  let threw = null; try { await conn.getDeals('acc1', 'garbage', 'garbage'); } catch (e) { threw = e; } ck(threw && /bad time range/.test(threw.message), 'a bad time range is refused before any request');
  fake.st.failNext = { status: 503, body: { message: 'down' } }; threw = null; try { await conn.getDeals('acc1', new Date(t0).toISOString(), new Date(t0 + 1000).toISOString()); } catch (e) { threw = e; } ck(threw && threw.code === 'connector_unavailable', 'a service failure surfaces as the usual connector error');
  fake.st.deals = Array.from({ length: 2300 }, (_, i) => D({ id: 'p' + i, positionId: String(i), time: new Date(t0 + i).toISOString() }));
  deals = await conn.getDeals('acc1', new Date(t0 - 1000).toISOString(), new Date(t0 + 100000).toISOString()); ck(deals.length === 2300, 'long histories are read page by page (2300 deals in 3 pages)');

  console.log('— closed-trade results —');
  const tr = { positionId: '500', lots: 0.1 };
  const dIn = { positionId: '500', entryType: 'DEAL_ENTRY_IN', volume: 0.1, price: 1.1, profit: 0, swap: 0, commission: -0.7, time: t0 };
  const dOut = { positionId: '500', entryType: 'DEAL_ENTRY_OUT', volume: 0.1, price: 1.105, profit: 50, swap: -0.2, commission: 0, time: t0 + 3600000, comment: '', reason: 'DEAL_REASON_TP' };
  let out = R.summarize([dIn, dOut], tr); ck(out && out.profit === 49.1 && out.closePrice === 1.105 && out.closedAt === t0 + 3600000 && out.closeReason === 'take_profit', 'net = profit + swap + commission over ALL the position\'s deals (the opening commission counts): 50 - 0.2 - 0.7');
  ck(R.summarize([dIn], tr) === null && R.summarize([], tr) === null && R.summarize([dIn, dOut], { lots: 0.1 }) === null, 'no closing deal yet, or no position id: null (never a guess)');
  ck(R.summarize([dIn, { ...dOut, positionId: '501' }], tr) === null, 'deals of another position are ignored');
  ck(R.summarize([dIn, { ...dOut, profit: null }], tr) === null && R.summarize([dIn, { ...dOut, profit: undefined }], tr) === null, 'a closing deal without a number for profit: null');
  const half = { ...dOut, volume: 0.04, profit: 20 }; ck(R.summarize([dIn, half], tr) === null, 'only a partial close is visible so far (0.04 of 0.1 lots): wait for the rest');
  const rest = { ...dOut, volume: 0.06, profit: 30, price: 1.107, time: t0 + 7200000, reason: 'DEAL_REASON_SL' };
  out = R.summarize([dIn, half, rest], tr); ck(out && out.profit === 48.9 && out.closedAt === t0 + 7200000 && Math.abs(out.closePrice - (1.105 * 0.04 + 1.107 * 0.06) / 0.1) < 1e-9 && out.closeReason === 'stop_loss', 'a position closed in two steps: results added, volume-weighted close price, reason of the last deal');
  ck(R.summarize([{ ...dIn, volume: null }, dOut], tr).profit === 49.1, 'without a usable opening volume the recorded lots are the expectation');
  ck(R.reasonOf({ reason: 'DEAL_REASON_SL' }) === 'stop_loss' && R.reasonOf({ reason: 'DEAL_REASON_TP' }) === 'take_profit' && R.reasonOf({ reason: 'DEAL_REASON_MOBILE' }) === 'manual' && R.reasonOf({ reason: 'DEAL_REASON_CLIENT' }) === 'manual' && R.reasonOf({ reason: 'DEAL_REASON_WEB' }) === 'manual', 'close reason from the MT5 deal reason');
  ck(R.reasonOf({ comment: '[sl 1.09000]' }) === 'stop_loss' && R.reasonOf({ comment: '[tp 1.1]' }) === 'take_profit' && R.reasonOf({ comment: 'sl 1.0' }) === 'stop_loss' && R.reasonOf({ comment: 'PipPilot' }) === null && R.reasonOf({ reason: 'DEAL_REASON_EXPERT' }) === null && R.reasonOf(null) === null, 'or from the comment brokers add ("[sl ...]", "[tp ...]"); anything else is unknown (null)');
  out = R.summarize([dIn, { ...dOut, reason: 'DEAL_REASON_EXPERT', comment: '' }], tr); ck(out.closeReason === null, 'an unrecognisable close has no reason (the caller stores unknown)');

  console.log('— statistics —');
  const tt = (symbol, profit, closedAt, status = 'closed') => ({ symbol, profit, closedAt, status, side: 'buy' });
  const day = Date.UTC(2026, 3, 14, 12);
  let st = S.totals([], { open: 0 }); ck(st.closedProfit === 0 && st.closed === 0 && st.winRate === null && st.avgWin === null && st.avgLoss === null && st.profitFactor === null && st.riskReward === null && st.maxDrawdownPct === null && st.bestPair === null && st.worstPair === null, 'no trades: every ratio is null, sums are 0');
  st = S.totals([tt('A', 10, day), tt('A', 20, day), tt('B', 0, day)], {}); ck(st.wins === 2 && st.losses === 0 && st.winRate === 0.6667 && st.profitFactor === null && st.avgLoss === null && st.riskReward === null, 'wins only: no losses, so no profit factor or risk/reward (not infinity); a zero trade is neither win nor loss');
  st = S.totals([tt('A', -10, day), tt('A', -20, day)], {}); ck(st.winRate === 0 && st.avgWin === null && st.profitFactor === null && st.avgLoss === -15 && st.bestPair.symbol === 'A' && st.worstPair === null, 'losses only: win rate 0, no average win, one pair has no "worst"');
  st = S.totals([tt('A', 10, day), tt('A', null, day), tt('A', 5, day, 'open')], { open: 1 }); ck(st.closed === 2 && st.closedProfit === 10 && st.winRate === 1 && st.open === 1, 'unknown results and open trades are not counted in the money figures');
  st = S.totals([tt('A', 0.1, day), tt('A', 0.2, day)], {}); ck(st.closedProfit === 0.3, 'floating point noise is rounded (0.1 + 0.2 = 0.3)');
  ck(S.maxDrawdownPct([{ equity: 100 }]) === null && S.maxDrawdownPct([]) === null && S.maxDrawdownPct([{ equity: 100 }, { equity: 120 }, { equity: 90 }, { equity: 130 }, { equity: 117 }]) === 25 && S.maxDrawdownPct([{ equity: 100 }, { equity: 110 }]) === 0, 'max drawdown: biggest fall from a peak (120 -> 90 = 25 percent); null with fewer than two points; 0 when only rising');
  ck(S.weekKey(Date.UTC(2026, 3, 12, 23)) === '2026-04-06' && S.weekKey(Date.UTC(2026, 3, 13, 0)) === '2026-04-13' && S.weekKey(Date.UTC(2026, 3, 8)) === '2026-04-06', 'weeks start on Monday (UTC)');
  const dl = S.daily([tt('A', 10, day), tt('A', -4, day + 3600000), tt('A', 7, day + 86400000)]); ck(dl.length === 2 && dl[0].date === '2026-04-14' && dl[0].profit === 6 && dl[0].trades === 2 && S.cumulative(dl)[1].value === 13, 'daily buckets and the running total');
  const many = Array.from({ length: 1000 }, (_, i) => i); const ds = S.downsample(many, 200); ck(ds.length === 200 && ds[0] === 0 && ds[199] === 999 && S.downsample([1, 2, 3], 200).length === 3, 'downsampling keeps first and last');

  await fake.close(); console.log(bad ? `\n${bad} check(s) failed` : '\nall trade result checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

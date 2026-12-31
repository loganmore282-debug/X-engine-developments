#!/usr/bin/env node
/** Trading data routes (overview, positions, trades, performance, emergency stop) and their admin counterparts, through the real server with a pretend MetaApi. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000'; process.env.CREDENTIAL_KEY = 'c5'.repeat(32);
const { makeDb, stubDb, ObjectId } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const http = require('http'); const { startFake } = require('./metaapi-fake.testlib'); const { createMetaApiConnector } = require('./metaapi-connector');
const server = require('./server'); const { app } = server;
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const DAY = 86400000;
(async () => {
  const fake = await startFake({ connectAfterPolls: 1 });
  server.setConnectorForTests(createMetaApiConnector({ token: fake.token, hosts: fake.hosts, sleep: async () => {}, pollMs: 1, connectTimeoutMs: 3000, log: { info() {}, warn() {}, error() {} } }));
  const srv = app.listen(0); const port = srv.address().port;
  const call = (method, path, body, token) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = { message: b }; } resolve({ status: res.statusCode, json: j, raw: b }); }); }); r.write(d); r.end(); });
  const A = (await call('POST', '/admin/login', { key: process.env.ADMIN_KEY })).json.token;
  const mk = async (name, phone) => { const r = await call('POST', '/auth/register', { name, phone, password: 'secret1', acceptRisk: true }); await db.collection('users').updateOne({ name }, { $set: { subscriptionUntil: new Date(Date.now() + 5 * DAY) } }); return { token: r.json.token, id: r.json.user.id }; };
  const U = await mk('Trade Tester', '0704001001'); const V = await mk('Never Linked', '0704001002');

  console.log('— not linked yet —');
  let r = await call('GET', '/broker/overview', null, V.token);
  ck(r.status === 200 && r.json.linked === false && r.json.account === null && r.json.floating === null && r.json.today.floating === null && r.json.today.total === null && r.json.lastSyncAt === null, 'an unlinked user gets an honest empty overview (null, not zero)');
  ck(r.json.bot.running === false && r.json.bot.runningSeconds === 0 && r.json.bot.lastTrade === null && r.json.totals.winRate === null && r.json.totals.profitFactor === null && r.json.totals.maxDrawdownPct === null && r.json.totals.bestPair === null, 'no trades: win rate, profit factor, drawdown and best pair are null');
  r = await call('GET', '/broker/positions', null, V.token); ck(r.status === 200 && r.json.linked === false && r.json.positions.length === 0, 'no positions for an unlinked user');
  ck((await call('GET', '/broker/overview')).status === 401 && (await call('GET', '/broker/trades')).status === 401 && (await call('POST', '/broker/emergency-stop', { confirm: true })).status === 401, 'every route needs a sign-in');

  console.log('— linked account, live figures —');
  const con = await call('POST', '/broker/connect', { login: '12345678', password: 'RealPw#1', server: 'Pretend-Server' }, U.token); ck(con.status === 200, 'the user links the pretend account');
  fake.st.positions.push({ id: '888', type: 'POSITION_TYPE_SELL', symbol: 'GBPJPY', magic: 0, time: '2026-04-02T09:00:00.000Z', openPrice: 190, currentPrice: 189.5, stopLoss: 191, takeProfit: 188, volume: 0.1, swap: -0.5, profit: -2.25, comment: 'by hand', clientId: null });
  const now = Date.now();
  const T = (o) => ({ userId: U.id, status: 'closed', side: 'buy', lots: 0.1, createdAt: new Date(o.closedAt - 3600000), openedAt: o.closedAt - 3600000, closeReason: 'take_profit', signalId: 's' + Math.random(), ...o });
  const rows = [
    { userId: U.id, symbol: 'XAUUSD', side: 'buy', status: 'open', positionId: '777', clientId: 'sig-1', createdAt: new Date(now - 7200000), openedAt: now - 7200000, entry: 2000, sl: 1990, tp: 2030, lots: 0.01, confluence: '3 of 4', reasons: ['trend up'], profit: null, closedAt: undefined, closeReason: undefined },
    T({ symbol: 'EURUSD', profit: 30, closedAt: now - 1800000, positionId: 'a1' }),                       // today
    T({ symbol: 'EURUSD', profit: -10, closedAt: now - 1200000, closeReason: 'stop_loss', positionId: 'a2' }),
    T({ symbol: 'XAUUSD', profit: 20, closedAt: now - 3 * DAY, positionId: 'a3' }),
    T({ symbol: 'XAUUSD', profit: -5, closedAt: now - 20 * DAY, closeReason: 'stop_loss', positionId: 'a4' }),
    T({ symbol: 'GBPJPY', profit: 15, closedAt: now - 60 * DAY, positionId: 'a5' }),
    T({ symbol: 'GBPJPY', profit: null, closedAt: now - 5 * 60000, positionId: 'a6', closeReason: 'unknown' }), // result still being looked up
    { userId: U.id, status: 'failed', symbol: 'EURUSD', side: 'buy', createdAt: new Date(now - 1000), signalId: 'f1', profit: null },
  ];
  for (const x of rows) await db.collection('botTrades').insertOne(x);
  await db.collection('botTrades').insertOne({ userId: V.id, status: 'closed', symbol: 'EURUSD', profit: 999, closedAt: now - 1000, createdAt: new Date(), signalId: 'other-user' });
  const { acctKey } = require('./broker-link'); const mine = acctKey(await db.collection('brokerAccounts').findOne({ userId: U.id }));
  // the MT5 account this user had before: with and without the fingerprint. It must never be joined to the line of the account linked now.
  await db.collection('equitySnapshots').insertOne({ userId: U.id, acct: 'another-account', t: new Date(now - 3 * 3600000 - 60000), equity: 90000, balance: 90000 }); await db.collection('equitySnapshots').insertOne({ userId: U.id, t: new Date(now - 2 * 3600000 - 60000), equity: 3, balance: 3 });
  for (let i = 0; i < 6; i += 1) await db.collection('equitySnapshots').insertOne({ userId: U.id, acct: mine, t: new Date(now - (6 - i) * 3600000), equity: [1000, 1100, 1050, 880, 950, 1005][i], balance: 1000 });

  r = await call('GET', '/broker/overview', null, U.token);
  const o = r.json;
  ck(r.status === 200 && o.linked === true && o.account.balance === 1000 && o.account.equity === 1005.5 && o.account.margin === 10 && o.account.freeMargin === 995.5 && o.account.currency === 'USD' && o.account.leverage === 500 && o.account.type === 'demo' && o.account.broker === 'Pretend Broker' && o.account.server === 'Pretend-Server' && String(o.account.login) === '12345678', 'overview: account figures come from the broker');
  ck(Math.abs(o.account.marginLevel - 10055) < 0.01, 'margin level = equity / margin x 100');
  ck(o.floating === 2.75 && o.today.floating === 2.75, 'floating = the sum of the open positions\' profit (5 - 2.25)');
  ck(o.today.closed === 20 && o.today.total === 22.75, 'today: closed trades of today (30 - 10) and the total with floating');
  ck(o.totals.closedProfit === 50 && o.totals.open === 1 && o.totals.closed === 6 && o.totals.wins === 3 && o.totals.losses === 2, 'totals: net 50, 1 open, 6 closed (one result still pending), 3 wins, 2 losses');
  ck(o.totals.winRate === 0.6 && o.totals.avgWin === 21.67 && o.totals.avgLoss === -7.5 && o.totals.profitFactor === 4.33 && o.totals.riskReward === 2.89, 'win rate 3 of 5 known results, averages, profit factor and risk/reward');
  ck(o.totals.maxDrawdownPct === 20, 'max drawdown 1100 -> 880 = 20 percent');
  ck(o.totals.bestPair.symbol === 'EURUSD' && o.totals.bestPair.profit === 20 && o.totals.worstPair.symbol === 'XAUUSD' && o.totals.worstPair.profit === 15, 'best and worst pair by total profit (EURUSD +20 ... XAUUSD +15)');
  ck(o.bot.lastTrade && o.bot.lastTrade.symbol === 'GBPJPY' && o.bot.lastTrade.profit === null && typeof o.bot.lastTrade.closedAt === 'string', 'last trade = the most recently closed one; its result is null while still being looked up');
  ck(typeof o.lastSyncAt === 'string' && Math.abs(Date.parse(o.lastSyncAt) - Date.now()) < 5000, 'lastSyncAt says when the broker was last read');
  ck(!r.raw.includes('passwordEnc') && !r.raw.includes('RealPw#1') && !r.raw.includes(fake.token), 'nothing secret in the overview');
  const reqs = (sub) => fake.st.requests.filter((q) => q.p.endsWith('/' + sub)).length;
  const infoBefore = reqs('account-information'); const posBefore = reqs('positions');
  await Promise.all([1, 2, 3, 4, 5, 6].map(() => call('GET', '/broker/overview', null, U.token))); await call('GET', '/broker/positions', null, U.token);
  ck(reqs('account-information') === infoBefore && reqs('positions') === posBefore, 'many tabs within 5 seconds: the broker is asked at most once (cached per user)');

  console.log('— positions —');
  r = await call('GET', '/broker/positions', null, U.token); const ps = r.json.positions;
  const p777 = ps.find((p) => p.id === '777'); const p888 = ps.find((p) => p.id === '888');
  ck(ps.length === 2 && p777 && p777.symbol === 'XAUUSD' && p777.brokerSymbol === 'XAUUSDm' && p777.side === 'buy' && p777.lots === 0.01 && p777.entry === 2000 && p777.current === 2005 && p777.sl === 1990 && p777.tp === 2030 && p777.profit === 5 && p777.swap === 0 && p777.openedAt === '2026-04-01T09:00:00.000Z' && p777.source === 'bot', 'a bot position: our symbol, broker symbol, every field, source bot');
  ck(p777.care && p777.care.riskOff === false && 'r' in p777.care && p777.care.extended === 0 && p888.care === null, 'what has been done for a trade of the bot is told, for others nothing');
  ck(p888 && p888.source === 'other' && p888.side === 'sell' && p888.swap === -0.5, 'a position the bot did not open is labelled other');

  console.log('— trades list —');
  r = await call('GET', '/broker/trades?status=closed&limit=3', null, U.token);
  ck(r.json.trades.length === 3 && r.json.nextCursor && r.json.trades.every((t) => t.status === 'closed'), 'closed trades, limit 3, with a cursor');
  const first = r.json.trades[0]; ck(first.symbol === 'GBPJPY' || first.createdAt === undefined, 'rows are well formed');
  const seen = r.json.trades.map((t) => t.id); let cur = r.json.nextCursor; let guard = 0;
  while (cur && guard++ < 5) { const p = await call('GET', '/broker/trades?status=closed&limit=3&cursor=' + encodeURIComponent(cur), null, U.token); seen.push(...p.json.trades.map((t) => t.id)); cur = p.json.nextCursor; }
  ck(seen.length === 6 && new Set(seen).size === 6, 'following the cursor returns every closed trade once (6), none of the other user\'s or the failed ones');
  r = await call('GET', '/broker/trades?status=open', null, U.token); ck(r.json.trades.length === 1 && r.json.trades[0].symbol === 'XAUUSD' && r.json.trades[0].closedAt === null && r.json.trades[0].closeReason === null && r.json.trades[0].confluence === '3 of 4' && r.json.trades[0].reasons[0] === 'trend up', 'open filter: the open trade with its confluence note');
  r = await call('GET', '/broker/trades?symbol=eurusd', null, U.token); ck(r.json.trades.length === 2 && r.json.trades.every((t) => t.symbol === 'EURUSD'), 'symbol filter (case-insensitive), failed orders never listed');
  const t1 = (await call('GET', '/broker/trades?status=closed&symbol=EURUSD', null, U.token)).json.trades.find((t) => t.profit === -10);
  ck(t1.closeReason === 'stop_loss' && typeof t1.closedAt === 'string' && t1.resultPending === false, 'a closed trade shows reason, ISO close time');
  const pend = (await call('GET', '/broker/trades?status=closed&symbol=GBPJPY', null, U.token)).json.trades.find((t) => t.profit === null);
  ck(pend && pend.resultPending === true && pend.closeReason === 'unknown', 'a close whose result is still being looked up says so (profit null, resultPending)');
  ck((await call('GET', '/broker/trades?status=bogus', null, U.token)).status === 400 && (await call('GET', '/broker/trades?cursor=zzz', null, U.token)).status === 400 && (await call('GET', '/broker/trades?symbol=%24ne', null, U.token)).status === 400, 'bad status, cursor or symbol is refused');
  ck((await call('GET', '/broker/trades', null, V.token)).json.trades.length === 1, 'another user sees only their own');
  r = await call('GET', '/broker/trades?status=closed&summary=1&limit=2', null, U.token);
  const times = r.json.trades.map((t) => Date.parse(t.closedAt)); ck(times[0] > times[1] && r.json.trades[0].symbol === 'GBPJPY', 'closed trades come newest CLOSE first');
  const su = r.json.summary; ck(su && su.trades === 6 && su.wins === 3 && su.losses === 2 && su.net === 50 && su.grossProfit === 65 && su.grossLoss === -15 && su.best === 30 && su.worst === -10, 'summary counts everything the filter matches, not just the page');
  ck((await call('GET', '/broker/trades?status=closed&summary=1&limit=2&cursor=' + encodeURIComponent(r.json.nextCursor), null, U.token)).json.summary === undefined, 'the summary comes with the first page only');
  r = await call('GET', `/broker/trades?status=closed&summary=1&from=${now - 7 * DAY}`, null, U.token); ck(r.json.trades.length === 4 && r.json.summary.ever === 6 && r.json.summary.net === 40, 'from: only trades closed in the last 7 days (net 30 - 10 + 20)');
  r = await call('GET', `/broker/trades?status=closed&from=${now - 7 * DAY}&to=${now - DAY}&limit=1`, null, U.token); ck(r.json.trades.length === 1 && r.json.trades[0].profit === 20 && r.json.nextCursor === null, 'from and to together');
  const s7 = []; let c7 = ''; for (let i = 0; i < 9; i += 1) { const p = (await call('GET', `/broker/trades?status=closed&from=${now - 7 * DAY}&limit=1${c7 ? '&cursor=' + encodeURIComponent(c7) : ''}`, null, U.token)).json; s7.push(...p.trades.map((t) => t.id)); c7 = p.nextCursor; if (!c7) break; }
  ck(s7.length === 4 && new Set(s7).size === 4, 'paging keeps the period filter');
  ck((await call('GET', '/broker/trades?status=closed&side=sell', null, U.token)).json.trades.length === 0 && (await call('GET', '/broker/trades?status=closed&side=buy', null, U.token)).json.trades.length === 6, 'side filter');
  ck((await call('GET', '/broker/trades?status=closed&from=abc', null, U.token)).status === 400 && (await call('GET', '/broker/trades?status=open&from=1', null, U.token)).status === 400 && (await call('GET', '/broker/trades?side=up', null, U.token)).status === 400, 'bad from, from on open trades, or a bad side is refused');

  console.log('— performance —');
  r = await call('GET', '/broker/performance?range=7d', null, U.token); const p7 = r.json;
  ck(r.status === 200 && p7.range === '7d' && p7.summary.closed === 4 && p7.summary.closedProfit === 40 && p7.summary.wins === 2 && p7.summary.losses === 1, '7 days: 4 closed trades (one result pending), net 40');
  ck(p7.daily.length === 2 && p7.daily[p7.daily.length - 1].profit === 20 && p7.daily[p7.daily.length - 1].trades === 2 && /^\d{4}-\d\d-\d\d$/.test(p7.daily[0].date), 'daily buckets (UTC date, profit, trades), only days that had trades');
  ck(p7.cumulative.length === 2 && p7.cumulative[1].value === 40 && p7.cumulative[0].value === 20, 'cumulative is the running total of the daily profit');
  ck(p7.byPair.length === 2 && p7.byPair[0].symbol === 'EURUSD' && p7.byPair[0].trades === 2 && p7.byPair[0].wins === 1 && p7.byPair[0].profit === 20 && p7.byPair[0].winRate === 0.5, 'by pair: trades, wins, profit, win rate');
  ck(p7.equity.length === 7 && p7.equity[0].equity === 1000 && typeof p7.equity[0].t === 'string' && p7.equity[6].equity === 1005.5, 'equity points from the snapshots (the live read above added the newest one)');
  ck(p7.equity.every((e) => e.equity !== 90000 && e.equity !== 3), 'figures of an MT5 account linked before are not mixed into this one');
  const p30 = (await call('GET', '/broker/performance?range=30d', null, U.token)).json; ck(p30.summary.closed === 5 && p30.summary.closedProfit === 35, '30 days includes the trade from 20 days ago');
  const pall = (await call('GET', '/broker/performance?range=all', null, U.token)).json; ck(pall.summary.closed === 6 && pall.summary.closedProfit === 50 && pall.monthly.length >= 2 && pall.weekly.length >= 3 && /^\d{4}-\d\d$/.test(pall.monthly[0].month) && /^\d{4}-\d\d-\d\d$/.test(pall.weekly[0].week), 'all: weekly and monthly buckets');
  ck((await call('GET', '/broker/performance', null, U.token)).json.range === '30d' && (await call('GET', '/broker/performance?range=5y', null, U.token)).status === 400, 'default range 30d; an unknown range is refused');
  for (let i = 0; i < 700; i += 1) await db.collection('equitySnapshots').insertOne({ userId: V.id, t: new Date(now - (700 - i) * 60000), equity: 500 + i, balance: 500 });
  const big = (await call('GET', '/broker/performance?range=all', null, V.token)).json; ck(big.equity.length <= 200 && big.equity.length >= 190 && big.equity[0].equity === 500 && big.equity[big.equity.length - 1].equity === 1199, 'equity is downsampled to at most 200 points and keeps the first and last');

  console.log('— the existing routes still work —');
  r = await call('GET', '/broker/status', null, U.token); ck(r.status === 200 && r.json.status === 'success' && r.json.account.status === 'connected' && r.json.limits, 'GET /broker/status is unchanged');
  r = await call('GET', '/broker/activity', null, U.token); ck(r.status === 200 && Array.isArray(r.json.activity) && Array.isArray(r.json.trades), 'GET /broker/activity is unchanged');

  console.log('— emergency stop —');
  ck((await call('POST', '/broker/emergency-stop', {}, U.token)).status === 400 && (await call('POST', '/broker/emergency-stop', { confirm: 'yes' }, U.token)).status === 400, 'without confirm: true it is refused');
  ck((await call('POST', '/broker/emergency-stop', { confirm: true }, V.token)).status === 409, 'a user with no account cannot (and nothing happens)');
  await call('POST', '/broker/bot/start', {}, U.token);
  ck((await db.collection('brokerAccounts').findOne({ userId: U.id })).botRunning === true && (await call('GET', '/broker/overview', null, U.token)).json.bot.running === true, 'the bot is running');
  { const g = (await call('GET', '/broker/overview', null, U.token)).json; const x = g.growth; ck(x && Math.abs(x.start + x.gain - g.account.balance) < 0.011 && x.best >= x.start && x.sizePercent >= 20 && x.sizePercent <= 100 && ['full', 'careful', 'guard'].includes(x.state), `overview: growth since the bot started (${JSON.stringify(x)})`); }
  { // after a large withdrawal Home counts from there; History keeps every trade
    const { acctKey } = require('./broker-link'); const before = (await call('GET', '/broker/overview', null, U.token)).json; const all = (await call('GET', '/broker/trades?status=closed&summary=1', null, U.token)).json.summary; const acc = await db.collection('brokerAccounts').findOne({ userId: U.id }); const old = await db.collection('botState').findOne({ userId: U.id });
    const times = (await db.collection('botTrades').find({ userId: U.id, status: 'closed' }).toArray()).map((x) => new Date(x.closedAt || 0).getTime()).sort((x, y) => x - y); const at = times[times.length - 1];
    const fund = async (key) => { await db.collection('botState').deleteMany({ userId: U.id }); await db.collection('botState').insertOne({ ...(old || {}), userId: U.id, fund: { key, at, ids: [], balance: 20 } }); }; await fund(acctKey(acc)); const after = (await call('GET', '/broker/overview', null, U.token)).json;
    ck(before.totals.closed > 1 && after.totals.closed === times.filter((x) => x >= at).length && after.totals.closed < before.totals.closed, `overview: the totals start again after a withdrawal (${before.totals.closed} -> ${after.totals.closed})`);
    ck((await call('GET', '/broker/trades?status=closed&summary=1', null, U.token)).json.summary.trades === all.trades, 'the history still has them all');
    await fund('another'); ck((await call('GET', '/broker/overview', null, U.token)).json.totals.closed === before.totals.closed, 'a withdrawal on another account does not count');
    await db.collection('botState').deleteMany({ userId: U.id }); if (old) await db.collection('botState').insertOne(old);
  }
  const ov2 = (await call('GET', '/broker/overview', null, U.token)).json; ck(typeof ov2.bot.since === 'string' && ov2.bot.runningSeconds >= 0 && ov2.bot.runningSeconds < 30, 'bot.since and runningSeconds come from botSince');
  const closesBefore = (fake.st.trades || []).filter((x) => x.actionType === 'POSITION_CLOSE_ID').length;
  r = await call('POST', '/broker/emergency-stop', { confirm: true }, U.token);
  ck(r.status === 200 && r.json.stopped === true && r.json.wasRunning === true && r.json.closeAll.requested === false && r.json.account.botRunning === false, 'stop without closeAll: stopped');
  ck(((fake.st.trades || []).filter((x) => x.actionType === 'POSITION_CLOSE_ID').length) === closesBefore && fake.st.positions.length === 2, 'and nothing was closed at the broker');
  ck((await db.collection('botActivity').find({ userId: U.id }).toArray()).some((x) => x.code === 'emergency_stop') && (await db.collection('notifications').find({ userId: U.id }).toArray()).some((x) => x.title === 'Emergency stop'), 'an activity line and a notification were recorded');
  ck((await db.collection('notifications').find({ userId: U.id }).toArray()).filter((x) => x.title === 'Emergency stop').length === 1, 'exactly one notification');
  await call('POST', '/broker/bot/start', {}, U.token);
  r = await call('POST', '/broker/emergency-stop', { confirm: true, closeAll: true }, U.token);
  const closes = (fake.st.trades || []).filter((x) => x.actionType === 'POSITION_CLOSE_ID');
  ck(r.status === 200 && r.json.closeAll.requested === true && r.json.closeAll.closed === 1 && r.json.closeAll.failed.length === 0, 'closeAll: one trade closed');
  ck(closes.length === closesBefore + 1 && closes[closes.length - 1].positionId === '777', 'only position 777 (the one the bot opened) was closed at the broker');
  ck(!(fake.st.trades || []).some((x) => x.positionId === '888'), 'the position opened by hand (888) was never touched');
  const closedRow = await db.collection('botTrades').findOne({ positionId: '777' }); ck(closedRow.status === 'closed' && closedRow.closeReason === 'manual', 'the bot\'s trade is recorded as closed (manual)');
  r = await call('POST', '/broker/emergency-stop', { confirm: true, closeAll: true }, U.token); ck(r.json.closeAll.closed === 0 && (fake.st.trades || []).filter((x) => x.actionType === 'POSITION_CLOSE_ID').length === closesBefore + 1, 'pressing it again is harmless (nothing more to close)');
  await db.collection('users').updateOne({ name: 'Trade Tester' }, { $set: { subscriptionUntil: new Date(Date.now() - 1000) } });
  ck((await call('POST', '/broker/emergency-stop', { confirm: true }, U.token)).status === 200, 'it works even when the plan has expired');
  await db.collection('users').updateOne({ name: 'Trade Tester' }, { $set: { subscriptionUntil: new Date(Date.now() + 5 * DAY) } });
  // broker unreachable while closing: still stopped, failures reported
  await db.collection('botTrades').insertOne({ userId: U.id, status: 'open', symbol: 'XAUUSD', side: 'buy', positionId: '999', clientId: 'cid-999', createdAt: new Date(), openedAt: Date.now(), signalId: 'zz9' });
  fake.st.failNext = { status: 503, body: { message: 'down' } };
  r = await call('POST', '/broker/emergency-stop', { confirm: true, closeAll: true }, U.token);
  ck(r.status === 200 && r.json.stopped === true && r.json.closeAll.closed === 0 && r.json.closeAll.failed.length === 1 && typeof r.json.closeAll.error === 'string', 'broker unreachable: the bot is still stopped and the failure is reported, not hidden');

  // a trade whose order answer was lost has a client id but no position id yet: it is still ours, and only it is closed
  fake.st.positions.length = 0; fake.st.positions.push({ id: '888', type: 'POSITION_TYPE_SELL', symbol: 'GBPJPY', time: '2026-04-02T09:00:00.000Z', openPrice: 190, currentPrice: 189.5, volume: 0.1, swap: 0, profit: -1, clientId: null }, { id: '889', type: 'POSITION_TYPE_BUY', symbol: 'EURUSD', time: '2026-04-03T09:00:00.000Z', openPrice: 1.1, currentPrice: 1.1, volume: 0.02, swap: 0, profit: 1, clientId: 'cid-b' });
  await db.collection('botTrades').deleteMany({ status: 'open', userId: U.id }); await db.collection('botTrades').insertOne({ userId: U.id, status: 'pending', symbol: 'EURUSD', side: 'buy', clientId: 'cid-b', createdAt: new Date(), openedAt: Date.now(), signalId: 'pend1' });
  const before2 = (fake.st.trades || []).length; r = await call('POST', '/broker/emergency-stop', { confirm: true, closeAll: true }, U.token);
  const newTrades = (fake.st.trades || []).slice(before2).filter((x) => x.actionType === 'POSITION_CLOSE_ID');
  ck(r.json.closeAll.closed === 1 && newTrades.length === 1 && newTrades[0].positionId === '889' && (await db.collection('botTrades').findOne({ signalId: 'pend1' })).positionId === '889', 'a trade known only by its client id is found and closed; the foreign position next to it is not');
  fake.st.positions.length = 0;

  console.log('— admin —');
  await db.collection('botTrades').insertOne({ userId: V.id, status: 'open', symbol: 'EURUSD', side: 'buy', createdAt: new Date(), openedAt: Date.now(), signalId: 'v-open' });
  const st = (await call('POST', '/admin/stats', {}, A)).json;
  ck(st.status === 'success' && typeof st.users === 'number' && st.botsRunning === 0 && st.linkedAccounts === 1 && typeof st.tradesToday === 'number' && st.tradesToday >= 3 && st.tradesOpen === 1, 'admin stats carry botsRunning, linkedAccounts, tradesToday, tradesOpen (and the old fields)');
  const det = (await call('POST', '/admin/users/detail', { id: U.id }, A)).json;
  ck(det.status === 'success' && det.user && Array.isArray(det.payments) && det.broker.hasAccount === true && det.broker.state === 'connected' && det.broker.login === '12345678' && det.stats.closedProfit === 50 && Array.isArray(det.lastLogins) && det.lastLogins.length >= 1, 'user detail: broker summary, stats and last logins, with the old fields');
  ck(!JSON.stringify(det).includes('passwordEnc') && !JSON.stringify(det).includes('passwordHash'), 'no secrets in the admin detail');
  const det2 = (await call('POST', '/admin/users/detail', { id: V.id }, A)).json; ck(det2.broker.hasAccount === false && det2.broker.state === 'disconnected', 'a user without an account: honest empty broker block');
  let tl = await call('POST', '/admin/trades/list', { status: 'closed', limit: 4 }, A);
  ck(tl.status === 200 && tl.json.trades.length === 4 && tl.json.nextCursor && tl.json.trades.every((t) => t.userId && typeof t.userName === 'string'), 'admin trades list: all users, with user id and name, paged');
  tl = await call('POST', '/admin/trades/list', { userId: V.id, status: 'all' }, A); ck(tl.json.trades.length === 2 && tl.json.trades.every((t) => t.userName === 'Never Linked'), 'filter by user');
  ck((await call('POST', '/admin/trades/list', { status: 'weird' }, A)).status === 400 && (await call('POST', '/admin/trades/list', {})).status === 401, 'bad status refused; admin only');

  srv.close(); await fake.close(); console.log(bad ? `\n${bad} check(s) failed` : '\nall trading route checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
/** The MetaApi connector, run over real HTTP against a pretend MetaApi that follows the shapes in MetaApi's own SDK. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { startFake } = require('./metaapi-fake.testlib');
const { createMetaApiConnector } = require('./metaapi-connector');
const { classify } = require('./broker-errors');
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb(); stubDb(db);
const { createLink } = require('./broker-link');
const { createVault, generateKey } = require('./vault');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { info() {}, warn() {}, error() {} };
const NAMES = ['XAUUSD', 'EURUSD', 'US30', 'BTCUSD'];
const mk = (f, over = {}) => createMetaApiConnector({ token: f.token, hosts: f.hosts, region: 'new-york', sleep: async () => {}, log: quiet, connectTimeoutMs: 5000, pollMs: 1, ...over });
const creds = (o = {}) => ({ login: '12345678', password: 'RealPw#77', server: 'Pretend-Server', platform: 'mt5', names: NAMES, ...o });
const code = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

(async () => {
  console.log('— connecting —');
  let f = await startFake(); let c = mk(f);
  const r = await c.connect(creds());
  const create = f.st.requests.find((x) => x.m === 'POST' && x.p === '/users/current/accounts');
  ck(create && create.headers['auth-token'] === f.token && /^[0-9a-f]{32}$/.test(create.headers['transaction-id']), 'creating the cloud account sends the token and a transaction id (as MetaApi requires)');
  const b = f.st.lastCreateBody;
  ck(b.type === 'cloud-g2' && b.platform === 'mt5' && b.login === '12345678' && b.server === 'Pretend-Server' && b.region === 'new-york' && b.reliability === 'regular' && b.manualTrades === false && b.magic === 20260101 && b.tags[0] === 'pip-pilot', 'with the fields the SDK documents (cloud-g2, region, reliability, magic number, tag)');
  ck(b.name === 'PipPilot-12345678' && !JSON.stringify(b).includes('Demo Person'), 'the account name holds no personal details');
  ck(f.st.requests.some((x) => x.m === 'GET' && /^\/users\/current\/accounts\/[0-9a-f]{24}$/.test(x.p)), 'it waits (polls) until the terminal reports CONNECTED');
  ck(r.info.balance === 1000 && r.info.equity === 1005.5 && r.info.freeMargin === 995.5 && r.info.accountType === 'demo' && r.info.currency === 'USD' && r.info.leverage === 500, 'balance, equity, free margin, currency, leverage and Demo/Real come from the account');
  const names = r.symbols.map((s) => s.symbol).sort();
  ck(names.join() === 'EURUSD,EURUSDm,XAUUSDm' && !names.includes('BTCUSDT') && !names.includes('GBPJPY'), 'only symbols that could be OUR instruments are returned (look-alike BTCUSDT and unrelated GBPJPY are left out)');
  ck(r.symbols.find((s) => s.symbol === 'EURUSD').contractSize === 100000 && r.symbols.find((s) => s.symbol === 'EURUSDm').contractSize === 1000, 'with their contract sizes, so the symbol mapper can tell standard from micro');
  ck(f.st.requests.filter((x) => x.m === 'POST' && x.p.endsWith('/deploy')).length === 0, 'a fresh account is already deploying, so no extra deploy call');

  console.log('— the same account again —');
  const before = f.st.accounts.size; const calls0 = f.st.requests.length;
  await c.connect(creds({ password: 'NewPw#88' }));
  ck(f.st.accounts.size === before && f.st.lastPut && f.st.lastPut.password === 'NewPw#88', 'reconnecting the same login and server re-uses the cloud account (no duplicate to pay for) and sends the new password');
  ck(!f.st.requests.slice(calls0).some((x) => x.m === 'POST' && x.p === '/users/current/accounts'), 'and does not create a second one');

  console.log('— failures at connect —');
  f.st.accounts.clear();
  let e = await code(() => c.connect(creds({ password: 'BADPW' })));
  ck(e && classify(e).title === 'Invalid MT5 password' && !e.message.includes('BADPW') && !JSON.stringify(e).includes('BADPW'), 'a wrong password -> "Invalid MT5 password" and the password is not echoed in the error');
  ck(f.st.accounts.size === 0, 'no half-made cloud account is left behind');
  e = await code(() => c.connect(creds({ server: 'NoSuchServer' }))); ck(e && classify(e).title === 'Broker server not found', 'an unknown server -> "Broker server not found"');
  e = await code(() => c.connect(creds({ server: 'NoSlots' }))); ck(e && classify(e).code === 'connector_capacity', 'no free account slots on our MetaApi plan -> "Trading service is at capacity" (not blamed on the user)');
  e = await code(() => c.connect(creds({ password: 'INVESTOR' }))); ck(e && classify(e).code === 'investor_password' && f.st.accounts.size === 0, 'the view-only investor password is recognised and cleaned up');
  f.st.info.tradeAllowed = false; e = await code(() => c.connect(creds())); f.st.info.tradeAllowed = true;
  ck(e && classify(e).code === 'no_trading_permission' && f.st.accounts.size === 0, 'an account where trading is not allowed is refused and cleaned up');
  const fast = mk(f, { connectTimeoutMs: 60 });
  e = await code(() => fast.connect(creds({ password: 'NEVER' }))); ck(e && classify(e).retry === 'backoff' && f.st.accounts.size === 1 && e.accountId === [...f.st.accounts.keys()][0], 'a terminal that is slow to start is a retryable problem, and its cloud account is KEPT so the next try goes on with it');
  f.st.accounts.clear();
  const wrong = mk(f, { token: 'W'.repeat(60) });
  e = await code(() => wrong.connect(creds())); ck(e && e.code === 'connector_unavailable' && classify(e).title !== 'Invalid MT5 password' && !e.message.includes('WWWW'), 'OUR token being rejected is never blamed on the user\'s password, and the token is not echoed');

  console.log('— retries and limits —');
  await f.close(); f = await startFake({ slowCreate: true }); c = mk(f);
  const rr = await c.connect(creds()); const posts = f.st.requests.filter((x) => x.m === 'POST' && x.p === '/users/current/accounts');
  ck(rr.accountId && posts.length === 2 && posts[0].headers['transaction-id'] === posts[1].headers['transaction-id'], 'a "202 try again" answer is retried with the SAME transaction id (so only one account is made)');
  f.st.rateLimitNext = 2; const again = await c.getCandles(rr.accountId, 'EURUSD', 'M15', {}); ck(Array.isArray(again), 'a 429 "too many requests" is waited out and retried');
  // After a 429 the connector leaves MetaApi alone: the last known list answers "is it connected?" instead of asking again.
  let clk = 1000000; const cc = mk(f, { now: () => clk, statusTtlMs: 1000 });
  ck(await cc.isConnected(rr.accountId) === true, 'status list read once');
  const listsBefore = f.st.requests.filter((x) => x.m === 'GET' && x.p === '/users/current/accounts').length;
  f.st.rateLimitNext = 1; clk += 2000; await cc.getCandles(rr.accountId, 'EURUSD', 'M15', {});   // a 429 is seen (and waited out)
  clk += 2000;   // the 1 second cache is stale now, but we are cooling down
  ck(await cc.isConnected(rr.accountId) === true && f.st.requests.filter((x) => x.m === 'GET' && x.p === '/users/current/accounts').length === listsBefore, 'while cooling down after a 429, the status question is answered from the last list (no new request)');
  clk += 25000; await cc.isConnected(rr.accountId);
  ck(f.st.requests.filter((x) => x.m === 'GET' && x.p === '/users/current/accounts').length === listsBefore + 1, 'and MetaApi is asked again once the cool-down is over');
  f.st.failNext = { status: 503, body: { message: 'upstream down' } }; e = await code(() => c.getPositions(rr.accountId)); ck(e && e.code === 'connector_unavailable' && classify(e).retry === 'backoff', 'a 5xx from MetaApi is "service temporarily unavailable", retried later');
  await f.close();

  console.log('— staying connected —');
  f = await startFake({ listShape: 'items' }); c = mk(f);
  const a1 = await c.connect(creds()); const id = a1.accountId;
  const lists0 = f.st.requests.filter((x) => x.m === 'GET' && x.p === '/users/current/accounts').length;
  const flags = await Promise.all(Array.from({ length: 25 }, () => c.isConnected(id)));
  ck(flags.every((x) => x === true) && f.st.requests.filter((x) => x.m === 'GET' && x.p === '/users/current/accounts').length - lists0 <= 1, '25 "is it connected?" checks cost one list request (and the answer list format {items} is understood)');
  const acct = f.st.accounts.get(id); acct.connectionStatus = 'DISCONNECTED'; acct.dropped = true;
  const c2 = mk(f, { statusTtlMs: 0 }); ck((await c2.isConnected(id)) === false, 'a dropped terminal is noticed');
  const rec = await c2.reconnect(id, null, { names: NAMES });
  ck(f.st.lastAction === 'redeploy' && rec.accountId === id && rec.info.balance === 1000, 'reconnect restarts the cloud terminal and waits until it is connected again');
  await c2.reconnect(id, null, { names: NAMES }).catch(() => {}); ck(f.st.requests.filter((x) => x.p.endsWith('/redeploy')).length === 1, 'it does not restart it again and again (cooldown)');
  f.st.accounts.get(id).state = 'UNDEPLOYED'; f.st.accounts.get(id).connectionStatus = 'DISCONNECTED'; f.st.accounts.get(id).dropped = true;
  await c2.reconnect(id, null, { names: NAMES }); ck(f.st.requests.some((x) => x.p.endsWith('/deploy')), 'an undeployed account is deployed again');
  f.st.accounts.delete(id);
  const re = await c2.reconnect(id, creds(), { names: NAMES }); ck(re.accountId !== id && f.st.accounts.size === 1, 'if MetaApi no longer has the account, it is created again from the saved credentials');
  e = await code(() => c2.reconnect('deadbeef', null, {})); ck(e && classify(e).code === 'connection_lost', 'with no saved credentials a vanished account is reported as a lost connection');
  const rid = re.accountId; await c2.remove(rid); ck(f.st.accounts.size === 0 && (await code(() => c2.remove(rid))) === null, 'removing deletes the cloud account (and removing it twice is fine)');
  const ping = await c2.ping(); ck(ping.ok && ping.accounts === 0, '"Test the connector" works with the token alone and creates nothing');

  console.log('— data and orders for the runner —');
  const a2 = await c.connect(creds()); const aid = a2.accountId;
  const now = Date.now(); const base = Math.floor(now / 900000) * 900000;
  f.st.candles = [3, 2, 1, 0].map((k) => ({ symbol: 'EURUSD', timeframe: '15m', time: new Date(base - k * 900000).toISOString(), open: 1.1, high: 1.101, low: 1.099, close: 1.1005, tickVolume: 120, spread: 12 }));
  const cs = await c.getCandles(aid, 'EURUSD', 'M15', { limit: 4 });
  ck(f.st.lastCandleReq.tf === '15m' && f.st.lastCandleReq.query.limit === '4' && cs.length === 4 && cs.every((x, i) => i === 0 || x.time > cs[i - 1].time), 'candles are fetched with MetaApi\'s timeframe names and returned oldest first');
  ck(cs[3].forming === true && !cs[2].forming, 'the newest candle is flagged as still forming (the engine ignores it)');
  ck((await code(() => c.getCandles(aid, 'EURUSD', 'M7'))).message.includes('Unknown timeframe'), 'an unknown timeframe is refused');
  const pos = await c.getPositions(aid); ck(pos[0].id === '777' && pos[0].side === 'buy' && pos[0].stopLoss === 1990 && pos[0].takeProfit === 2030, 'open positions are read with their stop-loss and take-profit');
  const px = await c.getPrice(aid, 'XAUUSDm'); ck(px.bid === 2005.1 && Math.abs(px.spread - 0.3) < 1e-9 && px.lossTickValue === 0.01, 'the live price gives bid, ask, spread and the tick value in account currency');
  const ok = await c.placeOrder(aid, { symbol: 'XAUUSDm', side: 'sell', volume: 0.02, stopLoss: 2020, takeProfit: 1980, clientId: 'sig-9' });
  ck(ok.orderId === '9001' && f.st.lastTrade.actionType === 'ORDER_TYPE_SELL' && f.st.lastTrade.stopLoss === 2020 && f.st.lastTrade.takeProfit === 1980 && f.st.lastTrade.clientId === 'sig-9' && f.st.lastTrade.magic === 20260101, 'an order carries its stop-loss, take-profit, a client id and our magic number');
  f.st.tradeResult = { numericCode: 10019, stringCode: 'TRADE_RETCODE_NO_MONEY', message: 'No money' };
  e = await code(() => c.placeOrder(aid, { symbol: 'XAUUSDm', side: 'buy', volume: 1, stopLoss: 1, takeProfit: 3 })); ck(e && classify(e).title === 'Insufficient margin', 'a refused order becomes "Insufficient margin" on the dashboard');
  f.st.tradeResult = { numericCode: 10018, stringCode: 'TRADE_RETCODE_MARKET_CLOSED', message: 'closed' };
  e = await code(() => c.placeOrder(aid, { symbol: 'XAUUSDm', side: 'buy', volume: 1 })); ck(e && classify(e).title === 'Market closed', 'and a closed market as "Market closed"');
  f.st.tradeResult = { numericCode: 10009, stringCode: 'TRADE_RETCODE_DONE', message: 'ok', positionId: '777' };
  await c.modifyPosition(aid, 777, { stopLoss: 2000, takeProfit: 2030 }); ck(f.st.lastTrade.actionType === 'POSITION_MODIFY' && f.st.lastTrade.positionId === '777', 'stops are moved with POSITION_MODIFY (break-even / trailing)');
  await c.closePartial(aid, 777, 0.01); ck(f.st.lastTrade.actionType === 'POSITION_PARTIAL' && f.st.lastTrade.volume === 0.01, 'a partial close sends POSITION_PARTIAL with the volume');
  await c.closePosition(aid, 777); ck(f.st.lastTrade.actionType === 'POSITION_CLOSE_ID', 'closing one position uses POSITION_CLOSE_ID (for the runner\'s own exits only)');
  ck(!JSON.stringify(f.st.requests.map((x) => x.body)).includes('"password":"undefined"'), 'no request ever sent a missing password');

  console.log('— a slow first connection —');
  {
    const g = await startFake({ connectAfterPolls: 30 }); const realSleep = (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 10)));
    const events = []; const ck2 = { t: Date.UTC(2026, 4, 1, 10) }; const V = createVault({ CREDENTIAL_KEY: generateKey() });
    const mkLink = (over = {}, o2 = {}) => createLink({ getDb: () => db, connector: mk(g, { sleep: realSleep, statusTtlMs: 0, ...over }), vault: V, getSettings: async () => ({ storeBrokerPassword: true }), symbolNames: async () => NAMES, now: () => ck2.t, publish: (ch, ev, p) => events.push(p), log: quiet, graceMs: 40, ...o2 });
    const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; };
    const S = 'user-slow'; const l = mkLink();
    const t0 = Date.now(); const first = await l.connect(S, { login: '55566677', password: 'Real#1', server: 'Pretend-Server' });
    ck(first.ok && first.account.status === 'connecting' && first.account.login === '55566677' && Date.now() - t0 < 1500, 'the answer comes at once ("connecting"), nobody waits minutes for a page');
    ck((await l.connect(S, { login: '55566677', password: 'Real#1', server: 'Pretend-Server' })).status === 429, 'a second press while it is connecting does not start a second connection');
    ck(await until(async () => (await l.status(S)).status === 'connected') && g.st.accounts.size === 1, 'and it finishes by itself in the background with ONE cloud account');
    const stages = events.filter((x) => x && x.login === '55566677').map((x) => x.stage).filter((x, i, arr) => x && x !== arr[i - 1]);
    ck(stages.join() === 'preparing,starting' || stages.join() === 'preparing,starting,signing_in', 'the page is told the stage live: ' + stages.join(' > '));
    // The time limit passes: the same account is used again, nothing starts over.
    g.st.polls = 100000; const S2 = 'user-slow2'; const l2 = mkLink({ connectTimeoutMs: 120 });
    await l2.connect(S2, { login: '55566688', password: 'Real#2', server: 'Pretend-Server' });
    await until(async () => !!(await l2.status(S2)).nextRetryAt); const creates = () => g.st.requests.filter((x) => x.m === 'POST' && x.p === '/users/current/accounts').length; const c0 = creates();
    ck((await l2.status(S2)).status === 'connecting' && (await l2.status(S2)).nextRetryAt, 'still not ready after the limit: it stays "connecting" and plans the next try');
    g.st.polls = 5; ck2.t += 5000; await l2.tick();
    ck(await until(async () => (await l2.status(S2)).status === 'connected') && creates() === c0, 'the next try goes on with the same cloud account instead of making a new one');
    // The server restarts in the middle: a new link (no memory) carries on from the saved row.
    g.st.polls = 100000; const S3 = 'user-restart'; const l3 = mkLink(); await l3.connect(S3, { login: '55566699', password: 'Real#3', server: 'Pretend-Server' });
    await until(async () => [...g.st.accounts.values()].some((x) => x.login === '55566699')); const c1 = creates();
    g.st.polls = 1; const l4 = mkLink(); await l4.tick(); ck(await until(async () => (await l4.status(S3)).status === 'connected') && creates() === c1, 'a server restart in the middle does not lose the connection');
    // Cancel while connecting.
    g.st.polls = 100000; const S4 = 'user-cancel'; await l.connect(S4, { login: '55566611', password: 'Real#4', server: 'Pretend-Server' });
    await until(async () => [...g.st.accounts.values()].some((x) => x.login === '55566611')); await l.disconnect(S4);
    ck((await l.status(S4)).status === 'disconnected' && await until(async () => ![...g.st.accounts.values()].some((x) => x.login === '55566611')), 'cancelling while it connects stops it and removes the cloud account');
    // Never works: gives up after three tries and leaves nothing running.
    const S5 = 'user-never'; const l5 = mkLink({ connectTimeoutMs: 40 }); await l5.connect(S5, { login: '55566622', password: 'NEVER', server: 'Pretend-Server' });
    for (let i = 0; i < 6 && (await l5.status(S5)).status !== 'error'; i += 1) { await until(async () => { const x = await l5.status(S5); return x.status === 'error' || x.nextRetryAt; }); ck2.t += 400000; await l5.tick(); await new Promise((r) => setTimeout(r, 80)); }
    const st5 = await l5.status(S5); ck(st5.status === 'error' && st5.login === '55566622' && st5.server === 'Pretend-Server' && ![...g.st.accounts.values()].some((x) => x.login === '55566622'), 'after three tries it stops, keeps the login and server for the form, and leaves no cloud account running');
    ck(!JSON.stringify(st5).includes('detail') && !JSON.stringify(events).includes('Real#'), 'the technical wording stays with the owner and no password is ever sent to the page');
    for (const u of [S, S2, S3, S5]) await db.collection('brokerAccounts').deleteOne({ userId: u });
    await g.close();
  }

  console.log('— the link, end to end with this connector —');
  const clock = { t: Date.UTC(2026, 3, 1, 10) };
  const link = createLink({ getDb: () => db, connector: mk(f, { statusTtlMs: 0 }), vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({ storeBrokerPassword: true }), symbolNames: async () => NAMES, now: () => clock.t, publish() {}, log: quiet });
  f.st.accounts.clear();
  const U = 'user-meta-1';
  const badpw = await link.connect(U, { login: '12345678', password: 'BADPW', server: 'Pretend-Server' });
  ck(!badpw.ok && /Invalid MT5 password/.test(badpw.message) && !badpw.message.includes('BADPW') && badpw.account.status === 'error', 'a wrong password through the whole chain shows "Invalid MT5 password" and the link waits for the user');
  // MetaApi pausing a login for an hour (HTTP 429 with its own wording) is NOT "broker busy": say what it is, and never retry (every try counts against the broker account).
  f.st.blockCreate = true; const postsBefore = f.st.requests.filter((x) => x.m === 'POST' && x.p === '/users/current/accounts').length;
  const blocked = await link.connect('user-meta-blocked', { login: '200000143', password: 'Whatever#1', server: 'Exness-MT5Real30' });
  const postsAfter = f.st.requests.filter((x) => x.m === 'POST' && x.p === '/users/current/accounts').length;
  ck(!blocked.ok && /paused for about an hour/i.test(blocked.message) && blocked.account.status === 'error' && !/busy/i.test(blocked.message), 'a login MetaApi has paused for an hour says so plainly (not "broker is busy") and waits for the user');
  ck(postsAfter - postsBefore === 1, 'and it is asked ONCE, not retried inside the same request');
  clock.t += 3600000; await link.tick(); await link.tick();
  ck(f.st.requests.filter((x) => x.m === 'POST' && x.p === '/users/current/accounts').length === postsAfter && (await link.status('user-meta-blocked')).status === 'error', 'and the link does not try again by itself (that would make the block worse)');
  f.st.blockCreate = false;
  // An account that was never created at the connector is retried only a few times by itself (each try logs in to the broker).
  let tries = 0; const flaky = { connect: async () => { tries += 1; throw Object.assign(new Error('timed out'), { code: 'timeout' }); }, reconnect: async () => { tries += 1; throw Object.assign(new Error('timed out'), { code: 'timeout' }); }, isConnected: async () => false, remove: async () => {} };
  const clk2 = { t: Date.UTC(2026, 3, 2, 10) };
  const link2 = createLink({ getDb: () => db, connector: flaky, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({ storeBrokerPassword: true }), symbolNames: async () => NAMES, now: () => clk2.t, publish: () => {}, log: quiet });
  await link2.connect('user-flaky', { login: '99887766', password: 'Pw#12345', server: 'Pretend-Server' });
  for (let i = 0; i < 12; i++) { clk2.t += 400000; await link2.tick(); }
  ck(tries === 3 && (await link2.status('user-flaky')).status === 'error', 'a never-created account is tried 3 times in all (the first one included), then waits for the user instead of trying forever');
  const good = await link.connect(U, { login: '12345678', password: 'RealPw#77', server: 'Pretend-Server' });
  ck(good.ok && good.account.status === 'connected' && good.account.account.balance === 1000 && good.account.mapping.XAUUSD.broker === 'XAUUSDm' && good.account.mapping.BTCUSD.status === 'missing', 'a right one connects, shows the real balance and maps XAUUSD to XAUUSDm (BTCUSDT is NOT taken for BTCUSD)');
  ck(good.account.mapping.EURUSD.status === 'ambiguous' && good.account.mapping.EURUSD.candidates.length === 2, 'EURUSD vs EURUSDm differ in contract size, so the account is asked to choose');
  const ch = await link.chooseSymbol(U, 'EURUSD', 'EURUSD'); ck(ch.ok && ch.account.mapping.EURUSD.broker === 'EURUSD', 'the choice is saved');
  const stored = JSON.stringify(await db.collection('brokerAccounts').findOne({ userId: U })); ck(!stored.includes('RealPw#77'), 'the password is not stored in plain text');
  const live = [...f.st.accounts.values()][0]; live.connectionStatus = 'DISCONNECTED'; live.dropped = true;
  await link.tick(); ck((await link.status(U)).status === 'reconnecting', 'a dropped terminal is noticed by the link');
  clock.t += 60000; await link.tick(); ck((await link.status(U)).status === 'connected', 'and brought back automatically');
  await link.disconnect(U); ck(f.st.accounts.size === 0, 'disconnecting a user removes their cloud account');
  await f.close();

  console.log('— region —');
  const asked = []; const ans = (b) => ({ status: 200, headers: new Map(), text: async () => JSON.stringify(b) });
  const cr = createMetaApiConnector({ token: 't'.repeat(60), region: 'new-york', log: quiet, fetchImpl: async (u) => { const x = new URL(u); asked.push(x.host + x.pathname);
    if (/regions$/.test(x.pathname)) return ans([{ id: 'london' }, 'singapore']);
    if (/current-price$/.test(x.pathname)) return ans({ bid: 1, ask: 2 }); if (/candles$/.test(x.pathname)) return ans([]);
    return ans(/accounts$/.test(x.pathname) ? [] : { _id: 'a1', region: 'london', state: 'DEPLOYED' }); } });
  await cr.getPrice('a1', 'EURUSD'); await cr.getPrice('a1', 'EURUSD'); await cr.getCandles('a1', 'EURUSD', 'H1');
  ck(asked.filter((x) => x.startsWith('mt-client-api-v1.london.')).length === 2 && asked.some((x) => x.startsWith('mt-market-data-client-api-v1.london.')) && !asked.some((x) => x.includes('new-york')), 'an account made in another region is asked at ITS region, not at the saved one');
  ck(asked.filter((x) => x.startsWith('mt-provisioning')).length === 1, 'its region is looked up once');
  const pg = await cr.ping(); ck(pg.regions.join() === 'london,singapore' && pg.using === 'london', 'the connector test knows which regions the plan has');
  let made = null; const cn = createMetaApiConnector({ token: 't'.repeat(60), region: 'new-york', log: quiet, sleep: async () => {}, fetchImpl: async (u, o) => { const p = new URL(u).pathname;
    if (/regions$/.test(p)) return ans(['backup-new-york', 'london']); if (o.method === 'POST') { made = JSON.parse(o.body); return { status: 400, headers: new Map(), text: async () => '{"message":"stop here"}' }; } return ans([]); } });
  await code(() => cn.connect(creds())); ck(made && made.region === 'london', 'a new account goes to a region the plan has (a normal one before a backup one)');

  // No money on the MetaApi account: cloud-g2 is refused (also with "regular"), so the older type with regular reliability is asked for, once.
  const sentAs = []; const hr = (level, msg, msg1) => createMetaApiConnector({ token: 't'.repeat(60), region: 'london', reliability: level, log: quiet, sleep: async () => {}, fetchImpl: async (u, o) => { const p = new URL(u).pathname;
    if (/regions$/.test(p)) return ans(['london']); if (o.method !== 'POST') return ans([]); const b2 = JSON.parse(o.body); sentAs.push([b2.type + '/' + b2.reliability, o.headers['transaction-id'], 'manualTrades' in b2]);
    const m = b2.type === 'cloud-g2' ? msg || 'To allow high reliability please top up your account. (abc)' : msg1; return { status: m ? 403 : 400, headers: new Map(), text: async () => JSON.stringify({ message: m || 'stop here' }) }; } });
  for (const level of ['regular', 'high']) { sentAs.length = 0; await code(() => hr(level).connect(creds()));
    ck(sentAs.map((x) => x[0]).join() === `cloud-g2/${level},cloud-g1/regular` && sentAs[0][1] !== sentAs[1][1] && /^[0-9a-f]{32}$/.test(sentAs[1][1]) && !sentAs[1][2], `no money for cloud-g2 (${level} chosen): cloud-g1 with regular reliability is asked for, with its own request id`); }
  sentAs.length = 0; let he = await code(() => hr('regular', 'Please top up your account').connect(creds())); ck(sentAs.length === 1 && classify(he).code === 'connector_capacity', 'another refusal about money is passed on, not repeated');
  sentAs.length = 0; he = await code(() => hr('regular', '', 'Please top up your account').connect(creds())); ck(sentAs.length === 2 && classify(he).code === 'connector_capacity', 'when the older type is refused too, that is the answer');

  console.log(bad ? `\n${bad} check(s) failed` : '\nall MetaApi connector checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

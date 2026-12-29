#!/usr/bin/env node
/** Rapid scalping with a pretend market that moves on every look. Checks behaviour and safety, never profit. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { ObjectId } = require('mongodb'); const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const E = require('../engine/strategyEngine'); const { createRunner } = require('./runner'); const { createLink } = require('./broker-link'); const { createVault, generateKey } = require('./vault'); const { createOwnConnector } = require('./mt5-own-connector');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); }; const quiet = { info() {}, warn() {}, error() {} };
const T0 = Date.UTC(2026, 11, 29, 11, 0, 0); const PAIRS = { EURUSD: [1.1, 1e-5, 100000, 5], XAUUSD: [2650, 0.01, 100, 2], GBPUSD: [1.3, 1e-5, 100000, 5] };
function market(seed = 7) {
  let x = seed; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const b = { px: Object.fromEntries(Object.entries(PAIRS).map(([k, v]) => [k, v[0]])), positions: [], orders: [], closes: [], deals: [], n: 0, pulses: 0, info: { balance: 100000, equity: 100000, margin: 0, freeMargin: 100000, currency: 'USD', leverage: 500, accountType: 'demo', hedging: true }, wide: 1 };
  const sp = (k) => 5 * PAIRS[k][1] * b.wide; const val = (p, now) => (p.side === 'buy' ? now - p.openPrice : p.openPrice - now - sp(p.symbol)) * PAIRS[p.symbol][2] * p.volume;
  Object.assign(b, {
    move(size = 4) { for (const k of Object.keys(b.px)) b.px[k] += (rnd() - 0.5) * 2 * size * PAIRS[k][1]; },
    async pulse(id, names) { b.pulses += 1; if (b.down) throw Object.assign(new Error('x'), { code: 'connection_lost' }); return { info: { ...b.info }, positions: b.positions.map((p) => ({ ...p })), prices: Object.fromEntries(names.map((k) => [k, [b.px[k], b.px[k] + sp(k)]])) }; },
    async getAccountInfo() { return { ...b.info }; }, async getPositions() { return b.positions.map((p) => ({ ...p })); }, async getDeals() { return b.deals; }, async getCandles() { return []; },
    async getSymbolSpec(id, k) { return { symbol: k, digits: PAIRS[k][3], tickSize: PAIRS[k][1], point: PAIRS[k][1], contractSize: PAIRS[k][2], minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, tradeMode: 'SYMBOL_TRADE_MODE_FULL', stopsLevel: 0 }; },
    async getPrice(id, k) { return { symbol: k, bid: b.px[k], ask: b.px[k] + sp(k), spread: sp(k), lossTickValue: 1, profitTickValue: 1, marginPerLot: 200 }; },
    async placeOrder(id, o) { b.orders.push(o); if (b.refuse) throw Object.assign(new Error('No money'), { numericCode: 10019 }); const p = { id: 'P' + (++b.n), symbol: o.symbol, side: o.side, volume: o.volume, openPrice: o.side === 'buy' ? b.px[o.symbol] + sp(o.symbol) : b.px[o.symbol], stopLoss: null, takeProfit: null, profit: 0, clientId: o.clientId }; b.positions.push(p); b.deals.push({ id: 'i' + p.id, positionId: p.id, symbol: p.symbol, type: 'DEAL_TYPE_BUY', entryType: 'DEAL_ENTRY_IN', volume: p.volume, price: p.openPrice, profit: 0, commission: 0, swap: 0, time: new Date(b.clock.t).toISOString() }); if (b.lose) throw Object.assign(new Error('timed out'), { code: 'timeout' }); return { orderId: p.id, positionId: p.id }; },
    async closePosition(id, pid) { const p = b.positions.find((q) => q.id === pid); if (!p) throw Object.assign(new Error('position not found'), { numericCode: 10036 }); if (b.keep) throw Object.assign(new Error('timed out'), { code: 'timeout' }); b.positions = b.positions.filter((q) => q !== p); b.closes.push(p); b.deals.push({ id: 'o' + pid, positionId: pid, symbol: p.symbol, type: 'DEAL_TYPE_SELL', entryType: 'DEAL_ENTRY_OUT', volume: p.volume, price: b.px[p.symbol], profit: val(p, b.px[p.symbol]), commission: 0, swap: 0, time: new Date(b.clock.t).toISOString(), reason: 'DEAL_REASON_EXPERT' }); return {}; },
  }); b.remove = async () => {}; return b;
}
async function world({ styles, bs = {}, info = {}, news = () => ({ blocked: false, currencies: ['EUR', 'USD'] }), s = {}, broker = market() } = {}) {
  for (const n of ['users', 'brokerAccounts', 'botTrades', 'botState', 'botActivity']) await db.collection(n).deleteMany({}); Object.assign(broker.info, info);
  const userId = String(new ObjectId()); await db.collection('users').insertOne({ _id: new ObjectId(userId), name: 'R', subscriptionUntil: new Date(Date.UTC(2099, 0, 1)) }); const clock = { t: T0 }; broker.clock = clock;
  const mapping = Object.fromEntries(Object.keys(PAIRS).map((k) => [k, { status: 'mapped', broker: k }]));
  await db.collection('brokerAccounts').insertOne({ userId, status: 'connected', botRunning: true, connectorAccountId: 'own-' + Math.random(), login: '1', server: 'S', info: { ...broker.info }, mapping, botSettings: { mode: 'scalp', symbols: Object.keys(PAIRS), ...bs, ...(styles ? { styles: { scalp: styles } } : {}) } });
  const set = { runnerEnabled: true, runnerAllowReal: false, engineMode: 'day', riskMaxPercent: 2, riskDefaults: { riskPercent: 0.5 }, symbols: null, news: {}, ...s }; const events = [];
  const link = createLink({ getDb: () => db, connector: broker, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({}), symbolNames: Object.keys(PAIRS), now: () => clock.t, publish: () => {}, log: quiet });
  const runner = createRunner({ getDb: () => db, connector: broker, engine: E, calendar: { check: news, eventsForEngine: () => [] }, link, getSettings: async () => set, publish: (ch, ev) => events.push(ev), now: () => clock.t, log: quiet });
  const acc = () => db.collection('brokerAccounts').findOne({ userId }); const look = async (n = 1, size) => { let r; for (let i = 0; i < n; i++) { clock.t += 250; broker.move(size); r = await runner.rapid.look(userId); } return r; };
  return { userId, broker, runner, set, link, clock, acc, look, events, trades: () => db.collection('botTrades').find({ userId }).toArray(), acts: () => db.collection('botActivity').find({ userId }).toArray(), house: async () => runner.cycle(await acc(), set, clock.t) };
}
const most = (ps) => { const n = {}; for (const p of ps) n[p.symbol + p.side] = (n[p.symbol + p.side] || 0) + 1; return n; };
(async () => {
  console.log('— many trades, many pairs, both sides —');
  let w = await world(); let top = 0; let mixed = false; let several = false; let over = false; const seen = new Set();
  for (let i = 0; i < 600; i++) { await w.look(); const ps = w.broker.positions; top = Math.max(top, ps.length); const n = most(ps); for (const p of ps) seen.add(p.symbol); if (n.EURUSDbuy && n.EURUSDsell) mixed = true; if (Object.values(n).some((x) => x >= 2)) several = true; if (Object.values(n).some((x) => x > 3)) over = true; }
  let tr = await w.trades(); const done = tr.filter((x) => x.status === 'closed');
  ck(top >= 8 && seen.size === 3, `many at once, on every pair (${top} at the same time)`); ck(mixed && several && !over, 'buys and sells of one pair together, several on each side, never more than 3');
  ck(w.broker.orders.every((o) => o.stopLoss === undefined && o.takeProfit === undefined && o.clientId), 'no stop-loss and no take-profit is sent, and every order can be recognised');
  ck(done.length > 60 && done.length === w.broker.closes.length, `they are closed and replaced all the time (${done.length} in two and a half minutes)`);
  ck(['scalp_win', 'scalp_cut'].every((c) => done.some((x) => x.closeCode === c)), 'winners are taken, losers are cut'); ck(w.broker.orders.every((o) => o.volume >= 0.01) && done.every((x) => x.riskAmount < 15), 'automatic lots are small');
  const per = (await w.trades()).map((x) => x.openedAt).sort((a, b) => a - b); ck(per.every((t, i) => !per[i + 21] || per[i + 21] - t >= 9500) && per.every((t, i) => !i || t - per[i - 1] < 15000), 'at most 20 new trades in 10 seconds, and never a long pause');
  await w.house(); tr = await w.trades(); ck(tr.filter((x) => x.status === 'closed').every((x) => typeof x.profit === 'number'), 'the usual round reads what each one earned'); ck((await w.acts()).length < 5, 'without a line for every trade'); const before = w.broker.positions.length; await w.house(); ck(w.broker.positions.length === before, 'and leaves the open ones alone');
  w.clock.t += 5 * 60000; await w.look(); ck((await w.acts()).some((x) => x.code === 'scalp_sum' && /trades closed in 5 minutes/.test(x.message)), 'every five minutes one line says how it went');
  const v = (await w.runner.decisionsOf(w.userId)).rapid; ck(v && v.open === w.broker.positions.length && v.pairs, 'the page is told how many are open on each pair');

  console.log('— nothing stays open alone —');
  await w.link.stopBot(w.userId, 'user'); let r = await w.look(); ck(w.broker.positions.length === 0 && (await w.trades()).every((x) => x.status !== 'open'), 'Stop closes all of them at once'); await w.look(26); r = await w.look(); ck(r === 'done', 'then the loop ends');
  w = await world(); await w.look(20); ck(w.broker.positions.length > 0, 'open again'); await db.collection('brokerAccounts').updateOne({ userId: w.userId }, { $set: { 'botSettings.mode': 'day' } }); const a1 = await w.acc(); if (a1.botSettings.mode !== 'day') await db.collection('brokerAccounts').updateOne({ userId: w.userId }, { $set: { botSettings: { ...a1.botSettings, mode: 'day' } } }); await w.look(); ck(w.broker.positions.length === 0, 'another style closes them too');
  w = await world(); await w.look(20); w.set.runnerEnabled = false; ck((await w.runner.rapid.users([], w.set)).has(w.userId), 'after a restart with the engine off they are still found'); w.runner.rapid._mem.clear(); await w.look(); ck(w.broker.positions.length === 0, 'and closed');
  w = await world(); await w.look(20); await db.collection('users').updateOne({ _id: new ObjectId(w.userId) }, { $set: { subscriptionUntil: new Date(T0 - 1) } }); w.clock.t += 31000; await w.look(); ck(w.broker.positions.length === 0, 'a plan that ended closes them');
  w = await world({ styles: { rapid: true, seconds: 5 } }); await w.look(8, 0.01); const n0 = w.broker.positions.map((p) => p.id); w.clock.t += 5000; await w.look(6, 0.01); ck(n0.length && !w.broker.positions.some((p) => n0.includes(p.id)), 'a trade that goes nowhere is closed when its time is up');

  console.log('— the person\'s own numbers —');
  w = await world({ styles: { rapid: true, buys: 2, sells: 0, lots: 0.05 } }); await w.look(60); ck(w.broker.orders.length && w.broker.orders.every((o) => o.side === 'buy' && o.volume === 0.05) && Object.values(most(w.broker.positions)).every((x) => x <= 2), 'two buys, no sells, own lots');
  w = await world({ styles: { buys: 1, sells: 1 } }); await w.look(60); ck(Object.values(most(w.broker.positions)).some((x) => x > 1), 'numbers saved for the old scalping do not hold it back');
  w = await world({ bs: { maxLoss: 5 } }); await w.look(20); await w.house(); w.broker.info.equity = 94000; await w.house(); ck((await w.acc()).botRunning === false && w.broker.positions.length === 0, 'the loss limit closes everything and stops the bot');

  console.log('— when it must hold back —');
  w = await world(); await w.look(20); { const n = w.broker.positions.length; w.broker.getPrice = async () => { throw Object.assign(new Error('no price yet'), { code: 'market_closed' }); }; w.clock.t += 61000; await w.look(12); const left = new Set(w.broker.positions.map((p) => p.id)); ck(n > 0 && (await w.trades()).filter((x) => x.openedAt < w.clock.t - 61000 && x.status === 'open').length === 0, `no answer about a pair: open trades are closed all the same (${n} before, ${left.size} now)`); }
  w = await world({ styles: { rapid: true, seconds: 5 } }); w.broker.wide = 0; await w.look(8, 0.01); { const n0 = w.broker.positions.map((p) => p.id); w.clock.t += 5000; await w.look(6, 0.01); ck(n0.length > 0 && !w.broker.positions.some((p) => n0.includes(p.id)), 'an account without any spread: trades are closed when their time is up'); }
  { const real = w.broker.pulse; w.broker.pulse = async (...a) => { w.clock.t += 20000; return real(...a); }; await w.look(1); w.clock.t += 9000; ck(w.runner.rapid.view(w.userId).slow === true, 'MT5 not answering for a while is shown'); w.broker.pulse = real; await w.look(1); ck(w.runner.rapid.view(w.userId).slow === false, 'and gone when it does'); }
  w = await world({ news: (x) => ({ blocked: x === 'XAUUSD', currencies: ['USD'] }) }); await w.look(40); ck(w.broker.orders.length && w.broker.orders.every((o) => o.symbol !== 'XAUUSD') && w.runner.rapid.view(w.userId).pairs.XAUUSD.why === 'news_pause', 'big news: that pair waits, the others go on');
  w = await world(); await w.look(100); w.broker.wide = 5; const k = w.broker.orders.length; await w.look(3); ck(w.broker.orders.length === k, 'a spread five times as wide as usual: nothing new');
  w = await world(); w.broker.refuse = true; await w.look(10); ck(w.broker.orders.length === 3 && (await w.trades()).every((x) => x.status === 'failed') && (await w.acc()).lastTradeError.title === 'Insufficient margin', 'refused: the reason is shown and that pair rests, no hammering');
  w = await world({ info: { freeMargin: 51000 } }); w.broker.getPrice = (async (f, id, x) => ({ ...(await f(id, x)), marginPerLot: 1e6 })).bind(null, w.broker.getPrice); await w.look(20); ck(w.broker.orders.length === 0, 'half of the account stays free as margin');
  w = await world(); w.clock.t = Date.UTC(2026, 11, 26, 12); await w.look(20); ck(w.broker.orders.length === 0, 'weekend: nothing');

  console.log('— years of scalps, and leaving —');
  w = await world(); await w.look(400); await w.house(); const st = require('./trade-stats'); const was = st.totals(await w.trades()); const g0 = E.growthOf({ closed: (await w.trades()).filter((x) => x.status === 'closed').map((x) => ({ profit: x.profit, closedAt: x.closedAt })), balance: 1e5, now: w.clock.t });
  await w.runner.rapid.fold(w.userId, 20); await w.runner.rapid.fold(w.userId, 10); tr = await w.trades(); const is = st.totals(tr); ck(tr.length < 60 && ['closed', 'wins', 'losses', 'winRate', 'closedProfit', 'avgWin', 'avgLoss'].every((x) => Math.abs(was[x] - is[x]) < 0.02), `old scalps become a few rows, the totals stay the same (${was.closed} trades in ${tr.length} rows)`);
  const g1 = E.growthOf({ closed: tr.filter((x) => x.status === 'closed').map((x) => ({ profit: x.profit, trades: x.folded || 1, closedAt: x.closedAt })), balance: 1e5, now: w.clock.t }); ck(g1.trades === g0.trades && Math.abs(g1.gain - g0.gain) < 0.02 && g1.best <= g0.best + 0.02, 'and the growth figures do not invent a peak'); ck((await w.runner.tradesOf(w.userId)).every((x) => x.symbol && x.entry), 'the list shows single trades only');
  ck(w.broker.positions.length > 0, 'trades are open'); w.link.beforeLeave = (u) => w.runner.rapid.flush(u); await w.link.disconnect(w.userId); ck(w.broker.positions.length === 0 && !(await w.acc()), 'unlinking the account closes them first');

  console.log('— a bad line —');
  w = await world(); w.broker.lose = true; for (let i = 0; i < 6; i++) await w.look().catch(() => {}); w.broker.lose = false; const sent = w.broker.orders.length; await w.look(1); tr = await w.trades(); ck(sent >= 1 && tr.filter((x) => x.status === 'pending').length === 0 && new Set(w.broker.orders.map((o) => o.clientId)).size === w.broker.orders.length, 'an order whose answer was lost is recognised at the broker, not sent twice');
  w = await world(); await w.look(20); w.broker.keep = true; for (let i = 0; i < 300 && !(await w.trades()).some((x) => 0); i++) await w.look().catch(() => {}); w.broker.keep = false; w.clock.t += 61000; await w.look(12); ck(w.broker.closes.length > 0, 'a close that got no answer is tried again');
  w = await world(); await w.look(8); { const hide = w.broker.positions.splice(0); await w.look(14); const held = w.broker.positions.length; w.broker.positions.push(...hide); await w.look(20); await w.link.stopBot(w.userId, 'user'); await w.look(20); ck(held > 0 && w.broker.positions.length === 0 && (await w.trades()).every((x) => x.status !== 'open'), 'trades that the terminal hid for some seconds are picked up again, none is left open alone'); }
  w = await world(); await w.look(20); w.broker.down = true; const e = await w.look().catch((x) => x); ck(e.code === 'connection_lost' && !(await w.trades()).some((x) => x.status === 'closed' && !x.closeCode), 'no connection: nothing is guessed');

  console.log('— who gets it —');
  const s = w.set; const A = (o, b = {}) => ({ connectorAccountId: 'own-z', info: { accountType: 'demo' }, ...o, botSettings: { mode: 'scalp', ...b } }); const on = w.runner.rapid.on;
  ck(on(A({}), s) && !on(A({ info: { accountType: 'real' } }), s) && !on(A({}, { free: false }), s) && !on(A({}, { mode: 'day' }), s) && !on(A({ info: {} }), s) && !on(A({ connectorAccountId: 'meta' }), s), 'only Scalping, only on a demo without limits, never on a real account');
  w = await world({ info: { hedging: false } }); await w.look(3); ck(w.broker.orders.length === 0 && !w.runner.rapid.on(await w.acc(), s), 'an account that cannot hold both sides goes back to the usual Scalping');
  w = await world(); w.broker.pulse = async () => { throw Object.assign(new Error('unknown command'), { code: 'unknown' }); }; r = await w.look(); ck(r === 'done' && !w.runner.rapid.on(await w.acc(), s), 'so does one whose MT5 link is too old or is not ours');

  console.log('— the loop itself —');
  w = await world(); w.clock.t = Date.now(); const tm = setInterval(() => { w.clock.t = Date.now(); w.broker.move(); }, 20); w.runner.start(); w.runner.visit(w.userId, { again: true }); await new Promise((x) => setTimeout(x, 2600)); const looked = w.broker.pulses; const some = w.broker.orders.length; ck(looked >= 8 && (some >= 4 || new Date().getUTCDay() % 6 === 0), `it looks several times a second by itself (${looked} looks, ${some} orders in 2.6 seconds)`);
  await w.link.stopBot(w.userId, 'user'); await new Promise((x) => setTimeout(x, 700)); ck(w.broker.positions.length === 0 && !(await w.trades()).some((x) => x.status === 'open'), 'and has closed everything within a second of Stop'); w.runner.stop(); clearInterval(tm);
  console.log(bad ? `\n${bad} FAILED` : '\nall rapid scalping checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ', e.stack); process.exit(1); });

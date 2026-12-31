#!/usr/bin/env node
/** Chart data: real candles from the user's own broker (or the owner's price source), cached, and nothing private leaves. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { startFake } = require('./metaapi-fake.testlib');
const { createMetaApiConnector } = require('./metaapi-connector');
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb(); stubDb(db);
const { createCharts, dayLine } = require('./charts');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const err = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
const quiet = { info() {}, warn() {}, error() {} };
(async () => {
  const day = Date.UTC(2026, 4, 5); const q = 900e3;
  const L = dayLine([{ time: day - 2 * q, open: 1, close: 1.5 }, { time: day - q, open: 1.5, close: 2 }, { time: day, open: 2, close: 2.1 }, { time: day + q, open: 2.1, close: 2.2 }]);
  ck(L.base === 2 && L.price === 2.2 && L.change === 10 && JSON.stringify(L.points) === '[[0,2.1],[1,2.2]]', 'the day line starts at midnight UTC and the change is measured from the previous close');
  ck(dayLine([]) === null, 'no candles, no line (never an invented one)');

  const f = await startFake(); f.st.candleGen = true; let clock = Date.now(); let settings = {};
  const connector = createMetaApiConnector({ token: f.token, hosts: f.hosts, sleep: async () => {}, log: quiet });
  const acc = async (login) => { const r = await connector.connect({ login, password: 'Pw#1', server: 'Pretend-Server', names: ['XAUUSD', 'EURUSD'] }); return r.accountId; };
  const symbols = [{ name: 'XAUUSD', label: 'Gold', kind: 'metal' }, { name: 'EURUSD', label: 'Euro', kind: 'forex' }, { name: 'US30', label: 'Dow', kind: 'index' }];
  const row = async (userId, login, extra = {}) => db.collection('brokerAccounts').insertOne({ userId, login, status: 'connected', connectorAccountId: await acc(login), info: { balance: 987654, name: 'Private Person' }, symbols: [{ symbol: 'XAUUSDm' }, { symbol: 'EURUSD' }], mapping: { XAUUSD: { status: 'mapped', broker: 'XAUUSDm' }, EURUSD: { status: 'mapped', broker: 'EURUSD' }, US30: { status: 'missing' } }, ...extra });
  await row('own', '11112222'); await row('feeder', '33334444');
  const ch = createCharts({ getDb: () => db, connector, getSettings: async () => settings, symbols: async () => symbols, now: () => clock });
  const candleReqs = () => f.st.requests.filter((x) => /candles$/.test(x.p)).length;

  const a = await ch.list('own'); const gold = a.items[0];
  ck(a.source === 'own' && a.items.length === 3 && gold.price > 2000 && gold.points.length >= 1 && typeof gold.change === 'number' && gold.digits === 2, 'the list has price, day change, digits and the small line from the user\'s own broker');
  ck(a.items[2].missing === true && a.items[2].price === null, 'a pair the broker does not offer is listed without a price');
  const n0 = candleReqs(); await Promise.all(Array.from({ length: 20 }, () => ch.list('own'))); ck(candleReqs() === n0, 'twenty open pages cost no extra request while the answer is fresh');
  clock += 25000; await Promise.all(Array.from({ length: 20 }, () => ch.list('own'))); ck(candleReqs() === n0 + 2, 'then one new request per pair, shared by all');

  await row('two', '55556666', { mapping: { XAUUSD: { status: 'mapped', broker: 'XAUUSDm' }, EURUSD: { status: 'ambiguous', broker: null, candidates: ['EURUSD', 'EURUSDm'] }, US30: { status: 'missing' } } });
  ck((await ch.list('two')).items[1].price > 0, 'a pair with two contracts at the broker still has its chart before the user chose one');

  const none = await ch.list('stranger'); ck(none.source === 'none' && none.items.length === 3 && none.items.every((x) => x.price === null && !x.points.length), 'without a linked account the pairs are shown with no prices at all');
  let e = await err(() => ch.candles('stranger', { symbol: 'XAUUSD', tf: 'H1' })); ck(e && e.http === 409, 'and a chart asks to connect MT5');
  settings = { chartsFeedLogin: '33334444' };
  const feed = await ch.list('stranger'); ck(feed.source === 'feed' && feed.items[0].price > 2000 && !/33334444|Private|987654/.test(JSON.stringify(feed)), 'with a price source chosen by the owner they see live prices, and nothing about that account');

  const c = await ch.candles('own', { symbol: 'XAUUSD', tf: 'H4' }); const t = c.candles.map((x) => x[0]);
  ck(c.candles.length === 300 && t.every((x, i) => !i || x > t[i - 1]) && c.candles.every(([, o, h, l, cl]) => h >= Math.max(o, cl) && l <= Math.min(o, cl)), 'candles come oldest first with a sane open, high, low, close');
  const older = await ch.candles('own', { symbol: 'XAUUSD', tf: 'H4', before: t[0] }); ck(older.candles.length > 200 && older.candles[older.candles.length - 1][0] < t[0], 'older candles load when you scroll back, without overlap');
  ck((await err(() => ch.candles('own', { symbol: 'XAUUSD', tf: 'M7' }))).http === 400 && (await err(() => ch.candles('own', { symbol: '../x', tf: 'H1' }))).http === 400 && (await err(() => ch.candles('own', { symbol: 'US30', tf: 'H1' }))).http === 404, 'unknown frames and pairs are refused');
  const p = await ch.price('own', 'EURUSD'); ck(p.ask > p.bid && p.bid > 0, 'the live bid and ask are read');
  f.st.failNext = { status: 503 }; clock += 25000; const st = await ch.list('own'); ck(st.items[0].price !== null && st.items[1].price !== null, 'a short broker problem keeps the last prices on screen');
  {   // our own MT5 server has no request limits: fresher prices, still shared by every open page
    let n = 0; let t1 = Date.now(); const con = { getPrice: async () => { n += 1; return { bid: n, ask: n + 1, time: t1 }; }, getSymbolSpec: async () => ({ digits: 2 }) };
    await db.collection('brokerAccounts').insertOne({ userId: 'mine', status: 'connected', connectorAccountId: 'own-0123456789abcdef', mapping: { XAUUSD: { status: 'mapped', broker: 'XAUUSDm' } } });
    await db.collection('brokerAccounts').insertOne({ userId: 'cloud', status: 'connected', connectorAccountId: 'meta-1', mapping: { XAUUSD: { status: 'mapped', broker: 'XAUUSDm' } } });
    const c1 = createCharts({ getDb: () => db, connector: con, getSettings: async () => ({}), symbols: async () => symbols, now: () => t1 }); const many = (u) => Promise.all(Array.from({ length: 20 }, () => c1.price(u, 'XAUUSD')));
    for (let i = 0; i < 5; i += 1) { await many('mine'); t1 += 1000; } ck(n === 5, 'on our own server the price is new every second, with one request for all open pages');
    n = 0; for (let i = 0; i < 6; i += 1) { await many('cloud'); t1 += 1000; } ck(n === 3, 'a paid service is still asked at most every two seconds');
  }
  await f.close();
  console.log(bad ? bad + ' check(s) failed' : 'all chart checks pass'); process.exit(bad ? 1 : 0);
})();

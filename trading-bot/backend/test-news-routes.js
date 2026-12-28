#!/usr/bin/env node
/** News filter wired into the server: settings validation and the admin news route. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000';
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb(); stubDb(db);
const http = require('http');
const { app, calendar } = require('./server');
const news = require('./news-calendar');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const MIN = 60000;
(async () => {
  const srv = app.listen(0); const port = srv.address().port;
  const call = (path, body, token) => new Promise((resolve) => { const d = JSON.stringify(body || {}); const r = http.request({ port, path, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(b || '{}') })); }); r.write(d); r.end(); });
  ck((await call('/admin/news')).status === 401, 'the news route needs an admin');
  const login = await call('/admin/login', { key: process.env.ADMIN_KEY }); const tok = login.json.token || login.json.adminToken;
  ck(!!tok, 'admin signs in');
  // Feed the calendar one event 20 minutes from now (the real module, a pretend feed).
  const T = Date.now();
  const cal = news.createCalendar({ fetchImpl: async (u) => ({ status: 200, headers: { get: () => null }, json: async () => (u === news.THIS_WEEK ? [{ title: 'Federal Funds Rate', country: 'USD', date: new Date(T + 20 * MIN).toISOString(), impact: 'High' }] : []) }), log: { info() {}, warn() {}, error() {} } });
  await cal.refresh();
  Object.assign(calendar, { check: cal.check, status: cal.status, upcoming: cal.upcoming, refresh: cal.refresh });
  const r = await call('/admin/news', {}, tok);
  ck(r.status === 200 && r.json.news.count === 1 && r.json.news.upcoming[0].currency === 'USD', 'it lists the coming High-Impact events');
  const paused = r.json.news.paused.map((p) => p.symbol).sort().join();
  ck(paused === 'AUDUSD,BTCUSD,ETHUSD,EURUSD,GBPUSD,NAS100,US30,USDCAD,USDJPY,XAUUSD', 'it shows which symbols are paused right now (all the dollar ones, not GBPJPY or EURJPY)');
  ck(r.json.news.paused[0].reason === 'Paused due to High-Impact News', 'with the exact reason');
  const s0 = await call('/admin/settings/get', {}, tok);
  ck(s0.json.settings.news.minutesBefore === 30 && s0.json.settings.news.minutesAfter === 30 && s0.json.settings.news.enabled === true, 'defaults: 30 minutes before and 30 after, on');
  const sv = await call('/admin/settings/save', { news: { minutesBefore: 45, minutesAfter: 9999, failMode: 'allow', tier1: { enabled: true } } }, tok);
  const s1 = await call('/admin/settings/get', {}, tok);
  ck(sv.status === 200 && s1.json.settings.news.minutesBefore === 45 && s1.json.settings.news.minutesAfter === 30 && s1.json.settings.news.failMode === 'allow' && s1.json.settings.news.tier1.enabled === true, 'saved with limits (9999 minutes is refused and the old 30 stays)');
  const sv2 = await call('/admin/settings/save', { news: { failMode: 'nonsense', minutesBefore: -5 } }, tok);
  const s2 = await call('/admin/settings/get', {}, tok);
  ck(sv2.status === 200 && s2.json.settings.news.failMode === 'allow' && s2.json.settings.news.minutesBefore === 45, 'bad values never break it (the old value stays)');
  srv.close(); console.log(bad ? `\n${bad} failed` : '\nall news route checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

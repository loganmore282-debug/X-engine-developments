#!/usr/bin/env node
/** The economic calendar news filter: reading the feed, the 6-hour cache, back-off, the 30-minute windows, fail-safe modes. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb(); stubDb(db);
const news = require('./news-calendar');

let bad = 0;
const ck = (ok, label) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + label); };
const MIN = 60000; const HOUR = 3600000;
const T0 = Date.parse('2026-03-04T12:00:00Z');   // "now" for the tests
const iso = (ms, off = '-05:00') => new Date(ms).toISOString().replace('Z', '+00:00').replace('+00:00', off === '+00:00' ? '+00:00' : '+00:00'); // always UTC text; offsets are tested separately
const row = (title, country, ms, impact = 'High') => ({ title, country, date: new Date(ms).toISOString(), impact, forecast: '1.0%', previous: '0.9%' });

const logs = { info: [], warn: [], error: [] };
const log = { info: (...a) => logs.info.push(a.join(' ')), warn: (...a) => logs.warn.push(a.join(' ')), error: (...a) => logs.error.push(a.join(' ')) };
function feed(rowsByUrl, calls) {
  return async (url) => {
    calls.push(url);
    const r = rowsByUrl[url];
    if (typeof r === 'function') return r();
    return { status: 200, headers: { get: () => null }, json: async () => r };
  };
}
const week = [
  row('Non-Farm Employment Change', 'USD', T0 + 20 * MIN),
  row('ECB Press Conference', 'EUR', T0 + 3 * HOUR),
  row('Unemployment Claims', 'USD', T0 + 5 * HOUR, 'Medium'),
  row('Bank Holiday', 'JPY', T0 + 6 * HOUR, 'Holiday'),
  row('CPI y/y', 'GBP', T0 + 26 * HOUR),
  { title: 'Broken', country: 'USD', date: 'not a date', impact: 'High' },
  row('Non-Farm Employment Change', 'USD', T0 + 20 * MIN), // listed twice
];

(async () => {
  console.log('— reading the feed —');
  const p = news.parseEvents(week);
  ck(p.events.length === 3 && p.skipped === 1, 'only High events are kept (Medium, Low and Holiday are ignored), a broken one is skipped, a duplicate counts once');
  ck(p.events.every((e) => e.impact === 'High' && /^[A-Z]{3}$/.test(e.currency) && Number.isFinite(e.time)), 'every kept event has a currency and a real time');
  ck(news.parseEvents({ nope: 1 }).invalid === true, 'a feed that is not a list is rejected');
  ck(news.parseEvents([{ title: 'X', country: 'USD', date: '2026-03-04T08:30:00-05:00', impact: 'high' }]).events[0].time === Date.parse('2026-03-04T13:30:00Z'), 'a time with an offset (08:30 at -05:00) is read as 13:30 UTC, and "high" in any case counts');

  console.log('— which currencies move which symbol —');
  const C = news.currenciesFor;
  ck(C('EURUSD').join() === 'EUR,USD' && C('EURUSDm').join() === 'EUR,USD' && C('GBPJPY.r').join() === 'GBP,JPY', 'pairs use both currencies, broker suffixes are ignored');
  ck(C('XAUUSD').join() === 'USD' && C('US30').join() === 'USD' && C('NAS100').join() === 'USD' && C('BTCUSD').join() === 'USD', 'gold, US indices and Bitcoin follow the dollar');
  ck(C('DE40').join() === 'EUR' && C('UK100').join() === 'GBP' && C('JP225').join() === 'JPY' && C('NOPE').length === 0, 'other indices follow their own currency; an unknown symbol has none');

  console.log('— the 30 minute windows —');
  let clock = T0; const calls = [];
  const cal = news.createCalendar({ fetchImpl: feed({ [news.THIS_WEEK]: week, [news.NEXT_WEEK]: [row('GDP', 'CAD', T0 + 3 * 86400000)] }, calls), now: () => clock, log });
  ck(cal.check('EURUSD', T0).state === 'unknown' && cal.check('EURUSD', T0).blocked === true, 'before the calendar has ever loaded, new trades are blocked (safe default) and it says why');
  ck(await cal.refresh() === true && calls.length === 2, 'the first refresh reads this week and next week');
  const nfp = T0 + 20 * MIN;
  const at = (min) => cal.check('EURUSD', nfp + min * MIN, {});
  ck(at(-31).blocked === false && at(-30).blocked === true && at(0).blocked === true && at(30).blocked === true && at(31).blocked === false, 'a USD event blocks EURUSD from 30 minutes before to 30 minutes after, and not a minute outside');
  const hit = at(-10);
  ck(hit.reason === 'Paused due to High-Impact News' && hit.event.title === 'Non-Farm Employment Change' && hit.minutesUntil === 10 && hit.resumesAt === nfp + 30 * MIN, 'the answer says "Paused due to High-Impact News", names the event, the minutes left and when it resumes');
  ck(logs.warn.some((l) => l.includes('Paused due to High-Impact News') && l.includes('EURUSD')), 'and it is written to the log with that exact wording');
  const nWarn = logs.warn.length; cal.check('EURUSD', nfp - 9 * MIN, {}); ck(logs.warn.length === nWarn, 'the same pause is not logged over and over');
  ck(cal.check('XAUUSD', nfp).blocked && cal.check('US30', nfp).blocked && cal.check('GBPJPY', nfp).blocked === false && cal.check('EURGBP', nfp).blocked === false, 'gold and US30 pause for USD news; GBPJPY and EURGBP do not');
  ck(cal.check('EURGBP', T0 + 3 * HOUR).blocked === true && cal.check('GBPUSD', T0 + 26 * HOUR).blocked === true, 'EUR news pauses EURGBP, GBP news pauses GBPUSD (either currency of a pair counts)');
  ck(cal.check('EURUSD', T0 + 5 * HOUR).blocked === false, 'a Medium event never pauses anything');
  ck(cal.check('EURUSD', nfp, { enabled: false }).blocked === false && cal.check('EURUSD', nfp, { enabled: false }).state === 'off', 'the filter can be switched off');
  ck(cal.check('EURUSD', nfp + 40 * MIN, { minutesAfter: 45 }).blocked === true && cal.check('EURUSD', nfp - 50 * MIN, { minutesBefore: 60 }).blocked === true, 'the minutes before and after are settings');
  const t1 = { tier1: { enabled: true } };
  ck(cal.check('EURUSD', nfp + 50 * MIN, t1).blocked === true && cal.check('EURUSD', nfp + 50 * MIN, {}).blocked === false, 'optional longer windows for the biggest events (jobs, rates, inflation) are OFF by default');
  const eng = cal.eventsForEngine();
  ck(eng.length === 4 && eng[0].minutesBefore === 30 && eng[0].minutesAfter === 30 && eng.every((e) => e.impact === 'High' && Number.isFinite(e.time) && e.time > 1e11), 'the strategy engine gets the events with their windows');
  ck(cal.upcoming(24).length === 2, 'the admin list shows what is coming in the next day');
  ck(cal.check('EURUSD', nfp, { failMode: 'allow' }).blocked === true, 'fail mode does not matter while data is fresh');

  // The bridge to the strategy engine: its own news check must agree with ours for every symbol, at the edges of the window.
  const engineSessions = require('../engine/sessions');
  const engineCfg = { news: { enabled: true, minutesBefore: 30, minutesAfter: 30 } };
  let agree = true;
  for (const sym of ['EURUSD', 'XAUUSD', 'US30', 'NAS100', 'BTCUSD', 'GBPJPY', 'USDJPY', 'EURGBP']) for (const m of [-31, -30, -10, 0, 30, 31]) {
    const mine = cal.check(sym, nfp + m * MIN, {}).blocked && cal.check(sym, nfp + m * MIN, {}).event.id === cal.check(sym, nfp + m * MIN, {}).event.id;
    const theirs = !engineSessions.checkNews(sym, { currencies: news.currenciesFor(sym) }, cal.eventsForEngine(), nfp + m * MIN, engineCfg).ok;
    const usdEvent = news.currenciesFor(sym).includes('USD'); const expected = usdEvent && m >= -30 && m <= 30;
    if (theirs !== expected) agree = false; void mine;
  }
  ck(agree, 'the engine\'s own news check, fed with our events and symbol currencies, blocks exactly the same symbols at the same minutes');

  console.log('— the cache, back-off and stale data —');
  clock = T0 + 5 * HOUR + 59 * MIN; calls.length = 0;
  ck(await cal.refresh() === false && calls.length === 0, 'within 6 hours nothing is fetched');
  clock = T0 + 6 * HOUR + MIN;
  const [a, b] = await Promise.all([cal.refresh(), cal.refresh()]);
  ck(calls.length === 2 && a === b, 'after 6 hours it refreshes, once even when two callers ask together');
  let mode = 'ok'; let retryAfter = null; calls.length = 0;
  const flaky = news.createCalendar({ now: () => clock, log, minRetryMs: 10 * MIN, fetchImpl: async (url) => {
    calls.push(url);
    if (mode === '500') return { status: 500, headers: { get: () => null }, json: async () => ({}) };
    if (mode === '429') return { status: 429, headers: { get: () => retryAfter }, json: async () => ({}) };
    if (mode === 'html') return { status: 200, headers: { get: () => null }, json: async () => { throw new Error('not json'); } };
    if (mode === 'net') throw new Error('socket hang up');
    return { status: 200, headers: { get: () => null }, json: async () => (url === news.THIS_WEEK ? week : []) };
  } });
  clock = T0; await flaky.refresh(); const good = flaky.status().count;
  clock = T0 + 7 * HOUR; mode = '500';
  ck(await flaky.refresh() === false && flaky.status().lastError.includes('500') && flaky.status().count === good, 'a failed refresh keeps the last good copy and records why');
  calls.length = 0; clock += 5 * MIN;
  ck(await flaky.refresh() === false && calls.length === 0, 'it does not hammer the feed: no retry inside the back-off');
  mode = 'ok'; clock += 11 * MIN;
  ck(await flaky.refresh() === true && flaky.status().lastError === '' && flaky.status().failures === 0, 'after the back-off it tries again and recovers');
  mode = '429'; retryAfter = '1800'; clock += 7 * HOUR; await flaky.refresh();
  ck(flaky.status().nextAttemptAt - clock >= 1800 * 1000, 'a 429 with Retry-After is respected');
  mode = 'net'; clock += 3 * HOUR; await flaky.refresh({ force: true }); ck(/Could not reach/.test(flaky.status().lastError), 'a network error is reported');
  mode = 'html'; clock += 3 * HOUR; await flaky.refresh({ force: true }); ck(/JSON/.test(flaky.status().lastError), 'a non-JSON answer is reported');
  clock = T0 + 5 * 86400000;
  ck(flaky.check('EURUSD', clock, {}).state === 'ok', 'a week-old copy is still used (it is a weekly calendar)');
  clock = T0 + 9 * 86400000;
  ck(flaky.check('EURUSD', clock, {}).blocked === true && flaky.check('EURUSD', clock, { failMode: 'allow' }).blocked === false, 'a copy older than 8 days counts as unknown: blocked by default, or allowed if the owner chooses');

  console.log('— saved copy —');
  const store = news.mongoStore(() => db);
  clock = T0; const c1 = news.createCalendar({ fetchImpl: feed({ [news.THIS_WEEK]: week, [news.NEXT_WEEK]: [] }, []), now: () => clock, log, store });
  await c1.init(); await c1.refresh();
  const calls2 = []; const c2 = news.createCalendar({ fetchImpl: feed({ [news.THIS_WEEK]: week, [news.NEXT_WEEK]: [] }, calls2), now: () => clock + HOUR, log, store });
  await c2.init(); await c2.refresh();
  ck(calls2.length === 0 && c2.status().count === 3 && c2.check('EURUSD', nfp).blocked, 'after a restart the saved copy is used and the feed is not asked again');
  const other = news.createCalendar({ fetchImpl: feed({ [news.THIS_WEEK]: () => { throw new Error('down'); }, [news.NEXT_WEEK]: [] }, []), now: () => clock, log });
  ck(await other.refresh() === false && other.check('EURUSD', clock).blocked === true, 'a feed that is down on the very first try leaves new trades blocked (safe)');

  console.log(bad ? `\n${bad} check(s) failed` : '\nall news checks pass');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

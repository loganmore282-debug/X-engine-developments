'use strict';
/** Time filters: trading sessions, rollover, weekend and the news blackout. All times are UTC and passed in. */
const MIN = 60000; const DAY = 86400000;
const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
// [start, end), and a window may run past midnight.
const inWindow = (m, start, end) => { const a = toMin(start); const b = toMin(end); return a < b ? m >= a && m < b : m >= a || m < b; };

function checkSession(now, cfg) {
  const s = cfg.sessions; const m = Math.floor((now % DAY) / MIN); const day = new Date(now).getUTCDay();
  const no = (code, detail) => ({ ok: false, code, detail, active: [] });
  if (!s.enabled) return { ok: true, active: ['any time'], detail: 'session filter is off' };
  // Liquidity disappears around rollover and spreads jump, also on instruments that trade around the clock.
  if (inWindow(m, s.rolloverStart, s.rolloverEnd)) return no('rollover', `rollover hour (${s.rolloverStart} to ${s.rolloverEnd} UTC)`);
  if (s.always) return { ok: true, active: ['24/7'], detail: 'symbol trades around the clock' };
  if (day === 0 || day === 6) return no('weekend', 'weekend');
  if (day === 5 && m >= toMin(s.fridayCutoff)) return no('friday_cutoff', `no new trades after ${s.fridayCutoff} UTC on Friday`);
  const active = s.windows.filter((w) => inWindow(m, w.start, w.end)).map((w) => w.name);
  return active.length ? { ok: true, active, detail: active.join(' and ') } : no('off_session', 'outside the trading sessions');
}

/** Currencies whose news moves a symbol: from the spec, else read from a six-letter pair, else unknown (null). */
function symbolCurrencies(symbol, spec) {
  if (spec && Array.isArray(spec.currencies) && spec.currencies.length) return spec.currencies.map((c) => String(c).toUpperCase());
  const m = /^(USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD|XAU|XAG|BTC|ETH)(USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD)/.exec(String(symbol).toUpperCase());
  return m ? [m[1], m[2]] : null;
}

/**
 * Is `now` inside the window of a high-impact event for this symbol? Events come from the admin; there is no feed here.
 * event = { time, currency | currencies[] | symbols[], impact, minutesBefore, minutesAfter }.
 * When it cannot be told whether an event concerns the symbol, it counts as concerning it.
 */
function checkNews(symbol, spec, events, now, cfg) {
  if (!cfg.news.enabled || events === undefined || events === null) return { ok: true, active: [], invalid: 0 };
  if (!Array.isArray(events)) return { ok: false, active: [], invalid: 1, detail: 'the news list is not readable' };
  const mine = symbolCurrencies(symbol, spec); const active = []; let invalid = 0; const up = (l) => l.map((x) => String(x).toUpperCase());
  const mins = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  for (const e of events) {
    if (!e || !Number.isFinite(e.time) || e.time < 1e11) { invalid++; continue; }
    if (String(e.impact === undefined ? 'high' : e.impact).toLowerCase() !== 'high') continue;
    if (now < e.time - mins(e.minutesBefore, cfg.news.minutesBefore) * MIN || now > e.time + mins(e.minutesAfter, cfg.news.minutesAfter) * MIN) continue;
    const syms = Array.isArray(e.symbols) ? up(e.symbols) : []; const curs = up([...(Array.isArray(e.currencies) ? e.currencies : []), ...(e.currency ? [e.currency] : [])]);
    const all = (!syms.length && !curs.length) || curs.includes('ALL');
    if (all || syms.includes(String(symbol).toUpperCase()) || (curs.length && (!mine || curs.some((c) => mine.includes(c))))) active.push({ title: String(e.title || 'high-impact news'), time: e.time });
  }
  return { ok: !active.length, active, invalid, detail: active.length ? `news window: ${active.map((a) => a.title).join(', ')}` : '' };
}

const utcDay = (now) => new Date(now).toISOString().slice(0, 10);

module.exports = { checkSession, checkNews, symbolCurrencies, utcDay, inWindow };

'use strict';
// football-data.org (v4): the THIRD live-score service. Only the server talks to it. Free plan: a short list of top competitions, 10 requests a minute and no daily cap;
// scores may be delayed and the minute is usually not given. It answers in its own shape, so everything here turns it into the same plain fixture the other services give:
// { id, date, time (Uganda), league, home, away, s, m, h, a }.
// Written from the public v4 description (header X-Auth-Token, GET /matches?dateFrom&dateTo, matches[].status / score.fullTime / score.regularTime). Their site could not be
// read while this was built, so the Test button in the admin shows exactly what the real service sends.
const BASE = 'https://api.football-data.org/v4';
const UG = 3 * 3600000;

// status + how the game was decided -> the codes the rest of the server already uses. Unknown wording returns '' and is ignored, never guessed.
function status(st, duration) {
  const s = String(st == null ? '' : st).toUpperCase().trim(), d = String(duration == null ? '' : duration).toUpperCase().trim();
  if (s === 'FINISHED') return d === 'PENALTY_SHOOTOUT' ? 'PEN' : d === 'EXTRA_TIME' ? 'AET' : 'FT';
  if (s === 'IN_PLAY' || s === 'LIVE') return 'LIVE'; if (s === 'PAUSED') return 'HT';
  if (s === 'SCHEDULED' || s === 'TIMED') return 'NS'; if (s === 'POSTPONED') return 'PST'; if (s === 'SUSPENDED') return 'SUSP'; if (s === 'CANCELLED' || s === 'CANCELED') return 'CANC'; if (s === 'AWARDED') return 'AWD';
  return '';
}
const pair = o => o && Number.isInteger(o.home) && Number.isInteger(o.away) ? [o.home, o.away] : null;
function ugParts(iso) {
  const t = Date.parse(iso); if (!Number.isFinite(t)) return { date: String(iso || '').slice(0, 10), time: '' };
  const s = new Date(t + UG).toISOString(); return { date: s.slice(0, 10), time: s.slice(11, 16) };
}
function fixture(m) {
  m = m || {}; const sc = m.score || {}, s = status(m.status, sc.duration), p = ugParts(m.utcDate);
  // bets are settled on the 90 minutes: after extra time or penalties the 90-minute score is "regularTime" (fullTime would include extra time / penalties)
  let g = null;
  if (['NS', 'PST', 'CANC', 'AWD', ''].includes(s)) g = null;
  else if (s === 'AET' || s === 'PEN') g = pair(sc.regularTime);
  else g = pair(sc.fullTime);   // while playing, fullTime holds the running score
  const min = Number(m.minute);
  return { id: Number(m.id), date: p.date, time: p.time, league: String((m.competition && m.competition.name) || ''), home: String((m.homeTeam && (m.homeTeam.name || m.homeTeam.shortName)) || ''), away: String((m.awayTeam && (m.awayTeam.name || m.awayTeam.shortName)) || ''),
    s, m: Number.isFinite(min) && min > 0 && min < 200 ? min : null, h: g ? g[0] : null, a: g ? g[1] : null };
}
const paths = (o, pre, out, depth) => { out = out || []; depth = depth || 0; if (o && typeof o === 'object' && !Array.isArray(o) && depth < 3) for (const k of Object.keys(o).slice(0, 30)) { const p = pre ? pre + '.' + k : k; out.push(p); paths(o[k], p, out, depth + 1); } return out; };
const dayShift = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

function client(opts) {
  const key = String(opts.key || ''), base = String(opts.base || BASE).replace(/\/+$/, ''), f = opts.fetch || globalThis.fetch, timeoutMs = opts.timeoutMs || 12000;
  let sample = [], comps = [], perMin = null;
  async function get(path, params) {
    if (opts.onCall) opts.onCall();
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await f(base + path + '?' + new URLSearchParams(params || {}), { headers: { 'X-Auth-Token': key, accept: 'application/json' }, signal: ctl.signal });
      const H = n => r.headers.get(n), left = Number(H('x-requests-available-minute')); if (Number.isFinite(left)) perMin = left;
      const j = await r.json().catch(() => null);
      if (!r.ok) {
        let m = j && (j.message || j.error); if (r.status === 429) { const w = Number(H('x-requestcounter-reset')); m = 'football-data.org: too many requests this minute' + (Number.isFinite(w) && w > 0 ? ', wait ' + w + ' seconds' : '') + '.'; }
        const e = new Error(String(m || 'football-data.org answered HTTP ' + r.status + '.').slice(0, 240)); e.api = true; e.status = r.status; throw e;
      }
      if (j == null || typeof j !== 'object') throw new Error('football-data.org sent an answer I could not read (HTTP ' + r.status + ').');
      return j;
    } catch (e) { if (e.name === 'AbortError') throw new Error('football-data.org did not answer in time.'); throw e; } finally { clearTimeout(t); }
  }
  return {
    // every match it lists for one Uganda day. It filters by UTC date, so the days either side are asked too and then cut to the Uganda day.
    fixturesByDate: async date => {
      const j = await get('/matches', { dateFrom: dayShift(date, -1), dateTo: dayShift(date, 1) }), arr = Array.isArray(j.matches) ? j.matches : [];
      if (arr.length) sample = paths(arr[0]);
      comps = [...new Set(arr.map(m => m && m.competition && m.competition.name).filter(Boolean))].slice(0, 40);
      return arr.map(fixture).filter(x => Number.isFinite(x.id) && x.home && x.away && x.date === date);
    },
    sample: () => sample.slice(), competitions: () => comps.slice(), perMinuteLeft: () => perMin
  };
}
module.exports = { client, fixture, status, BASE };

'use strict';
// Highlightly (sports.highlightly.net): the BACKUP live-score service. Only the server talks to it. It answers in its own shape, so everything
// here turns it into the same plain fixture the main service gives: { id, date, time (Uganda), league, home, away, s, m, h, a }.
const BASE = 'https://sports.highlightly.net';
const UG = 3 * 3600000;

// "Second half" -> '2H' and so on (the codes the rest of the server already uses). Unknown wording returns '' and is ignored, never guessed.
function status(desc) {
  const d = String(desc == null ? '' : desc).toLowerCase().trim(); if (!d) return '';
  if (/postpon/.test(d)) return 'PST'; if (/cancel/.test(d)) return 'CANC'; if (/abandon/.test(d)) return 'ABD'; if (/suspend/.test(d)) return 'SUSP'; if (/interrupt/.test(d)) return 'INT';
  if (/award/.test(d)) return 'AWD'; if (/walk\s?over/.test(d)) return 'WO';
  if (/(finished|full.?time|ended)/.test(d) || /^after /.test(d)) return /penalt/.test(d) ? 'PEN' : /extra/.test(d) ? 'AET' : 'FT';
  if (/penalt|shoot/.test(d)) return 'P'; if (/extra/.test(d)) return 'ET'; if (/half.?time|^ht$/.test(d)) return 'HT'; if (/break/.test(d)) return 'BT';
  if (/first/.test(d)) return '1H'; if (/second/.test(d)) return '2H'; if (/progress|live|playing/.test(d)) return 'LIVE';
  if (/not started|scheduled|upcoming|to be|tbd|^ns$/.test(d)) return 'NS';
  return '';
}
const goals = v => { const m = /(\d+)\s*[-:]\s*(\d+)/.exec(String(v == null ? '' : v)); return m ? [Number(m[1]), Number(m[2])] : null; };
function ugParts(iso) {
  const t = Date.parse(iso); if (!Number.isFinite(t)) return { date: String(iso || '').slice(0, 10), time: '' };
  const s = new Date(t + UG).toISOString(); return { date: s.slice(0, 10), time: s.slice(11, 16) };
}
function fixture(m) {
  m = m || {}; const st = m.state || {}, sc = st.score, s = status(st.description), p = ugParts(m.date || m.startTime || m.kickoff);
  const pair = goals(sc && typeof sc === 'object' ? sc.current : sc);
  // betting is settled on the 90 minutes; after extra time or penalties the full-time score is not given here, so no score (the admin decides)
  const keep = pair && !['AET', 'PEN', 'NS', 'PST', 'CANC', 'ABD'].includes(s);
  const clock = parseInt(String(st.clock == null ? '' : st.clock), 10);
  return { id: Number(m.id), date: p.date, time: p.time, league: String((m.league && m.league.name) || m.leagueName || (m.competition && m.competition.name) || ''),
    home: String((m.homeTeam && m.homeTeam.name) || (m.home && m.home.name) || ''), away: String((m.awayTeam && m.awayTeam.name) || (m.away && m.away.name) || ''),
    s, m: Number.isFinite(clock) ? clock : null, h: keep ? pair[0] : null, a: keep ? pair[1] : null };
}
const paths = (o, pre, out, depth) => { out = out || []; depth = depth || 0; if (o && typeof o === 'object' && !Array.isArray(o) && depth < 3) for (const k of Object.keys(o).slice(0, 30)) { const p = pre ? pre + '.' + k : k; if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) paths(o[k], p, out, depth + 1); else out.push(p); } return out; };

function client(opts) {
  const key = String(opts.key || ''), base = String(opts.base || BASE).replace(/\/+$/, ''), f = opts.fetch || globalThis.fetch, timeoutMs = opts.timeoutMs || 12000, pageSize = 100, maxPages = opts.maxPages || 5;
  let sample = [], plan = null;
  async function get(path, params) {
    if (opts.onCall) opts.onCall();
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      // documented: the key goes in x-rapidapi-key (the host header is only for access through RapidAPI)
      const hd = { 'x-rapidapi-key': key, accept: 'application/json' }; if (/rapidapi\.com$/i.test(new URL(base).hostname)) hd['x-rapidapi-host'] = new URL(base).host;
      const r = await f(base + path + '?' + new URLSearchParams(params || {}), { headers: hd, signal: ctl.signal });
      const H = n => r.headers.get(n), rem = Number(H('x-ratelimit-requests-remaining') != null ? H('x-ratelimit-requests-remaining') : H('x-ratelimit-remaining')), lim = Number(H('x-ratelimit-requests-limit') != null ? H('x-ratelimit-requests-limit') : H('x-ratelimit-limit'));
      if (opts.onQuota && (H('x-ratelimit-requests-remaining') != null || H('x-ratelimit-remaining') != null) && Number.isFinite(rem)) opts.onQuota({ remaining: rem, limit: Number.isFinite(lim) && lim > 0 ? lim : null });
      const j = await r.json().catch(() => null);
      if (!r.ok) { const m = j && (j.message || j.error || (j.errors && JSON.stringify(j.errors))); const e = new Error(String(m || 'The backup scores service answered HTTP ' + r.status + '.').slice(0, 240)); e.api = true; throw e; }
      if (j == null || typeof j !== 'object') throw new Error('The backup scores service sent an answer I could not read (HTTP ' + r.status + ').');
      return j;
    } catch (e) { if (e.name === 'AbortError') throw new Error('The backup scores service did not answer in time.'); throw e; } finally { clearTimeout(t); }
  }
  return {
    // every match of one day (pages of 100): the same shape as the main service's list
    fixturesByDate: async date => {
      const all = []; let first = true;
      for (let page = 0; page < maxPages; page++) {
        const j = await get('/football/matches', { date, timezone: 'Africa/Kampala', limit: pageSize, offset: page * pageSize }), arr = Array.isArray(j) ? j : Array.isArray(j.data) ? j.data : [];
        if (j.plan && typeof j.plan === 'object') plan = { tier: String(j.plan.tier || ''), message: String(j.plan.message || '').slice(0, 240) };
        if (first && arr.length) { sample = paths(arr[0]); first = false; }
        all.push(...arr); const total = Number(j.pagination && j.pagination.totalCount);
        if (arr.length < pageSize || (Number.isFinite(total) && all.length >= total)) break;
      }
      return all.map(fixture).filter(x => Number.isFinite(x.id) && x.home && x.away);
    },
    sample: () => sample.slice(), plan: () => plan
  };
}
module.exports = { client, fixture, status, BASE };

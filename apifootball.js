'use strict';
// Live scores from API-Football (api-sports.io): the client, the team-name matcher and the tip checker.
// Only the server talks to it, so members never use any of the daily request allowance.
const BASE = 'https://v3.football.api-sports.io';
const FINAL = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);   // the game is over and the score is final
const DEAD = new Set(['CANC', 'ABD']);                       // it will never be played to the end

// ---------- the client ----------
function client(opts) {
  const key = String(opts.key || ''), base = String(opts.base || BASE).replace(/\/+$/, ''), f = opts.fetch || globalThis.fetch, timeoutMs = opts.timeoutMs || 12000;
  async function get(path, params) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await f(base + path + '?' + new URLSearchParams(params || {}), { headers: { 'x-apisports-key': key, accept: 'application/json' }, signal: ctl.signal });
      const rem = Number(r.headers.get('x-ratelimit-requests-remaining')), lim = Number(r.headers.get('x-ratelimit-requests-limit'));
      if (opts.onQuota && r.headers.get('x-ratelimit-requests-remaining') !== null && Number.isFinite(rem)) opts.onQuota({ remaining: rem, limit: Number.isFinite(lim) && lim > 0 ? lim : null });
      const j = await r.json().catch(() => null);
      if (!j || typeof j !== 'object') throw new Error('The live-score service sent an answer I could not read (HTTP ' + r.status + ').');
      const errs = j.errors, msg = Array.isArray(errs) ? errs.filter(Boolean).join(' ') : errs && typeof errs === 'object' ? Object.values(errs).filter(Boolean).join(' ') : '';
      if (msg) { const e = new Error(String(msg).slice(0, 240)); e.api = true; throw e; }
      if (!r.ok) throw new Error('The live-score service answered HTTP ' + r.status + '.');
      return j;
    } catch (e) { if (e.name === 'AbortError') throw new Error('The live-score service did not answer in time.'); throw e; } finally { clearTimeout(t); }
  }
  return {
    // every match on one day, in Uganda time, all leagues: one request
    fixturesByDate: async date => ((await get('/fixtures', { date, timezone: 'Africa/Kampala' })).response || []).map(fixture),
    // up to 20 matches by id: one request
    fixturesByIds: async ids => ((await get('/fixtures', { ids: ids.slice(0, 20).join('-'), timezone: 'Africa/Kampala' })).response || []).map(fixture),
    // find a team by its name (1 request), then its next matches with their real dates (1 request): used when a match is not on the day's list
    teamsByName: async name => ((await get('/teams', { search: String(name).slice(0, 40) })).response || []).map(r => ({ id: Number(r.team && r.team.id), name: (r.team && r.team.name) || '' })).filter(t => t.id > 0),
    nextByTeam: async (id, n) => ((await get('/fixtures', { team: id, next: n || 6, timezone: 'Africa/Kampala' })).response || []).map(fixture)
  };
}
function fixture(r) {
  const fx = r.fixture || {}, st = fx.status || {}, g = r.goals || {}, sc = (r.score && r.score.fulltime) || {}, short = String(st.short || '');
  // betting is settled on the 90 minutes, so a game that went to extra time or penalties uses its full-time score
  const ninety = (short === 'AET' || short === 'PEN') && Number.isInteger(sc.home) && Number.isInteger(sc.away);
  return { id: Number(fx.id), date: String(fx.date || '').slice(0, 10), time: String(fx.date || '').slice(11, 16), league: (r.league && r.league.name) || '', home: (r.teams && r.teams.home && r.teams.home.name) || '', away: (r.teams && r.teams.away && r.teams.away.name) || '',
    s: short, m: Number.isFinite(st.elapsed) ? st.elapsed : null, h: ninety ? sc.home : (Number.isInteger(g.home) ? g.home : null), a: ninety ? sc.away : (Number.isInteger(g.away) ? g.away : null) };
}

// ---------- team names ----------
const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const ALIAS = { spurs: 'tottenham hotspur', 'man utd': 'manchester united', 'man united': 'manchester united', 'man city': 'manchester city', wolves: 'wolverhampton wanderers', psg: 'paris saint germain', 'atletico': 'atletico madrid', bayern: 'bayern munich', 'newcastle': 'newcastle united', 'leicester': 'leicester city', 'brighton': 'brighton and hove albion', 'west ham': 'west ham united' };
const STOP = new Set(['fc', 'cf', 'afc', 'sc', 'ac', 'as', 'cd', 'ud', 'fk', 'sk', 'sv', 'the', 'and', 'club', 'de', 'calcio']);
const tokens = s => { let n = norm(s); if (ALIAS[n]) n = ALIAS[n]; return n.split(' ').filter(t => t && !STOP.has(t)); };
// One edit apart ("Imishli" / "Imisli", "Qarabag" / "Garabag"): different spellings of the same name; two edits for long words
const near = (a, b) => { if (Math.abs(a.length - b.length) > 2 || Math.min(a.length, b.length) < 5) return false; const max = Math.max(a.length, b.length) >= 8 ? 2 : 1; const d = []; for (let i = 0; i <= a.length; i++) { d[i] = [i]; } for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length] <= max; };
const related = (a, b) => a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) || near(a, b);
// 0..1: how many words of the shorter name are in the longer one ("Spurs" = "Tottenham Hotspur", "Man City" = "Manchester City")
function teamScore(a, b) {
  const ta = tokens(a), tb = tokens(b); if (!ta.length || !tb.length) return 0;
  const [s, l] = ta.length <= tb.length ? [ta, tb] : [tb, ta]; let n = 0; for (const t of s) if (l.some(x => related(t, x))) n++; return n / s.length;
}
const minutes = t => { const m = /^(\d\d):(\d\d)$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
// How well a typed game fits a fixture: both teams must fit, and the kick-off must be within four hours.
function fit(game, fx) {
  const hs = teamScore(game.home, fx.home), as = teamScore(game.away, fx.away), a = minutes(game.time), b = minutes(fx.time), d = a == null || b == null ? 999 : Math.abs(a - b);
  // when one team is exactly right, the league and kick-off agree, and the other name is only partly alike (a club's long official name), that is still the same match
  const ls = game.league && fx.league ? teamScore(game.league, fx.league) : 0, weak = Math.max(hs, as) >= 0.99 && Math.min(hs, as) >= 0.4 && d <= 30 && ls >= 0.8;
  return { hs, as, d, s: (hs + as) / 2, ok: (hs >= 0.74 && as >= 0.74 && d <= 240) || weak };
}
// auto: the one fixture that clearly fits (null when none, or when two fit about equally); list: the likeliest ones for the admin to pick from.
function candidates(game, fixtures, q) {
  const needle = norm(q || ''), rows = [];
  for (const fx of fixtures) {
    if (needle && !norm(fx.home + ' ' + fx.away + ' ' + fx.league).includes(needle)) continue;
    const m = fit(game, fx); rows.push({ fx, m, rank: m.s * 100 - Math.min(m.d, 600) / 10 + (m.ok ? 50 : 0) });
  }
  rows.sort((x, y) => y.rank - x.rank);
  const good = rows.filter(r => r.m.ok), auto = good.length && (good.length === 1 || good[0].m.s - good[1].m.s > 0.05 || good[0].m.d < good[1].m.d - 30) ? good[0].fx : null;
  return { auto, list: rows.slice(0, 12).map(r => r.fx) };
}

// The fixture (from one team's coming matches) whose two teams are both this game's teams: the nearest date to the game's day, within 7 days. The service supplies the real date.
function pairMatch(game, fixtures) {
  const base = Date.parse((game.day || '') + 'T00:00:00Z'); let best = null, bd = Infinity;
  for (const fx of fixtures) {
    if (teamScore(game.home, fx.home) < 0.74 || teamScore(game.away, fx.away) < 0.74) continue;
    const d = Number.isFinite(base) && /^\d{4}-\d\d-\d\d$/.test(fx.date) ? Math.abs(Date.parse(fx.date + 'T00:00:00Z') - base) / 86400000 : 0;
    if (d <= 7 && d < bd) { best = fx; bd = d; }
  }
  return best;
}

// ---------- does the tip win? ----------
// Only plain, unambiguous tips are decided here; anything else returns null and stays for the admin to mark.
function tipResult(tip, home, away, h, a) {
  if (!Number.isInteger(h) || !Number.isInteger(a)) return null;
  const n = norm(tip); if (!n) return null;
  if (/\b(half|1h|2h|ht|first|1st|2nd|second|corners?|cards?|bookings?|minutes?|players?|scorer|goalscorer|anytime|handicap|asian|ah|exact|correct score|qualify|clean sheet|odd|even|team total|margin|to nil|(home|away) goals?)\b/.test(n)) return null;
  if (/(\band\b|&|\+|,)/.test(String(tip).toLowerCase())) return null;   // combined tips are not decided here
  const total = h + a, out = h > a ? 'H' : h < a ? 'A' : 'D';
  // both teams to score
  if (/\b(btts|gg|ng|both teams to score|both teams score|both score|bts)\b/.test(n)) { const no = /\b(no|ng|not)\b/.test(n); const both = h > 0 && a > 0; return (no ? !both : both) ? 'won' : 'lost'; }
  // over / under a line of goals
  const nn = n.replace(/(\d)\s*[.,]\s*(\d)/g, '$1 $2');
  let m = /\b(over|under|o|u)\s*(\d+(?:\s\d+)?)\b/.exec(nn);
  if (m) {
    // only a bare "Over 2.5" (optionally "goals"/"total"/"ft") is decided; "Arsenal over 1.5", "over 3.5 yellow", "over 0.5 1T" are not match goals
    const left = nn.replace(m[0], ' ').replace(/\b(goals?|total|ft|full time|match|game|in the)\b/g, ' ').replace(/\s+/g, ' ').trim(); if (left) return null;
    const line = Number(m[2].replace(' ', '.')); if (!(line >= 0.5 && line <= 12) || (line * 2) % 1 !== 0) return null;   // quarter lines (2.75) are split bets: admin decides
    if (total === line) return 'void'; const over = m[1][0] === 'o'; return (over ? total > line : total < line) ? 'won' : 'lost';
  }
  // draw no bet
  if (/\b(dnb|draw no bet)\b/.test(n)) { const side = sideOf(n.replace(/\b(dnb|draw no bet)\b/, ' ').trim(), home, away); if (side !== 'H' && side !== 'A') return null; return out === 'D' ? 'void' : out === side ? 'won' : 'lost'; }
  // 1X2 and double chance
  const clean = n.replace(/\b(to win|win|wins|winner|match|full time|ft|result|1x2|ml|moneyline|double chance|dc)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  let set;
  if (/^(1x|x1)$/.test(clean)) set = ['H', 'D']; else if (/^(x2|2x)$/.test(clean)) set = ['D', 'A']; else if (clean === '12' || clean === '21') set = ['H', 'A'];
  else if (/\bor\b/.test(clean)) { const parts = clean.split(/\s+or\s+/); if (parts.length !== 2) return null; const x = sideOf(parts[0], home, away), y = sideOf(parts[1], home, away); if (!x || !y || x === y) return null; set = [x, y]; }
  else { const s = sideOf(clean, home, away); if (!s) return null; set = [s]; }
  return set.includes(out) ? 'won' : 'lost';
}
function sideOf(t, home, away) {
  t = String(t).trim(); if (t === '1' || t === 'home' || t === 'h') return 'H'; if (t === '2' || t === 'away' || t === 'a') return 'A'; if (t === 'x' || t === 'draw' || t === 'd') return 'D';
  if (/\d/.test(t)) return null;   // "Arsenal -1", "Man U 2-0" are handicaps / scores, never a plain win
  const hs = teamScore(t, home), as = teamScore(t, away); if (hs >= 0.74 && as < 0.74) return 'H'; if (as >= 0.74 && hs < 0.74) return 'A'; return null;
}
module.exports = { client, fixture, teamScore, candidates, pairMatch, fit, tipResult, FINAL, DEAD, norm };

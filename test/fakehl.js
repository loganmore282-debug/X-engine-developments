'use strict';
// A fake Highlightly (the backup scores service), shaped like its documented /football/matches answer.
const http = require('http');
const hlm = (id, home, away, league, desc, clock, score, iso) => ({ id, round: 'Regular Season - 1', date: iso || new Date().toISOString(), country: { code: 'XX', name: 'X', logo: '' }, homeTeam: { id: id * 10, name: home, logo: '' }, awayTeam: { id: id * 10 + 1, name: away, logo: '' }, league: { id: 1, season: 2026, name: league }, state: Object.assign({ description: desc, score: { current: score || null } }, clock != null ? { clock } : {}) });
function fakeHl() {
  const st = { matches: [], calls: 0, fail: false, remaining: 100, seenKey: '', seenHost: null, seen: [] };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); st.seenKey = req.headers['x-rapidapi-key'] || ''; st.seenHost = req.headers['x-rapidapi-host'] || null;
    const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'x-ratelimit-requests-remaining': String(st.remaining), 'x-ratelimit-requests-limit': '100' }); res.end(JSON.stringify(o)); };
    if (st.seenKey !== 'hlkey') return send(401, { message: 'Invalid API key' });
    if (u.pathname !== '/football/matches') return send(404, { message: 'not found' });
    st.calls++; st.remaining = Math.max(0, st.remaining - 1); st.seen.push({ date: u.searchParams.get('date'), tz: u.searchParams.get('timezone'), limit: u.searchParams.get('limit'), offset: u.searchParams.get('offset') });
    if (st.fail) return send(500, { message: 'Internal server error' });
    const limit = Math.min(100, Number(u.searchParams.get('limit')) || 100), offset = Number(u.searchParams.get('offset')) || 0;
    send(200, { data: st.matches.slice(offset, offset + limit), pagination: { totalCount: st.matches.length, offset, limit }, plan: { tier: 'BASIC', message: 'Some results might be hidden with FREE tier.' } });
  });
  return { st, start: () => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port))), stop: () => srv.close() };
}
module.exports = { fakeHl, hlm };

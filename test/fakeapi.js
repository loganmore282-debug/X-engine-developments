'use strict';
// A fake API-Football for tests: a list of fixtures the test can change, call counters, a daily allowance header.
const http = require('http');
const ugDay = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10), ugTime = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(11, 16);
const raw = (id, home, away, league, s, el, h, a, ft) => ({ fixture: { id, date: ugDay() + 'T' + ugTime() + ':00+03:00', status: { short: s, elapsed: el } }, league: { name: league }, teams: { home: { name: home }, away: { name: away } }, goals: { home: h, away: a }, score: { fulltime: { home: ft ? h : null, away: ft ? a : null } } });
function fakeApi() {
  const st = { fixtures: [], calls: { date: 0, ids: 0 }, remaining: 100, planError: false, badKeyCalls: 0, seenKey: '' };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); st.seenKey = req.headers['x-apisports-key'] || '';
    const send = o => { res.writeHead(200, { 'Content-Type': 'application/json', 'x-ratelimit-requests-remaining': String(st.remaining), 'x-ratelimit-requests-limit': '100' }); res.end(JSON.stringify(o)); };
    if (st.seenKey !== 'livekey') { st.badKeyCalls++; return send({ errors: { token: 'Error/Missing application key.' }, response: [] }); }
    if (u.pathname === '/teams') { st.calls.team = (st.calls.team || 0) + 1; if (st.noTeamSearch) return send({ errors: { plan: 'Free plans do not have access to this endpoint.' }, response: [] }); const q = String(u.searchParams.get('search') || '').toLowerCase(); return send({ errors: [], response: (st.teamList || []).filter(t => t.name.toLowerCase().includes(q)).map(t => ({ team: t })) }); }
    if (u.pathname !== '/fixtures') return send({ errors: [], response: [] });
    if (u.searchParams.get('team')) { st.calls.next = (st.calls.next || 0) + 1; return send({ errors: [], response: (st.teamFixtures || {})[u.searchParams.get('team')] || [] }); }
    if (st.planError) return send({ errors: { plan: 'Free plans do not have access to this season, try from 2022 to 2024.' }, response: [] });
    st.remaining = Math.max(0, st.remaining - 1);
    if (u.searchParams.get('date')) { st.calls.date++; (st.dates = st.dates || []).push(u.searchParams.get('date')); return send({ errors: [], response: st.byDate ? (st.byDate[u.searchParams.get('date')] || []) : st.fixtures }); }
    if (u.searchParams.get('ids') && !st.allowIds) { st.calls.ids++; return send({ errors: { ids: 'Free plans do not have access to the Ids parameter.' }, response: [] }); }
    if (u.searchParams.get('ids')) { st.calls.ids++; const ids = u.searchParams.get('ids').split('-').map(Number); return send({ errors: [], response: st.fixtures.filter(f => ids.includes(f.fixture.id)) }); }
    send({ errors: [], response: [] });
  });
  return { st, start: () => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port))), stop: () => srv.close() };
}
module.exports = { fakeApi, raw, ugDay, ugTime };

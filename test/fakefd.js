'use strict';
// A fake football-data.org (v4), shaped like its public /matches answer: header X-Auth-Token, dateFrom/dateTo in UTC, status + score.fullTime/regularTime.
const http = require('http');
const iso = () => new Date().toISOString().slice(0, 16) + ':00Z';
const fdm = (id, home, away, comp, status, full, o) => Object.assign({ id, utcDate: iso(), status, competition: { name: comp }, homeTeam: { name: home }, awayTeam: { name: away }, score: { duration: 'REGULAR', fullTime: full ? { home: full[0], away: full[1] } : { home: null, away: null }, regularTime: undefined } }, o || {});
function fakeFd() {
  const st = { matches: [], calls: 0, seen: [], seenKey: '', fail: 0, limited: false };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); st.seenKey = req.headers['x-auth-token'] || '';
    const send = (code, o, h) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json', 'x-requests-available-minute': '9' }, h || {})); res.end(JSON.stringify(o)); };
    if (st.seenKey !== 'fdkey') return send(403, { message: 'The resource you are looking for is restricted or your token is invalid.', errorCode: 403 });
    if (u.pathname !== '/v4/matches') return send(404, { message: 'not found' });
    st.calls++; st.seen.push({ from: u.searchParams.get('dateFrom'), to: u.searchParams.get('dateTo') });
    if (st.limited) return send(429, { message: 'You reached your request limit.' }, { 'x-requestcounter-reset': '42' });
    if (st.fail) return send(500, { message: 'Internal error' });
    send(200, { count: st.matches.length, matches: st.matches });
  });
  return { st, start: () => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port))), stop: () => srv.close() };
}
module.exports = { fakeFd, fdm };

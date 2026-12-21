'use strict';
// Live scores against the real server with a fake API-Football: matching, live status, automatic won/lost, and the guards. Run: node test/live.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { fakeApi, raw, ugDay, ugTime } = require('./fakeapi');
(async () => {
  const api = fakeApi(), ap = await api.start(), port = 4100 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap, KT_LIVE_TICK_MS: '250', KT_LIVE_EVERY_MS: '300', TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/bk', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DEV = 'c'.repeat(32);
  const call = async (p, o = {}) => { const r = await fetch(U + p, Object.assign({ headers: { 'x-device': DEV, 'Content-Type': 'application/json', 'x-admin-key': 'adminkey123' } }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const wait = async (fn, ms = 6000) => { for (let t = 0; t < ms; t += 120) { const v = await fn(); if (v) return v; await sleep(120); } return null; };
  const games = async cat => (await call('/sec9/api/games?categoryId=' + cat + '&day=today')).j.games;
  try {
    const c = (await call('/sec9/api/categories', { method: 'POST', body: { name: 'Live', price: 2000 } })).j.category;
    const addGame = async (home, away, tip) => (await call('/sec9/api/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home, away, league: 'L', time: ugTime(), tip, odds: 1.8 } })).j.game;
    const g1 = await addGame('Liverpool', 'Spurs', 'Home win'), g2 = await addGame('Arsenal', 'Chelsea', 'Over 2.5 and BTTS'), g3 = await addGame('Everton', 'Fulham', 'Home win');
    api.st.fixtures = [raw(101, 'Liverpool', 'Tottenham Hotspur', 'Premier League', 'NS', null, null, null), raw(102, 'Everton', 'Fulham', 'Premier League', 'NS', null, null, null), raw(103, 'Arsenal', 'Chelsea', 'Premier League', 'NS', null, null, null)];
    // 1. switched off: the server never calls the API
    await sleep(1200); ok(api.st.calls.date === 0 && api.st.calls.ids === 0, 'live scores off -> no API calls at all');
    // 2. switched on: games are linked by team names with one request for the whole day
    const put = (live) => call('/sec9/api/categories/' + c.id, { method: 'PUT', body: { name: 'Live', price: 2000, live } });
    ok((await put(true)).j.category.live === true, 'the category stores the Live switch');
    const linked = await wait(async () => { const gs = await games(c.id); return gs.every(g => g.fx) ? gs : null; });
    ok(!!linked, 'all three games were linked to fixtures'); ok(api.st.calls.date >= 1 && api.st.calls.date <= 3, 'one request per day covers every match, not one per game (calls ' + api.st.calls.date + ')'); ok(api.st.calls.ids === 0, 'the free plan refuses matches-by-id, so the server never asks that way (' + api.st.calls.ids + ')');
    const L = linked || []; ok(L.find(g => g.id === g1.id).fx === 101 && L.find(g => g.id === g3.id).fx === 102 && L.find(g => g.id === g2.id).fx === 103, 'each game got the right fixture (Spurs = Tottenham Hotspur)');
    ok(api.st.seenKey === 'livekey', 'the key is sent in the x-apisports-key header');
    // 3. a live score reaches members
    api.st.fixtures[0] = raw(101, 'Liverpool', 'Tottenham Hotspur', 'Premier League', '1H', 33, 1, 0);
    const seen = await wait(async () => { const r = (await call('/api/category/' + c.id)).j; const g = (r.games || []).find(x => x.id === g1.id); return g && g.live && g.live.s === '1H' ? g : null; });
    ok(!!seen && seen.live.m === 33 && seen.live.h === 1 && seen.live.a === 0, 'members see the live status, minute and score');
    ok(seen && !('tip' in seen), 'the live score does not leak the locked tip');
    ok((await games(c.id)).find(g => g.id === g1.id).result === 'pending', 'still pending while it is being played');
    // 4. full time settles the tip, once
    api.st.fixtures[0] = raw(101, 'Liverpool', 'Tottenham Hotspur', 'Premier League', 'FT', 90, 2, 1, true);
    api.st.fixtures[2] = raw(103, 'Arsenal', 'Chelsea', 'Premier League', 'FT', 90, 3, 2, true);
    await call('/sec9/api/games/' + g3.id + '/result', { method: 'POST', body: { result: 'lost', score: '' } });   // the admin decided this one by hand
    api.st.fixtures[1] = raw(102, 'Everton', 'Fulham', 'Premier League', 'FT', 90, 3, 0, true);
    const fin = await wait(async () => { const gs = await games(c.id); return gs.every(g => g.live && g.live.s === 'FT') ? gs : null; });
    ok(!!fin, 'every game reached full time');
    const f1 = (fin || []).find(g => g.id === g1.id), f2 = (fin || []).find(g => g.id === g2.id), f3 = (fin || []).find(g => g.id === g3.id);
    ok(f1 && f1.result === 'won' && f1.score === '2-1' && f1.resultBy === 'auto', 'Home win 2-1 -> won, score 2-1, marked automatic');
    ok(f2 && f2.result === 'pending' && f2.score === '3-2', 'a combined tip is NOT decided; it keeps the score and waits for the admin');
    ok(f3 && f3.result === 'lost' && f3.resultBy === 'admin', 'a result the admin set by hand is never changed');
    const idsAfter = api.st.calls.date; await sleep(1500); ok(api.st.calls.date === idsAfter, 'finished games are no longer asked about');
    // 5. editing the teams drops the link
    const ed = (await call('/sec9/api/games/' + g1.id, { method: 'PUT', body: { home: 'Liverpool', away: 'Everton', league: 'L', time: ugTime(), tip: 'Home win', odds: 1.8 } })).j.game;
    ok(ed.fx === null && ed.live === null, 'changing a team clears the old link and the old score');
    // 6. the admin can see candidates, link by hand, or say "don't track"
    const cand = (await call('/sec9/api/live/candidates?gameId=' + g1.id + '&q=everton')).j;
    ok(cand.matches && cand.matches.some(m => m.id === 102), 'the candidate list can be searched');
    const lk = (await call('/sec9/api/games/' + g1.id + '/link', { method: 'POST', body: { fixtureId: 102 } })).j.game; ok(lk.fx === 102 && /Everton/.test(lk.fxName), 'link by hand');
    const no = (await call('/sec9/api/games/' + g1.id + '/link', { method: 'POST', body: { none: true } })).j.game; ok(no.fx === null && no.fxNo === true, "'don't track' is remembered");
    ok((await call('/sec9/api/games/' + g1.id + '/link', { method: 'POST', body: { fixtureId: 'abc' } })).s === 400, 'a bad fixture id is refused');
    ok((await call('/sec9/api/games/nope/link', { method: 'POST', body: { fixtureId: 5 } })).s === 404, 'an unknown game is not found');
    // 7. budget guard: with only a few calls left, games that are not overdue are not polled
    const g4 = await addGame('Napoli', 'Roma', 'Home win'); api.st.fixtures.push(raw(104, 'Napoli', 'Roma', 'Serie A', 'NS', null, null, null));
    await call('/sec9/api/games/' + g4.id + '/link', { method: 'POST', body: { fixtureId: 104 } }); await sleep(900);
    api.st.remaining = 5; await sleep(1200); /* the server learns the new allowance from the next answer */ const before = api.st.calls.date; await sleep(1600); ok(api.st.calls.date === before, 'only a few calls left -> it stops polling games that are not overdue');
    api.st.remaining = 90;
    // 8. settings and the test button; the key never leaves the server
    const s = (await call('/sec9/api/settings')).j; ok(s.live && s.live.keySet === true && s.liveEveryMin === 5, 'settings say the key is set and the interval');
    ok(!JSON.stringify(s).includes('livekey'), 'the key is never sent to the admin page');
    ok((await call('/sec9/api/settings', { method: 'PUT', body: { smsDailyCap: 600, liveEveryMin: 1 } })).s === 400, 'an interval under 2 minutes is refused');
    ok((await call('/sec9/api/settings', { method: 'PUT', body: { smsDailyCap: 600, liveEveryMin: 7 } })).s === 200 && (await call('/sec9/api/settings')).j.liveEveryMin === 7, 'the interval can be 7 minutes');
    const t1 = (await call('/sec9/api/live/test', { method: 'POST' })).j; ok(t1.ok === true && t1.matches === 4, 'the test button finds the matches (' + JSON.stringify(t1) + ')');
    api.st.planError = true; const t2 = (await call('/sec9/api/live/test', { method: 'POST' })).j;
    ok(t2.ok === false && /Free plans do not have access/.test(t2.error) && !t2.error.includes('livekey'), 'a plan problem is shown to the admin in the API\'s own words');
    ok(!log.includes('livekey'), 'the key never appears in the server log');
    ok((await call('/health')).s === 200, 'server still up');
  } catch (e) { ok(false, 'test crashed: ' + e.stack); }
  srv.kill(); api.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

'use strict';
// The THIRD scores service (football-data.org): alone, in the failover chain, in share mode, graded on 90 minutes, and the admin test button.
// Run: node test/fd.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { fakeApi, raw, ugTime } = require('./fakeapi'), { fakeHl, hlm } = require('./fakehl'), { fakeFd, fdm } = require('./fakefd');
async function boot(env2) {
  const port = 4600 + Math.floor(Math.random() * 300), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', KT_LIVE_TICK_MS: '250', KT_LIVE_EVERY_MS: '300', KT_LIVE_STALE_MS: '60000', TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/bk', TIPS_SECRETS_FILE: dir + '/none.js' }, env2);
  const srv = spawn('node', ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DEV = 'c'.repeat(32);
  const call = async (p, o = {}) => { const r = await fetch(U + p, Object.assign({ headers: { 'x-device': DEV, 'Content-Type': 'application/json', 'x-admin-key': 'adminkey123' } }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  return { call, kill: () => srv.kill(), log: () => log };
}
const wait = async (fn, ms = 7000) => { for (let t = 0; t < ms; t += 120) { const v = await fn(); if (v) return v; await sleep(120); } return null; };
(async () => {
  const api = fakeApi(), ap = await api.start(), hl = fakeHl(), hp = await hl.start(), fd = fakeFd(), fp = await fd.start();
  const FDONLY = { FOOTBALLDATA_KEY: 'fdkey', FOOTBALLDATA_BASE: 'http://127.0.0.1:' + fp + '/v4' };
  const ALL = Object.assign({ API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap, HIGHLIGHTLY_KEY: 'hlkey', HIGHLIGHTLY_BASE: 'http://127.0.0.1:' + hp }, FDONLY);
  let S1, S2, S3, S4;
  const addGame = async (call, c, home, away, tip) => (await call('/sec9/api/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home, away, league: 'Premier League', time: ugTime(), tip, odds: 1.8 } })).j.game;
  const adminGame = async (call, c, g) => (await call('/sec9/api/games?categoryId=' + c.id + '&day=today')).j.games.find(x => x.id === g.id);
  try {
    // ---------- 1. football-data.org alone ----------
    S1 = await boot(FDONLY); let { call } = S1;
    const c = (await call('/sec9/api/categories', { method: 'POST', body: { name: 'FD', price: 2000 } })).j.category;
    const g1 = await addGame(call, c, 'Liverpool', 'Spurs', 'Home win'), g2 = await addGame(call, c, 'Arsenal', 'Chelsea', 'Home win');
    fd.st.matches = [fdm(701, 'Liverpool FC', 'Tottenham Hotspur FC', 'Premier League', 'IN_PLAY', [1, 0]), fdm(702, 'Arsenal FC', 'Chelsea FC', 'Premier League', 'TIMED', null)];
    await call('/sec9/api/categories/' + c.id, { method: 'PUT', body: { name: 'FD', price: 2000, live: true } });
    const seen = async id => ((await call('/api/category/' + c.id)).j.games || []).find(x => x.id === id);
    const lv = await wait(async () => { const g = await seen(g1.id); return g && g.live && g.live.h === 1 && g.live.a === 0 ? g : null; });
    ok(!!lv, 'football-data.org alone: members see the running score 1-0');
    ok(fd.st.seenKey === 'fdkey', 'the key goes in the X-Auth-Token header');
    const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10), shift = n => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    ok(fd.st.seen.length > 0 && fd.st.seen.every(x => x.from === shift(-1) && x.to === shift(1)), 'it asks for the day before to the day after, then keeps only the Uganda day (' + JSON.stringify(fd.st.seen[0]) + ')');
    let ag = await adminGame(call, c, g1);
    ok(ag && ag.fx3 === 701 && /Liverpool FC vs Tottenham/.test(ag.fx3Name) && !ag.fx && !ag.fx2, 'the game remembers its football-data.org match (fx3 701), not the other services\' ids');
    fd.st.matches = [fdm(701, 'Liverpool FC', 'Tottenham Hotspur FC', 'Premier League', 'FINISHED', [3, 1]), fdm(702, 'Arsenal FC', 'Chelsea FC', 'Premier League', 'FINISHED', [2, 2], { score: { duration: 'EXTRA_TIME', fullTime: { home: 3, away: 2 }, regularTime: { home: 2, away: 2 } } })];
    const won = await wait(async () => { const a = await adminGame(call, c, g1); return a && a.result === 'won' && a.score === '3-1' ? a : null; });
    ok(!!won, 'full time 3-1 settles the tip as won by itself');
    const lost = await wait(async () => { const a = await adminGame(call, c, g2); return a && a.result ? a : null; });
    ok(lost && lost.result === 'lost' && lost.score === '2-2', 'after extra time the tip is graded on the 90 minutes (2-2 -> a home win lost), not the 3-2 total (' + JSON.stringify(lost && [lost.result, lost.score]) + ')');
    let s = (await call('/sec9/api/settings')).j, pf = s.live.providers.find(p => p.id === 'footballdata');
    ok(s.live.providers.length === 3 && pf && pf.keySet && pf.unlimited === true && pf.remaining === null && pf.limit === null, 'settings show football-data.org as set, with no daily limit');
    ok(!JSON.stringify(s).includes('fdkey'), 'the key is never in the settings answer');
    // ---------- 2. admin Test button ----------
    let t = (await call('/sec9/api/live/test', { method: 'POST', body: { provider: 'footballdata' } })).j;
    ok(t.ok === true && t.unlimited === true && t.matches === 2 && t.competitions.includes('Premier League') && t.perMinuteLeft === 9 && t.sample && /Liverpool/.test(t.sample.match), 'Test shows matches, leagues covered, requests left this minute and a sample');
    ok(Array.isArray(t.shape) && t.shape.includes('score.fullTime'), 'Test lists the field names the service really sends');
    ok(!JSON.stringify(t).includes('fdkey'), 'the key is never in the Test answer');
    fd.st.limited = true; t = (await call('/sec9/api/live/test', { method: 'POST', body: { provider: 'footballdata' } })).j; fd.st.limited = false;
    ok(t.ok === false && /too many requests this minute, wait 42 seconds/.test(t.error), 'a 429 reads "too many requests this minute, wait 42 seconds" (' + t.error + ')');
    s = (await call('/sec9/api/settings')).j; pf = s.live.providers.find(p => p.id === 'footballdata');
    ok(/too many requests/.test(pf.lastErr), 'settings show the problem');
    ok(!/TypeError|ReferenceError|crash|live: /i.test(S1.log()), 'no internal errors in the log');
    S1.kill(); S1 = null;
    // ---------- 3. no key / wrong key ----------
    S2 = await boot({ API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap });
    t = (await S2.call('/sec9/api/live/test', { method: 'POST', body: { provider: 'footballdata' } })).j;
    ok(t.ok === false && /set-secret\.sh FOOTBALLDATA_KEY/.test(t.error), 'no key: Test says exactly which command sets it');
    s = (await S2.call('/sec9/api/settings')).j; pf = s.live.providers.find(p => p.id === 'footballdata');
    ok(pf && !pf.keySet && s.live.providers.filter(p => p.keySet).length === 1, 'without its key the service shows NOT set and the others are unchanged');
    S2.kill(); S2 = null;
    S3 = await boot({ FOOTBALLDATA_KEY: 'wrong', FOOTBALLDATA_BASE: FDONLY.FOOTBALLDATA_BASE });
    t = (await S3.call('/sec9/api/live/test', { method: 'POST', body: { provider: 'footballdata' } })).j;
    ok(t.ok === false && /restricted or your token is invalid/.test(t.error), 'a wrong key shows the service\'s own message (' + t.error + ')');
    S3.kill(); S3 = null;
    // ---------- 4. all three: failover chain, then share mode ----------
    S4 = await boot(ALL); call = S4.call;
    const c4 = (await call('/sec9/api/categories', { method: 'POST', body: { name: 'All3', price: 2000 } })).j.category;
    const g4 = await addGame(call, c4, 'Everton', 'Wolves', 'Home win');
    api.st.planError = true; hl.st.fail = true;
    fd.st.matches = [fdm(801, 'Everton FC', 'Wolverhampton Wanderers FC', 'Premier League', 'IN_PLAY', [0, 1])];
    await call('/sec9/api/categories/' + c4.id, { method: 'PUT', body: { name: 'All3', price: 2000, live: true } });
    const seen4 = async () => ((await call('/api/category/' + c4.id)).j.games || []).find(x => x.id === g4.id);
    const third = await wait(async () => { const g = await seen4(); return g && g.live && g.live.h === 0 && g.live.a === 1 ? g : null; }, 10000);
    ok(!!third, 'the first two fail -> members still see the score from the THIRD service');
    const a4 = await adminGame(call, c4, g4); ok(a4 && a4.fx3 === 801 && !a4.fx && !a4.fx2, 'the game follows the third service\'s id');
    s = (await call('/sec9/api/settings')).j;
    ok(s.live.providers.find(p => p.id === 'footballdata').lastOk > 0, 'settings show the third service answered');
    api.st.planError = false; hl.st.fail = false; hl.st.matches = []; api.st.fixtures = [];
    await call('/sec9/api/settings', { method: 'PUT', body: Object.assign({}, s, { liveMode: 'share', smsDailyCap: s.smsDailyCap }) });
    const g5 = await addGame(call, c4, 'Leeds', 'Fulham', 'Home win');
    fd.st.matches = [fdm(801, 'Everton FC', 'Wolverhampton Wanderers FC', 'Premier League', 'IN_PLAY', [0, 1]), fdm(802, 'Leeds United FC', 'Fulham FC', 'Premier League', 'IN_PLAY', [2, 0])];
    const f0 = fd.st.calls, a0 = api.st.calls.date, h0 = hl.st.calls; await sleep(4500);
    ok(api.st.calls.date > a0 && hl.st.calls > h0 && fd.st.calls === f0, 'share mode: the two capped services take turns and football-data.org stays last in line (api +' + (api.st.calls.date - a0) + ', hl +' + (hl.st.calls - h0) + ', fd +' + (fd.st.calls - f0) + ')');
    ok(!/TypeError|ReferenceError|crash|live: /i.test(S4.log()), 'no internal errors in the log (all three)');
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  for (const S of [S1, S2, S3, S4]) if (S) S.kill(); api.stop(); hl.stop(); fd.stop();
  console.log(fail ? 'FAILED ' + fail + ' (' + pass + ' ok)' : 'all ' + pass + ' checks pass'); process.exit(fail ? 1 : 0);
})();

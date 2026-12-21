'use strict';
// The backup scores service (Highlightly) next to the main one (API-Football): failover, sharing, paging, backup-only, and the admin test button.
// Run: node test/backup.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { fakeApi, raw, ugTime } = require('./fakeapi'), { fakeHl, hlm } = require('./fakehl');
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
  const api = fakeApi(), ap = await api.start(), hl = fakeHl(), hp = await hl.start();
  const BOTH = { API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap, HIGHLIGHTLY_KEY: 'hlkey', HIGHLIGHTLY_BASE: 'http://127.0.0.1:' + hp };
  let S1, S2, S3;
  try {
    // ---------- 1. both set, failover mode: the main service is used, the backup is never touched ----------
    S1 = await boot(BOTH); const { call } = S1;
    const c = (await call('/sec9/api/categories', { method: 'POST', body: { name: 'Both', price: 2000 } })).j.category;
    const add = async (home, away, tip) => (await call('/sec9/api/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home, away, league: 'Premier League', time: ugTime(), tip, odds: 1.8 } })).j.game;
    const g1 = await add('Liverpool', 'Spurs', 'Home win');
    api.st.fixtures = [raw(101, 'Liverpool', 'Tottenham Hotspur', 'Premier League', '1H', 33, 1, 0)];
    hl.st.matches = [hlm(901, 'Liverpool', 'Tottenham Hotspur', 'Premier League', 'Second half', 77, '5 - 0')];
    await call('/sec9/api/categories/' + c.id, { method: 'PUT', body: { name: 'Both', price: 2000, live: true } });
    const seen = async () => ((await call('/api/category/' + c.id)).j.games || []).find(x => x.id === g1.id);
    const first = await wait(async () => { const g = await seen(); return g && g.live && g.live.m === 33 ? g : null; });
    ok(!!first && first.live.h === 1, 'failover: members see the MAIN service\'s score (33\', 1-0)');
    await sleep(1500); ok(hl.st.calls === 0, 'failover: the backup is not asked while the main one works (' + hl.st.calls + ' calls)');
    let s = (await call('/sec9/api/settings')).j;
    ok(s.liveMode === 'failover' && s.live.providers.length === 3 && s.live.providers.filter(p => p.keySet).length === 2, 'settings list all three services, two with a key, mode failover');
    // ---------- 2. the main one fails: the backup takes over, finds the match by names, follows it, settles the tip ----------
    api.st.planError = true;
    hl.st.matches = [hlm(901, 'Liverpool', 'Tottenham Hotspur', 'Premier League', 'First half', 21, '0 - 0')];
    const took = await wait(async () => { const g = await seen(); return g && g.live && g.live.m === 21 ? g : null; }, 9000);
    ok(!!took, 'the main service fails -> members see the BACKUP\'s minute (21\')');
    ok(hl.st.seenKey === 'hlkey' && hl.st.seenHost === null, 'the key goes in x-rapidapi-key and no RapidAPI host header is sent on the direct address');
    ok(hl.st.seen.length > 0 && hl.st.seen.every(x => x.tz === 'Africa/Kampala' && /^\d{4}-\d\d-\d\d$/.test(x.date)), 'the backup is asked for the day in Uganda time');
    const adminG = (await call('/sec9/api/games?categoryId=' + c.id + '&day=today')).j.games.find(x => x.id === g1.id);
    ok(adminG && adminG.fx2 === 901 && /Liverpool vs Tottenham/.test(adminG.fx2Name), 'the game remembers its backup match (id 901)');
    hl.st.matches = [hlm(901, 'Liverpool', 'Tottenham Hotspur', 'Premier League', 'Finished', 90, '2 - 1')];
    const done = await wait(async () => { const g = (await call('/sec9/api/games?categoryId=' + c.id + '&day=today')).j.games.find(x => x.id === g1.id); return g && g.result === 'won' && g.score === '2-1' ? g : null; }, 9000);
    ok(!!done, 'the backup\'s full time (2-1) settles the tip as won by itself');
    s = (await call('/sec9/api/settings')).j; const pa = s.live.providers.find(p => p.id === 'apifootball'), ph = s.live.providers.find(p => p.id === 'highlightly');
    ok(/Free plans/.test(pa.lastErr) && ph.lastOk > 0 && ph.lastErr === '', 'settings show the main service\'s problem and that the backup answered');
    // ---------- 3. share mode: both are used ----------
    api.st.planError = false; await call('/sec9/api/settings', { method: 'PUT', body: Object.assign({}, s, { liveMode: 'share', smsDailyCap: s.smsDailyCap }) });
    ok((await call('/sec9/api/settings')).j.liveMode === 'share', 'the mode is saved as "share"');
    ok((await call('/sec9/api/settings', { method: 'PUT', body: Object.assign({}, s, { liveMode: 'bogus' }) })).s === 400, 'an unknown mode is refused');
    const g2 = await add('Arsenal', 'Chelsea', 'Home win');
    api.st.fixtures = [raw(102, 'Arsenal', 'Chelsea', 'Premier League', '2H', 60, 1, 1)]; hl.st.matches = [hlm(902, 'Arsenal', 'Chelsea', 'Premier League', 'Second half', 61, '1 - 1')];
    const a0 = api.st.calls.date, h0 = hl.st.calls; await sleep(4500);
    ok(api.st.calls.date > a0 + 1 && hl.st.calls > h0 + 1, 'share mode: both services are asked in turn (main +' + (api.st.calls.date - a0) + ', backup +' + (hl.st.calls - h0) + ')');
    // ---------- 4. paging: a day with 230 matches needs 3 pages of 100 ----------
    hl.st.matches = Array.from({ length: 230 }, (_, i) => hlm(2000 + i, 'Team A' + i, 'Team B' + i, 'League ' + (i % 9), 'Not started', null, null)).concat([hlm(902, 'Arsenal', 'Chelsea', 'Premier League', 'Second half', 62, '1 - 1')]); hl.st.seen.length = 0; api.st.planError = true;
    await wait(async () => hl.st.seen.some(x => x.offset === '200'), 9000);
    const offs = [...new Set(hl.st.seen.map(x => x.offset))]; ok(offs.includes('0') && offs.includes('100') && offs.includes('200') && hl.st.seen.every(x => x.limit === '100'), 'the backup reads all pages of 100 (offsets ' + offs.join(',') + ')');
    api.st.planError = false;
    // ---------- 5. the admin test button for the backup ----------
    const t = (await call('/sec9/api/live/test', { method: 'POST', body: { provider: 'highlightly' } })).j;
    ok(t.ok === true && t.matches >= 230 && t.plan && t.plan.tier === 'BASIC' && t.sample && t.sample.match, 'Test Highlightly: connected, matches counted, plan shown, first match shown (' + JSON.stringify(t).slice(0, 120) + ')');
    ok(!JSON.stringify(t).includes('hlkey') && !JSON.stringify(s).includes('hlkey') && !JSON.stringify(s).includes('livekey'), 'no key ever appears in what the admin receives');
    // ---------- 6. only the backup is set ----------
    S2 = await boot({ HIGHLIGHTLY_KEY: 'hlkey', HIGHLIGHTLY_BASE: 'http://127.0.0.1:' + hp }); const c2 = S2.call;
    const cat2 = (await c2('/sec9/api/categories', { method: 'POST', body: { name: 'Only backup', price: 2000 } })).j.category;
    const gg = (await c2('/sec9/api/games', { method: 'POST', body: { categoryId: cat2.id, day: 'today', home: 'Everton', away: 'Fulham', league: 'Premier League', time: ugTime(), tip: 'Over 1.5 goals', odds: 1.7 } })).j.game;
    hl.st.matches = [hlm(903, 'Everton', 'Fulham', 'Premier League', 'Second half', 70, '2 - 0')]; await c2('/sec9/api/categories/' + cat2.id, { method: 'PUT', body: { name: 'Only backup', price: 2000, live: true } });
    const ob = await wait(async () => { const g = ((await c2('/api/category/' + cat2.id)).j.games || []).find(x => x.id === gg.id); return g && g.live && g.live.m === 70 && g.live.h === 2 ? g : null; });
    ok(!!ob, 'with only the backup key the live score still works');
    hl.st.matches = [hlm(903, 'Everton', 'Fulham', 'Premier League', 'Finished after extra time', 120, '2 - 2')];
    const et = await wait(async () => { const g = ((await c2('/api/category/' + cat2.id)).j.games || []).find(x => x.id === gg.id); return g && g.live && g.live.s === 'AET' ? g : null; });
    ok(!!et, 'a game that went to extra time shows full time'); const aa = (await c2('/sec9/api/games?categoryId=' + cat2.id + '&day=today')).j.games.find(x => x.id === gg.id);
    ok(aa && (aa.result || 'pending') === 'pending' && !aa.score, 'after extra time the backup gives no 90-minute score, so the admin decides (not auto-graded)');
    const nokey = (await c2('/sec9/api/live/test', { method: 'POST', body: {} })).j; ok(nokey.ok === false && /API_FOOTBALL_KEY/.test(nokey.error), 'the main service says no key is set');
    // ---------- 7. a wrong backup key is reported plainly ----------
    S3 = await boot({ HIGHLIGHTLY_KEY: 'wrong', HIGHLIGHTLY_BASE: 'http://127.0.0.1:' + hp }); const bad = (await S3.call('/sec9/api/live/test', { method: 'POST', body: { provider: 'highlightly' } })).j;
    ok(bad.ok === false && /Invalid API key/.test(bad.error), 'a wrong backup key shows the service\'s own message (' + bad.error + ')');
    ok(!/TypeError|ReferenceError|Unhandled/.test(S1.log() + S2.log() + S3.log()), 'no server errors in the logs');
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  finally { [S1, S2, S3].forEach(x => x && x.kill()); api.stop(); hl.stop(); }
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

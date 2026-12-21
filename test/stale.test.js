'use strict';
// Live scores against the real server with a fake API-Football: matching, live status, automatic won/lost, and the guards. Run: node test/live.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { fakeApi, raw, ugDay, ugTime } = require('./fakeapi');
(async () => {
  const api = fakeApi(), ap = await api.start(), port = 4100 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap, KT_LIVE_TICK_MS: '250', KT_LIVE_EVERY_MS: '300', KT_LIVE_STALE_MS: '2500', TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/bk', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DEV = 'c'.repeat(32);
  const call = async (p, o = {}) => { const r = await fetch(U + p, Object.assign({ headers: { 'x-device': DEV, 'Content-Type': 'application/json', 'x-admin-key': 'adminkey123' } }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const wait = async (fn, ms = 6000) => { for (let t = 0; t < ms; t += 120) { const v = await fn(); if (v) return v; await sleep(120); } return null; };
  const games = async cat => (await call('/sec9/api/games?categoryId=' + cat + '&day=today')).j.games;
  try {
    const c = (await call('/sec9/api/categories', { method: 'POST', body: { name: 'Stale', price: 2000 } })).j.category;
    const g1 = (await call('/sec9/api/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home: 'Macarthur', away: 'Central Coast Mariners', league: 'A-League', time: ugTime(), tip: 'Home win', odds: 1.8 } })).j.game;
    api.st.fixtures = [raw(201, 'Macarthur', 'Central Coast Mariners', 'A-League', '1H', 12, 0, 0)];
    await call('/sec9/api/categories/' + c.id, { method: 'PUT', body: { name: 'Stale', price: 2000, live: true } });
    const seen = async () => { const r = (await call('/api/category/' + c.id)).j; return (r.games || []).find(x => x.id === g1.id); };
    const shown = await wait(async () => { const g = await seen(); return g && g.live && g.live.m === 12 ? g : null; });
    ok(!!shown, 'a live score that is being confirmed is shown to members');
    let a = (await call('/sec9/api/games?categoryId=' + c.id + '&day=today')).j.games.find(x => x.id === g1.id);
    ok(a && a.liveStale === false && Number.isFinite(a.liveAge), 'admin sees the score is fresh and how old it is');
    // the service stops answering (allowance used / plan error): the 12' must NOT stay on screen
    api.st.planError = true;
    const gone = await wait(async () => { const g = await seen(); return g && !g.live ? g : null; }, 9000);
    ok(!!gone, 'when the scores can no longer be confirmed, members stop seeing the old minute as live');
    a = (await call('/sec9/api/games?categoryId=' + c.id + '&day=today')).j.games.find(x => x.id === g1.id);
    ok(a && a.liveStale === true && a.live && a.live.m === 12, 'admin still sees the last known score, marked as not confirmed');
    const st = (await call('/sec9/api/settings')).j.live; ok(/Free plans/.test(st.lastErr || '') && st.lastErrAt > 0, 'settings show the last problem the scores service reported');
    // it recovers and the game is over: members see full time
    api.st.planError = false; api.st.fixtures = [raw(201, 'Macarthur', 'Central Coast Mariners', 'A-League', 'FT', 90, 2, 3, true)];
    const ft = await wait(async () => { const g = await seen(); return g && g.live && g.live.s === 'FT' ? g : null; }, 9000);
    ok(!!ft && ft.live.h === 2 && ft.live.a === 3, 'once it answers again members see full time 2 - 3');
    const s2 = (await call('/sec9/api/settings')).j.live; ok(s2.lastOk > 0 && s2.lastErr === '', 'the last-checked time is shown and the problem is cleared');
    ok(s2.everyMin === null || (s2.everyMin >= 2 && s2.everyMin <= 20), 'the polling gap stays between 2 and 20 minutes');
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  finally { srv.kill(); api.stop(); }
  if (/TypeError|ReferenceError|Unhandled/.test(log)) { fail++; console.log('SERVER LOG', log.slice(-400)); }
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

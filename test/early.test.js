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
    // A game that kicks off many hours from now is matched at once (one request for the day), but its score is not asked about until 3 hours before kick-off.
    const hh = Number(ugTime().slice(0, 2));
    if (hh >= 19) { console.log('skipped: too late in the Uganda day for a game 4+ hours ahead'); }
    else {
      const c = (await call('/sec9/api/categories', { method: 'POST', body: { name: 'Early', price: 2000, live: true } })).j.category;
      const f = raw(201, 'Aston Villa', 'Brighton', 'Premier League', 'NS', null, null, null); f.fixture.date = ugDay() + 'T23:30:00+03:00'; api.st.fixtures = [f];
      const g = (await call('/sec9/api/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home: 'Aston Villa', away: 'Brighton', league: 'L', time: '23:30', tip: 'Home win', odds: 1.8 } })).j.game;
      const linked = await wait(async () => { const x = (await games(c.id)).find(y => y.id === g.id); return x && x.fx ? x : null; });
      ok(!!linked && linked.fx === 201, 'a game many hours away is matched to its fixture straight away');
      await sleep(1500); ok(api.st.calls.ids === 0, 'its score is not asked about yet (calls ' + api.st.calls.ids + ')');
      ok(api.st.calls.date === 1, 'one request found the match (calls ' + api.st.calls.date + ')');
    }
  } catch (e) { ok(false, 'test crashed: ' + e.stack); }
  srv.kill(); await api.stop(); console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

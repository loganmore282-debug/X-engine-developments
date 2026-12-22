'use strict';
// The live-score service is asked for the right DATE: the game's own day first, then the day before and after when the match is not there. Run: node test/livedate.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { fakeApi, raw, ugDay, ugTime } = require('./fakeapi');
const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
(async () => {
  const api = fakeApi(), ap = await api.start(), port = 4300 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap, KT_LIVE_TICK_MS: '250', KT_LIVE_EVERY_MS: '300', TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, call = async (p, o = {}) => { const r = await fetch(U + '/sec9/api' + p, Object.assign({ headers: { 'Content-Type': 'application/json', 'x-admin-key': 'adminkey123' } }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  const wait = async (fn, ms = 6000) => { for (let t = 0; t < ms; t += 150) { const v = await fn(); if (v) return v; await sleep(150); } return null; };
  try {
    const c = (await call('/categories', { method: 'POST', body: { name: 'Dates', price: 2000 } })).j.category, today = ugDay(), tomorrow = addDay(today, 1), t = ugTime();
    const g1 = (await call('/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home: 'Liverpool', away: 'Spurs', league: 'Premier League', time: t, tip: 'Home win', odds: 1.8 } })).j.game;
    const g2 = (await call('/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home: 'Arsenal', away: 'Chelsea', league: 'Premier League', time: t, tip: 'Home win', odds: 1.8 } })).j.game;
    const fx = (id, h, a, d) => { const r = raw(id, h, a, 'Premier League', 'NS', null, null, null); r.fixture.date = d + 'T' + t + ':00+03:00'; return r; };
    const far = addDay(today, 4);   // Arsenal - Chelsea is really 4 days away: the day lists (today, yesterday, tomorrow) do not hold it
    api.st.byDate = { [today]: [fx(101, 'Liverpool', 'Tottenham Hotspur', today)] };
    api.st.teamList = [{ id: 42, name: 'Arsenal' }, { id: 49, name: 'Chelsea' }, { id: 7, name: 'Arsenal Tula' }];
    api.st.teamFixtures = { 42: [fx(555, 'Arsenal', 'Fulham', addDay(today, 2)), fx(103, 'Arsenal', 'Chelsea', far)], 49: [fx(103, 'Arsenal', 'Chelsea', far)] };
    ok((await call('/categories/' + c.id, { method: 'PUT', body: { name: 'Dates', price: 2000, live: true } })).j.category.live === true, 'live switch on');
    const gs = await wait(async () => { const l = (await call('/games?categoryId=' + c.id + '&day=today')).j.games; return l.every(g => g.fx) ? l : null; });
    ok(!!gs, 'both games were linked');
    const L = gs || [], a = L.find(g => g.id === g1.id) || {}, b = L.find(g => g.id === g2.id) || {};
    ok(a.fx === 101 && !a.fxDate, 'a match on the day\'s list is linked with no date change and no extra request');
    ok(b.fx === 103 && b.fxDate === far, 'a match not on the day\'s list is found by its teams and keeps the date the service gave (' + b.fxDate + ')');
    ok((api.st.calls.team || 0) <= 2 && (api.st.calls.next || 0) <= 2, 'only a few team requests were used (team ' + api.st.calls.team + ', next ' + api.st.calls.next + ')');
    ok(!(api.st.dates || []).some(d => d === addDay(today, 1) || d === addDay(today, -1)), 'no guessing at neighbouring days when the team search works');
    const before = (api.st.calls.team || 0) + (api.st.calls.next || 0); await sleep(1500);
    ok((api.st.calls.team || 0) + (api.st.calls.next || 0) === before, 'a linked game is not searched again');
    const fg = await call('/games/' + g2.id + '/link', { method: 'POST', body: { fixtureId: null } }); ok(fg.j.game && !fg.j.game.fxDate, 'forgetting the link clears the remembered date');
    // ---------- the plan refuses team search: fall back to the neighbouring days' lists ----------
    api.st.noTeamSearch = true; api.st.byDate[addDay(today, 1)] = [fx(104, 'Brighton', 'Wolves', addDay(today, 1))];
    await call('/games/' + g2.id, { method: 'PUT', body: { home: 'Brighton', away: 'Wolves', league: 'Premier League', time: t, tip: 'Home win', odds: 1.8 } }); await call('/games/' + g2.id + '/link', { method: 'POST', body: { fixtureId: null } });
    const g2b = await wait(async () => { const l = (await call('/games?categoryId=' + c.id + '&day=today')).j.games.find(g => g.id === g2.id); return l && l.fx ? l : null; }, 26000);
    ok(g2b && g2b.fx === 104 && g2b.fxDate === addDay(today, 1), 'when searching by team is not allowed, the next day\'s list is used (' + (g2b && g2b.fx) + ')');
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  srv.kill(); api.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

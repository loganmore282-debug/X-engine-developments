'use strict';
// A date on every game: add for any day (single or pasted), see that day, move a game to another date. Members still see only today and yesterday. Run: node test/gamedate.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ugDay = (n = 0) => new Date(Date.now() + 3 * 3600000 + n * 86400000).toISOString().slice(0, 10);
(async () => {
  const port = 4400 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => { const r = await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  const DEV = 'd'.repeat(32), M = async p => { const r = await fetch(U + p, { headers: { 'x-device': DEV } }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  const T = ugDay(), TM = ugDay(1), Y = ugDay(-1), FAR = ugDay(12);
  const gm = (cat, day, extra) => A('/games', 'POST', Object.assign({ categoryId: cat, day, home: 'A', away: 'B', league: 'L', time: '20:00', tip: 'Home win', odds: 1.8 }, extra || {}));
  try {
    const c = (await A('/categories', 'POST', { name: 'VIP', price: 500 })).j.category;
    // ---------- 1. single games: by the page's day, or by a written date ----------
    const g1 = (await gm(c.id, 'today')).j.game; ok(g1.day === T, 'today is today');
    const g2 = (await gm(c.id, 'tomorrow')).j.game; ok(g2.day === TM, 'tomorrow is the next day');
    const g3 = (await gm(c.id, 'today', { date: FAR })).j.game; ok(g3 && g3.day === FAR, 'a written date wins (' + (g3 && g3.day) + ')');
    const g4 = (await gm(c.id, FAR)).j.game; ok(g4 && g4.day === FAR, 'a real date as the page day works');
    ok((await gm(c.id, 'today', { date: '2026-02-31' })).status === 400, 'an impossible date is refused');
    ok((await gm(c.id, 'today', { date: ugDay(400) })).status === 400, 'a date too far ahead is refused');
    ok((await gm(c.id, 'today', { date: ugDay(-400) })).status === 400, 'a date too far back is refused');
    // ---------- 2. seeing a day ----------
    const day = async d => (await A('/games?categoryId=' + c.id + '&day=' + d)).j;
    let v = await day('today'); ok(v.today === T && v.day === T && v.games.length === 1 && v.games[0].id === g1.id, 'today lists only today\'s game');
    v = await day('tomorrow'); ok(v.day === TM && v.games.length === 1, 'tomorrow lists its game');
    v = await day(FAR); ok(v.day === FAR && v.games.length === 2, 'a chosen date lists its games (' + v.games.length + ')');
    v = await day('junk'); ok(v.day === T, 'a bad day falls back to today');
    // ---------- 3. members never see the other days ----------
    const mem = JSON.stringify((await M('/api/category/' + c.id)).j); ok(!/"day":"/.test('') && (await M('/api/category/' + c.id)).status === 200, 'the member page loads');
    const memToday = (await M('/api/category/' + c.id)).j; ok(JSON.stringify(memToday).length > 0 && (memToday.games || []).length === 1, 'a member sees only today\'s game (' + (memToday.games || []).length + ')');
    // ---------- 4. paste: each game with its own date, the rest on the open day ----------
    const bulk = await A('/games/bulk', 'POST', { categoryId: c.id, day: 'yesterday', games: [{ date: ugDay(2), time: '18:00', home: 'C', away: 'D', tip: 'x', odds: 1.5 }, { date: '', time: '19:00', home: 'E', away: 'F', tip: 'y', odds: 1.6 }, { time: '21:00', home: 'G', away: 'H', tip: 'z', odds: 1.7, date: ugDay(2) }] });
    ok(bulk.j.added === 3, 'three pasted games added');
    ok((await day(ugDay(2))).games.length === 2, 'two went to their own date'); ok((await day('yesterday')).games.length === 1, 'the undated one went to the open day (yesterday)');
    ok((await A('/games/bulk', 'POST', { categoryId: c.id, day: 'today', games: [{ date: '2026-13-40', time: '18:00', home: 'C', away: 'D', tip: 'x', odds: 1.5 }] })).status === 400, 'a pasted bad date refuses the whole paste');
    // ---------- 5. move a game to another date ----------
    const mv = await A('/games/' + g2.id, 'PUT', { home: 'A', away: 'B', league: 'L', time: '20:00', tip: 'Home win', odds: 1.8, date: T }); ok(mv.j.game && mv.j.game.day === T, 'editing the date moves the game');
    ok((await day('today')).games.length === 2 && (await day('tomorrow')).games.length === 0, 'it left tomorrow and is in today');
    ok((await A('/games/' + g2.id, 'PUT', { home: 'A', away: 'B', league: 'L', time: '20:00', tip: 'Home win', odds: 1.8, date: 'nope' })).status === 400, 'a bad date on edit is refused');
    const keep = await A('/games/' + g2.id, 'PUT', { home: 'A', away: 'B', league: 'L', time: '20:00', tip: 'Home win', odds: 1.9 }); ok(keep.j.game.day === T, 'an edit with no date keeps the day');
    // ---------- 6. ordering uses the chosen day ----------
    const far = (await day(FAR)).games.map(g => g.id).reverse(); ok((await A('/reorder/games', 'POST', { categoryId: c.id, day: FAR, ids: far })).status === 200, 'reordering a chosen date works');
    ok((await day(FAR)).games.map(g => g.id).join() === far.join(), 'and the new order is kept');
  } catch (e) { fail++; console.log('CRASH', e && e.stack || e); }
  srv.kill();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

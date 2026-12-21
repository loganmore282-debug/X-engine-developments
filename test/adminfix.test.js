'use strict';
// Three admin bugs: (1) a long press opened the phone's Copy / Web search bar, (2) "Looking for the match..." never said why, (3) deleting or marking a game threw the page back to the top. Run: node test/adminfix.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'); const { chromium } = require('playwright');
const { fakeApi, raw, ugTime } = require('./fakeapi');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function boot(api, ap, port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap, KT_LIVE_TICK_MS: '250', KT_LIVE_EVERY_MS: '300', TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => (await (await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json());
  return { srv, U, A, dir };
}
(async () => {
  const api = fakeApi(), ap = await api.start(), base = 5400 + Math.floor(Math.random() * 300);
  const note = async (setup, wanted) => {      // one fresh server per case: the server tries to find matches at most once every 20 seconds
    const s = await boot(api, ap, base + (note.n = (note.n || 0) + 1));
    const c = (await s.A('/categories', 'POST', { name: 'Live', price: 2000, live: true })).category;
    await setup(s, c);
    const g = (await s.A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'Macarthur FC', away: 'Central Coast Mariners', league: 'A-League', time: ugTime(), tip: 'Home win', odds: 1.8 })).game;
    let got = ''; for (let t = 0; t < 7000 && !got; t += 200) { await sleep(200); const x = (await s.A('/games?categoryId=' + c.id + '&day=today')).games.find(z => z.id === g.id); got = (x && x.fxNote) || ''; }
    s.srv.kill(); return got;
  };
  try {
    api.st.planError = false; api.st.remaining = 100; api.st.fixtures = [raw(1, 'Sydney FC', 'Perth Glory', 'A-League', 'NS', null, null, null), raw(2, 'Wellington Phoenix', 'Adelaide United', 'A-League', 'NS', null, null, null)];
    let n = await note(async () => {}, 'no match'); ok(/^No match found among the 2 games listed for [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}/.test(n), 'no matching fixture -> the game says how many it looked through (' + n + ')');
    api.st.planError = true; n = await note(async () => {}, 'plan'); ok(/^The scores service said: Free plans do not have access/.test(n) && !n.includes('livekey'), 'the scores service\'s own error is shown on the game (' + n.slice(0, 90) + ')'); api.st.planError = false;
    api.st.remaining = 6; n = await note(async s => { await s.A('/live/test', 'POST'); }, 'quota');   // the test button is a call, so the server learns how few are left ok(/^Waiting: only \d+ of 100 live-score requests are left today/.test(n), 'almost no requests left -> it says so (' + n + ')'); api.st.remaining = 100;
    api.st.fixtures = [raw(3, 'Macarthur', 'Central Coast Mariners', 'A-League', 'NS', null, null, null)];
    const s = await boot(api, ap, base + 20), c = (await s.A('/categories', 'POST', { name: 'Live', price: 2000, live: true })).category;
    const g = (await s.A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'Macarthur FC', away: 'Central Coast Mariners', league: 'A-League', time: ugTime(), tip: 'Home win', odds: 1.8 })).game;
    let x = null; for (let t = 0; t < 7000 && !(x && x.fx); t += 200) { await sleep(200); x = (await s.A('/games?categoryId=' + c.id + '&day=today')).games.find(z => z.id === g.id); }
    ok(x && x.fx === 3 && !x.fxNote, '"Macarthur FC" is matched to the real "Macarthur" fixture and the note is empty');

    // ---- the admin page
    const b = await chromium.launch(), errs = [];
    for (let i = 1; i <= 12; i++) await s.A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'Team' + i, away: 'Other' + i, league: 'L', time: '1' + (i % 10) + ':00', tip: 'Draw', odds: 2 });
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
    await p.goto(s.U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('.catrow');
    ok(await p.evaluate(() => document.documentElement.classList.contains('nc') && getComputedStyle(document.querySelector('.catrow')).userSelect === 'none' && getComputedStyle(document.querySelector('.top')).userSelect === 'none'), 'admin: rows and headings cannot be text-selected');
    await p.click('.nav div:nth-child(2)'); await p.waitForSelector('#gl'); await sleep(500);
    const sel = await p.evaluate(() => { const e = document.querySelector('[data-g]'); const r = document.createRange(); r.selectNodeContents(e); const s0 = getSelection(); s0.removeAllRanges(); s0.addRange(r); return new Promise(res => setTimeout(() => res(getSelection().toString().length), 120)); });
    ok(sel === 0, 'admin: a selection made on a game row is cleared at once (' + sel + ' characters left)');
    ok(await p.evaluate(() => { const ev = new Event('contextmenu', { cancelable: true, bubbles: true }); document.querySelector('[data-g]').dispatchEvent(ev); return ev.defaultPrevented; }), 'admin: the long-press menu is blocked on a game row');
    ok(await p.evaluate(() => { const i = document.querySelector('input'); if (!i) return true; const ev = new Event('contextmenu', { cancelable: true, bubbles: true }); i.dispatchEvent(ev); return !ev.defaultPrevented; }), 'admin: typing fields keep their normal menu (paste works)');
    // chips say why
    const chips = await p.locator('.lkc.warn').allInnerTexts(); ok(chips.length >= 1 && chips.every(t => /Tap to link it yourself/.test(t)), 'unlinked games show a chip with the link prompt (' + chips.length + ')');
    // scroll: delete a game far down the list and stay where we are
    await p.evaluate(() => { const sc = document.querySelector('.sc'); sc.scrollTop = sc.scrollHeight; }); await sleep(300);
    const y0 = await p.evaluate(() => document.querySelector('.sc').scrollTop); ok(y0 > 300, 'the games list is long enough to scroll (' + y0 + ')');
    const before = await p.locator('[data-g]').count();
    await p.locator('[data-g] [data-x]').nth(before - 3).scrollIntoViewIfNeeded(); const y1 = await p.evaluate(() => document.querySelector('.sc').scrollTop);
    await p.locator('[data-g] [data-x]').nth(before - 3).click(); await p.waitForSelector('.dlg'); await p.click('.dlg .btn:not(.alt)'); await sleep(900);
    const mx1 = await p.evaluate(() => { const sc = document.querySelector('.sc'); return sc.scrollHeight - sc.clientHeight; }); const after = await p.locator('[data-g]').count(), y2 = await p.evaluate(() => document.querySelector('.sc').scrollTop);
    ok(after === before - 1, 'the game is gone (' + before + ' -> ' + after + ')'); ok(y2 > 0 && Math.abs(y2 - Math.min(y1, mx1)) <= 12, 'after deleting, the page stays where it was, or at the new bottom when the list got shorter than the scroll position (' + y1 + ' -> ' + y2 + ', new bottom ' + mx1 + ')');
    // marking a result also keeps the place
    await p.evaluate(() => { const sc = document.querySelector('.sc'); sc.scrollTop = sc.scrollHeight; }); await sleep(250); const y3 = await p.evaluate(() => document.querySelector('.sc').scrollTop);
    await p.locator('[data-g] [data-r="void"]').last().click(); await sleep(900); const y4 = await p.evaluate(() => document.querySelector('.sc').scrollTop);
    ok(y4 > 0 && Math.abs(y4 - y3) <= 120, 'marking a result keeps the place too (' + y3 + ' -> ' + y4 + ')');
    // a live refresh (another tab changes something) keeps the place
    await s.A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'LiveAdd', away: 'X', league: 'L', time: '09:00', tip: 'Draw', odds: 2 }); await sleep(1500);
    const y5 = await p.evaluate(() => document.querySelector('.sc').scrollTop); ok(y5 > 0 && Math.abs(y5 - y4) <= 200, 'a live refresh does not throw the page to the top (' + y4 + ' -> ' + y5 + ')');
    ok(errs.length === 0, 'no page errors (' + errs.join(' | ').slice(0, 200) + ')');
    await b.close(); s.srv.kill();
  } catch (e) { fail++; console.log('FAIL exception', e && e.stack || e); }
  api.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

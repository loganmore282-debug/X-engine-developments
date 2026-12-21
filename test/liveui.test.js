'use strict';
// The live-score screens in a real browser: admin switch, link chip and picker, Settings card, and the member badge. Needs Playwright.
// Run: NODE_PATH=$(npm root -g) node test/liveui.test.js [screenshot-folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const { fakeApi, raw, ugTime } = require('./fakeapi');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms)), out = process.argv[2] || path.join(os.tmpdir(), 'kt-liveui'); fs.mkdirSync(out, { recursive: true });
(async () => {
  const api = fakeApi(), ap = await api.start(), port = 4200 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', API_FOOTBALL_KEY: 'livekey', API_FOOTBALL_BASE: 'http://127.0.0.1:' + ap, KT_LIVE_TICK_MS: '250', KT_LIVE_EVERY_MS: '300', TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => (await (await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json());
  const c = (await A('/categories', 'POST', { name: "Today's football", price: 3000, icon: 'ball', live: false, code: '7KQ9XA', link: 'https://example.com/b/7KQ9XA' })).category;
  const G = (h, a, tip) => ({ categoryId: c.id, day: 'today', home: h, away: a, league: 'Premier League', time: ugTime(), tip, odds: 1.8 });
  const g1 = (await A('/games', 'POST', G('Liverpool', 'Spurs', 'Home win'))).game, g2 = (await A('/games', 'POST', G('Arsenal', 'Chelsea', 'Over 1.5'))).game, g3 = (await A('/games', 'POST', G('Brentford', 'Burnley', 'BTTS'))).game;
  api.st.fixtures = [raw(101, 'Liverpool', 'Tottenham Hotspur', 'Premier League', '1H', 33, 1, 0), raw(102, 'Arsenal', 'Chelsea', 'Premier League', 'FT', 90, 3, 1, true), raw(105, 'Brentford FC', 'Burnley FC', 'Premier League', 'NS', null, null, null)];
  const b = await chromium.launch(); const errs = [];
  for (const theme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, colorScheme: theme }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
    const shot = async n => { await sleep(350); await p.screenshot({ path: path.join(out, `${theme}-${n}.png`) }); };
    // admin: the category form has the Live scores switch
    await p.goto(U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('.catrow');
    if (theme === 'light') {
      await p.click('.catrow >> nth=0'); await p.waitForSelector('#lv'); ok((await p.getAttribute('#lv', 'data-on')) === '0', 'the Live scores switch starts off');
      await p.click('#lv'); ok((await p.getAttribute('#lv', 'data-on')) === '1', 'it can be switched on'); await shot('catform'); await p.click('#save'); await sleep(500);
      ok((await A('/categories')).categories[0].live === true, 'saving stores Live scores = on');
    }
    // games: the chips appear once the server has linked them
    await p.click('.nav [data-t="games"], .nav div:nth-child(2)'); await p.waitForSelector('#gl');
    await p.waitForSelector('.lkc.ok', { timeout: 8000 }); await sleep(600); await p.click('.nav div:nth-child(2)'); await sleep(600);
    const chips = await p.locator('.lkc').count(); ok(chips === 3, theme + ': every game of a live category shows a live line (' + chips + ')');
    ok((await p.locator('.lkc.ok').count()) >= 2, theme + ': two games linked');
    const clip = await p.evaluate(() => [...document.querySelectorAll('.acts .mini')].filter(m => m.scrollWidth > m.clientWidth + 1 || m.getBoundingClientRect().right > innerWidth).length); ok(clip === 0, theme + ': the Won / Lost / Void buttons are never cut off (' + clip + ' clipped)');
    const txt = await p.locator('.lkc.ok', { hasText: 'Liverpool' }).first().innerText(); ok(/Liverpool vs Tottenham Hotspur/.test(txt) && /Live 33/.test(txt) && /1-0/.test(txt), theme + ': the chip shows the real fixture, the minute and the score (' + txt + ')');
    const fin = await p.locator('.lkc.ok', { hasText: 'Arsenal vs Chelsea' }).innerText(); ok(/Full time 3-1/.test(fin) && /Change/.test(fin), theme + ': a finished game shows Full time 3-1');
    await p.locator('#gl').scrollIntoViewIfNeeded(); await shot('games');
    // an unmatched game can be linked by hand from the picker
    await A('/games/' + g3.id + '/link', 'POST', { fixtureId: null }); api.st.fixtures[2].teams.home.name = 'Brentford London'; api.st.fixtures[2].teams.away.name = 'Burnley Town';
    // 'Brentford vs Burnley' -> 'Brentford London vs Burnley Town' still matches by words; force a mismatch with a different team to test the picker
    await A('/games/' + g3.id, 'PUT', { home: 'Fulham', away: 'Wolves', league: 'L', time: ugTime(), tip: 'BTTS', odds: 1.8 }); await sleep(700);
    await p.click('.nav div:nth-child(2)'); await sleep(700); await p.click('.nav div:nth-child(2)'); await p.waitForSelector('.lkc.warn');
    await p.click('.lkc.warn >> nth=0'); await p.waitForSelector('#lkl .row'); ok((await p.locator('#lkl .row').count()) >= 1, theme + ': the picker lists real fixtures'); await shot('picker');
    await p.fill('#lkq', 'burnley'); await sleep(900); ok((await p.locator('#lkl .row').count()) === 1, theme + ': searching narrows it to one');
    await p.click('#lkl .row'); await p.waitForSelector('.lkc.ok >> text=Burnley'); ok(true, theme + ': picking a match links it');
    // settings
    await p.click('.nav [data-tab="set"]'); await p.waitForSelector('.lvt[data-p="apifootball"]'); ok(/set/.test(await p.locator('.card', { hasText: 'Live scores' }).first().innerText()), theme + ': Settings says the key is set');
    ok(await p.locator('#lvq-apifootball').count() === 1, 'requests left today shown'); await p.click('.lvt[data-p="apifootball"]'); await p.waitForFunction(() => /Connected/.test(document.querySelector('#lvr-apifootball').textContent), null, { timeout: 6000 });
    ok(/Connected\. 3 matches found today\./.test(await p.innerText('#lvr-apifootball')), theme + ': the test button reports the matches found'); await shot('settings');
    await p.fill('#lve', '9'); await p.click('#sv'); await sleep(500); ok((await A('/settings')).liveEveryMin === 9, theme + ': the interval is saved');
    api.st.planError = true; await p.click('.lvt[data-p="apifootball"]'); await p.waitForFunction(() => /Free plans/.test(document.querySelector('#lvr-apifootball').textContent), null, { timeout: 6000 }); ok(true, theme + ': a plan problem is shown in the API\'s words'); api.st.planError = false;
    // member: the live badge
    const m = await ctx.newPage(); await m.goto(U + '/'); await m.waitForSelector('.catrow'); await m.click('.catrow:has(.l) >> nth=0'); await m.waitForSelector('.bs.s-lock .bl');
    await m.waitForSelector('.lvb.on', { timeout: 6000 }); const lv = await m.locator('.lvb.on').first().innerText(); ok(/33'/.test(lv) && /1 - 0/.test(lv), theme + ': members see "33\' - 1 - 0" (' + lv.replace(/\n/g, ' ') + ')');
    ok(await m.locator('.lvb >> text=FT').count() >= 1, theme + ': a finished game shows FT'); const dot = await m.evaluate(() => { const i = document.querySelector('.lvb.on i'); return i ? getComputedStyle(i).animationName : ''; }); ok(dot === 'lvp', theme + ': the live dot pulses'); const lc = await m.evaluate(() => { const e = document.querySelector('.lvb.on'), i = e.querySelector('i'); return [getComputedStyle(e).color, getComputedStyle(i).backgroundColor]; }); ok(lc[0] === 'rgb(252, 120, 0)' && lc[1] === 'rgb(252, 120, 0)', theme + ': the live minute, score and dot are betPawa orange (' + lc.join(' / ') + ')');
    ok(!(await m.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)), theme + ': no sideways scroll'); await sleep(300); await m.screenshot({ path: path.join(out, `${theme}-member.png`) });
    await ctx.close();
  }
  ok(errs.length === 0, 'no page errors: ' + errs.slice(0, 3).join(' | '));
  await b.close(); srv.kill(); api.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

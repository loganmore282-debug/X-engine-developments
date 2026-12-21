'use strict';
// Earlier days on a category page: the server lists them and only accepts a real past date; the page shows a pill for each, they open that day's record, and Back still leaves in one press. Run: node test/days.test.js [screenshot folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'); const { chromium } = require('playwright');
const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ugDay = off => new Date(Date.now() + 3 * 3600000 + off * 86400000).toISOString().slice(0, 10);
(async () => {
  const f = fakes(), fp = await f.start(), port = 5000 + Math.floor(Math.random() * 300), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  // seed the data folder before the server starts: one category with games on today, yesterday and four older days (the admin only writes today and yesterday)
  fs.mkdirSync(dir + '/data', { recursive: true });
  const J = []; const put = (c, i, d) => J.push(JSON.stringify({ c, i, d }));
  put('categories', 'cat1', { id: 'cat1', name: 'Football', price: 3000, icon: 'ball', free: false, hot: false, order: 1, createdAt: 1, code: 'ABC123' });
  put('categories', 'cat2', { id: 'cat2', name: 'Quiet', price: 2000, icon: 'ball', free: false, hot: false, order: 2, createdAt: 2 });
  let n = 0; const g = (day, res, odds) => put('games', 'g' + (++n), { id: 'g' + n, categoryId: 'cat1', day, time: '1' + (n % 9) + ':00', league: 'EPL', home: 'Home' + n, away: 'Away' + n, tip: 'Home win', odds, result: res, score: '', createdAt: n });
  g(ugDay(0), 'pending', 1.5); g(ugDay(-1), 'won', 1.6); g(ugDay(-1), 'lost', 1.7);
  g(ugDay(-2), 'won', 1.8); g(ugDay(-2), 'won', 1.4); g(ugDay(-3), 'lost', 2.0); g(ugDay(-5), 'won', 1.3); g(ugDay(-9), 'pending', 1.2);
  // News articles at awkward moments: September (the browser's en-GB says "Sept"), and either side of Uganda midnight (21:00 UTC)
  const NEWS = [['n1', 'Sept article', Date.UTC(2026, 8, 5, 10, 0)], ['n2', 'Last second of the year', Date.UTC(2026, 11, 31, 20, 59, 59)], ['n3', 'First second of the year', Date.UTC(2026, 11, 31, 21, 0, 0)], ['n4', 'Leap day', Date.UTC(2028, 1, 29, 12, 0)], ['n5', 'End of Feb', Date.UTC(2026, 1, 28, 21, 30)]];
  for (const [id, title, at] of NEWS) put('news', id, { id, title, body: 'Text', ext: '', mime: '', createdAt: at, updatedAt: at });
  fs.writeFileSync(dir + '/data/journal.jsonl', J.join('\n') + '\n');
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/b' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DEV = 'd'.repeat(32), C = async p => { const r = await fetch(U + '/api' + p, { headers: { 'x-device': DEV } }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
  const b = await chromium.launch(); const errs = [];
  try {
    // ---- server
    let r = await C('/category/cat1'); ok(r.s === 200 && Array.isArray(r.j.days) && r.j.days.length === 5 && r.j.yday === ugDay(-1), 'today view lists the five earlier days and says which one is yesterday (' + (r.j.days || []).length + ')');
    ok(r.j.days.map(x => x.day).join() === [-1, -2, -3, -5, -9].map(ugDay).join(), 'earlier days are newest first');
    ok(r.j.days[0].won === 1 && r.j.days[0].total === 2 && r.j.days[1].won === 2 && r.j.days[1].total === 2 && r.j.days[4].total === 0, 'each day carries its won / settled count (a day with nothing settled says 0)');
    ok(r.j.unlocked === false && r.j.games.every(x => x.odds === undefined && x.tip === undefined), 'today stays locked and its tips stay hidden');
    r = await C('/category/cat1?day=' + ugDay(-2)); ok(r.s === 200 && r.j.day === ugDay(-2) && r.j.games.length === 2 && r.j.summary.won === 2 && r.j.summary.total === 2 && r.j.games.every(x => x.tip === 'Home win'), 'an earlier date returns that day\'s games with their results and tips');
    r = await C('/category/cat1?day=yesterday'); ok(r.j.day === ugDay(-1) && r.j.games.length === 2, 'yesterday still works');
    for (const bad of [ugDay(0), ugDay(1), '2024-13-45', '2020-01-01x', '../../etc', 'undefined', '']) { r = await C('/category/cat1?day=' + encodeURIComponent(bad)); ok(r.s === 200 && r.j.day === ugDay(0) && r.j.unlocked === false && !r.j.summary, 'a bad or future date ("' + bad + '") falls back to the locked today'); }
    r = await C('/category/cat2'); ok(r.s === 200 && r.j.days.length === 0, 'a category with no history lists no days');
    r = await C('/category/cat1?day=' + ugDay(-20)); ok(r.s === 200 && r.j.games.length === 0, 'a past day with no games is just empty');

    // ---- the page
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
    await p.goto(U + '/#/c/cat1'); await p.waitForSelector('.seg'); await sleep(500);
    let pills = await p.evaluate(() => [...document.querySelectorAll('.seg [data-seg]')].map(e => e.getAttribute('data-seg') + '|' + e.textContent));
    ok(pills.length === 6 && pills[4] === 'y|Yesterday' && pills[5] === 't|Today' && /^\d{4}-\d\d-\d\d\|(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}$/.test(pills[0]), 'the switch shows the four older days, then Yesterday and Today (' + pills.join(' ; ') + ')');
    ok(pills[0].startsWith(ugDay(-9)) && pills[3].startsWith(ugDay(-2)), 'oldest day on the left, Today on the right');
    const sw = await p.evaluate(() => { const e = document.querySelector('.seg'); return { sw: e.scrollWidth, cw: e.clientWidth, ov: getComputedStyle(e).overflowX }; });
    ok(sw.sw > sw.cw && /auto|scroll/.test(sw.ov), 'the switch scrolls sideways when there are many days');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the page itself does not scroll sideways');
    if (process.argv[2]) { fs.mkdirSync(process.argv[2], { recursive: true }); await p.screenshot({ path: path.join(process.argv[2], 'days-today.png') }); }
    const len0 = await p.evaluate(() => history.length);
    await p.click('[data-seg="' + ugDay(-2) + '"]'); await p.waitForSelector('.bs'); await sleep(400);
    const rec = await p.locator('.bs').innerText(); ok(/Won/.test(rec) && /WINNING ALL 2 TIPS/.test(rec), 'an older day whose tips all won shows the Won slip with the congratulations banner (' + rec.replace(/\s+/g, ' ').slice(0, 90) + ')');
    ok((await p.locator('.bo2.w').count()) === 2 && (await p.evaluate(() => document.querySelector('.seg .on').getAttribute('data-seg'))) === ugDay(-2), 'its two won tips show and its pill is lit');
    ok(await p.evaluate(() => { const s = document.querySelector('.seg'), e = s.querySelector('.on'), r = e.getBoundingClientRect(), q = s.getBoundingClientRect(); return r.left >= q.left - 1 && r.right <= q.right + 1; }), 'the chosen pill is brought fully into view');
    if (process.argv[2]) await p.screenshot({ path: path.join(process.argv[2], 'days-older.png') });
    await p.click('[data-seg="' + ugDay(-3) + '"]'); await sleep(450); ok((await p.locator('.bo2.x').count()) === 1 && (await p.locator('.bs .pl-lost').count()) === 1, 'another day opens its own slip, marked Lost');
    await p.click('[data-seg=y]'); await sleep(450); ok((await p.locator('.bs').count()) === 1 && (await p.locator('[data-seg=y].on').count()) === 1, 'Yesterday shows its slip');
    await p.click('[data-seg="' + ugDay(-9) + '"]'); await sleep(450); ok((await p.locator('.bs .pl-pending').count()) === 1 && (await p.locator('.bo2.w,.bo2.x').count()) === 0 && /Home/.test(await p.locator('.sc').innerText()), 'a day with nothing settled still lists its games, as a Pending slip');
    await p.click('[data-seg=t]'); await sleep(450); ok((await p.locator('[data-seg=t].on').count()) === 1 && (await p.locator('#cta').count()) === 1, 'Today is back with the unlock button');
    ok((await p.evaluate(() => history.length)) === len0, 'switching between all those days added no Back steps');
    await p.click('[data-seg="' + ugDay(-5) + '"]'); await sleep(400); await p.goBack(); await sleep(500); ok(!/^#\/c\//.test(await p.evaluate(() => location.hash)), 'one Back press leaves the category from an older day');
    // direct link to an older day, and the unlock button is offered from there
    await p.goto(U + '/#/c/cat1?d=' + ugDay(-2)); await p.waitForSelector('.bs'); await sleep(400);
    ok((await p.locator('.bs').count()) === 1 && (await p.locator('[data-seg="' + ugDay(-2) + '"].on').count()) === 1 && (await p.locator('#cta').count()) === 1 && /Unlock today/.test(await p.locator('#cta').innerText()), 'a direct link opens that day and still offers today\'s unlock');
    await p.goto(U + '/#/c/cat1?d=2020-02-30'); await p.waitForSelector('.seg'); await sleep(400); ok((await p.locator('[data-seg].on').count()) === 1, 'a made-up date in the link does not break the page');
    // a category with no history keeps the plain two-way switch
    await p.goto(U + '/#/c/cat2'); await p.waitForSelector('.seg'); await sleep(400);
    ok((await p.locator('.seg [data-seg]').count()) === 2 && (await p.locator('.seg.many').count()) === 0, 'with no earlier days the switch stays Yesterday | Today');
    // ---- dates in News (Uganda time, three-letter months)
    await p.goto(U + '/#/news'); await p.waitForSelector('.nw:not(.nwk)'); await sleep(500);
    const nd = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.nw')].map(e => [e.querySelector('b,h3,.nt') ? e.querySelector('b,h3,.nt').textContent.trim() : '', e.querySelector('small').textContent.trim()])));
    ok(nd['Sept article'] === '5 Sep 2026', 'a September article says "Sep", not "Sept" (' + nd['Sept article'] + ')');
    ok(nd['Last second of the year'] === '31 Dec 2026' && nd['First second of the year'] === '1 Jan 2027', 'Uganda midnight splits the year correctly (' + nd['Last second of the year'] + ' / ' + nd['First second of the year'] + ')');
    ok(nd['Leap day'] === '29 Feb 2028' && nd['End of Feb'] === '1 Mar 2026', 'the leap day and the end of February are right (' + nd['Leap day'] + ' / ' + nd['End of Feb'] + ')');
    ok(Object.values(nd).every(x => /^\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$/.test(x)), 'every News date reads "5 Sep 2026" style');
    ok(errs.length === 0, 'no page errors (' + errs.join(' | ').slice(0, 200) + ')');
  } catch (e) { fail++; console.log('FAIL exception', e && e.stack || e); }
  await b.close(); srv.kill(); f.stop && f.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

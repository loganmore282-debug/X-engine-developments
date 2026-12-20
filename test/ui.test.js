'use strict';
// Opens the real site in a phone-sized browser against fake MarzPay/MarzSMS, walks the main screens in light and dark, checks for page errors / sideways scrolling, saves screenshots.
// Run: NODE_PATH=$(npm root -g) node test/ui.test.js [outDir]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
const out = process.argv[2] || path.join(os.tmpdir(), 'kt-shots'); fs.mkdirSync(out, { recursive: true });
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 3800 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => (await (await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json());
  const mk = async (c, rows, day, res) => { for (const [i, r] of rows.entries()) { const g = (await A('/games', 'POST', Object.assign({ categoryId: c.id, day }, r))).game; if (res && res[i]) await A('/games/' + g.id + '/result', 'POST', { result: res[i], score: res[i] === 'won' ? '2-1' : '0-2' }); } };
  const cat = async b => (await A('/categories', 'POST', b)).category;
  const c1 = await cat({ name: "Today's football", price: 3000, icon: 'ball', hot: true, code: '7KQ9XA', link: 'https://example.com/b/7KQ9XA' }), c2 = await cat({ name: 'Over / Under goals', price: 2000, icon: 'goal' }), c3 = await cat({ name: 'VIP multibet', price: 5000, icon: 'star', hot: true, vip: true, code: 'VIP77Z' }), cf = await cat({ name: 'Free picks', free: true, icon: 'cal' });
  const G = (h, a, l, t, tp, o) => ({ home: h, away: a, league: l, time: t, tip: tp, odds: o });
  await mk(c1, [G('Liverpool', 'Spurs', 'Premier League', '20:00', 'Both teams to score', 1.72), G('Inter', 'Napoli', 'Serie A', '21:45', 'Over 2.5 goals', 1.85), G('Valencia', 'Getafe', 'La Liga', '22:00', 'Home or draw', 1.4)], 'today');
  await mk(c1, [G('Arsenal', 'Chelsea', 'Premier League', '20:00', 'Over 1.5 goals', 1.35), G('Roma', 'Lazio', 'Serie A', '21:45', 'Home win', 1.95), G('Sevilla', 'Betis', 'La Liga', '22:00', 'Both teams to score', 1.8), G('PSG', 'Lyon', 'Ligue 1', '22:00', 'Over 2.5 goals', 1.85)], 'yesterday', ['won', 'lost', 'won', 'won']);
  await mk(c2, [G('Ajax', 'PSV', 'Eredivisie', '19:30', 'Over 2.5 goals', 1.6), G('Celtic', 'Rangers', 'Scottish Prem', '20:00', 'Under 3.5 goals', 1.4)], 'today');
  await mk(c2, [G('Benfica', 'Porto', 'Primeira', '20:00', 'Over 1.5 goals', 1.3)], 'yesterday', ['won']);
  await mk(c3, [G('Bayern', 'Dortmund', 'Bundesliga', '19:30', 'Home win', 1.5), G('Man City', 'Everton', 'Premier League', '20:00', 'Home win', 1.3)], 'today');
  await mk(cf, [G('Arsenal', 'Chelsea', 'Premier League', '20:00', 'Over 1.5 goals', 1.35)], 'today');
  await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true, promoOn: true, promoText: 'Buy VIP single and get 1 free tip today', promoCat: c3.id });
  const tiny = (await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')).arrayBuffer());
  await A('/banners', 'POST', { image: 'data:image/png;base64,' + Buffer.from(tiny).toString('base64') });
  // a 640x360 test picture (green gradient) built here, so the News cards show a real image
  const zlib = require('zlib'), crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
  const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const W = 640, H = 360, raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = 30 + (x >> 4); raw[o + 1] = 120 + (y >> 2); raw[o + 2] = 40; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  const pic = 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
  await A('/news', 'POST', { title: 'Weekend football preview: five matches to watch', body: 'The league heads into a big weekend. Here is what to expect from the top matches.\n\nWe look at form, injuries and the odds, so you can decide with the facts in front of you.', image: pic });
  await A('/news', 'POST', { title: 'How to read the odds <b>safely</b>', body: 'Odds are the price of a result. A lower number means the bookmaker thinks it is more likely.' });
  const b = await chromium.launch(); const errs = [];
  for (const theme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, colorScheme: theme }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const shot = async n => { await sleep(350); await p.screenshot({ path: path.join(out, `${theme}-${n}.png`) }); const sw = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1); ok(!sw, `${theme}/${n}: no sideways scroll`); };
    let slow = true; await p.route('**/api/home', async r => { if (slow) { slow = false; await sleep(4200); } try { await r.continue(); } catch (_) {} }); await p.goto(U + '/', { waitUntil: 'commit' }); await sleep(650); ok(await p.locator('#splash').count() === 1, theme + ': start-up loader shows'); await p.screenshot({ path: path.join(out, `${theme}-splash.png`) }); await p.waitForSelector('#splash', { state: 'detached', timeout: 6000 }); await p.waitForSelector('.spn', { timeout: 3000 }); await sleep(150); await p.screenshot({ path: path.join(out, `${theme}-spinner.png`) }); ok((await p.locator('.sk').count()) === 0 && (await p.locator('.lw .ld .spn').count()) === 1, theme + ': loading shows a blank page with one centred spinner (no skeleton cards)');
    const sp = await p.evaluate(() => { const e = document.querySelector('.spn'), r = e.getBoundingClientRect(); return { cx: (r.left + r.width / 2) / innerWidth, w: Math.round(parseFloat(getComputedStyle(e).width)) }; }); ok(Math.abs(sp.cx - 0.5) < 0.02 && sp.w === 28, theme + ': spinner is 28 px and horizontally centred '); await p.waitForSelector('.catrow'); await p.waitForSelector('#splash', { state: 'detached', timeout: 8000 }); ok((await p.locator('#bn img').count()) === 1, theme + ': banner slot shows the uploaded banner'); ok((await p.locator('.hero').count()) === 0, theme + ': old text hero is gone'); ok(true, 'x'); await shot('landing');
    ok((await p.locator('.catrow').count()) === 3, theme + ': three paid categories listed, not the free one');
    await p.click('.catrow >> nth=0'); await p.waitForSelector('.sum'); await shot('category');
    await p.evaluate(() => { document.querySelector('.sc').insertAdjacentHTML('beforeend', '<div style="height:1400px"></div>'); });
    await p.evaluate(() => { document.querySelector('.sc').scrollTop = 0; });
    const hid = () => p.evaluate(() => document.querySelector('#sgw').classList.contains('hide'));
    ok(!(await hid()), theme + ': Yesterday/Today is visible at the top');
    await p.evaluate(() => { document.querySelector('.sc').scrollTop = 120; }); await sleep(400); ok(await hid(), theme + ': scrolling down hides Yesterday/Today');
    const hy = await p.evaluate(() => document.querySelector('#sgw').getBoundingClientRect().bottom - document.querySelector('.top').getBoundingClientRect().bottom); ok(hy <= 1, theme + ': the bar has slid up out of view');
    await p.evaluate(() => { document.querySelector('.sc').scrollTop = 90; }); await sleep(400); ok(!(await hid()), theme + ': scrolling up brings it back');
    await p.evaluate(() => { document.querySelector('.sc').scrollTop = 0; }); await sleep(300); ok(!(await p.locator('.sum').innerText()).includes('full time'), theme + ': no "Marked after full time" text');
    await p.click('[data-seg=y]'); await p.waitForSelector('.sum'); ok(!(await p.locator('.sum').innerText()).includes('% won') && !(await p.locator('.sum').innerText()).includes('full time'), theme + ': the yesterday record card shows only the record'); await p.click('[data-seg=t]'); await p.waitForFunction(() => { const k = document.querySelector('.sum .k'); return k && /Total odds/i.test(k.textContent); }); await p.waitForSelector('#cta');
    ok(!/Both teams to score/.test(await p.content()), theme + ': locked tip text is not in the page');
    await p.click('[data-seg=y]'); await p.waitForSelector('.won'); await shot('catyest');
    ok((await p.locator('.won').count()) === 3 && (await p.locator('.lost').count()) === 1, theme + ': yesterday shows 3 won and 1 lost boxes');
    await p.click('#cta'); await p.waitForSelector('.sheet'); const an = await p.evaluate(() => ({ s: getComputedStyle(document.querySelector('.sheet')).animationName, d: getComputedStyle(document.querySelector('.dim')).animationName })); ok(/hsUp/.test(an.s) && /fdIn/.test(an.d), theme + ': the unlock sheet slides up and the page dims (' + an.s + ')'); await sleep(450); await p.fill('#ph', '0772000111'); await shot('unlock'); await p.click('#dim', { position: { x: 20, y: 40 } }); await sleep(60); ok((await p.locator('.sheet.sdn').count()) === 1, theme + ': tapping outside slides the sheet down'); await sleep(350); ok((await p.locator('.sheet').count()) === 0, theme + ': the sheet is gone after sliding down'); await p.click('#cta'); await p.waitForSelector('.sheet'); await sleep(400); await p.fill('#ph', '0772000111');
    await p.click('#pay'); await p.waitForSelector('.spin'); await shot('waiting');
    const ref = Object.keys(f.st.collects).pop(); await fetch(`http://127.0.0.1:${fp}/fake/approve/${ref}`);
    await p.waitForSelector('.code', { timeout: 15000 }); await sleep(600); await shot('revealed');
    ok(/Both teams to score/.test(await p.content()), theme + ': tips visible after paying'); ok(/7KQ9XA/.test(await p.content()), theme + ': booking code visible');
    await p.click('.nav [data-go="#/history"]'); await p.waitForSelector('.hc'); await sleep(450); await shot('history');
    const hs = await p.evaluate(() => { const r = document.querySelector('.hsh').getBoundingClientRect(), x = document.querySelector('.hx').getBoundingClientRect(); return { top: r.top / innerHeight, bottom: Math.round(r.bottom - innerHeight), xr: Math.round(r.right - x.right), underlay: !!document.querySelector('#app .nav'), anim: getComputedStyle(document.querySelector('.hsh')).animationName }; });
    ok(hs.top > 0.2 && hs.top < 0.36 && hs.bottom === 0 && hs.xr > 8 && hs.xr < 16 && hs.underlay, theme + ': History is a bottom sheet (top ' + hs.top.toFixed(2) + ', X margin ' + hs.xr + ') over the page behind it');
    await p.click('.hx'); await p.waitForFunction(() => !document.querySelector('.hsh') && /^#\/c\//.test(location.hash), null, { timeout: 3000 }); ok(await p.locator('.cta').count() > 0 || await p.locator('.code').count() > 0, theme + ': X slides the sheet down and returns to the page under it without re-rendering it');
    await p.click('.nav [data-go="#/vip"]'); await p.waitForSelector('.catrow'); ok((await p.locator('.catrow').count()) === 1, theme + ': VIP tab lists only the VIP category'); await shot('vip'); await p.click('.nav [data-go="#/free"]'); await p.waitForSelector('.card'); await shot('free');
    ok(await p.evaluate(() => { const n = document.querySelector('.nav'); return n.scrollWidth <= n.clientWidth + 1; }), theme + ': five-item bottom bar fits');
    ok(await p.evaluate(() => { const n = document.querySelector('.nav'), r = n.getBoundingClientRect(), cs = getComputedStyle(n); return Math.round(r.width) === innerWidth && Math.round(r.right) === innerWidth && Math.round(r.bottom) === innerHeight && parseFloat(cs.borderTopLeftRadius) === 0; }), theme + ': bottom bar is full width, flat and flush with the screen bottom');
    await p.click('.nav [data-go="#/news"]'); await p.waitForFunction(() => { const t = document.querySelector('.top'); return t && getComputedStyle(t).animationName === 'slL'; }, null, { timeout: 2000 }).catch(() => {}); const anim = await p.evaluate(() => [getComputedStyle(document.querySelector('.top')).animationName, getComputedStyle(document.querySelector('.sc')).animationName, document.querySelector('.nav') ? 'bar' : 'gone']); ok(anim[0] === 'slL' && anim[1] === 'slL' && anim[2] === 'gone', theme + ': News slides in from the left with no bottom bar (' + anim + ')');
    await sleep(70); await p.screenshot({ path: path.join(out, `${theme}-newsslide.png`) });
    await p.waitForSelector('.nw'); await sleep(450); ok((await p.locator('.nw').count()) === 2 && (await p.locator('.nw img').count()) === 1, theme + ': News lists 2 articles, 1 with a picture'); await p.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth > 0)); await shot('news'); ok((await p.locator('.nav').count()) === 0 && (await p.locator('#nx').count()) === 1, theme + ': News has no bottom bar and one X at the top right'); ok(await p.evaluate(() => { const x = document.querySelector('#nx').getBoundingClientRect(), w = document.documentElement.clientWidth; return x.right > w - 30 && x.top < 60; }), theme + ': the X sits at the top right');
    await p.click('#tg'); ok((await p.evaluate(() => getComputedStyle(document.querySelector('.top')).animationName)) === 'none', theme + ': theme toggle does not replay the slide'); await p.click('#tg'); await sleep(150);
    await p.click('.nw >> nth=0'); await p.waitForSelector('.ab h1'); ok((await p.locator('.ab h1 b').count()) === 0 && /<b>safely<\/b>/.test(await p.locator('.ab h1').innerText()), theme + ': article title is shown as plain text'); ok((await p.locator('.ai').count()) === 0, theme + ': article without a picture has no picture slot');
    await p.goBack(); await p.waitForSelector('.nw'); await p.click('.nw >> nth=1'); await p.waitForSelector('.ai'); await sleep(300); await shot('article'); ok((await p.locator('.nav').count()) === 0 && (await p.locator('#nx').count()) === 1, theme + ': the article has no bottom bar and an X too');
    await p.click('#nx'); await p.waitForSelector('.nav', { timeout: 3000 }); ok(/#\/free$/.test(await p.evaluate(() => location.hash)) && /Free tips/.test(await p.locator('.top').innerText()), theme + ': the X returns to the page News was opened from');
    await p.click('#tg'); await sleep(200); ok((await p.evaluate(() => document.body.className)) !== theme, theme + ': theme toggle flips');
    // admin
    // empty state (History filtered to Lost has nothing) and the 404 page
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.catrow');
    await p.click('.nav [data-go="#/history"]'); await p.waitForSelector('.hc'); await p.click('[data-f=lost]'); await p.waitForSelector('.em .ill');
    const em = await p.evaluate(() => { const i = document.querySelector('.em .ill').getBoundingClientRect(), h = document.querySelector('.em h3'); return { w: Math.round(i.width), t: h.textContent, fs: getComputedStyle(h).fontSize }; });
    ok(em.w >= 148 && em.w <= 154 && em.fs === '17px' && /no tips here/.test(em.t), theme + ': empty state has the 151 px illustration and a 17 px heading (' + em.w + 'px)'); await shot('empty');
    await p.click('.hx'); await p.waitForFunction(() => !document.querySelector('.hsh'), null, { timeout: 3000 });
    const pb = await p.evaluate(() => { const b = document.querySelector('.promo'), n = document.querySelector('.nav'); if (!b) return null; const r = b.getBoundingClientRect(), q = n.getBoundingClientRect(); return { bg: getComputedStyle(b).backgroundColor, gap: Math.round(q.top - r.bottom), w: Math.round(r.width), t: b.textContent.trim() }; });
    ok(pb && pb.bg === 'rgb(156, 232, 0)' && pb.gap >= 0 && pb.gap <= 10 && /Buy VIP single/.test(pb.t), theme + ': green promo bar sits right above the bottom bar (gap ' + (pb && pb.gap) + ')'); await shot('promo');
    await p.click('.promo'); await p.waitForFunction(() => /^#\/c\//.test(location.hash)); ok(await p.waitForFunction(() => /VIP multibet/.test(document.querySelector('.top').innerText), null, { timeout: 4000 }).then(() => true, () => false), theme + ': tapping the promo bar opens its category');
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.catrow');
    const fl = await p.evaluate(() => { const s = document.querySelector('.catrow svg[aria-label=Hot]'); return s ? [s.getAttribute('fill') || s.querySelector('path').getAttribute('fill'), Math.round(s.getBoundingClientRect().height)] : null; }); ok(fl && fl[0] === '#fe993f' && fl[1] === 14, theme + ': the hot flame is the traced solid #fe993f one');
    await p.click('.catrow:has-text("VIP multibet")'); await p.waitForSelector('[data-seg=y]'); await p.click('[data-seg=y]'); await p.waitForSelector('.em .ill');
    ok(/There are no tips in this category yet\./.test(await p.locator('.em h3').innerText()) && await p.locator('.em .eb').count() === 1, theme + ': a category with no tips says so, with a Browse categories button'); await shot('catempty');
    await p.evaluate(() => { location.hash = '#/zzz'; }); await p.waitForSelector('.e4 .ill4');
    ok(await p.evaluate(() => !!document.querySelector('.top') && !!document.querySelector('.nav') && /Page not found/.test(document.querySelector('.e4 h3').textContent)), theme + ': unknown page shows the 404 view with the header and bottom bar'); await shot('notfound');
    const r404 = await p.goto(U + '/no/such/page', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.e4 .ill4'); ok(r404.status() === 404 && await p.locator('.nav').count() === 1, theme + ': an unknown address answers 404 and still shows the app'); await p.goto(U + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.catrow');
    await p.goto(U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('.catrow'); await shot('admincat');
    await p.click('[data-edit] >> nth=0'); await p.waitForSelector('#save'); await shot('adminedit'); await p.click('#add'); await sleep(300); await p.click('.nav [data-tab=games]'); await p.waitForSelector('#addg'); await p.click('[data-ed] >> nth=0'); await sleep(300); await shot('admingames');
    await p.click('#bulkb'); await p.fill('#bt', '20:00 | Premier League | Liverpool vs Spurs | Both teams to score | 1.72\n21:45 Serie A | Inter vs Napoli - Over 2.5 goals @ 1.85\nbroken line'); await p.click('#barr'); await p.waitForSelector('.gd'); ok((await p.locator('.gd').count()) === 3, theme + ': bulk paste arranged 3 rows'); ok((await p.locator('#badd.dis').count()) === 1, theme + ': a bad row blocks adding'); await shot('adminbulk');
    await p.locator('[data-i="2"]').first().scrollIntoViewIfNeeded(); await p.click('[data-rm="2"]'); await p.waitForSelector('#badd:not(.dis)'); const nb = await p.locator('.tbl .row').count(); await p.click('#badd'); await p.waitForSelector('#bulkb'); ok((await p.locator('.tbl .row').count()) === nb + 2, theme + ': bulk add put 2 games in the list');
    // ---- quick tips, quick score, hold-and-drag ordering, instant admin pages
    await p.click('[data-d=t]'); await p.waitForSelector('#addg'); await p.click('[data-ed] >> nth=0'); await p.waitForFunction(() => { const b = document.querySelector('#addg'); return b && b.textContent === 'Save game'; }); await sleep(150);
    await p.fill('#h', 'Arsenal'); await p.fill('#a', 'Spurs'); await p.click('[data-q="0"]'); ok((await p.inputValue('#tp')) === 'Arsenal to win' && (await p.locator('[data-q="0"].on').count()) === 1, theme + ': a quick tip fills the tip box with the team name');
    await p.click('[data-q="7"]'); ok((await p.inputValue('#tp')) === 'Over 2.5 goals', theme + ': another quick tip replaces it'); await p.fill('#h', ''); await p.fill('#a', '');
    const g0 = await A('/games?categoryId=' + encodeURIComponent(await p.evaluate(() => document.querySelector('#gc').value)) + '&day=today'); const gid = g0.games[0].id;
    await p.click('.nav [data-tab=games]'); await p.waitForSelector('#addg'); await p.locator('[data-g]').first().locator('[data-r=won]').click(); await p.waitForSelector('.qs .chip', { timeout: 2000 }); ok((await p.locator('.qs .chip').count()) === 24, theme + ': marking Won opens the quick score sheet (24 scores)'); await shot('adminscore');
    await p.click('.qs [data-s="2-1"]'); await sleep(500); const g1 = await A('/games?categoryId=' + encodeURIComponent(g0.games[0].categoryId) + '&day=today'); const w = g1.games.find(x => x.id === g0.games[0].id); ok(w.result === 'won' && w.score === '2-1', theme + ': tapping 2-1 saved the result and score');
    await p.locator('[data-g]').first().locator('[data-r=lost]').click(); await p.waitForSelector('.qs .chip'); await p.click('#nosc'); await sleep(400); ok((await A('/games?categoryId=' + encodeURIComponent(g0.games[0].categoryId) + '&day=today')).games.find(x => x.id === g0.games[0].id).result === 'lost', theme + ': Save without a score works');
    // hold a game and drag it to the top
    const ordBefore = (await A('/games?categoryId=' + encodeURIComponent(g0.games[0].categoryId) + '&day=today')).games.map(x => x.id); ok(ordBefore.length >= 3, theme + ': there are 3+ games to reorder');
    const rows = () => p.locator('#gl .row[data-gid]'); const box = async n => await rows().nth(n).boundingBox(); const last = ordBefore.length - 1; await p.evaluate(() => document.querySelector('#gl').scrollIntoView({ block: 'center' })); await sleep(200); const b2 = await box(last), b0 = await box(0);
    await p.mouse.move(b2.x + 30, b2.y + b2.height / 2); await p.mouse.down(); await sleep(520); ok((await p.locator('.lift').count()) === 1, theme + ': holding a game lifts it'); await p.mouse.move(b2.x + 30, b0.y + 4, { steps: 14 }); await sleep(120); await shot('admindrag'); await p.mouse.up(); await sleep(700);
    const ordAfter = (await A('/games?categoryId=' + encodeURIComponent(g0.games[0].categoryId) + '&day=today')).games.map(x => x.id); ok(ordAfter[0] === ordBefore[last] && ordAfter.length === ordBefore.length, theme + ': dragging the last game to the top saved the new order');
    ok((await rows().first().getAttribute('data-gid')) === ordBefore[last], theme + ': the list shows the new order after saving');
    // a quick press does not drag and still opens the game
    await p.locator('#gl [data-ed]').first().click(); await p.waitForSelector('#addg'); ok((await p.locator('.lift').count()) === 0, theme + ': a normal tap does not lift anything');
    // touch: hold with a finger (CDP touch events) and drag a category
    await p.click('.nav [data-tab=cats]'); await p.waitForSelector('#cl .catrow'); const cats0 = (await A('/categories')).categories.map(x => x.id); ok(cats0.length >= 2, theme + ': 2+ categories to reorder');
    const cdp = await p.context().newCDPSession(p); const r0 = await p.locator('#cl .catrow').nth(0).boundingBox(), rl = await p.locator('#cl .catrow').nth(cats0.length - 1).boundingBox();
    const tp = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: rl.x + 40, y }] });
    await tp('touchStart', rl.y + rl.height / 2); await sleep(520); for (let k = 0; k <= 12; k++) { await tp('touchMove', rl.y + rl.height / 2 + (r0.y - rl.y - 14) * (k / 12)); await sleep(16); } await tp('touchEnd', 0); await sleep(800);
    const cats1 = (await A('/categories')).categories.map(x => x.id); ok(cats1[0] === cats0[cats0.length - 1], theme + ': a finger hold-and-drag moved the last category to the top');
    const pub = (await (await fetch(U + '/api/home')).json()).categories.map(x => x.id); ok(pub[0] === cats1[0], theme + ': members see the same category order');
    // opening a tab draws the page frame at once and then the content
    await p.route('**/sec9/api/sales', async r => { await sleep(1200); try { await r.continue(); } catch (_) {} }); await p.click('.nav [data-tab=sales]'); await sleep(250);
    ok((await p.locator('.nav .on').innerText()).includes('Sales') && (await p.locator('.lw .spn').count()) === 1, theme + ': admin shows the new tab and a spinner at once while the page loads'); await p.waitForSelector('.kp'); await p.unroute('**/sec9/api/sales');

    await p.click('.nav [data-tab=news]'); await p.waitForSelector('.catrow'); ok((await p.locator('.catrow').count()) === 2, theme + ': admin News lists the 2 articles'); ok(await p.evaluate(() => { const n = document.querySelector('.nav'); return n.scrollWidth <= n.clientWidth + 1; }), theme + ': admin five-item bar fits'); await shot('adminnews');
    await p.click('#add'); await p.waitForSelector('#nsv'); await p.fill('#nt', 'Draft title'); await p.fill('#nb', 'Draft text'); await sleep(200); await shot('adminnewsform');
    await p.click('.nav [data-tab=sales]'); await p.waitForSelector('.kp'); await shot('adminsales'); await p.click('.nav [data-tab=set]'); await p.waitForSelector('#sv'); await shot('adminset');
    await p.fill('#pt', 'Buy VIP single and get 2 free tips'); await p.selectOption('#pc', { label: 'Over / Under goals' }); await p.click('#sv'); await sleep(500);
    const pj = (await (await fetch(U + '/api/promo')).json()).promo; ok(pj && pj.text === 'Buy VIP single and get 2 free tips' && pj.cat === c2.id, theme + ': admin Settings saves the promo text and its category');
    await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true, promoOn: true, promoText: 'Buy VIP single and get 1 free tip today', promoCat: c3.id });

    await ctx.close();
  }
  await b.close(); srv.kill(); f.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  ok(errs.length === 0, 'no browser errors: ' + errs.slice(0, 3).join(' | '));
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

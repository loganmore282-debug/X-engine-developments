'use strict';
// Real-phone-style checks (touch, mobile viewport) on: the page frame never scrolls and the bottom bar stays glued to the bottom,
// hold-and-drag ordering stays tidy (rows never pile on each other), and the delete dialog is our own (never the browser's box).
// Run: NODE_PATH=$(npm root -g) node test/layout.test.js [outDir]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright'); const fakes = require('./fakes');
const out = process.argv[2] || path.join(os.tmpdir(), 'kt-layout'); fs.mkdirSync(out, { recursive: true });
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 3900 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => (await (await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json());
  const names = ['SURE', 'AKATAFA', '10+ ODDS', '100+ ODDS', 'LATE KICKOFF', 'AKATAMBULA', 'SPECIAL TKT', 'VVIP', 'WEEKEND PICKS', 'FREE DAILY'];
  const cats = []; for (const [i, n] of names.entries()) cats.push((await A('/categories', 'POST', { name: n, price: 3000 + i * 500, icon: 'star', hot: i % 2 === 0, vip: i % 3 === 0 })).category);
  const T = ['20:00', '20:30', '21:00', '21:45', '22:00', '22:30', '23:00', '23:45'], teams = [['Arsenal', 'Chelsea'], ['Roma', 'Lazio'], ['Sevilla', 'Betis'], ['PSG', 'Lyon'], ['Ajax', 'PSV'], ['Celtic', 'Rangers'], ['Benfica', 'Porto'], ['Inter', 'Napoli']];
  for (const [i, t] of T.entries()) await A('/games', 'POST', { categoryId: cats[7].id, day: 'today', home: teams[i][0], away: teams[i][1], league: 'League ' + (i + 1), time: t, tip: 'Over 2.5 goals', odds: 1.3 + i / 10 });
  const b = await chromium.launch(); const errs = []; const dialogs = [];
  const sizes = [[360, 640], [412, 915], [390, 844]];
  for (const [w, h] of sizes) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); p.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
    const cdp = await ctx.newCDPSession(p);
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const swipe = async (x, y1, y2, steps = 8) => { await touch('touchStart', x, y1); for (let k = 1; k <= steps; k++) { await touch('touchMove', x, y1 + (y2 - y1) * k / steps); await sleep(12); } await touch('touchEnd'); await sleep(60); };
    const frame = async (label) => p.evaluate(() => { const nav = document.querySelector('.nav'), top = document.querySelector('.top'), se = document.scrollingElement; const nr = nav.getBoundingClientRect(), tr = top.getBoundingClientRect(); return { navBottom: nr.bottom, innerH: innerHeight, topTop: tr.top, docScroll: se.scrollTop, docH: se.scrollHeight, ih: innerHeight }; });
    const check = async (label) => { const r = await frame(); ok(Math.abs(r.navBottom - r.innerH) <= 0.6, `${w}x${h} ${label}: bottom bar is glued to the bottom (bar ${r.navBottom}, screen ${r.innerH})`); ok(Math.abs(r.topTop) <= 0.6, `${w}x${h} ${label}: header stays at the top (${r.topTop})`); ok(r.docScroll === 0 && r.docH <= r.ih + 1, `${w}x${h} ${label}: the page itself cannot scroll (scrollTop ${r.docScroll}, height ${r.docH} vs ${r.ih})`); };
    // ---- member app
    await p.goto(U + '/'); await p.waitForSelector('.catrow'); await sleep(1800); await check('home');
    await p.evaluate(() => window.scrollTo(0, 300)); await check('home after trying to scroll the page');
    for (let k = 0; k < 6; k++) await swipe(w / 2, h * 0.7, h * 0.2); await check('home after swiping past the end of the list');
    for (let k = 0; k < 3; k++) await swipe(w / 2, h * 0.3, h * 0.85); await check('home after swiping past the top');
    await p.setViewportSize({ width: w, height: h + 70 }); await sleep(200); await check('home when the browser bar hides (taller screen)'); await p.setViewportSize({ width: w, height: h });
    // ---- admin app
    await p.goto(U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('#cl .catrow'); await sleep(500); await check('admin categories');
    for (let k = 0; k < 6; k++) await swipe(w / 2, h * 0.7, h * 0.2); await check('admin categories after swiping past the end');
    await p.screenshot({ path: path.join(out, `admin-end-${w}.png`) });
    await ctx.close();
  }
  // ---- hold-and-drag: tidy frames, real finger
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); p.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
  const cdp = await ctx.newCDPSession(p); const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await p.goto(U + '/sec9/'); await p.fill('#k', 'adminkey123'); await p.click('#go'); await p.waitForSelector('#cl .catrow'); await sleep(400);
  const tidy = async (sel, label) => p.evaluate(({ sel }) => { const rs = [...document.querySelectorAll(sel)].filter(e => !e.classList.contains('lift')).map(e => e.getBoundingClientRect()).sort((a, b) => a.top - b.top); let worst = 0; for (let i = 1; i < rs.length; i++) worst = Math.max(worst, rs[i - 1].bottom - rs[i].top); const l = document.querySelector('.lift'); let bg = null; if (l) { bg = getComputedStyle(l).backgroundColor; } return { worst, bg, lifted: !!l, z: l ? getComputedStyle(l).zIndex : null }; }, { sel });
  const dragRun = async (sel, boxSel, label, fromIdx, toIdx) => {
    await p.locator(boxSel).scrollIntoViewIfNeeded(); await p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), boxSel); await sleep(250);
    const rows = p.locator(sel); const n = await rows.count(); const rf = await rows.nth(fromIdx).boundingBox(); const rt = await rows.nth(toIdx).boundingBox(); const x = rf.x + 60, y1 = rf.y + rf.height / 2, y2 = rt.y + rt.height / 2 + (toIdx < fromIdx ? -4 : 4);
    await touch('touchStart', x, y1); await sleep(520); let worstAll = 0, shots = 0, sawLift = false, opaque = true; const steps = 16;
    for (let k = 1; k <= steps; k++) { await touch('touchMove', x, y1 + (y2 - y1) * k / steps); await sleep(40); const t = await tidy(sel, label); worstAll = Math.max(worstAll, t.worst); sawLift = sawLift || t.lifted; if (t.bg && /rgba\(.*,\s*0(\.\d+)?\)$/.test(t.bg)) opaque = false; if (k === 5 || k === 10 || k === 16) { await p.screenshot({ path: path.join(out, `${label}-${++shots}.png`) }); } }
    await touch('touchEnd'); await sleep(700);
    ok(sawLift, `${label}: the held row lifts`); ok(worstAll <= 1.5, `${label}: the other rows never pile on each other during the drag (worst overlap ${worstAll.toFixed(1)}px)`); ok(opaque, `${label}: the lifted row has a solid background (its text can't blend with the rows beneath)`);
    return n;
  };
  const idsOf = async sel => p.evaluate(s => [...document.querySelectorAll(s)].map(e => e.getAttribute('data-edit') || e.getAttribute('data-gid')), sel);
  const before = await idsOf('#cl .catrow'); await dragRun('#cl .catrow', '#cl', 'cats-drag', before.length - 1, 1); const after = await idsOf('#cl .catrow');
  ok(after[1] === before[before.length - 1] && after.length === before.length, 'categories: the last category moved to position 2 and nothing was lost'); ok(JSON.stringify((await A('/categories')).categories.map(c => c.id)) === JSON.stringify(after), 'categories: the saved order equals what the screen shows');
  await p.click('.nav [data-tab=games]'); await p.waitForSelector('#addg'); await p.selectOption('#gc', cats[7].id); await p.waitForSelector('#gl .row[data-gid]'); await sleep(400);
  const gb = await idsOf('#gl .row[data-gid]'); ok(gb.length === 8, 'games: 8 games listed'); await dragRun('#gl .row[data-gid]', '#gl', 'games-drag', 0, 5); const ga = await idsOf('#gl .row[data-gid]');
  ok(ga[5] === gb[0] && ga.length === 8, 'games: the first game moved down to position 6'); ok(JSON.stringify((await A('/games?categoryId=' + cats[7].id + '&day=today')).games.map(g => g.id)) === JSON.stringify(ga), 'games: the saved order equals what the screen shows');
  // ---- our own delete dialog
  await p.evaluate(() => document.querySelector('#gl').scrollIntoView({ block: 'center' })); await sleep(200); const cnt = () => p.locator('#gl .row[data-gid]').count();
  await p.locator('#gl [data-x]').first().click(); await p.waitForSelector('.dlg'); await sleep(260); ok((await p.locator('.dlg .dt').innerText()) === 'Delete this game?' && (await p.locator('.dlg #dy').innerText()) === 'Delete', 'delete: our own dialog shows a title and a red Delete button'); await p.screenshot({ path: path.join(out, 'dialog.png') });
  await p.click('.dlg #dn'); await sleep(300); ok((await p.locator('.dlg').count()) === 0 && (await cnt()) === 8, 'delete: Cancel closes the dialog and keeps the game');
  await p.locator('#gl [data-x]').first().click(); await p.waitForSelector('.dlg'); await p.keyboard.press('Escape'); await sleep(300); ok((await p.locator('.dlg').count()) === 0 && (await cnt()) === 8, 'delete: Escape cancels too');
  await p.locator('#gl [data-x]').first().click(); await p.waitForSelector('.dlg'); await p.click('.dlgw .dim', { position: { x: 6, y: 6 } }); await sleep(300); ok((await p.locator('.dlg').count()) === 0 && (await cnt()) === 8, 'delete: tapping outside cancels too');
  await p.locator('#gl [data-x]').first().click(); await p.waitForSelector('.dlg'); await p.click('.dlg #dy'); await sleep(700); ok((await cnt()) === 7, 'delete: the red Delete button removes the game'); ok(dialogs.length === 0, 'the browser\'s own popup was never used (' + dialogs.join('|') + ')');
  // ---- theme change spreads as a circle from the toggle button (admin here; the member app uses the same helper)
  const circle = async (label) => {
    const was = await p.evaluate(() => document.body.className); const bb = await p.locator('#tg').boundingBox();
    await p.click('#tg'); const seen = []; let moving = false;
    for (let k = 0; k < 14; k++) { const a = await p.evaluate(() => { const an = document.documentElement.getAnimations({ subtree: true }).find(x => x.effect && x.effect.pseudoElement === '::view-transition-new(root)'); if (!an) return null; const kf = an.effect.getKeyframes(); return { t: an.currentTime, from: kf[0].clipPath, to: kf[kf.length - 1].clipPath }; }); if (a) { seen.push(a); } await sleep(50); }
    const now = await p.evaluate(() => document.body.className); await sleep(800);
    ok(seen.length >= 3, `${label}: the new theme is revealed by an animation (${seen.length} samples)`); ok(seen.length && /^circle\(0px at/.test(seen[0].from) && /circle\(\d+(\.\d+)?px at/.test(seen[0].to), `${label}: it starts from a single point (${seen[0] && seen[0].from}) and grows`);
    const cx = Math.round(bb.x + bb.width / 2); ok(seen.length && new RegExp('at ' + cx + '(\\.\\d+)?px').test(seen[0].from), `${label}: the circle starts at the toggle button (x ${cx})`);
    ok(was !== now && now === (await p.evaluate(() => document.body.className)), `${label}: the theme flipped (${was} to ${now})`);
    await p.click('#tg'); await sleep(900); ok((await p.evaluate(() => document.body.className)) === was, `${label}: and flips back`);
  };
  await p.click('.nav [data-tab=cats]'); await p.waitForSelector('#cl .catrow'); await circle('admin theme');
  await p.goto(U + '/'); await p.waitForSelector('.catrow'); await sleep(1800); await circle('member theme');
  await p.screenshot({ path: path.join(out, 'theme-after.png') });
  ok(errs.length === 0, 'no page errors: ' + errs.join(' | ')); await b.close(); srv.kill(); f.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

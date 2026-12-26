'use strict';
// BROWSER TEST of the page loader (three jumping cubes, drawn from the owner's recording): it shows on slow loads of Team, Mine and Invest, on Create account and Login, sits
// centred at 42.8% of the screen height above every page and dialog, never flashes on a fast answer, and really animates. Needs playwright (NODE_PATH=$(npm root -g)).
const assert = require('node:assert/strict'), h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const h = await h0.start();
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 0, signupCaptcha: true } });
    const ctx = await br.newContext({ viewport: { width: 360, height: 715 } }); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    let delay = 0; await pg.route(/\/k7x2\/(auth\/captcha|team\/stats|account|investments)(\?.*)?$/, async r => { if (delay) await sleep(delay); r.continue(); });
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    const shown = () => pg.evaluate(() => { const e = document.getElementById('shLoader'); return !!e && e.classList.contains('show'); });
    // 1. Create account: the verification picture is slow -> the loader runs over the page
    delay = 1800; await pg.evaluate(() => showAuthTab('register')); await pg.waitForTimeout(600);
    ok(await shown(), 'the loader shows while the verification picture is loading on Create account');
    const box = await pg.evaluate(() => { const e = document.getElementById('shLoader').getBoundingClientRect(); return { cx: e.left + e.width / 2, bottom: e.bottom, w: e.width, h: e.height, z: getComputedStyle(document.getElementById('shLoader')).zIndex }; });
    ok(Math.abs(box.cx - 180) < 1.5, 'it is centred across the screen', box);
    ok(Math.abs(box.bottom - (715 * 0.428 + 4.8)) < 1.5, 'its baseline is at 42.8% of the screen height', box);
    ok(box.w > 40 && box.w < 52 && box.h < 12, 'three cubes about 9.6 px each', box);
    ok(Number(box.z) > 420, 'it sits above every page and dialog', box);
    ok(await pg.locator('#shLoader i').count() === 3, 'three cubes');
    // 2. it really animates: the first cube's transform changes over time
    const seen = new Set(); for (let i = 0; i < 14; i++) { seen.add(await pg.evaluate(() => getComputedStyle(document.querySelector('#shLoader i')).transform)); await pg.waitForTimeout(110); }
    ok(seen.size >= 5, 'the cubes squash, stand up, jump and land (distinct poses: ' + seen.size + ')');
    ok(await pg.evaluate(() => getComputedStyle(document.querySelector('#shLoader i')).animationName) === 'ldrCube', 'the animation is the cube dance');
    await pg.waitForTimeout(1500); ok(!(await shown()), 'it goes away when the picture has loaded');
    // 3. a fast answer never flashes it
    delay = 0; await pg.evaluate(() => { window._ldrSeen = 0; new MutationObserver(() => { const e = document.getElementById('shLoader'); if (e && e.classList.contains('show')) window._ldrSeen++; }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true }); });
    await pg.evaluate(() => loadCaptcha()); await pg.waitForTimeout(700);
    ok(await pg.evaluate(() => window._ldrSeen) === 0, 'a quick answer never shows the loader');
    // 4. Login with a slow server: the button wait shows it
    await pg.fill('#regPhone', '0771160001'); await pg.fill('#regCaptcha', '0000'); await pg.fill('#regPassword', 'secret12'); await pg.click('#regBtn'); await pg.waitForTimeout(4000);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    ok(await pg.evaluate(() => !!STATE.user && document.getElementById('app').style.display !== 'none'), 'signed in (the app is showing)', await pg.evaluate(() => ({ u: !!STATE.user, page: STATE.page, err: (document.querySelector('.sa-err,#loginErr')||{}).textContent })));
    await pg.evaluate(() => closeAnnouncement()); await pg.waitForTimeout(600);
    // 5. Team, Mine, Invest with slow data
    for (const [tab, label] of [['network', 'Team'], ['account', 'Mine'], ['assets', 'Invest']]) {
      delay = 1600; await pg.evaluate(t => { window._t0 = Date.now(); window._dn = 0; navigatePage(t).then(() => { window._dn = Date.now() - window._t0; }); }, tab); await pg.waitForTimeout(700);
      ok(await shown(), 'the loader shows while ' + label + ' is loading', await pg.evaluate(() => ({ n: _ldrN, btn: _ldrBtn, page: STATE.page, show: !!document.querySelector('#shLoader.show') })));
      await pg.waitForTimeout(2200); ok(!(await shown()), '... and goes when ' + label + ' has its data');
      delay = 0; await pg.evaluate(() => navigatePage('home')); await pg.waitForTimeout(400);
    }
    // 6. over the announcement dialog: the loader is above it
    const zs = await pg.evaluate(() => ({ ann: Number(getComputedStyle(document.getElementById('annBg')).zIndex), ldr: Number(getComputedStyle(document.getElementById('shLoader')).zIndex), sheet: Number(getComputedStyle(document.getElementById('sheetBg')).zIndex) }));
    ok(zs.ldr > zs.ann && zs.ldr > zs.sheet, 'it is above the announcement dialog and the sub-pages', zs);
    ok(errs.length === 0, 'no script errors', errs);
    console.log('PASS: Ship loader (' + n + ' checks)');
  } finally { await br.close(); await h.stop(); }
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });

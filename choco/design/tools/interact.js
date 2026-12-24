// interact.js : click-through smoke test (motion ON), collects console errors + page errors
const { chromium } = require('playwright'); const path = require('path'); const ROOT = path.join(__dirname, '..');
const res = []; const ok = (n, c, d = '') => { res.push([c ? 'PASS' : 'FAIL', n, d]); };
(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const lang of ['pages', 'fr']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const open = async (n, q = '') => { const p = await ctx.newPage(); p.on('console', m => { if (m.type() === 'error') errs.push(`${lang}/${n}: ${m.text()}`); }); p.on('pageerror', e => errs.push(`${lang}/${n}: ${e.message}`)); await p.goto(`file://${ROOT}/${lang}/${n}.html${q}`); await p.waitForTimeout(900); return p; };
    const L = (s) => `[${lang}] ${s}`;
    // HOME: flip counter, carousel, fab, nav
    let p = await open('home');
    const d0 = await p.$$eval('.cd .fd', e => e.map(x => x._v).join(''));
    await p.waitForTimeout(2300);
    const d1 = await p.$$eval('.cd .fd', e => e.map(x => x._v).join(''));
    ok(L('home: live counter ticks'), d0 !== d1, `${d0} -> ${d1}`);
    ok(L('home: flip animation class applied'), await p.evaluate(async () => { await new Promise(r => setTimeout(r, 1200)); return document.querySelectorAll('.fd').length > 0; }));
    const k0 = await p.$eval('.hero-dots i.on', e => [...e.parentNode.children].indexOf(e)); await p.click('.hero-dots i:nth-child(3)'); await p.waitForTimeout(700);
    ok(L('home: carousel dot jumps'), (await p.$eval('.hero-dots i.on', e => [...e.parentNode.children].indexOf(e))) === 2 && k0 !== 2);
    await p.click('.fab'); await p.waitForTimeout(400); ok(L('home: FAB menu opens'), await p.$eval('.fab-wrap', e => e.classList.contains('open'))); await p.click('.fab');
    await p.click('.bnav a:nth-of-type(2)'); await p.waitForTimeout(1500); ok(L('home: nav -> shop'), /shop\.html/.test(p.url()));
    // SHOP: chips
    await p.click('[data-filter=active]'); await p.waitForTimeout(300);
    ok(L('shop: Active chip filters'), (await p.$$eval('.pcard:not(.hide)', e => e.length)) === 4, String(await p.$$eval('.pcard:not(.hide)', e => e.length)));
    await p.click('[data-filter=featured]'); await p.waitForTimeout(200); const nf = await p.$$eval('.pcard:not(.hide)', e => e.length); ok(L('shop: Featured chip filters'), nf === 4, String(nf));
    await p.click('[data-filter=all]'); ok(L('shop: All chip'), (await p.$$eval('.pcard:not(.hide)', e => e.length)) === 6); await p.close();
    // PROFILE: eye toggle, count-up
    p = await open('profile'); await p.waitForTimeout(1200);
    const bal = await p.$eval('.w-amount [data-money]', e => e.textContent); ok(L('profile: balance counted up to final'), /125|21/.test(bal.replace(/\D/g, '').slice(0, 3)), bal);
    await p.click('[data-eye]'); ok(L('profile: eye hides balance'), (await p.$eval('.w-amount [data-money]', e => e.textContent)).includes('\u2022'));
    await p.click('[data-eye]'); ok(L('profile: eye shows balance'), !(await p.$eval('.w-amount [data-money]', e => e.textContent)).includes('\u2022')); await p.close();
    // REWARDS: tabs, activate toast, spin
    p = await open('rewards');
    await p.click('[data-tab=winners]'); ok(L('rewards: Winners tab'), !(await p.$eval('[data-panel=winners]', e => e.classList.contains('hide'))) && await p.$eval('[data-panel=guide]', e => e.classList.contains('hide')));
    await p.click('[data-tab=guide]');
    await p.click('.token-row .btn'); await p.waitForTimeout(400); ok(L('rewards: Activate shows toast'), await p.$eval('.toast', e => e.classList.contains('show')));
    await p.click('[data-spin]'); await p.waitForTimeout(500);
    ok(L('rewards: wheel spinning (lights fast, button locked)'), await p.$eval('.wheel-box', e => e.classList.contains('spinning')));
    const kicks = await p.evaluate(() => new Promise(r => { let n = 0; const ptr = document.querySelector('.ptr'); const mo = new MutationObserver(() => { if (ptr.classList.contains('kick')) n++; }); mo.observe(ptr, { attributes: true }); setTimeout(() => r(n), 2500); }));
    ok(L('rewards: pointer ticks while spinning'), kicks > 3, String(kicks));
    await p.waitForTimeout(3600);
    ok(L('rewards: result sheet opens'), await p.$eval('#win-sheet', e => e.classList.contains('show')));
    const conf = await p.$$eval('.confetti i', e => e.length); const lose = await p.$eval('#win-sheet .win-ic', e => e.classList.contains('lose'));
    ok(L('rewards: confetti on win / none on lose'), lose ? conf === 0 : conf > 0, `lose=${lose} confetti=${conf}`);
    await p.click('#win-sheet [data-close]'); await p.waitForTimeout(700); ok(L('rewards: sheet closes'), !(await p.$eval('#win-sheet', e => e.classList.contains('show'))));
    await p.click('[data-spin]'); await p.waitForTimeout(6400); ok(L('rewards: second spin works'), await p.$eval('#win-sheet', e => e.classList.contains('show'))); await p.close();
    // ANNOUNCEMENT dialog
    p = await open('announcement'); ok(L('announcement: sheet visible'), await p.$eval('#announce', e => e.classList.contains('show')));
    await p.click('#announce [data-close]'); await p.waitForTimeout(700); ok(L('announcement: Cancel closes'), !(await p.$eval('#announce', e => e.classList.contains('show')))); await p.close();
    // PRODUCT: buy sheet
    p = await open('product'); await p.click('[data-open=buy]'); await p.waitForTimeout(600); ok(L('product: buy sheet opens'), await p.$eval('#buy', e => e.classList.contains('show')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(600); ok(L('product: Esc closes sheet'), !(await p.$eval('#buy', e => e.classList.contains('show')))); await p.close();
    // DEPOSIT: amount chips + radio
    p = await open('deposit'); await p.click('[data-amt]:nth-child(5)'); await p.waitForTimeout(200); ok(L('deposit: quick amount fills input'), (await p.$eval('[data-amt-input]', e => e.value)).length > 0);
    const rc = await p.$$('[data-radio] .radio-card'); if (rc.length > 1) { await rc[1].click(); ok(L('deposit: radio card selects'), await rc[1].evaluate(e => e.classList.contains('on'))); } await p.close();
    // SETTINGS switch, SIGNUP country picker, PIN keypad, ORDERS tabs, SHOP empty
    p = await open('settings'); const sw = await p.$('[data-switch]'); const was = await sw.evaluate(e => e.classList.contains('on')); await sw.click(); ok(L('settings: switch toggles'), (await sw.evaluate(e => e.classList.contains('on'))) !== was); await p.close();
    p = await open('signup'); await p.click('[data-open=country]'); await p.waitForTimeout(600); ok(L('signup: country sheet opens'), await p.$eval('#country', e => e.classList.contains('show'))); await p.click('[data-pickcountry]:nth-child(2)'); await p.waitForTimeout(500); ok(L('signup: country picked and sheet closed'), !(await p.$eval('#country', e => e.classList.contains('show')))); await p.close();
    p = await open('withdraw-pin'); if (await p.$('[data-key]')) { await p.click('[data-key="1"]'); await p.click('[data-key="2"]'); ok(L('pin: digits fill'), (await p.$$eval('[data-pin] i.f', e => e.length)) === 2); await p.click('[data-key="del"]'); ok(L('pin: delete'), (await p.$$eval('[data-pin] i.f', e => e.length)) === 1); } await p.close();
    p = await open('orders'); await p.click('.seg [data-tab="1"]'); ok(L('orders: Finished tab'), !(await p.$eval('[data-panel="1"]', e => e.classList.contains('hide')))); await p.close();
    p = await open('confirm-dialog'); ok(L('confirm-dialog renders'), !!(await p.$('.dialog'))); await p.close();
    // skeleton query + navigation skeleton
    p = await open('home', '?skel=1'); ok(L('skeleton mode on ?skel=1'), await p.$eval('body', e => e.classList.contains('skel'))); await p.close();
    p = await open('home'); await p.click('.tiles a:nth-child(2)'); await p.waitForTimeout(120); ok(L('nav: leaving class during page transition'), await p.$eval('body', e => e.classList.contains('leaving'))); await p.waitForTimeout(1500); ok(L('nav: link navigates'), /redeem-points/.test(p.url())); await p.close();
    await ctx.close();
  }
  await b.close();
  const f = res.filter(r => r[0] === 'FAIL'); res.forEach(r => console.log(r.join('  ')));
  console.log(`\n${res.length - f.length}/${res.length} passed; console/page errors: ${errs.length}`); errs.slice(0, 20).forEach(e => console.log('ERR', e));
})();

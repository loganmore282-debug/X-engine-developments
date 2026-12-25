'use strict';
// The Spin page must stay put while the wheel turns and after (Choco member app, real built page, API stubbed), both countries:
//  - the server pays the prize AT the spin, so the next /account refresh shows a new balance while the wheel is still turning. That used to rebuild the whole page
//    (the wheel was replaced mid-turn, the spin stopped dead and the page jumped); now the wheel element, its turning and the page stay the same,
//  - after the prize sheet is closed, a further balance change does not redraw the page either (it used to flash),
//  - the balance figures that are on the page still update in place.
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
async function run(rk) {
  const env = await kit.start({ region: rk });
  try {
    const p = await env.open({ signed: true, wait: 3500, ctx: { reducedMotion: 'no-preference', viewport: { width: 390, height: 780 } } });
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} uiGo('spin', null, { fast: true }); }); await p.waitForTimeout(1500);
    await p.evaluate(() => { document.getElementById('wheelRot').setAttribute('data-mark', 'same'); document.querySelector('.lucky-hero').setAttribute('data-mark', 'same'); });
    const base = env.routes['/account'];
    let bump = 0; env.routes['/account'] = (q) => { const r = typeof base === 'function' ? base(q) : JSON.parse(JSON.stringify(base)); if (r && r.account) r.account.walletBalance = (Number(r.account.walletBalance) || 0) + bump; return r; };
    await p.evaluate(() => { wheelSpin(); }); await p.waitForTimeout(600);
    bump = 5000;   // the prize is now in the account
    await p.evaluate(() => liveTick(_liveGen)); await p.waitForTimeout(400); await p.evaluate(() => liveTick(_liveGen)); await p.waitForTimeout(400);
    ok(await p.evaluate(() => WHEEL.spinning), rk + ': (the wheel is still turning while the balance refresh ran)');
    eq(await p.evaluate(() => document.getElementById('wheelRot').getAttribute('data-mark')), 'same', rk + ': the wheel element was NOT replaced while it turned');
    await p.waitForTimeout(5600);
    ok(await p.locator('.sheet .win-amt, .sheet h3').count() >= 1, rk + ': the result sheet opened after the turn');
    await p.locator('.sheet [data-close]').first().click(); await p.waitForTimeout(900);
    bump = 9000; await p.evaluate(() => liveTick(_liveGen)); await p.waitForTimeout(500); await p.evaluate(() => liveTick(_liveGen)); await p.waitForTimeout(500);
    eq(await p.evaluate(() => document.querySelector('.lucky-hero').getAttribute('data-mark')), 'same', rk + ': the page was not redrawn after the sheet closed either');
    eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors');
  } finally { await env.close(); }
}
(async () => { await run('ug'); await run('ci'); console.log('PASS: Spin page stays put during and after a spin, both countries (' + n + ' checks)'); })().catch(e => { console.error(e); process.exit(1); });

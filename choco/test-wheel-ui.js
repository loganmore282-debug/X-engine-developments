'use strict';
// Daily Lucky Draw page (Choco member app, real built page, API stubbed): tokens, activating a token, the spin (one request for a double tap, the wheel really turns,
// the prize sheet, balance and tokens update), the closed-draw and no-token states, the winners tab. Runs for Uganda (English) and Côte d'Ivoire (French).
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
async function run(rk) {
  const env = await kit.start({ region: rk }); const fr = rk === 'ci';
  try {
    const st = env.fx.R0['/wheel/status'], m = rk === 'ug' ? 1 : 1 / 6;
    const p = await env.open({ signed: true, wait: 3500, ctx: { reducedMotion: 'no-preference' } });
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} uiGo('rewards', null, { fast: true }); }); await p.waitForTimeout(1200);
    ok(await p.locator('#wheelHub').count() === 1 && await p.locator('#wheelRot').count() === 1, rk + ': the wheel and its centre button are on the page');
    eq((await p.locator('#wheelTokens').innerText()).trim(), '2', rk + ': the token count from the server');
    const sections = await p.locator('#wheelRot text, #wheelRot .sec, #wheelRot g').count(); ok(sections >= 1, rk + ': the sections are drawn');
    // activate a token: one request with the typed code
    env.posts.length = 0; await p.fill('#tokenCode', 'ABCD-1234'); await p.locator('#tokenBtn').click(); await p.waitForTimeout(700);
    const act = env.posts.filter(x => x[0] === '/wheel/activate'); eq(act.length, 1, rk + ': one activate request'); ok(JSON.stringify(act[0][1]).includes('ABCD-1234'), rk + ': it carries the code');
    // spin twice quickly: a single request with a request id; the wheel really turns; the prize sheet shows the server prize
    env.posts.length = 0; const before = await p.evaluate(() => document.getElementById('wheelRot').style.transform);
    await p.evaluate(() => { wheelSpin(); wheelSpin(); }); await p.waitForTimeout(400);
    const spins = env.posts.filter(x => x[0] === '/wheel/spin'); eq(spins.length, 1, rk + ': a double tap sends one spin');
    ok(/^[A-Za-z0-9_-]{8,64}$/.test(spins[0][1].requestId), rk + ': the spin carries a valid requestId');
    ok(await p.evaluate(() => document.querySelector('.wheel-box').classList.contains('spinning')), rk + ': the wheel is spinning');
    await p.waitForTimeout(6600);
    const after = await p.evaluate(() => document.getElementById('wheelRot').style.transform); ok(after && after !== before, rk + ': the wheel turned (' + after + ')');
    ok(await p.locator('.sheet .win-amt').count() === 1, rk + ': the prize sheet opens');
    const prizeText = await p.locator('.sheet .win-amt').innerText(); ok(/3,000|500/.test(prizeText), rk + ': it shows the prize the server chose (' + prizeText + ')');
    ok(new RegExp(fr ? 'Félicitations' : 'Congratulations').test(await p.locator('.sheet').innerText()), rk + ': title in the country language');
    eq((await p.locator('#wheelTokens').innerText()).trim(), '1', rk + ': tokens go down to what the server returned');
    await p.locator('.sheet [data-close]').first().click(); await p.waitForTimeout(1200);
    ok(await p.locator('.sheet .win-amt').count() === 0, rk + ': the prize sheet closes');
    // a spin the server refuses re-enables the button and says why
    env.routes['/wheel/spin'] = { status: 'error', code: 'NO_TOKEN', message: 'No token' }; await p.evaluate(() => wheelSpin()); await p.waitForTimeout(700);
    ok(await p.locator('#wheelHub:not([disabled])').count() === 1 && await p.locator('#toast.show').count() === 1, rk + ': a refused spin leaves the button usable and shows a message');
    // draw closed: no request at all
    env.routes['/wheel/status'] = Object.assign({}, st, { drawOpen: false, secondsToDraw: 3600 }); await p.evaluate(() => loadWheel(0).then(() => uiRepaint())); await p.waitForTimeout(500); env.posts.length = 0;
    await p.evaluate(() => wheelSpin()); await p.waitForTimeout(300); eq(env.posts.filter(x => x[0] === '/wheel/spin').length, 0, rk + ': a closed draw sends nothing');
    // winners tab
    await p.locator('[data-tab=winners]').first().click(); await p.waitForTimeout(300);
    ok(/Am\*\*\*a/.test(await p.locator('[data-panel=winners]').innerText()), rk + ': the winners list shows the masked names');
    eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors');
  } finally { await env.close(); }
}
(async () => { await run('ug'); await run('ci'); console.log('PASS: Daily Lucky Draw page, both countries (' + n + ' checks)'); })().catch(e => { console.error(e); process.exit(1); });

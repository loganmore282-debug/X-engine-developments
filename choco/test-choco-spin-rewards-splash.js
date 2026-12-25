'use strict';
// The bottom bar and the boot splash (Choco member app, real built page, API stubbed), both countries:
//  - the middle Choco button opens the SPIN page (the Daily Lucky Draw wheel) and is marked as the open page,
//  - the Rewards tab is the REFERRAL page (invite code, QR, commission, team), not the wheel,
//  - the old route keys still land on the right page (wheel / lucky_draw -> Spin, rewards -> Rewards),
//  - the boot splash fills the WHOLE screen even when it is shown as a flex box. The sign-up flow does that, and before this fix its inner box
//    shrank to its content (148 px on a 390 px phone): the dark splash stood on the left with a cream patch on the right,
//  - no page scrolls sideways.
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
async function run(rk) {
  const env = await kit.start({ region: rk });
  try {
    for (const width of [360, 390, 412]) {
      const p = await env.open({ signed: true, wait: 3000, ctx: { viewport: { width, height: 780 } } });
      await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
      // splash
      const sp = await p.evaluate(() => { const ls = document.getElementById('loadingScreen'); const keep = ls.style.display; ls.style.display = 'flex';
        const b = ls.querySelector('.boot').getBoundingClientRect(); const r = { w: Math.round(b.width), iw: innerWidth }; ls.style.display = keep; return r; });
      eq(sp.w, sp.iw, rk + ' ' + width + ': the boot splash fills the full width when shown as flex (' + sp.w + ' of ' + sp.iw + ')');
      // middle button -> Spin
      await p.locator('#bnavWrap .mid a').click(); await p.waitForTimeout(1500);
      eq(await p.evaluate(() => STATE.page), 'spin', rk + ' ' + width + ': the middle button opens Spin');
      ok(await p.locator('#wheelHub').count() === 1, rk + ' ' + width + ': Spin shows the wheel');
      eq(await p.evaluate(() => [...document.querySelectorAll('#bnavWrap [data-nav].on')].map(a => a.dataset.nav)), ['spin'], rk + ' ' + width + ': only the middle button is marked open');
      eq(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, rk + ' ' + width + ': Spin does not scroll sideways');
      // Rewards tab -> referral page
      await p.locator('#bnavWrap [data-nav=rewards]').click(); await p.waitForTimeout(1500);
      eq(await p.evaluate(() => STATE.page), 'rewards', rk + ' ' + width + ': the Rewards tab opens Rewards');
      ok(await p.locator('#qrBox').count() === 1 && await p.locator('#wheelHub').count() === 0, rk + ' ' + width + ': Rewards is the referral page (QR), not the wheel');
      ok(/ser|[a-z0-9]{4,}/i.test(await p.locator('.copy-row').first().innerText()), rk + ' ' + width + ': it shows the invite code');
      eq(await p.evaluate(() => [...document.querySelectorAll('#bnavWrap [data-nav].on')].map(a => a.dataset.nav)), ['rewards'], rk + ' ' + width + ': only Rewards is marked open');
      eq(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, rk + ' ' + width + ': Rewards does not scroll sideways');
      // old route keys
      await p.evaluate(() => uiLink('lucky_draw')); await p.waitForTimeout(1200); eq(await p.evaluate(() => STATE.page), 'spin', rk + ': route key lucky_draw -> Spin');
      await p.evaluate(() => uiLink('wheel')); await p.waitForTimeout(900); eq(await p.evaluate(() => STATE.page), 'spin', rk + ': route key wheel -> Spin');
      await p.evaluate(() => uiLink('rewards')); await p.waitForTimeout(1200); eq(await p.evaluate(() => STATE.page), 'rewards', rk + ': route key rewards -> Rewards');
      await p.close();
    }
    // the page must not repaint (flash) on its own: the real status carries a countdown that differs on every poll
    {
      let tick = 1000; const base = env.fx.R0['/wheel/status'];
      env.routes['/wheel/status'] = () => Object.assign({}, base, { drawOpen: false, secondsToDraw: tick -= 7 });
      const p = await env.open({ signed: true, wait: 3000 });
      await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} uiGo('spin', null, { fast: true }); }); await p.waitForTimeout(1500);
      await p.evaluate(() => { document.getElementById('wheelHub').setAttribute('data-mark', 'same-node'); STATE.settings.livePollMs = 1000; startLiveRefresh(); });
      const calls0 = env.calls.filter(c => c.startsWith('GET /wheel/status')).length;
      await p.waitForTimeout(9000);
      const polls = env.calls.filter(c => c.startsWith('GET /wheel/status')).length - calls0;
      ok(polls >= 2, rk + ': the live refresh polled the wheel status at least 2 times (' + polls + ')');
      eq(await p.evaluate(() => document.getElementById('wheelHub').getAttribute('data-mark')), 'same-node', rk + ': ' + polls + ' polls with a changing countdown did not repaint the Spin page');
      await p.close();
    }
    eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors');
  } finally { await env.close(); }
}
(async () => { await run('ug'); await run('ci'); console.log('PASS: Spin page, Rewards (referral) page and full-width splash, both countries (' + n + ' checks)'); })().catch(e => { console.error(e); process.exit(1); });

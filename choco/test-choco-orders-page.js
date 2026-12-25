'use strict';
// My Orders (Choco member app, real built page, API stubbed), both countries:
//  - the product picture FILLS its square (it used to show only the top-left corner of the 150 px drawing, a thin sliver), also when the Shop list is not loaded yet
//    (the order's own "product-2" picks the picture; before, an unknown product asked for a picture that does not exist),
//  - the page is NOT redrawn when only the running order's progress moves (the bar used to blink every few seconds because the progress changes with the clock);
//    the bar and the percentage still move, in place,
//  - a real change (an order finishing) does redraw it.
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
async function run(rk) {
  const env = await kit.start({ region: rk });
  try {
    let tick = 0, finish = false; const T0 = Date.now();
    const order = () => ({ id: 'ord-0001', productKey: 'product-2', productName: 'Product-2', image: '', price: 3000, status: finish ? 'finished' : 'active', dailyProfit: 600, totalReturn: 219000, paidOut: finish ? 219000 : 0, remaining: 0, durationDays: 365, payoutsMade: finish ? 365 : 0, payoutsTotal: 365, daysLeft: finish ? 0 : 365, progress: finish ? 1 : 0.0001 + tick * 0.0007, startedAt: T0 - 1000, endsAt: T0 + 365 * 864e5, nextPayoutAt: finish ? null : T0 + 3600e3 + tick * 1000, date: '2026-12-25', time: '15:08', cashback: null });
    env.routes['/orders'] = () => { tick++; return { status: 'success', orders: [order()], totals: { invested: 3000, earned: finish ? 219000 : 0, active: finish ? 0 : 1, finished: finish ? 1 : 0 } }; };
    const p = await env.open({ signed: true, wait: 3000, ctx: { viewport: { width: 360, height: 760 } } });
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} STATE.products = []; uiGo('orders', null, { fast: true }); }); await p.waitForTimeout(1800);
    // the picture
    const pic = await p.evaluate(() => { const i = document.querySelector('[data-oid] .pic img, [data-oid] img'); if (!i) return null; const r = i.getBoundingClientRect(), b = i.parentElement.getBoundingClientRect(); return { src: i.getAttribute('src'), w: Math.round(r.width), h: Math.round(r.height), bw: Math.round(b.width), bh: Math.round(b.height), nat: i.naturalWidth }; });
    ok(pic && /product-2\.svg/.test(pic.src), rk + ': the order shows picture 2 even though the Shop list is not loaded (' + (pic && pic.src) + ')');
    ok(pic.nat > 0, rk + ': the picture loaded');
    eq([pic.w, pic.h], [pic.bw, pic.bh], rk + ': the picture fills its box (' + pic.w + 'x' + pic.h + ' in ' + pic.bw + 'x' + pic.bh + ')'); ok(pic.w >= 40 && pic.h >= 40, rk + ': and the box is a real square');
    // no redraw while only the progress moves
    await p.evaluate(() => { document.querySelector('[data-oid]').setAttribute('data-mark', 'same'); window.__w0 = document.querySelector('[data-bar]').style.width; });
    for (let i = 0; i < 3; i++) { await p.evaluate(() => liveTick(_liveGen)); await p.waitForTimeout(500); }
    eq(await p.evaluate(() => document.querySelector('[data-oid]').getAttribute('data-mark')), 'same', rk + ': the page was not redrawn while only the progress moved');
    eq(await p.evaluate(() => document.querySelector('[data-oid]').getAttribute('data-mark')), 'same', rk + ': (card kept)');
    tick += 3000; await p.evaluate(() => liveTick(_liveGen)); await p.waitForTimeout(500);
    ok(await p.evaluate(() => document.querySelector('[data-bar]').style.width !== window.__w0), rk + ': the bar moved in place');
    eq(await p.evaluate(() => document.querySelector('[data-oid]').getAttribute('data-mark')), 'same', rk + ': still the same card after the bar moved');
    // a real change redraws
    finish = true; await p.evaluate(() => liveTick(_liveGen)); await p.waitForTimeout(1500);
    ok(await p.evaluate(() => !document.querySelector('[data-oid]') || document.querySelector('[data-oid]').getAttribute('data-mark') !== 'same'), rk + ': a finished order redraws the page');
    eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors');
  } finally { await env.close(); }
}
(async () => { await run('ug'); await run('ci'); console.log('PASS: My Orders picture and no blinking, both countries (' + n + ' checks)'); })().catch(e => { console.error(e); process.exit(1); });

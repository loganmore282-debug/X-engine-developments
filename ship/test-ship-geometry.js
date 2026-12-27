'use strict';
// BROWSER TEST of the sizes measured from the owner's screenshots (360 x 701 css px phone): the bottom bar (55 px tall, 24 px icon circle, label under it, inside the bar),
// the Language page (one header, not two), the welcome dialog (320 px card, X circle under it), the boot screen (pale, only the cubes) and the notices.
// Needs playwright (NODE_PATH=$(npm root -g)).
const assert = require('node:assert/strict'), h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
const near = (a, b, t) => Math.abs(a - b) <= t;
(async () => {
  const h = await h0.start();
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 0, signupCaptcha: true, telegramGroup: 'https://t.me/shipgroup' } });
    const pg = await (await br.newContext({ viewport: { width: 360, height: 701 } })).newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(h.front + '/');
    // boot screen: pale page colour, only the cubes, no bar, name or percentage
    const boot = await pg.evaluate(() => { const l = document.getElementById('loadingScreen'); if (!l) return null; const v = s => { const e = l.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }; return { bg: getComputedStyle(l).backgroundColor, bar: v('.ld-bar'), name: v('.ld-name'), pct: v('.ld-pct'), box: v('.ld-box'), cubes: l.querySelectorAll('.ldr i').length }; });
    ok(boot && boot.bg === 'rgb(246, 250, 253)' && !boot.bar && !boot.name && !boot.pct && !boot.box && boot.cubes === 3, 'the boot screen is the pale page colour with only the three cubes', boot);
    await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.waitForFunction(() => { const l = document.getElementById('loadingScreen'); return !l || getComputedStyle(l).display === 'none'; }, null, { timeout: 20000 });
    // Language page: ONE header (its own white bar), the generic header is hidden
    await pg.evaluate(() => openLanguagePage()); await pg.waitForTimeout(700);
    const lang = await pg.evaluate(() => { const bg = document.getElementById('sheetBg'); const vis = [...bg.querySelectorAll('.sheet-head')].filter(e => getComputedStyle(e).display !== 'none').length; return { vis, text: bg.innerText.split('Select Language').length - 1 }; });
    ok(lang.vis === 0 && lang.text === 1, 'the Language page shows its own header only, once', lang);
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(500);
    // sign up and in
    await pg.evaluate(() => showAuthTab('register')); await pg.waitForTimeout(700);
    await pg.fill('#regPhone', '0771190001'); await pg.fill('#regCaptcha', '0000'); await pg.fill('#regPassword', 'secret12'); await pg.click('#regBtn'); await pg.waitForTimeout(4500);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    // welcome dialog
    const ann = await pg.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }; return { sheet: r('.ann-sheet'), card: r('.an-card'), x: r('.an-x'), join: r('.an-join') }; });
    ok(ann.sheet && near(ann.sheet.w, 320, 1) && near(ann.card.w, 320, 1), 'the welcome card is 320 px wide', ann);
    ok(ann.card.h <= 416, 'the welcome card is at most 415 px tall', ann);
    ok(near(ann.x.w, 27, 1) && near(ann.x.y - (ann.card.y + ann.card.h), 4, 1.5), 'the X circle is 27 px, 4 px under the card', ann);
    ok(ann.join && near(ann.join.w, 291.4, 3), 'the Telegram button spans the card', ann);
    await pg.evaluate(() => closeAnnouncement()); await pg.waitForTimeout(900);
    // bottom bar
    const nav = await pg.evaluate(() => { const r = e => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, b: b.bottom }; }; const n = document.querySelector('.bottom-nav'), it = n.querySelector('.navitem'); return { nav: r(n), ic: r(it.querySelector('.nav-ic')), lbl: r(it.querySelector('.lbl')), img: r(it.querySelector('.nav-ic img')), vh: innerHeight, items: n.querySelectorAll('.navitem').length }; });
    ok(near(nav.nav.h, 55, 0.6) && near(nav.nav.b, nav.vh, 0.6) && nav.items === 4, 'the bottom bar is 55 px tall at the foot of the screen, four items', nav);
    ok(near(nav.ic.w, 24, 0.6) && near(nav.ic.h, 24, 0.6) && near(nav.ic.y - nav.nav.y, 6, 1), 'the icon circle is 24 px, 6 px under the top of the bar', nav);
    ok(nav.lbl.y > nav.ic.y + nav.ic.h && nav.lbl.b <= nav.nav.b + 0.5, 'the label sits under the icon, inside the bar', nav);
    ok(errs.length === 0, 'no page errors', errs);
    console.log('geometry: ' + n + ' checks passed');
  } finally { await br.close(); await h.stop(); }
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });

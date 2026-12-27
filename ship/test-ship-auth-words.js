'use strict';
// The words over the Log in / Create an account banner, as in the owner's screenshots (3 screenshot px = 1 css px): ALL CAPITALS, bold white 19.3px on 24px lines, centred,
// a second line always reserved (so the single line on Create an account sits 45px above the banner's edge and the last line on Log in 21px above it), sides 6px.
// They stay editable: the text is whatever Admin > Texts says (stored as typed, shown in capitals).
const assert = require('node:assert/strict');
const h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  const h = await h0.start({ env: {} }); const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { texts: { authLoginTitle: 'Earn every day', authLoginText: 'with Ship' } } });   // an owner's edit, set before the app first loads
    const pg = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage();
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 }); await pg.waitForTimeout(2500);
    const read = async tab => { await pg.evaluate(t => showAuthTab(t), tab); await pg.waitForTimeout(700); return pg.evaluate(() => {
      const hero = [...document.querySelectorAll('.sa-hero')].find(e => e.offsetParent), hb = hero.getBoundingClientRect().bottom;
      const b = hero.querySelector('.sa-words b'), sp = hero.querySelector('.sa-words span'), cs = getComputedStyle(b), rb = b.getBoundingClientRect(), rs = sp.getBoundingClientRect();
      const rg = document.createRange(); rg.selectNodeContents(b); const tw = rg.getBoundingClientRect();
      return { tt: cs.textTransform, fw: cs.fontWeight, fs: cs.fontSize, lh: cs.lineHeight, color: cs.color, ta: cs.textAlign, bTxt: b.textContent, sTxt: sp.textContent, sTt: getComputedStyle(sp).textTransform, sFw: getComputedStyle(sp).fontWeight, sFs: getComputedStyle(sp).fontSize,
        bTopFromEdge: hb - rb.top, spBottomFromEdge: hb - rs.bottom, spH: rs.height, bH: rb.height, left: tw.left, right: tw.right, vw: window.innerWidth }; }); };
    const lg = await read('login'), rg = await read('register');
    for (const [name, r] of [['Log in', lg], ['Create an account', rg]]) {
      ok(r.tt === 'uppercase' && r.sTt === 'uppercase', name + ': the banner words are shown in capital letters', r);
      ok(r.fw === '700' && r.sFw === '700', name + ': bold', r);
      ok(r.fs === '19.3px' && r.sFs === '19.3px' && r.lh === '24px', name + ': 19.3px on 24px lines, both lines the same', r);
      ok(r.color === 'rgb(255, 255, 255)' && r.ta === 'center', name + ': white and centred', r);
      ok(Math.abs(r.spBottomFromEdge - 14.3) < 0.8 && r.spH >= 24 && r.bH >= 24, name + ': two 24px lines end 14.3px above the banner edge (the second keeps its height even when empty)', r);
    }
    ok(rg.sTxt === '' && /together/i.test(rg.bTxt), 'Create an account: one line of words (the second is empty), stored as typed: ' + rg.bTxt);
    const w = rg.right - rg.left; ok(w > 344 && w < 354 && rg.left < 8, 'Create an account: "JOIN US AND EARN MONEY TOGETHER!" runs almost edge to edge like the screenshot (width ' + w.toFixed(1) + ')');
    ok(lg.bTxt === 'Earn every day' && lg.sTxt === 'with Ship' && lg.tt === 'uppercase', 'an edit in Admin > Texts reaches the banner (stored as typed, shown in capitals)', [lg.bTxt, lg.sTxt]);
  } finally { await br.close(); await h.stop(); }
  console.log('PASS: banner words (' + n + ' checks)');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

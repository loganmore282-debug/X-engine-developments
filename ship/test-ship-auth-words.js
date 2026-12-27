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
    // an owner's edit, set before the app first loads: ONE box per banner (Enter = second line); the old "small words" keys are gone
    await h.A('/admin/settings/update', { settings: { texts: { authLoginTitle: 'Earn every day\nwith Ship' } } });
    const pg = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage();
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 }); await pg.waitForTimeout(2500);
    const read = async tab => { await pg.evaluate(t => showAuthTab(t), tab); await pg.waitForTimeout(700); return pg.evaluate(() => {
      const hero = [...document.querySelectorAll('.sa-hero')].find(e => e.offsetParent), hb = hero.getBoundingClientRect().bottom;
      const w = hero.querySelector('.sa-words'), b = w.querySelector('b'), cs = getComputedStyle(b), rb = b.getBoundingClientRect();
      const rg = document.createRange(); rg.selectNodeContents(b); const tw = rg.getBoundingClientRect();
      return { tt: cs.textTransform, fw: cs.fontWeight, fs: cs.fontSize, lh: cs.lineHeight, color: cs.color, ta: cs.textAlign, bTxt: b.textContent, kids: w.children.length, spans: w.querySelectorAll('span').length, ws: cs.whiteSpace,
        bBottomFromEdge: hb - rb.bottom, bH: rb.height, lines: Math.round(tw.height / 24), left: tw.left, right: tw.right, vw: window.innerWidth }; }); };
    const lg = await read('login'), rg = await read('register');
    for (const [name, r] of [['Log in', lg], ['Create an account', rg]]) {
      ok(r.kids === 1 && r.spans === 0, name + ': the banner holds ONE block of words, no small-words line', r);
      ok(r.tt === 'uppercase', name + ': the banner words are shown in capital letters', r);
      ok(r.fw === '700', name + ': bold', r);
      ok(r.fs === '19.3px' && r.lh === '24px', name + ': 19.3px on 24px lines', r);
      ok(r.color === 'rgb(255, 255, 255)' && r.ta === 'center', name + ': white and centred', r);
      ok(r.ws === 'pre-line' && Math.abs(r.bBottomFromEdge - 14.3) < 0.8 && r.bH >= 48, name + ': two 24px lines are reserved and end 14.3px above the banner edge (a single line keeps its place)', r);
    }
    ok(/together/i.test(rg.bTxt) && rg.lines === 1, 'Create an account: one line of words, stored as typed: ' + rg.bTxt, rg);
    const w = rg.right - rg.left; ok(w > 344 && w < 354 && rg.left < 8, 'Create an account: "JOIN US AND EARN MONEY TOGETHER!" runs almost edge to edge like the screenshot (width ' + w.toFixed(1) + ')');
    ok(lg.bTxt === 'Earn every day\nwith Ship' && lg.lines === 2 && lg.tt === 'uppercase', 'an edit in Admin > Texts reaches the banner: Enter makes the second line (stored as typed, shown in capitals)', lg);
    // the default Log in words are the owner's two lines
    const list = ((await h.J('GET', '/admin/texts', null, h.key)).j || {}).list || [];
    ok(!list.some(t => t.key === 'authLoginText' || t.key === 'authRegText') && list.filter(t => /^auth(Login|Reg)Title$/.test(t.key)).length === 2, 'Admin > Texts offers one box for each banner and no "small words" box', list.filter(t => /^auth/.test(t.key)).map(t => t.key));
    ok(list.find(t => t.key === 'authLoginTitle').def === 'Smart investing for\nsmarter living', 'the default Log in banner is the two lines of the owner\'s screenshot');
  } finally { await br.close(); await h.stop(); }
  console.log('PASS: banner words (' + n + ' checks)');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

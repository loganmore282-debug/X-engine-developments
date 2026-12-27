'use strict';
// BROWSER TEST of the invite link (owner, 2026-12-27: "mydomain.vip/ref=FRE4G", "https://www.mydomain.vip/?ref=FRE4G", no subdomains): the link a member copies from Mine and Team
// is <address>/?ref=CODE, and opening such a link shows Create account with the code already in the invitation box.
const assert = require('node:assert/strict');
const h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  const h = await h0.start({ env: {} }); const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 0, signupCaptcha: false } });
    const cap = await h.J('GET', '/auth/captcha'); const su = await h.J('POST', '/auth/signup', { phone: '0771140001', password: 'secret12', captchaId: cap.j.id, captchaCode: '0000' });
    const reg = await h.J('POST', '/register', { pin: '123456', referralCode: '' }, su.j.token); const CODE = reg.j.referralCode;
    ok(/^[A-Z1-9]{5}$/.test(CODE), 'the member has a 5-character code: ' + CODE);
    // 1. opening the link: Create account, the box filled (the query form and the short path form: the dev server maps both to the app page)
    const open = async url => { const pg = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage(); await pg.goto(url); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 }); await pg.waitForTimeout(2500);
      const r = await pg.evaluate(() => ({ box: document.getElementById('regReferral').value, reg: getComputedStyle(document.getElementById('registerPane')).display !== 'none' })); await pg.context().close(); return r; };
    const a = await open(h.front + '/?ref=' + CODE); ok(a.box === CODE && a.reg, '/?ref=CODE opens Create account with the code in the invitation box', a);
    // 2. the link the member copies
    const pg = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage();
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.fill('#loginPhone', '771140001'); await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => closeAnnouncement()); await pg.waitForTimeout(700);
    await pg.evaluate(() => navigatePage('account')); await pg.waitForTimeout(2200);
    const mine = (await pg.textContent('.sp-invrow span')).trim();
    ok(mine === h.front + '/?ref=' + CODE, 'Mine shows the link as <address>/?ref=CODE', mine);
    await pg.evaluate(() => navigatePage('team')); await pg.waitForTimeout(2200);
    const team = (await pg.textContent('.sp-link span, .sp-lnk span, .sp-linkbar span').catch(() => '')).trim() || (await pg.evaluate(() => promoLink()));
    ok(team.endsWith('/?ref=' + CODE) && !/#|inviteRegister|invitecode/.test(team), 'Team gives the same kind of link, no #/inviteRegister form any more', team);
  } finally { await br.close(); await h.stop(); }
  console.log('PASS: invite link (' + n + ' checks)');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

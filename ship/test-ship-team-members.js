'use strict';
// The People tab of "Level N users" (owner, 2026-12-27): every member of the team is a bigger card with the Mine profile picture, the FULL phone number
// (no hidden digits) and an Active / Inactive tag. Active = has bought at least one product. The Commission tab is unchanged.
const assert = require('node:assert/strict');
const h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  const h = await h0.start({ env: {} }); const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 500000, signupCaptcha: false } });
    const set = await h.A('/admin/ship-image/set', { slot: 'profilelogo', image: LOGO }); ok(set.status === 'success', 'the Mine profile picture is set in admin', set);
    const mk = async (phone, ref) => { const cap = await h.J('GET', '/auth/captcha'); const su = await h.J('POST', '/auth/signup', { phone, password: 'secret12', captchaId: cap.j.id, captchaCode: '0000' });
      const reg = await h.J('POST', '/register', { pin: '123456', referralCode: ref || '' }, su.j.token); return { tok: su.j.token, ref: reg.j.referralCode }; };
    const A = await mk('0771140001'), B = await mk('0771140002', A.ref), C = await mk('0771140003', A.ref), D = await mk('0771140004', B.ref);
    const prod = (await h.J('GET', '/public/products')).j.products.filter(p => p.price > 0).sort((a, b) => a.price - b.price)[0];
    for (const who of [B, D]) ok((await h.J('POST', '/invest/create', { tierKey: prod.key }, who.tok)).j.status === 'success', 'a member buys a product');
    // ---- the server: the full number and the active flag, nothing masked
    const l1 = (await h.J('GET', '/team/members?level=1', null, A.tok)).j.members, l2 = (await h.J('GET', '/team/members?level=2', null, A.tok)).j.members;
    const by = (l, p) => l.find(m => m.phone === p);
    ok(l1.length === 2 && by(l1, '0771140002') && by(l1, '0771140003'), 'Level 1 sends the full numbers 0771140002 and 0771140003', l1);
    ok(by(l1, '0771140002').active === true && by(l1, '0771140003').active === false, 'the member who bought is active, the one who did not is inactive', l1);
    ok(l2.length === 1 && l2[0].phone === '0771140004' && l2[0].active === true && l1.every(m => m.phoneMasked === undefined && !/\*/.test(JSON.stringify(m))), 'Level 2 sends the full number too, and nothing is masked', l2);
    // ---- the screen
    const pg = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage();
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.fill('#loginPhone', '771140001'); await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => closeAnnouncement()); await pg.waitForTimeout(700);
    await pg.evaluate(() => navigatePage('team')); await pg.waitForTimeout(2200);
    await pg.evaluate(() => openLevelUsers(1)); await pg.waitForSelector('.sp-mc', { timeout: 8000 }); await pg.waitForTimeout(1200);
    const cards = await pg.evaluate(() => [...document.querySelectorAll('.sp-mc')].map(c => { const r = c.getBoundingClientRect(), av = c.querySelector('.sp-av'), im = av.querySelector('img'), ar = av.getBoundingClientRect(), tag = c.querySelector('em'), ts = getComputedStyle(tag);
      return { h: r.height, w: r.width, phone: c.querySelector('.sp-mt b').textContent, joined: c.querySelector('.sp-mt span').textContent, img: im ? im.getAttribute('src') : null, avw: ar.width, avh: ar.height, rad: getComputedStyle(av).borderRadius, tag: tag.textContent, tagColor: ts.color, tagBg: ts.backgroundColor }; }));
    ok(cards.length === 2, 'Level 1 People shows 2 cards', cards);
    ok(cards.every(c => c.h >= 74 && c.w >= 300), 'each card is bigger than the old one-line row (at least 74px high, full width)', cards.map(c => [c.h, c.w]));
    ok(cards.every(c => c.img === LOGO && c.avw === 52 && c.avh === 52 && /50%/.test(c.rad)), 'each card carries the Mine profile picture in a round 52px frame', cards);
    ok(cards.every(c => /^0\d{9}$/.test(c.phone) && !/\*/.test(c.phone)) && cards.map(c => c.phone).sort().join() === '0771140002,0771140003', 'the numbers are shown in full, no hidden digits', cards.map(c => c.phone));
    ok(cards.every(c => /^Joined \d\d\/\d\d\/\d{4} \d\d:\d\d$/.test(c.joined)), 'each card shows when the member joined', cards.map(c => c.joined));
    const b = cards.find(c => c.phone === '0771140002'), c3 = cards.find(c => c.phone === '0771140003');
    ok(b.tag === 'Active' && b.tagColor === 'rgb(22, 163, 74)' && c3.tag === 'Inactive' && c3.tagColor === 'rgb(123, 135, 148)' && b.tagBg !== c3.tagBg, 'the buyer is tagged Active (green), the other Inactive (grey)', [b, c3]);
    await pg.click('#spLvTabs button[data-t=commission]'); await pg.waitForTimeout(500);
    ok(await pg.locator('.sp-mc').count() === 0 && /Total commission/.test(await pg.textContent('#spLv')), 'the Commission tab is unchanged: one "Total commission" row');
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(900);
    await pg.evaluate(() => openLevelUsers(2)); await pg.waitForSelector('.sp-mc', { timeout: 8000 });
    const l2c = await pg.evaluate(() => [...document.querySelectorAll('.sp-mc')].map(c => [c.querySelector('.sp-mt b').textContent, c.querySelector('em').textContent]));
    ok(l2c.length === 1 && l2c[0][0] === '0771140004' && l2c[0][1] === 'Active', 'Level 2 shows its member in full, Active', l2c);
    ok(errs.length === 0, 'no script errors', errs);
  } finally { await br.close(); await h.stop(); }
  console.log('PASS: team member cards (' + n + ' checks)');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

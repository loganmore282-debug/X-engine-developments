'use strict';
// BROWSER TEST of four things the owner asked for on 2026-12-27:
//  1. "Forgot password?" on Log in opens the Customer service page (above the sign-in screen), not a bare Telegram link;
//  2. the Customer service agent picture is a COMPLETE head (the file the owner sent had the top of the head cut off; the top was rebuilt from his screenshot),
//     sized as in his screenshot (87 x 144 px, head 34 px above the card);
//  3. a bank account number is not capped at 10 or 12 digits (up to 34), is saved and shown exactly as typed (no zero added, no country code cut);
//  4. the agent photo can be uploaded from Admin > Texts, in the Customer service page group (it was only in Banners > Icons, at the bottom of a long list).
// Needs playwright (NODE_PATH=$(npm root -g)).
const assert = require('node:assert/strict'), h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
const near = (a, b, t) => Math.abs(a - b) <= t;
(async () => {
  const h = await h0.start({ env: { BANKPAY_MEMBER_ID: '10001', BANKPAY_KEY: 'test-key', BANKPAY_BASE: 'http://127.0.0.1:9' } });
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 0, signupCaptcha: true, telegramGroup: 'https://t.me/shipgroup', telegramChannel: 'https://t.me/shipchan', supportTelegram: 'https://t.me/shipsupport', whatsappGroup: 'https://chat.whatsapp.com/shipwa' } });
    const pg = await (await br.newContext({ viewport: { width: 360, height: 701 }, deviceScaleFactor: 2 })).newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(h.front + '/');
    await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.waitForFunction(() => { const l = document.getElementById('loadingScreen'); return !l || getComputedStyle(l).display === 'none'; }, null, { timeout: 20000 });
    await pg.waitForTimeout(700);
    // ---- 1. Forgot password? -> Customer service, above the sign-in screen
    ok(await pg.evaluate(() => /openCustomerService\(\)/.test(document.querySelector('.sa-forgot a').getAttribute('onclick'))), 'Forgot password? is wired to the Customer service page');
    await pg.click('.sa-forgot a'); await pg.waitForTimeout(900);
    const cs = await pg.evaluate(() => { const sb = document.getElementById('sheetBg'), au = document.getElementById('authScreen'); const top = document.elementFromPoint(180, 120);
      return { show: sb.classList.contains('show'), zs: +getComputedStyle(sb).zIndex, za: +getComputedStyle(au).zIndex, inSheet: !!top && sb.contains(top), cards: sb.querySelectorAll('.cs-card').length, title: (sb.querySelector('.sheet-head h2') || {}).textContent, hero: !!sb.querySelector('.cs-hero') }; });
    ok(cs.show && cs.zs > cs.za && cs.inSheet && cs.cards === 4 && cs.hero, 'Forgot password? shows the Customer service page on top of Log in (hero + four cards)', cs);
    // the WhatsApp Group card: the owner's WhatsApp icon, its own words, the group link, the size of the other cards
    const wa = await pg.evaluate(() => { const c = [...document.querySelectorAll('.cs-card')], w = c[3], g = c[2], ic = w.querySelector('.cs-tg'); window.__opened = null; window.open = u => { window.__opened = u; };
      const r = w.getBoundingClientRect(), gr = g.getBoundingClientRect(); const out = { title: w.querySelector('b').textContent, text: w.querySelector('i').textContent, bg: getComputedStyle(ic).backgroundImage, ih: ic.getBoundingClientRect().height, h: r.height, gh: gr.height, gap: r.top - gr.bottom };
      w.click(); out.opened = window.__opened; return out; });
    ok(wa.title === 'WhatsApp Group' && wa.text.length > 20 && /ic-cs-wa\.png/.test(wa.bg) && wa.ih > 44, 'the 4th card is the WhatsApp Group with its own words and the owner\'s WhatsApp icon', wa);
    ok(Math.abs(wa.h - wa.gh) <= 3 && Math.abs(wa.gap - 14) <= 1, 'it is the size of the other cards, 14 px under the last one', wa);
    ok(wa.opened === 'https://chat.whatsapp.com/shipwa', 'tapping it opens the WhatsApp group link', wa);
    ok((await h.A('/admin/settings/update', { settings: { whatsappGroup: 'javascript:alert(1)' } })).status === 'error', 'a link that is not http(s) is refused in the admin');
    // ---- 2. the agent picture
    const ag = await pg.evaluate(async () => { const im = document.querySelector('.cs-agent'); await (im.decode ? im.decode().catch(() => {}) : 0); const r = im.getBoundingClientRect(), hr = document.querySelector('.cs-hero').getBoundingClientRect();
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const row = y => { const d = x.getImageData(0, y, c.width, 1).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) k++; return k / c.width; };
      return { nw: im.naturalWidth, nh: im.naturalHeight, w: r.width, h: r.height, x: r.x - hr.x, above: hr.y - r.y, top0: row(0), top3: row(3), mid: row(Math.round(c.height * .3)) }; });
    ok(ag.nw >= 330 && ag.nh >= 540, 'the agent picture is sharp enough (at least 330 x 540)', ag);
    ok(ag.top0 < .1 && ag.top3 < .22 && ag.mid > .2, 'the head is complete: the top row of the picture holds only the tip of the hair, not a flat cut across the head', ag);
    ok(near(ag.w, 87, 1) && near(ag.h, 144, 1.5) && near(ag.above, 33, 3), 'the agent is 87 x 144 px with the head about 34 px above the card, as in the owner\'s screenshot', ag);
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(700);
    ok(await pg.evaluate(() => { const sb = document.getElementById('sheetBg'); return !sb.classList.contains('show') && !document.body.classList.contains('auth-sheet') && getComputedStyle(document.getElementById('authScreen')).display !== 'none'; }), 'closing it returns to Log in');
    // ---- 3. bank account number: no cap at 10 / 12 digits
    await pg.evaluate(() => showAuthTab('register')); await pg.waitForTimeout(600);
    await pg.fill('#regPhone', '0771190031'); await pg.fill('#regCaptcha', '0000'); await pg.fill('#regPassword', 'secret12'); await pg.click('#regBtn'); await pg.waitForTimeout(4500);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await pg.waitForTimeout(900);
    await pg.evaluate(() => openPayoutSheet()); await pg.waitForTimeout(700);
    const mx = await pg.evaluate(() => +document.getElementById('payPhone').maxLength); ok(mx >= 34, 'the number box takes up to 34 characters (not 12)', mx);
    await pg.fill('#payHolder', 'Jane Doe');
    await pg.evaluate(() => { _payNet = 'Centenary Bank'; document.getElementById('payNetV').value = _payNet; document.getElementById('payPhone').placeholder = 'Enter your account number'; });
    const NUM = '0031001234567890';   // 16 digits, starts with zeros: a phone-number routine would cut or add digits
    await pg.fill('#payPhone', NUM);
    ok(await pg.inputValue('#payPhone') === NUM, 'a 16-digit bank account number is kept whole in the box');
    await pg.click('#payBtn'); await pg.waitForTimeout(2500);
    const saved = await pg.evaluate(() => { const w = (STATE.bankAccounts || [])[0]; return w ? { network: w.network, phone: w.phone, shown: walletDestDisplay(w) } : null; });
    ok(saved && saved.network === 'Centenary Bank' && saved.phone === NUM && saved.shown === NUM, 'it is saved and shown exactly as typed (no zero added, nothing cut)', saved);
    // a mobile-money number still needs 9 digits
    ok(await pg.evaluate(() => walletDestDisplay({ network: 'MTN Mobile Money', phone: '256771234567' }) === '0771234567'), 'a mobile-money number is still shown as 0 + 9 digits');
    // ---- 4. admin: the agent photo is in Texts > Customer service page
    const ap = await (await br.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await ap.goto(h.front + '/admin/'); await ap.fill('#keyInput', h.key); await ap.click('#loginBtn');
    await ap.waitForSelector('#settingsTab', { state: 'visible', timeout: 15000 }); await ap.waitForTimeout(800);
    await ap.evaluate(() => document.querySelector('.tab[data-tab="texts"]').click()); await ap.waitForTimeout(1500);
    ok(await ap.$('#csAgentFile') !== null, 'Admin > Texts has an agent photo upload under "Customer service page"');
    const png = await ap.evaluate(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 480; const x = c.getContext('2d'); x.clearRect(0, 0, 300, 480); x.fillStyle = '#123'; x.beginPath(); x.ellipse(150, 120, 70, 90, 0, 0, 7); x.fill(); x.fillRect(60, 200, 180, 280); const b = await new Promise(r => c.toBlob(r, 'image/png')); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); });
    await ap.setInputFiles('#csAgentFile', { name: 'agent.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await ap.waitForTimeout(2500);
    const pub = await (await fetch(h.base + '/public/ship-images')).json();
    ok(pub.icons && /^data:image\/png;base64,/.test(pub.icons.csagent || ''), 'the uploaded agent photo is saved (as a transparent PNG)');
    ok(await ap.$('#csAgentClear') !== null, 'Texts now offers Remove for it');
    await ap.click('#csAgentClear'); await ap.waitForTimeout(1500);
    const pub2 = await (await fetch(h.base + '/public/ship-images')).json(); ok(!pub2.icons || !pub2.icons.csagent, 'Remove puts the built-in picture back');
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await br.close(); await h.stop(); }
  console.log('test-ship-cs-bank: ' + n + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });

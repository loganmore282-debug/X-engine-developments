'use strict';
// BROWSER TEST of the Uganda Pay panel in the admin Settings: one block each for MTN and Airtel (Merchant ID, account name, On/Off, dial code), saved per network;
// a bad Merchant ID or dial code is refused with the server's words; a saved network becomes visible to members; and the Recharges tab names the payment
// "Uganda Pay" with its Merchant ID once a member has tapped "I have paid".
const assert = require('node:assert/strict'), h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  const h = await h0.start();
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    const pg = await (await br.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(h.front + '/admin/'); await pg.fill('#keyInput', h.key); await pg.click('#loginBtn'); await pg.waitForSelector('#settingsTab', { state: 'visible', timeout: 15000 });
    await pg.click('#settingsTab'); await pg.waitForSelector('.ugp-row', { timeout: 10000 });
    ok(await pg.locator('.ugp-row').count() === 2, 'Settings has one Uganda Pay block per network');
    ok(/MTN Mobile Money/.test(await pg.locator('.ugp-row').nth(0).textContent()) && /Airtel Money/.test(await pg.locator('.ugp-row').nth(1).textContent()), 'MTN first, then Airtel');
    ok(/not set up/.test(await pg.locator('.ugp-row').nth(0).textContent()), 'a network with no Merchant ID says it is not set up');
    ok((await pg.locator('.ugpDial').nth(0).getAttribute('placeholder')) === '*165*3*{merchant}*{amount}*1#' && (await pg.locator('.ugpDial').nth(1).getAttribute('placeholder')) === '*185*9#', 'the standard dial code of each network is shown');
    ok(!(await (await fetch(h.base + '/public/settings')).json()).settings.ugandaPay, 'members are offered nothing yet');
    const mtn = pg.locator('.ugp-row').nth(0);
    await mtn.locator('.ugpCode').fill('52AB'); await mtn.locator('.ugpName').fill('JULIET NABIFO'); await mtn.locator('.ugpSave').click();
    await pg.waitForSelector('#adToast', { timeout: 5000 }); await pg.waitForTimeout(300);
    ok(/3 to 12 digits/.test(await pg.textContent('#adToast')), 'a Merchant ID with letters is refused in the owner\'s words: ' + await pg.textContent('#adToast'));
    await mtn.locator('.ugpCode').fill('52654001'); await mtn.locator('.ugpDial').fill('*165*3*abc#'); await mtn.locator('.ugpSave').click(); await pg.waitForTimeout(900);
    ok(/digits, \* and #/.test(await pg.textContent('#adToast')), 'a dial code with letters is refused: ' + await pg.textContent('#adToast'));
    await mtn.locator('.ugpDial').fill(''); await mtn.locator('.ugpSave').click(); await pg.waitForTimeout(1500);
    ok(/Uganda Pay saved/.test(await pg.textContent('#adToast')), 'MTN is saved');
    ok(!/not set up/.test(await pg.locator('.ugp-row').nth(0).textContent()) && (await pg.locator('.ugp-row').nth(0).locator('.ugpCode').inputValue()) === '52654001', 'the block now shows the saved Merchant ID');
    let st = (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok(st.ugandaPay === true && JSON.stringify(st.ugandaPayKinds) === '["mtn"]', 'members are now offered MTN only', st.ugandaPayKinds);
    const air = pg.locator('.ugp-row').nth(1);
    await air.locator('.ugpCode').fill('6012345'); await air.locator('.ugpName').fill('JOHN OKELLO'); await air.locator('.ugpOn').selectOption('false'); await air.locator('.ugpSave').click(); await pg.waitForTimeout(1500);
    st = (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok(JSON.stringify(st.ugandaPayKinds) === '["mtn"]', 'an Airtel block switched Off is not offered');
    await pg.locator('.ugp-row').nth(1).locator('.ugpOn').selectOption('true'); await pg.locator('.ugp-row').nth(1).locator('.ugpDial').fill('*185*9*{merchant}*{amount}#'); await pg.locator('.ugp-row').nth(1).locator('.ugpSave').click(); await pg.waitForTimeout(1500);
    st = (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok(JSON.stringify(st.ugandaPayKinds) === '["mtn","airtel"]', 'switched On with its own dial code: both offered');
    // a member pays and taps "I have paid": the Recharges tab names it
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, welcomeBonus: 0 } });
    const cap = await (await h.J('GET', '/auth/captcha')).j; const su = (await h.J('POST', '/auth/signup', { phone: '256771160001', password: 'secret12', captchaId: cap.id, captchaCode: '0000' })).j;
    await h.J('POST', '/register', {}, su.token);
    const o = (await h.J('POST', '/deposit/ugpay/order', { amount: 15000, kind: 'mtn', payer: '0769968158' }, su.token)).j.order;
    ok(o && o.dial === '*165*3*52654001*15000*1#', 'a member orders');
    const c = (await h.J('POST', '/deposit/ugpay/check', { depositId: o.depositId, claim: true }, su.token)).j; ok(c.state === 'waiting', 'and taps I have paid');
    await pg.click('[data-tab="deposits"]'); await pg.waitForSelector('[data-df="review"]', { timeout: 10000 }); await pg.click('[data-df="review"]'); await pg.waitForFunction(() => /Uganda Pay/.test((document.getElementById('depRows') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
    const rows = await pg.textContent('#depRows');
    ok(/Uganda Pay/.test(rows) && /Merchant ID 52654001/.test(rows) && /0769968158/.test(rows) && /Force-credit/.test(rows), 'Recharges > Needs Review names it Uganda Pay with the Merchant ID, the payer number and the Force-credit button');
    // remove
    await pg.click('#settingsTab'); await pg.waitForSelector('.ugp-row', { timeout: 10000 }); pg.once('dialog', d => d.accept());
    await pg.locator('.ugp-row').nth(0).locator('.ugpDel').click(); await pg.waitForTimeout(1500);
    st = (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok(JSON.stringify(st.ugandaPayKinds) === '["airtel"]', 'Remove takes MTN away from members');
    ok(!errs.length, 'no page errors', errs);
  } finally { await br.close(); await h.stop(); }
  console.log('test-ship-ugpay-admin: ' + n + ' checks passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

'use strict';
// BROWSER TEST of the admin panel additions: Settings holds the USDT recharge switches and the Lucky wheel table (saved through the same Save button as the
// rates), and Deposits shows a USDT claim with its TXID and a Reject button. Real server, no TronGrid key (so every claim waits for the admin).
const assert = require('node:assert/strict'), h0 = require('./test-helpers/harness.js');
const WALLET = 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7';
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  const h = await h0.start();
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    const pg = await (await br.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(h.front + '/admin/'); await pg.fill('#keyInput', h.key); await pg.click('#loginBtn'); await pg.waitForSelector('#settingsTab', { state: 'visible', timeout: 15000 });
    await pg.click('#settingsTab'); await pg.waitForSelector('#sUsdtOn', { timeout: 10000 }); await pg.waitForSelector('.wAmt', { timeout: 10000 });
    ok(await pg.locator('.wAmt').count() === 10 && await pg.locator('.wChance').count() === 10, 'Settings shows the ten wheel sections');
    ok(/Average payout per spin/.test(await pg.textContent('#wAvg')), 'it shows the average payout per spin');
    await pg.selectOption('#sUsdtOn', 'true'); await pg.fill('#sUsdtWallet', 'bad'); await pg.fill('#sUsdtRate', '3700');
    await pg.click('#saveRates'); await pg.waitForTimeout(1200);
    let st = await (await fetch(h.base + '/public/settings')).json(); ok(!st.settings.usdt.enabled, 'a wallet that is not a TRON address is not saved');
    await pg.fill('#sUsdtWallet', WALLET); await pg.fill('.wAmt >> nth=0', '250'); await pg.selectOption('#wDay', 'true');
    await pg.click('#saveRates'); await pg.waitForTimeout(1500);
    st = await (await fetch(h.base + '/public/settings')).json(); ok(st.settings.usdt.enabled && st.settings.usdt.rate === 3700, 'USDT settings are saved');
    const w = await (await fetch(h.base + '/admin/wheel', { headers: { authorization: 'Bearer ' + h.key } })).json();
    ok(w.slices[0].reward === 250 && w.dailyFree === true && w.custom === true, 'the wheel table and the daily switch are saved', w);
    await pg.click('#wReset'); ok((await pg.inputValue('.wAmt >> nth=0')) === '200', 'the reset button brings back the built-in sections');
    // a USDT claim waits for the admin: Reject is offered and works
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, welcomeBonus: 0, signupCaptcha: false } });
    const cap = await (await h.J('GET', '/auth/captcha')).j; const su = (await h.J('POST', '/auth/signup', { phone: '256771150001', password: 'secret12', captchaId: cap.id, captchaCode: '0000' })).j;
    await h.J('POST', '/register', {}, su.token);
    const it = (await h.J('POST', '/deposit/usdt/intent', { amountUsdt: 10 }, su.token)).j; ok(it.status === 'success', 'a member asks for a payment request');
    const tx = 'b'.repeat(64); const sb = (await h.J('POST', '/deposit/usdt/submit', { intentId: it.intentId, txid: tx }, su.token)).j; ok(sb.state === 'awaiting_verification', 'the claim waits (no TronGrid key)');
    await pg.click('.tab[data-tab="deposits"]'); await pg.waitForSelector('[data-ureject]', { timeout: 10000 });
    ok(/USDT \(TRC20\)/.test(await pg.textContent('#content, main, body')) && (await pg.textContent('body')).includes(tx), 'Deposits shows it as USDT with the TXID');
    pg.once('dialog', d => d.accept('no such payment')); await pg.click('[data-ureject]'); await pg.waitForTimeout(1500);
    const s2 = (await h.J('POST', '/deposit/usdt/status', { depositId: sb.depositId }, su.token)).j; ok(s2.state === 'rejected', 'Reject declines the claim');
    ok(errs.length === 0, 'no script errors', errs);
    console.log('PASS: Ship admin extras (' + n + ' checks)');
  } finally { await br.close(); await h.stop(); }
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });

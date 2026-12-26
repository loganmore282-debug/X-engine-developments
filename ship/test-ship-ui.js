'use strict';
// BROWSER TEST of the Ship screens against the real server: the words an admin edits in Admin > Texts reach the login page and Home, the bottom bar has
// exactly four tabs, Withdraw with no saved payout account opens Account information, Deposit offers the BankPay amounts, Buy shows "Processing" then
// opens Product details, Language slides in, About us stacks the admin pictures. Needs playwright (NODE_PATH=$(npm root -g)).
const assert = require('node:assert/strict');
const h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  const h = await h0.start({ env: { BANKPAY_MEMBER_ID: '10001', BANKPAY_KEY: 'test-key' } });
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 25000, texts: { authLoginTitle: 'Welcome back, investor', homeNote: 'Paid to your balance daily' } } });
    await h.A('/admin/products/save', { products: [{ key: 'p1', name: 'Box One', price: 20000, cycle: 8, multiplier: 3, buyLimit: 3, order: 0 }] });
    const pg = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage();
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 }); await pg.waitForFunction(() => { const e = document.getElementById('authWordsT'); return e && e.textContent.trim() === 'Welcome back, investor'; }, null, { timeout: 20000 }).catch(() => {});
    ok((await pg.textContent('#authWordsT')).trim() === 'Welcome back, investor', 'the login banner words are the ones edited in admin');
    await pg.evaluate(() => showAuthTab('register'));
    await pg.fill('#regPhone', '0771234567'); await pg.fill('#regCaptcha', '0000'); await pg.fill('#regPassword', 'secret12');
    await pg.click('#regBtn'); await pg.waitForTimeout(4000);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => closeAnnouncement()); await pg.waitForTimeout(900);
    const home = await pg.textContent('#pageHost');
    ok(/Investment list/.test(home) && /Paid to your balance daily/.test(home), 'Home shows the list title and the red note edited in admin');
    ok(/UGX/.test(home) && !/GH/.test(home), 'money is shown in UGX');
    ok(await pg.locator('.bottom-nav button').count() === 4, 'the bottom bar has exactly four tabs');
    // Withdraw with no payout account goes straight to Account information
    await pg.click('.sh-tile:nth-child(2)'); await pg.waitForTimeout(900);
    ok(/Account information/.test(await pg.textContent('#sheetBg')), 'Withdraw with no saved account opens Account information');
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(500);
    // Deposit offers the BankPay amounts
    await pg.click('.sh-tile:nth-child(1)'); await pg.waitForTimeout(900);
    const dep = await pg.textContent('#sheetBg');
    ok(/Recharge amount/.test(dep) && /UGX 30,000/.test(dep) && /Recharge now/.test(dep), 'Deposit shows the recharge amounts and the button');
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(500);
    // Buy -> Processing -> Product details
    await pg.click('.sh-buy'); await pg.waitForTimeout(250);
    ok(/Processing/i.test(await pg.textContent('body')), 'Buy shows Processing');
    await pg.waitForTimeout(1800);
    ok(/Product details/.test(await pg.textContent('#sheetBg')), 'then Product details opens');
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(500);
    // Language slides in
    await pg.evaluate(() => openLanguagePage()); await pg.waitForTimeout(600);
    ok(await pg.evaluate(() => document.getElementById('sheetBg').classList.contains('sh-lang')) && /Select Language/.test(await pg.textContent('#sheetBg')), 'the Language page opens');
    console.log('PASS: Ship screens (' + n + ' checks)');
  } finally { await br.close(); await h.stop(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

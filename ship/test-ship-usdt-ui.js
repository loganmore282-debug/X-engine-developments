'use strict';
// The USDT recharge page in the member app: with both wallets saved it shows a TRC20 / BEP20 chooser, the request carries the chosen network and the payment page names it.
const assert = require('assert'), harness = require('./test-helpers/harness');
const ok = (c, m) => { assert.ok(c, m); console.log('PASS ' + m); };
(async () => {
  const h = await harness.start({ env: {} });
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, welcomeBonus: 0, usdtEnabled: true, usdtRate: 3700, usdtWalletAddress: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7', usdtWalletAddressBep20: '0x1111111111111111111111111111111111111111' } });
    const pg = await (await br.newContext({ viewport: { width: 360, height: 715 } })).newPage();
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.evaluate(() => showAuthTab('register'));
    await pg.fill('#regPhone', '0771234568'); await pg.fill('#regCaptcha', '0000'); await pg.fill('#regPassword', 'secret12');
    await pg.click('#regBtn'); await pg.waitForTimeout(4000);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => closeAnnouncement()); await pg.waitForTimeout(900);
    await pg.evaluate(() => openUsdtSheet()); await pg.waitForTimeout(900);
    ok(await pg.locator('#usNets button').count() === 2, 'two wallets saved: the page offers a TRC20 / BEP20 chooser');
    ok((await pg.textContent('#usNets')).replace(/\s/g, '') === 'TRC20BEP20', 'the chooser names the two networks');
    ok(await pg.locator('#usNets button.on').textContent() === 'TRC20', 'TRC20 is picked first');
    await pg.click('#usNets button[data-k="BEP20"]');
    ok(await pg.locator('#usNets button.on').textContent() === 'BEP20', 'tapping BEP20 selects it');
    await pg.fill('#usAmt', '10');
    if (process.env.USDT_SHOT) await pg.screenshot({ path: process.env.USDT_SHOT.replace('.png', '-1.png') });
    await pg.click('#usGo'); await pg.waitForTimeout(1500);
    const body = await pg.textContent('#sheetBody');
    ok(/BNB Smart Chain \(BEP20\)/.test(body) && body.includes('0x1111111111111111111111111111111111111111'), 'the payment page shows the BEP20 network and the BEP20 wallet');
    ok(!body.includes('TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7'), '... and not the TRON wallet');
    if (process.env.USDT_SHOT) await pg.screenshot({ path: process.env.USDT_SHOT });
  } finally { await br.close(); await h.stop(); }
  console.log('PASS: Ship USDT page');
})().catch(e => { console.error(e); process.exit(1); });

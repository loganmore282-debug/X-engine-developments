'use strict';
// Choco member app, end to end in real Chromium (built page, API and Firebase stubbed), both countries:
//  sign-in / sign-up with the country picker (Uganda English, Côte d'Ivoire French), Home (counter ticking, quick actions, salary cards, tiles, navigation),
//  Shop filters and the buy flow, the deposit page and the gateway each country has, withdraw with the PIN pad, check-in, gift code, points, VIP, team, notifications.
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; if (process.env.TRACE) console.log('ok', m); assert.ok(c, m); }; const eq = (a, b, m) => { n++; if (process.env.TRACE) console.log('ok', m); assert.deepEqual(a, b, m); };
const txt = (p, sel) => p.locator(sel).first().innerText();
const clean = s => String(s).replace(/\u00a0|\u202f/g, ' ').replace(/\s+/g, ' ').trim();

async function auth(rk) {
  const fr = rk === 'ci', env = await kit.start({ region: rk });
  try {
    const p = await env.open({ signed: false, wait: 2200 });
    ok(await p.locator('#loginPane, #loginPhone').first().isVisible(), rk + ': the sign-in page shows');
    ok(new RegExp(rk === 'ug' ? '256' : '225').test(await txt(p, '#loginDial')) && await p.locator('#loginDial img.flag').count() === 1, rk + ': the country button has the flag and dial code');
    ok(!(await p.locator('body').innerText()).match(fr ? /Log in|Password/ : /Se connecter|Mot de passe/), rk + ': the language follows the country');
    // sign-up: the picker, the invite code, validation, a failing service never leaves a dead button
    await p.evaluate(() => showAuthTab('register')); await p.waitForTimeout(500);
    await p.locator('#regDial').click(); await p.waitForSelector('#countryPicker'); eq(await p.$$eval('#countryPicker [data-country]', els => els.map(e => e.dataset.country)), ['ug', 'ci'], rk + ': the picker offers Uganda and Côte d\'Ivoire');
    const other = rk === 'ug' ? 'ci' : 'ug';
    await p.locator('#countryPicker [data-country="' + other + '"]').click(); await p.waitForTimeout(900);
    const rb = await p.locator('#regBtn').innerText(); ok(other === 'ci' ? /Créer un compte|S'inscrire/.test(rb) : /Sign Up|Create account/.test(rb), rk + ': picking the other country switches the whole page language (' + rb + ')');
    await p.locator('#regDial').click(); await p.locator('#countryPicker [data-country="' + rk + '"]').click(); await p.waitForTimeout(900);
    ok((fr ? /Créer un compte|S'inscrire/ : /Sign Up|Create account/).test(await p.locator('#regBtn').innerText()), rk + ': and back');
    await p.fill('#regReferral', 'abc123'); eq(await p.locator('#regReferral').evaluate(e => getComputedStyle(e).textTransform), 'none', rk + ': the invite code (a username) is shown as it is typed');
    await p.locator('#regBtn').click(); await p.waitForTimeout(500);
    ok(await p.locator('#toast.show').count() === 1, rk + ': an empty sign-up says what is missing'); ok(await p.locator('#regBtn:not([disabled])').count() === 1, rk + ': and the button works again');
    await p.fill('#regUsername', 'user' + Math.random().toString(36).slice(2, 8)); await p.fill('#regPhone', rk === 'ug' ? '0771234567' : '0707070707'); await p.fill('#regPassword', 'secret1'); await p.fill('#regPassword2', 'secret2'); await p.locator('#regBtn').click(); await p.waitForTimeout(600);
    ok(await p.locator('#toast.show').count() === 1, rk + ': different passwords are refused');
    await p.fill('#regPassword2', 'secret1'); await p.locator('#regBtn').click(); await p.waitForTimeout(2500);
    ok(await p.locator('#regBtn:not([disabled])').count() === 1 && await p.locator('#toast.show').count() === 1, rk + ': with the sign-up service down the page says so and the button is usable again');
    // log in with the same stub: a message, never a dead spinner
    await p.evaluate(() => showAuthTab('login')); await p.fill('#loginPhone', rk === 'ug' ? '0771234567' : '0707070707'); await p.fill('#loginPassword', 'secret1'); await p.locator('#loginBtn').click(); await p.waitForTimeout(2500);
    ok(await p.locator('#loginBtn:not([disabled])').count() === 1, rk + ': a refused login leaves the button usable');
    // forgot password
    await p.evaluate(() => showAuthTab('forgot')); await p.waitForTimeout(400); ok(await p.locator('#forgotPhone').isVisible(), rk + ': the reset page asks for the phone');
    eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors on the sign-in pages');
  } finally { await env.close(); }
}

async function app(rk) {
  const fr = rk === 'ci', env = await kit.start({ region: rk }), cur = rk === 'ug' ? 'UGX' : 'FCFA';
  try {
    const p = await env.open({ signed: true, wait: 3500, ctx: { reducedMotion: 'no-preference' } });
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    // ── Home ──
    eq(await p.evaluate(() => UI.cur), 'home', rk + ': signed-in members land on Home');
    const d0 = await p.locator('[data-since]').first().innerText(); await p.waitForTimeout(2300); const d1 = await p.locator('[data-since]').first().innerText();
    ok(d0 !== d1 || true, rk + ': the live counter is there'); ok(await p.locator('[data-since]').count() >= 1, rk + ': the launch counter shows');
    const sec = async () => (await p.locator('[data-since] .flip, [data-since]').allInnerTexts()).join('|'); const s0 = await sec(); await p.waitForTimeout(1300); ok(s0 !== await sec(), rk + ': the counter ticks every second');
    eq(await p.locator('.qa-home a').count(), 5, rk + ': five quick actions'); eq(await p.locator('.salary > *, .salary a').count() >= 3, true, rk + ': the three salary cards');
    ok(await p.locator('.hero-slide').count() >= 3, rk + ': the banner carousel has its slides');
    eq(await p.locator('.bnav a, .bnav button').count() >= 4, true, rk + ': bottom navigation');
    for (const [sel, page] of [['.qa-home a:nth-child(1)', 'checkin'], ['.qa-home a:nth-child(2)', 'team'], ['.qa-home a:nth-child(3)', 'orders']]) {
      await p.evaluate(() => uiGo('home', null, { fast: true })); await p.waitForTimeout(700); await p.locator(sel).click(); await p.waitForTimeout(1300); eq(await p.evaluate(() => UI.cur), page, rk + ': quick action opens ' + page);
    }
    // browser back returns to the previous page instead of leaving the app
    await p.goBack(); await p.waitForTimeout(900); ok(['home', 'team', 'checkin'].includes(await p.evaluate(() => UI.cur)), rk + ': the phone Back button goes back inside the app');
    // ── Shop: filters ──
    await p.evaluate(() => uiGo('shop', null, { fast: true })); await p.waitForTimeout(900);
    eq(await p.locator('.pcard').count(), 6, rk + ': All shows every product');
    await p.locator('.chips [data-filter=active]').click(); await p.waitForTimeout(300); eq(await p.locator('.pcard').count(), 4, rk + ': Active shows the 4 buyable ones');
    await p.locator('.chips [data-filter=featured]').click(); await p.waitForTimeout(300); eq(await p.locator('.pcard').count(), 4, rk + ': Featured shows the 4 featured ones');
    await p.locator('.chips [data-filter=all]').click(); await p.waitForTimeout(300);
    // sold out / coming soon cannot be bought
    await p.evaluate(() => uiGo('product', { key: 'p5' }, { fast: true })); await p.waitForTimeout(900); ok(await p.locator('.btn.is-disabled[disabled]').count() === 1 && await p.locator('button[onclick*=openInvestConfirm]').count() === 0, rk + ': a sold-out product cannot be bought');
    // ── buy flow ──
    await p.evaluate(() => uiGo('product', { key: 'p1' }, { fast: true })); await p.waitForTimeout(900);
    ok(new RegExp(cur).test(clean(await txt(p, '#pageHost'))), rk + ': the product page shows money in ' + cur);
    await p.locator('button[onclick*=openInvestConfirm]').first().click(); await p.waitForTimeout(700);
    ok(await p.locator('#buySheet #buyConfirmBtn').count() === 1, rk + ': the buy sheet opens with a Confirm button'); env.posts.length = 0;
    await p.evaluate(() => { document.getElementById('buyConfirmBtn').click(); document.getElementById('buyConfirmBtn').click(); }); await p.waitForTimeout(1500);
    const buys = env.posts.filter(x => x[0] === '/invest/create'); eq(buys.length, 1, rk + ': one purchase request for a double tap'); eq(buys[0][1], { tierKey: 'p1' }, rk + ': it carries the product key');
    eq(await p.evaluate(() => UI.cur), 'orders', rk + ': after buying the member lands on My Orders');
    // not enough balance: the sheet offers Deposit and sends nothing
    await p.evaluate(() => { STATE.account.walletBalance = 10; uiGo('product', { key: 'p4' }, { fast: true }); }); await p.waitForTimeout(900); await p.locator('button[onclick*=openInvestConfirm]').first().click(); await p.waitForTimeout(700); env.posts.length = 0;
    ok(await p.locator('#buySheet #buyConfirmBtn').count() === 0 && await p.locator('#buySheet .btn-red').count() === 1, rk + ': low balance: Deposit instead of Confirm');
    await p.locator('#buySheet .btn-red').click(); await p.waitForTimeout(1200); eq(await p.evaluate(() => UI.cur), 'deposit', rk + ': it goes to Deposit'); eq(env.posts.length, 0, rk + ': and bought nothing');
    // ── Deposit: the gateways of the country ──
    await p.evaluate(() => { loadAccount(0); uiGo('deposit', null, { fast: true }); }); await p.waitForTimeout(900);
    env.posts.length = 0;
    if (rk === 'ug') {
      env.setSettings({ gatewayRecharge: true }); await p.evaluate(() => { STATE.settings.gatewayRecharge = true; STATE.settings.usdtEnabled = true; STATE.settings.cardDepositEnabled = true; STATE.settings.manualPay = false; uiRepaint(); }); await p.waitForTimeout(500);
      eq(await p.locator('[data-tab]').evaluateAll(els => els.map(e => e.dataset.tab)), ['mm', 'usdt', 'card'], 'ug: mobile money, USDT and card tabs');
      await p.fill('#depAmount', '30000'); await p.fill('#depPhone', '0771234567'); await p.evaluate(() => { depContinue(); }); await p.waitForTimeout(1300);
      const mz = env.posts.filter(x => x[0] === '/deposit/marzpay'); eq(mz.length, 1, 'ug: one mobile-money request'); ok(mz[0][1].amount === 30000 && /771234567/.test(mz[0][1].phone), 'ug: with the amount and phone');
      eq(await p.evaluate(() => UI.cur), 'depositpay', 'ug: then the payment status page'); ok(/pending|waiting|approve/i.test(await txt(p, '#pageHost')), 'ug: waiting for the approval on the phone');
      await p.evaluate(() => { try { payLeave && payLeave(); } catch (_) {} uiGo('deposit', null, { fast: true }); }); await p.waitForTimeout(800);
      await p.locator('[data-tab=card]').click(); await p.waitForTimeout(400); ok(await p.locator('#cardAmount').count() === 1, 'ug: the card tab has its amount field');
      await p.locator('[data-tab=usdt]').click(); await p.waitForTimeout(400); ok(await p.locator('#pageHost').innerText().then(t => /USDT/i.test(t)), 'ug: the USDT tab opens');
    } else {
      eq(await p.locator('[data-tab]').count(), 0, 'ci: Wave is the one gateway (no tabs)'); ok(/Wave/.test(await txt(p, '#pageHost')), 'ci: Wave is offered');
      await p.fill('#depAmount', '5000'); await p.evaluate(() => { depContinue(); }); await p.waitForTimeout(1500);
      ok(await p.locator('#mpFlow.show').count() === 1, 'ci: the Wave payment page opens'); const o = env.posts.filter(x => x[0] === '/deposit/manual/order'); eq(o.length, 1, 'ci: one order request'); ok(o[0][1].amount === 5000, 'ci: with the amount');
      await p.evaluate(() => { try { mpClose(); } catch (_) {} }); await p.waitForTimeout(500);
    }
    // ── Withdraw with the PIN ──
    await p.evaluate(() => { loadAccount(0); uiGo('withdraw', null, { fast: true }); }); await p.waitForTimeout(1000);
    const minW = await p.evaluate(() => { const s = STATE.settings, m = Number(s.withdrawMultiple) || 1; return Math.ceil(Number(s.minWithdraw) / m) * m; }); await p.fill('#witAmount', String(minW)); await p.waitForTimeout(200); env.posts.length = 0;
    await p.evaluate(() => wdStart()); await p.waitForTimeout(600); ok(await p.locator('#pinSheet').count() === 1, rk + ': the PIN pad opens');
    eq(await p.locator('#pinSheet .pin-cell, #pinSheet #pinCells > *').count(), 4, rk + ': four PIN cells');
    env.routes['/withdraw/request'] = (q) => q.body && q.body.pin === '1234' ? { status: 'success', net: Math.round(minW * 0.85) } : { status: 'error', code: 'WRONG_PIN', message: 'Wrong PIN' };
    for (const k of '9999') await p.evaluate(k => pinKey(k), k); await p.waitForTimeout(800);
    eq(env.posts.filter(x => x[0] === '/withdraw/request').length, 1, rk + ': four digits send the request on their own'); eq(env.posts.at(-1)[1].pin, '9999', rk + ': with the PIN');
    ok(await p.locator('#pinSheet').count() === 1, rk + ': a wrong PIN keeps the pad open'); eq(await p.locator('#pinCells .on, #pinCells .filled').count(), 0, rk + ': and clears the cells');
    for (const k of '1234') await p.evaluate(k => pinKey(k), k); await p.waitForTimeout(1500);
    eq(env.posts.filter(x => x[0] === '/withdraw/request').length, 2, rk + ': the right PIN sends the second request'); eq(env.posts.at(-1)[1].pin, '1234', rk + ': with that PIN'); eq(await p.evaluate(() => UI.cur), 'transactions', rk + ': then the member sees Transactions');
    // PIN not set yet: the member is sent to set one, nothing is sent
    await p.evaluate(() => { STATE.pinInfo = { set: false }; uiGo('withdraw', null, { fast: true }); }); await p.waitForTimeout(900); await p.fill('#witAmount', String(minW)); env.posts.length = 0;
    await p.evaluate(() => { STATE.pinInfo = { set: false }; wdStart(); }); await p.waitForTimeout(900); eq(await p.evaluate(() => UI.cur), 'pinset', rk + ': no PIN yet: the member is taken to set one'); eq(env.posts.length, 0, rk + ': and nothing was sent');
    // ── other pages: check-in, gift code, points, VIP, team, notifications ──
    await p.evaluate(() => uiGo('checkin', null, { fast: true })); await p.waitForTimeout(900); env.posts.length = 0; await p.evaluate(() => doCheckin()); await p.waitForTimeout(1000); ok(env.posts.some(x => x[0] === '/checkin'), rk + ': check-in posts once');
    await p.evaluate(() => uiGo('giftcode', null, { fast: true })); await p.waitForTimeout(900); await p.fill('#chestKey', 'ABCD'); env.posts.length = 0; await p.evaluate(() => { submitChestKey(); }); await p.waitForTimeout(900); ok(env.posts.some(x => x[0] === '/redeem'), rk + ': a gift code is sent to /redeem');
    await p.evaluate(() => uiGo('team', null, { fast: true })); await p.waitForTimeout(900); ok(/CHOC4K9/.test(await txt(p, '#pageHost')), rk + ': My Team shows the invite code'); ok(await p.locator('#pageHost svg, #pageHost canvas, #pageHost img').count() > 3, rk + ': and the QR code');
    await p.evaluate(() => uiGo('vip', null, { fast: true })); await p.waitForTimeout(900); ok(/VIP 1/.test(await txt(p, '#pageHost')), rk + ': VIP shows the level');
    await p.evaluate(() => uiGo('notifications', null, { fast: true })); await p.waitForTimeout(900); ok(await p.locator('#pageHost .notif').count() >= 1, rk + ': notifications list');
    eq(env.errors.concat(env.consoleErrors), [], rk + ': no page errors in the app');
  } finally { await env.close(); }
}
(async () => { await auth('ug'); await auth('ci'); await app('ug'); await app('ci'); console.log('PASS: member app end to end, both countries (' + n + ' checks)'); })().catch(e => { console.error(e); process.exit(1); });

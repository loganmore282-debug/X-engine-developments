'use strict';
// Member app safety audit (Choco, real built page in Chromium, API stubbed): requests that must never be sent twice or after the session changed,
// pages that keep their elements while the balance refreshes, zero-fee previews, late answers that must not hijack the page, payment guidance.
// `--built` is accepted for the audit script; the page under test is always the built bundle (user/index.html).
const assert = require('node:assert/strict'); const kit = require('./ui-kit.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const env = await kit.start({ region: 'ug' });
  try {
    env.setSettings({ gatewayRecharge: true, withdrawFeePct: 0, minWithdraw: 5000, withdrawMultiple: 5000, minDeposit: 15000, manualPay: false, withdrawalPinRequired: false, withdrawWindowEnabled: false });
    const p = await env.open({ signed: true, wait: 3500 });
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    // 1. api(): malformed answers release the caller, a mutation never leaves after the session changed, a stalled token refresh can be cancelled
    const r1 = await p.evaluate(async () => {
      const out = {}, realFetch = window.fetch;
      window.fetch = async () => ({ json: async () => [] }); out.malformed = (await api('/public/settings')).status;
      let sent = 0; window.fetch = async () => { sent++; return { json: async () => ({ status: 'success' }) }; };
      let release; const tok = new Promise(r => { release = r; }); const keep = window.fbAuth; window.fbAuth = { currentUser: { getIdToken: () => tok } };
      const stale = api('/withdraw/request', { method: 'POST', body: '{}' }); STATE.authEpoch++; release('t'); out.stale = (await stale).stale; out.sentStale = sent;
      window.fbAuth = { currentUser: { getIdToken: () => new Promise(() => {}) } }; const ac = new AbortController(); const waiting = api('/account', { signal: ac.signal }); ac.abort(); out.cancelled = (await waiting).status; out.sentCancel = sent;
      window.fbAuth = keep; window.fetch = realFetch; return out;
    });
    eq(r1, { malformed: 'error', stale: true, sentStale: 0, cancelled: 'error', sentCancel: 0 }, 'api() guards');
    // 2. a balance refresh must not rebuild Home (its carousel and counter keep running); Profile shows the new wallet
    await p.evaluate(() => { uiGo('home', null, { fast: true }); }); await p.waitForTimeout(900);
    await p.evaluate(() => { document.querySelector('#pageHost section').__mark = 1; });
    env.routes['/account'] = { status: 'success', account: Object.assign({}, env.fx.R0['/account'].account, { walletBalance: 70000 }), region: env.fx.R0['/account'].region };
    await p.evaluate(() => liveRefreshVisible()); await p.waitForTimeout(500);
    ok(await p.evaluate(() => !!document.querySelector('#pageHost section').__mark), 'the balance refresh did not rebuild Home');
    await p.evaluate(() => { uiGo('profile', null, { fast: true }); }); await p.waitForTimeout(900);
    ok(/70,000/.test(await p.locator('#pageHost').innerText()), 'the new balance shows on Profile');
    // 3. the toast
    await p.evaluate(() => notify('Giftcode redeemed successfully', null, 'ok')); await p.waitForTimeout(300);
    ok(await p.locator('#toast.show').count() === 1 && /Giftcode redeemed successfully/.test(await p.locator('#toast').innerText()), 'the toast shows the message');
    // 4. withdraw: zero fee keeps the full amount, a double tap sends one request, a late answer does not pull the member to another page
    await p.evaluate(() => uiGo('withdraw', null, { fast: true })); await p.waitForTimeout(1000);
    await p.fill('#witAmount', '15,000'); await p.waitForTimeout(200);
    ok(/You receive[\s\S]*15,000/.test(await p.locator('#wdFee').innerText()) && /Service fee[^\n]*\s+UGX 0/.test((await p.locator('#wdFee').innerText()).replace(/\u00a0/g, ' ')), 'zero-fee preview does not subtract 15%: ' + (await p.locator('#wdFee').innerText()).replace(/\n/g, ' '));
    let release; const hold = new Promise(r => { release = r; }); env.posts.length = 0;
    env.routes['/withdraw/request'] = async () => { await hold; return { status: 'success', net: 15000 }; };
    // this member has a PIN, so it is asked for (admin switch off or on); a double tap opens one PIN sheet, and a quick PIN sends one request
    await p.evaluate(() => { wdStart(); wdStart(); }); await p.waitForTimeout(400);
    eq(await p.locator('#pinSheet').count(), 1, 'a double tap opens one PIN sheet'); eq(env.posts.filter(x => x[0] === '/withdraw/request').length, 0, 'nothing is sent before the PIN');
    for (const k of '2468') await p.locator('.sheet .keypad button', { hasText: k }).first().click(); await p.waitForTimeout(500);
    eq(env.posts.filter(x => x[0] === '/withdraw/request').length, 1, 'a double tap sends one withdrawal');
    await p.evaluate(() => uiGo('changepw', null, { fast: true })); await p.waitForTimeout(900);
    release(); await p.waitForTimeout(700);
    eq(await p.evaluate(() => UI.cur), 'changepw', 'a late withdrawal answer must not pull the member away from another page');
    ok(await p.locator('#toast.show').count() === 1, 'but the member is still told the result');
    // 5. deposit: one request for a double tap, a rejected one leaves the page usable
    await p.evaluate(() => uiGo('deposit', null, { fast: true })); await p.waitForTimeout(1000);
    await p.fill('#depAmount', '15000'); await p.fill('#depPhone', '0771234567'); env.posts.length = 0;
    env.routes['/deposit/marzpay'] = async () => { await wait(600); return { status: 'error', message: 'Test request rejected' }; };
    await p.evaluate(() => { depContinue(); depContinue(); }); await p.waitForTimeout(1200);
    eq(env.posts.filter(x => x[0] === '/deposit/marzpay').length, 1, 'a double tap sends one recharge');
    ok(await p.locator('#depSubmitBtn:not([disabled])').count() === 1 && /rejected/.test(await p.locator('#toast').innerText()), 'a rejected recharge re-enables the button and says why');
    ok(await p.locator('.deposit-steps, .banner-note').count() >= 1, 'payment guidance is on the page');
    eq(env.errors.concat(env.consoleErrors), [], 'no page errors');
    console.log('PASS: member app audit (' + n + ' checks, built bundle)');
  } finally { await env.close(); }
})().catch(e => { console.error(e); process.exit(1); });

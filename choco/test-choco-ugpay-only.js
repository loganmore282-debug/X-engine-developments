'use strict';
// Uganda recharges are by Uganda Pay ONLY: BankPay, PesaJet and MarzPay orders are refused (whatever gateway the admin has chosen) unless the owner's switch gatewayRecharge is on; nothing is written for a refused
// order; the public settings and the Deposit page follow; payment notices of orders made earlier are never blocked by the switch; Cote d'Ivoire is untouched. Real server, real database.
// node test-choco-ugpay-only.js
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { harness } = require('./test-choco-lib'), h = harness('ugonly');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
(async () => {
  try {
    await h.start({ TZ: 'UTC' });
    const set = (s, rk) => h.admin('POST', '/admin/settings/update', { settings: s }, rk || 'ug');
    const pub = async rk => { const j = (await h.call('GET', '/public/settings?region=' + (rk || 'ug'))).j; return j.settings || j; };
    const ug = await h.signup(h.UG(1), { fund: 50000 }), ci = await h.signup(h.CI(1), { fund: 50000 });
    ok((await set({ minDeposit: 10000 })).s === 200, 'settings saved');
    // ── nothing is offered until a Merchant ID exists ──
    let p = await pub(); ok(p.gatewayRecharge === false, 'gateway recharges are OFF by default', p.gatewayRecharge);
    ok(p.depositAvailable === false && p.ugandaPay === false && p.autoRecharge === false, 'with no Merchant ID Uganda has no way to recharge: paused', [p.depositAvailable, p.ugandaPay, p.autoRecharge]);
    let r = await h.admin('POST', '/admin/ugpay/save', { kind: 'mtn', accountName: 'JULIET NABIFO', merchantCode: '0772123456' }, 'ug'); ok(r.j.status === 'success', 'the owner saves a Merchant ID', r.j);
    p = await pub(); ok(p.depositAvailable === true && p.ugandaPay === true && p.autoRecharge === false, 'Uganda Pay alone opens recharge', [p.depositAvailable, p.ugandaPay, p.autoRecharge]);
    // ── every gateway the admin can choose is refused, and nothing is written ──
    const bal0 = (await h.account(ug)).walletBalance;
    for (const gw of ['marzpay', 'pesajet', 'bankpay']) {
      ok((await set({ depositMethod: gw })).s === 200, 'the admin picks ' + gw);
      r = await h.post(ug, '/deposit/marzpay', { amount: 20000, phone: ug.phone });
      ok(r.s === 400 && r.j.code === 'UGPAY_ONLY' && /Uganda Pay only/.test(r.j.message), gw + ': a recharge order is refused', [r.s, r.j]);
    }
    let list = (await h.admin('POST', '/admin/deposits/list', {}, 'ug')).j.deposits || [];
    ok(list.length === 0, 'nothing was written for the refused orders', list.map(d => d.method));
    ok((await h.account(ug)).walletBalance === bal0, 'and the wallet did not move');
    // a bad amount or a banned member gets the same plain refusal rules as before (the new rule does not hide them)
    r = await h.post(ug, '/deposit/marzpay', { amount: 'x', phone: ug.phone }); ok(r.s === 400 && r.j.message === 'Invalid amount', 'a bad amount is still "Invalid amount"', r.j);
    // ── Uganda Pay itself keeps working ──
    r = await h.post(ug, '/deposit/ugpay/order', { amount: 20000, kind: 'mtn', payer: '0769968158' }); ok(r.j.status === 'success' && r.j.order.merchantCode === '0772123456', 'Uganda Pay orders still work', r.j);
    // ── the owner's switch brings the old path back (and only then) ──
    ok((await set({ gatewayRecharge: 'true' })).s === 200, 'the owner turns the switch on');
    p = await pub(); ok(p.gatewayRecharge === true && p.autoRecharge === true, 'the public settings follow', [p.gatewayRecharge, p.autoRecharge]);
    r = await h.post(ug, '/deposit/marzpay', { amount: 20000, phone: ug.phone }); ok(r.j.code !== 'UGPAY_ONLY', 'with the switch on the order is no longer refused for being a gateway order', r.j);
    ok((await set({ gatewayRecharge: false })).s === 200, 'and off again'); p = await pub(); ok(p.gatewayRecharge === false, 'back to Uganda Pay only');
    ok((await set({ gatewayRecharge: 'banana' })).s === 200 && (await pub()).gatewayRecharge === false, 'anything but true is off');
    // ── Cote d'Ivoire is untouched ──
    r = await h.post(ci, '/deposit/marzpay', { amount: 20000, phone: ci.phone }); ok(r.j.code !== 'UGPAY_ONLY', "a Cote d'Ivoire order is never refused as Uganda Pay only", r.j);
    ok((await pub('ci')).gatewayRecharge === false, "Cote d'Ivoire's public settings carry the same flag, off");
    // ── what stays: payment notices and payouts ignore the switch ──
    for (const route of ["app.post('/bankpay/notify'", "app.post('/bankpay/payout-notify'", "app.post('/pesajet/webhook'"]) {
      const a = src.indexOf(route); ok(a > 0, route + ' exists'); const b = src.indexOf("\napp.", a + 10); ok(!/gatewayRecharge/.test(src.slice(a, b)), route + ' never looks at the switch: an order made earlier is always credited');
    }
    ok(!/gatewayRecharge/.test(src.slice(src.indexOf('function withdrawProvider'), src.indexOf('function withdrawProvider') + 900)), 'payouts do not read the switch either');
    console.log('PASS Uganda recharges by Uganda Pay only: ' + n + ' checks');
  } catch (e) { console.error('FAIL', e && e.stack || e); process.exitCode = 1; } finally { try { await h.stop(); } catch (_) {} }
})();

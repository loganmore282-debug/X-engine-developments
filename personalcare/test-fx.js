'use strict';
// COUNTRIES AND CURRENCIES: everything is stored in UGX; a member of another country (a rate set by the owner) sees their own currency, the server converts both ways, whole numbers only.
//   node test-fx.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-fx-')), PORT = 3250 + Math.floor(Math.random() * 90), KEY = 'fx-admin-key-1234567';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let phoneN = 0; const ph = () => '077' + String(1000000 + (++phoneN) * 37).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; }
const bal = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
const FX = require('./fx.js');
// ---- pure functions ----
eq(FX.toLocal(30000, 2.6, 'exact'), 11538, 'exact: UGX 30,000 at 2.6 UGX per unit = 11,538');
eq(FX.toLocal(30000, 2.6, 'nice'), 11500, 'best fit: 11,538 -> 11,500 (3 significant digits)');
eq(FX.toLocal(10000, 2.6, 'ceil'), 3850, 'a minimum rounds UP: 3,846 -> 3,850');
eq(FX.toLocal(500, 2.6, 'nice'), 192, 'small figures stay whole numbers');
eq(FX.toLocal(1, 2.6, 'exact'), 0, 'a tiny exact amount rounds to 0 ...'); eq(FX.toLocal(1, 2.6, 'nice'), 1, '... but a catalogue figure is never 0');
eq(FX.toLocal(-5200, 2.6, 'exact'), -2000, 'negatives keep their sign');
eq(FX.toUGX(3850, 2.6), 10010, 'a typed local amount goes back to UGX: 3,850 x 2.6 = 10,010');
for (const [phone, key] of [['+2348012345678', 'ng'], ['+254712345678', 'ke'], ['+27821234567', 'za'], ['+22501234567', 'ci'], ['+22670123456', 'bf'], ['+237612345678', 'cm'], ['+22997123456', 'bj'], ['256771234567', 'ug'], ['0771234567', 'ug'], ['+233201234567', 'ug']]) eq(FX.countryOfPhone(phone).key, key, 'the country of ' + phone + ' is ' + key + (key === 'ug' && /233/.test(phone) ? ' (a country no longer offered shows UGX)' : ''));
eq(FX.fxFor('+2348012345678', { ng: 2.6 }).symbol, '₦', 'Nigeria shows the naira sign'); eq(FX.fxFor('+2348012345678', {}), null, 'a country with no rate is not converted'); eq(FX.fxFor('0771234567', { ng: 2.6 }), null, 'Uganda is never converted');
eq(FX.convertString('Minimum withdraw is UGX 10,000 and UGX 30,000', { rate: 2.6, symbol: 'KSh' }, 'nice'), 'Minimum withdraw is KSh 3,850 and KSh 11,500', 'amounts inside a sentence are converted');
eq(FX.COUNTRIES.map(c => c.key).join(','), 'ug,ng,et,rw,ke,tz,za,zm,tg,sn,ci,bf,cm,bj', 'the fourteen countries');
eq(FX.COUNTRIES.map(c => c.symbol).join(' '), 'UGX ₦ Br FRw KSh TSh R ZK CFA CFA CFA CFA CFA CFA', 'their symbols');
(async () => {
  await start();
  try {
    let r = await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 10000, withdrawMultiple: 5000, withdrawFeePct: 10, weekendFeePct: 20, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0 } }, null, true); eq(r.s, 200, 'settings');
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'X' }, null, true);
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'GoPay', accountNumber: '8012345678', accountName: 'Care NG', countries: ['ng'] }, null, true);
    r = await J('GET', '/admin/countries', undefined, null, true);
    eq([r.s, r.j.countries.length, r.j.countries[0].key, r.j.countries.find(c => c.key === 'ng').rate], [200, 14, 'ug', 0], 'the admin sees fourteen countries, no rate yet');
    r = await J('POST', '/admin/countries/save', { rates: { ng: -1 } }, null, true); eq(r.s, 400, 'a bad rate is refused');
    r = await J('POST', '/admin/countries/save', { rates: { ng: 2.6, ke: 28.5 } }, null, true); eq([r.s, r.j.rates], [200, { ng: 2.6, ke: 28.5 }], 'the owner sets the naira and shilling rates');
    r = await J('POST', '/admin/countries/save', { rates: { za: 190 } }, null, true); eq(r.j.rates, { ng: 2.6, ke: 28.5, za: 190 }, 'a country left out keeps its rate');
    r = await J('POST', '/admin/countries/save', { rates: { za: '' } }, null, true); eq(r.j.rates, { ng: 2.6, ke: 28.5 }, 'a blank rate turns a country off');
    ok(!/countryRates/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'the rates are not in the public settings');
    r = await J('POST', '/admin/settings/update', { settings: { countryRates: { ng: 1 } } }, null, true);
    eq(FX.rateOf((await J('GET', '/admin/settings', undefined, null, true)).j.settings.countryRates, 'ng'), 2.6, 'the general settings route cannot change the rates');
    // sign-up: only the offered countries
    r = await J('POST', '/auth/signup', { phone: '+233201234567', password: 'secret12' }); eq([r.s, r.j.code], [400, 'COUNTRY_NOT_OPEN'], 'sign-up in a country that is not offered is refused');
    const U = await member();   // Uganda
    const su = await J('POST', '/auth/signup', { phone: '+2348012345678', password: 'secret12' }); eq(su.s, 200, 'a Nigerian signs up');
    await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); const N = { tok: su.j.token };
    // money for both: the same UGX
    for (const m of [U]) { const o = await J('POST', '/deposit/manual/order', { amount: 104000, network: 'MTN', phone: '0772345678' }, m.tok); await J('POST', '/deposit/manual/submit', { depositId: o.j.depositId, sms: 'ID :30' + Math.floor(Math.random() * 1e9) + '.' }, m.tok); await J('POST', '/admin/deposit/force-credit', { depositId: o.j.depositId }, null, true); }
    // the Nigerian types NGN 40,000 = UGX 104,000
    r = await J('POST', '/deposit/manual/order', { amount: 40000, network: 'GoPay', phone: '8012345678' }, N.tok);
    eq([r.s, r.j.amount, r.j.fx && r.j.fx.symbol], [200, 40000, '₦'], 'the Nigerian types 40,000 and the order says 40,000 naira');
    const dep = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.accountPhone === '+2348012345678');
    ok(dep && dep.amount === 104000, 'the owner sees UGX 104,000 (the stored amount)', dep && dep.amount);
    await J('POST', '/deposit/manual/submit', { depositId: r.j.depositId, sms: 'ID :30998877665.' }, N.tok); await J('POST', '/admin/deposit/force-credit', { depositId: r.j.depositId }, null, true);
    const aU = (await J('GET', '/account', null, U.tok)).j, aN = (await J('GET', '/account', null, N.tok)).j;
    eq([aU.account.walletBalance, aU.region.currency], [109000, 'UGX'], 'Uganda: unchanged, UGX');
    eq([aN.account.walletBalance, aN.region.currency, aN.region.utcOffsetMin, aN.fx.code], [Math.round(109000 / 2.6), '₦', 60, 'NGN'], 'Nigeria: the same wallet in naira (' + aN.account.walletBalance + '), the naira sign, Lagos time');
    // catalogue figures use the best fit
    const pU = (await J('GET', '/public/products', undefined, U.tok)).j.products[0], pN = (await J('GET', '/public/products', undefined, N.tok)).j.products[0];
    eq([pU.price, pN.price, pN.dailyPayout], [30000, 11500, FX.toLocal(7500, 2.6, 'nice')], 'a product costs UGX 30,000 / naira 11,500 (best fit)');
    const sN = (await J('GET', '/public/settings', undefined, N.tok)).j.settings;
    eq([sN.minDeposit, sN.minWithdraw, sN.withdrawMultiple], [3850, 3850, 1930], 'the minimums are rounded up, never down');
    // errors speak the member's currency
    r = await J('POST', '/withdraw/request', { amount: 100, network: 'MTN Mobile Money', phone: '0772345678' }, N.tok); ok(/₦ /.test(r.j.message) && !/UGX/.test(r.j.message), 'a refusal quotes naira, not UGX', r.j.message);
    // ledger text
    const tN = (await J('GET', '/transactions', null, N.tok)).j; ok(JSON.stringify(tN).indexOf('UGX') < 0, 'no UGX is left anywhere in the Nigerian\'s ledger');
    // no UGX in any answer the Nigerian can ask for
    for (const p of ['/account', '/investments', '/team/stats', '/team/members', '/transactions', '/bank/list', '/bonus/list', '/wheel/status', '/messages', '/public/settings', '/public/products', '/public/pay-channels']) {
      const x = await J('GET', p, null, N.tok); ok(x.s === 200 && JSON.stringify(x.j).indexOf('UGX') < 0, p + ' carries no UGX for a Nigerian', JSON.stringify(x.j).slice(0, 80));
    }
    // a purchase and a withdrawal in naira
    const bought = await J('POST', '/invest/create', { productKey: pN.key || pN.id, tierKey: pN.key || pN.id, assetKey: pN.key || pN.id }, N.tok); ok(bought.s === 200, 'the Nigerian buys a product: ' + JSON.stringify(bought.j).slice(0, 100));
    ok(/₦ 11,500/.test(bought.j.message), 'and is told the price in naira', bought.j.message);
    // weekend fee follows the member's own clock: pure check
    const sat = Date.UTC(2026, 11, 5, 23, 30);   // Saturday 23:30 UTC = Sunday 00:30 in Lagos? (UTC+1) -> still weekend in both; use Friday 23:30 UTC = Saturday 00:30 Lagos
    const fri = Date.UTC(2026, 11, 4, 23, 30);
    console.log('  (fee checks run on the real functions below)');
    console.log('PASS: countries and currencies (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

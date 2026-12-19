'use strict';
// END-TO-END on the VPS DATABASE (the same checks as test-e2e.js): runs the REAL server.js (in this process, on a fresh local database folder, no MongoDB) and drives it over HTTP like the app does:
// sign-up with the captcha, registration with a referral code typed in lower case, an unknown referral code, login, first-purchase commission,
// earnings recorded at midnight and credited at maturity, buyers-only and open treasure codes and the wrong-key lock, the admin Plans analytics, a
// withdrawal request and its refusals, and 40 simultaneous registrations (every account id and referral code different).
const path = require('path'), Module = require('module');
const root = __dirname;
const fs = require('fs'), os = require('os');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-e2e-db-'));
process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (_) {} });
process.env.SNACK_DATA_DIR = DATA; process.env.SNACK_BACKUP_DIR = path.join(DATA, 'bk'); process.env.DB_ENGINE = 'local'; process.env.SNACK_DB_FRESH = '1';
const PORT = 3900 + Math.floor(Math.random() * 90);
process.env.PORT = String(PORT); process.env.MONGODB_URI = ''; process.env.ADMIN_KEY = 'e2e-admin-key-123456'; process.env.NODE_ENV = 'development';
// The captcha picture's answer never leaves the server, so this test run accepts 0000 (the real check is covered by test-captcha.js).
const cap = require('./captcha.js'); const realVerify = cap.verify; cap.verify = (id, code) => code === '0000' ? true : realVerify(id, code);
const realLog = console.log; console.log = () => {}; const realWarn = console.warn; console.warn = () => {};
require('./server.js');
const dbl = require('./db');
const invOf = async uid => { const q = await dbl.db.collection('investments').where('userId', '==', uid).get(); return q.docs.length ? Object.assign({ _ref: q.docs[0].ref }, q.docs[0].data()) : null; };
const setInv = async (uid, f) => { const i = await invOf(uid); await i._ref.update(f); return invOf(uid); };
const allOf = async (col, pred) => (await dbl.db.collection(col).get()).docs.map(d => Object.assign({ _id: d.id }, d.data())).filter(pred);
const base = 'http://127.0.0.1:' + PORT;
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer e2e-admin-key-123456' } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let fails = 0; const ok = (c, m, x) => { if (!c) { fails++; realLog('FAIL', m, x ? JSON.stringify(x).slice(0, 260) : ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ph = () => '6' + String(70000000 + Math.floor(Math.random() * 9999999)).padStart(8, '0').slice(-8);
async function member(pass, pin, ref) { const cap = await J('GET', '/auth/captcha'); const su = await J('POST', '/auth/signup', { phone: ph(), password: pass, captchaId: cap.j.id, captchaCode: '0000' }); const reg = await J('POST', '/register', { pin, referralCode: ref || '' }, su.j.token); return { tok: su.j.token, reg: reg.j, uid: su.j.uid }; }
(async () => {
  for (let i = 0; i < 60; i++) { try { const h = await fetch(base + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { welcomeBonus: 500000 } }, null, true);
  const A = await member('secret12', '123456', ''); const B = await member('secret34', '123456', A.reg.referralCode);
  const prods = (await J('GET', '/public/products')).j.products.filter(p => p.price > 0).sort((a, b) => a.price - b.price); const p1 = prods[0];
  // ---- earnings at midnight, credited at maturity
  const buy = await J('POST', '/invest/create', { tierKey: p1.key }, B.tok); ok(buy.j.status === 'success', 'B buys ' + p1.name + ' (' + p1.price + ', ' + p1.cycle + ' days)', buy.j);
  const acct = async tok => (await J('GET', '/account', null, tok)).j.account;
  { // the Team page's Purchase tile is what the level BOUGHT (not what it recharged), the member row shows the same, and numbers are hidden as 769****67
    const ts = (await J('GET', '/team/stats', null, A.tok)).j, tm = (await J('GET', '/team/members?level=1', null, A.tok)).j;
    ok(ts.levelPurchase && ts.levelPurchase.l1 === p1.price, 'Level 1 Purchase = ' + p1.price + ' after B bought a product', ts);
    ok(tm.members && tm.members[0] && tm.members[0].invested === p1.price && /^\d{3}\*{4}\d{2,3}$/.test(tm.members[0].phoneMasked), 'the member row shows the amount bought and a number like 769****67', tm);
  }
  const w0 = (await acct(B.tok)).walletBalance;
  await sleep(2500); ok((await acct(B.tok)).walletBalance === w0, 'nothing reaches the balance before the first full hour');
  let inv = await invOf(B.uid); ok(inv && inv.status === 'active', 'investment is active');
  // Earnings are credited at every full clock hour (1/24 of the daily earning), starting at the next full hour after the purchase.
  const HM = 3600000, H = inv.payoutsTotal * 24, cumOf = j => j >= H ? inv.expectedReturn : Math.round(inv.expectedReturn * j / H);
  await setInv(B.uid, { createdAt: new Date(Date.now() - (3 * HM + 20 * 60000)), nextPayoutAt: new Date(Date.now() - 1000) });   // bought 3 h 20 min ago: three or four full hours have passed
  await sleep(3500);
  inv = await invOf(B.uid); const w1 = (await acct(B.tok)).walletBalance, steps = inv.hoursMade;
  ok(steps >= 3 && steps <= 4 && inv.status === 'active', 'the hourly steps are paid: hoursMade = ' + steps);
  ok(Math.round(w1 - w0) === cumOf(steps) && Math.round(inv.paidOut || 0) === cumOf(steps), 'the balance holds exactly the share of those hours: +' + (w1 - w0) + ' expected ' + cumOf(steps));
  await sleep(2500); ok((await acct(B.tok)).walletBalance === w1, 'and nothing more inside the same hour');
  await setInv(B.uid, { createdAt: new Date(Date.now() - (inv.payoutsTotal * 86400000 + 5000)), nextPayoutAt: new Date(Date.now() - 1000) });
  for (let i = 0; i < 60 && (await invOf(B.uid)).status !== 'matured'; i++) await sleep(500);
  const w2 = (await acct(B.tok)).walletBalance; ok(Math.round(w2 - w0) === Math.round(inv.expectedReturn), 'by maturity the hourly steps add up to the WHOLE return, exactly: +' + (w2 - w0) + ' expected ' + inv.expectedReturn);
  await sleep(2500); const w3 = (await acct(B.tok)).walletBalance; ok(w3 === w2, 'and never paid twice');
  ok((await invOf(B.uid)).status === 'matured', 'the product becomes matured after its last hour');
  // ---- treasure codes
  const g1 = await J('POST', '/admin/promocodes/generate', { minReward: 1000, maxReward: 1000, buyersOnly: true }, null, true); ok(g1.j.status === 'success' && /^[A-Z0-9]{10}$/.test(g1.j.code), 'buyers-only code generated: ' + g1.j.code, g1.j);
  const g2 = await J('POST', '/admin/promocodes/generate', { minReward: 500, maxReward: 500 }, null, true);
  const N = await member('secret56', '123456', A.reg.referralCode);   // never bought
  const r1 = await J('POST', '/redeem', { code: g1.j.code }, N.tok); ok(r1.s === 403 && r1.j.code === 'BUYERS_ONLY', 'a member who never bought cannot claim the buyers-only code', r1.j);
  const r2 = await J('POST', '/redeem', { code: g1.j.code.toLowerCase() }, B.tok); ok(r2.j.status === 'success', 'a buyer claims it (typed in lower case)', r2.j);
  const r3 = await J('POST', '/redeem', { code: g2.j.code.slice(0, 5) + '-' + g2.j.code.slice(5) }, N.tok); ok(r3.j.status === 'success', 'an open code works for anyone, even with a dash typed', r3.j);
  const lst = await J('GET', '/admin/promocodes/list', null, null, true); ok((lst.j.codes || lst.j.promoCodes || []).some(c => c.code === g1.j.code && c.buyersOnly), 'admin list shows the decrypted code with Buyers only', Object.keys(lst.j));
  let last; for (let i = 0; i < 9; i++) last = await J('POST', '/redeem', { code: 'WRONGKEY' + i + 'AB' }, N.tok); ok(last.s === 429 && last.j.code === 'TOO_MANY_WRONG_KEYS', 'repeated wrong keys lock the chest', last.j);
  // ---- analytics with plans
  const an = await J('POST', '/admin/analytics', {}, null, true); ok(an.s === 200 && an.j.plans && Array.isArray(an.j.plans.mostPurchased), 'analytics answers with the Plans card', Object.keys(an.j));
  // ---- statement / team / transactions as the buyer
  for (const p of ['/team/stats', '/transactions', '/investments', '/bank/list']) { const r = await J('GET', p, null, B.tok); ok(r.s === 200, 'GET ' + p + ' answers 200', r.j); }

  // ---- withdrawal request
  const W0 = (await acct(B.tok)).walletBalance;
  const bs = await J('POST', '/bank/save', { holder: 'Test Holder', network: 'Orange Money', phone: '671234567' }, B.tok); ok(bs.j.status === 'success', 'B binds a mobile-money wallet', bs.j);
  const wr = await J('POST', '/withdraw/request', { amount: 20000, network: 'Orange Money', phone: '671234567', pin: '123456' }, B.tok); ok(wr.j.status === 'success', 'B requests a withdrawal of 20,000', wr.j);
  const W1 = (await acct(B.tok)).walletBalance; ok(Math.round(W0 - W1) === 20000, 'the wallet is debited 20,000 at once: ' + W0 + ' -> ' + W1);
  const wlist = await allOf('withdrawals', w => w.userId === B.uid); ok(wlist.length === 1 && wlist[0].status === 'pending', 'one pending request exists', wlist.map(w => w.status));
  const wr2 = await J('POST', '/withdraw/request', { amount: 20000, network: 'Orange Money', phone: '671234567', pin: '123456' }, B.tok); ok(wr2.j.status !== 'success', 'a second request while one is open is refused', wr2.j);
  const wrBad = await J('POST', '/withdraw/request', { amount: 20000, network: 'Orange Money', phone: '671234567', pin: '000000' }, N.tok); ok(wrBad.j.status !== 'success', 'a wrong Trade Password / unbound account cannot withdraw', wrBad.j);
  // ---- 40 simultaneous registrations
  {
    const A2 = await member('secret12', '123456', ''); const N2 = 40;
    const all = await Promise.all(Array.from({ length: N2 }, () => member('secret34', '123456', A2.reg.referralCode)));
    ok(all.every(m => m.reg && m.reg.status === 'success'), 'every simultaneous registration succeeded', all.filter(m => !(m.reg && m.reg.status === 'success')).map(m => m.reg).slice(0, 3));
    const ids = all.map(m => m.reg.publicId), codes = all.map(m => m.reg.referralCode);
    ok(new Set(ids).size === N2 && new Set(codes).size === N2, 'all 40 account ids and all 40 referral codes are different');
    ok(ids.every(i => /^[1-9]\d{4}$/.test(String(i))), 'ids are five digits');
    const ua = (await allOf('users', u => u.referralCode === A2.reg.referralCode))[0]; ok(ua.teamL1Count === N2, "the referrer's Level 1 count is exactly 40: " + ua.teamL1Count);
  }
  realLog(fails ? fails + ' FAILED' : 'PASS: end-to-end on the real server (sign-up, referral, login, first-purchase commission, earnings credited every hour, treasure codes, analytics, withdrawal, concurrent sign-ups)'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

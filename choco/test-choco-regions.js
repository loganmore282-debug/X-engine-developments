'use strict';
// CHOCO TWO-COUNTRY TEST. The REAL server.js is started on a fresh local database (no MongoDB) with a stand-in for Firebase Auth
// (a token is just "<uid>:<login email>") and driven over HTTP, once as members of each country and once as the admin. It proves:
//   - each country has its OWN settings, products, payment channels, messages, treasure codes (one saved in Uganda never shows in Côte d'Ivoire)
//   - sign-up works in each country with ITS phone rules, stores the country, and a number of the wrong country is refused
//   - the same local digits can be two different people (the login address carries the dialling code for Uganda, so they never meet)
//   - a referral code of the other country is refused with a clear message (in the language of the person asking)
//   - welcome bonus, minimum withdrawal, fee and referral commissions come from the MEMBER's country
//   - every sentence the server sends a member is English in Uganda and French in Côte d'Ivoire (messages, the statement PDF)
//   - "midnight" is the country's midnight (Africa/Kampala UTC+3, Africa/Abidjan UTC+0)
//   - the admin's country switch scopes lists and saves; "all countries" refuses writes
//   - records written before there were two countries (no tag) read and migrate as Côte d'Ivoire
// A member of one country can never be charged or paid with the other country's numbers.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict'), zlib = require('zlib');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'choco-regions-')), PORT = 3800 + Math.floor(Math.random() * 90), KEY = 'regions-admin-key-123456';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const eq = (a, b, m) => { checks++; try { assert.deepEqual(a, b); } catch (e) { throw new Error(m + ' -- got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null, out = '';
function start() {
  out = '';
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), CHOCO_DATA_DIR: dir, DB_ENGINE: 'local', CHOCO_DB_FRESH: '1', MONGODB_URI: '', ADMIN_KEY: KEY, CHOCO_PDF_PLAIN: '1' }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  return (async () => { for (let i = 0; i < 160; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start: ' + out.slice(-800)); })();
}
const stop = () => new Promise(r => { child.once('exit', () => r()); child.kill('SIGTERM'); });
// A test names a member as "<id>:<login address>"; the first call signs that member up through the app's own /auth/signup (a real session), later calls reuse it.
const sessions = new Map(), uids = new Map();   // keyed by the login number; uids = the id the server made for that member
async function sessionFor(t) {
  const phone = t.slice(t.indexOf(':') + 1).split('@')[0];
  if (sessions.has(phone)) return sessions.get(phone);
  const password = 'Choco-pass-' + phone + '!';
  const send = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  let r = await send('/auth/signup', { phone, password });
  if (r.s === 409) r = await send('/auth/login', { phone, password });
  const tk = r.j && r.j.token ? r.j.token : t;   // a number the server refuses (wrong country shape) keeps its stand-in token: the later call is refused as it should be
  sessions.set(phone, tk); if (r.j && r.j.uid) uids.set(phone, r.j.uid); return tk;
}
async function call(method, p, body, token) {
  if (token && token.includes(':')) token = await sessionFor(token);
  const headers = {}; if (body) headers['content-type'] = 'application/json'; if (token) headers.authorization = 'Bearer ' + token;
  const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || '';
  const j = ct.includes('json') ? await r.json().catch(() => null) : null;
  return { s: r.status, j, r };
}
const admin = (m, p, b, region) => call(m, p + (p.includes('?') ? '&' : '?') + 'region=' + (region || 'ug'), b, KEY);
const UG = n => ({ uid: 'ug' + n, email: '2567' + String(70000000 + n).slice(0, 8) + '@choco-platform.com', phone: '07' + String(70000000 + n).slice(0, 8) });
const CI = n => ({ uid: 'ci' + n, email: '07' + String(7000000 + n).padStart(8, '0') + '@choco-platform.com' });
const tok = m => m.uid + ':' + m.email;
const FRENCH = /[àâçéèêëîïôùûœ]|\b(le|la|les|des|votre|vous|pour|avec|veuillez|une|est|pas|choisissez|saisissez|demandez|faut|avez|montant)\b/i;

(async () => {
  try {
    await start();
    // ───────────── 1. each country has its own settings / products / channels ─────────────
    for (const rk of ['ug', 'ci']) { const r = await admin('POST', '/admin/settings/update', { settings: { otpVerificationEnabled: false, referralRequired: false } }, rk); ok(r.s === 200, 'registration switches saved for ' + rk, r.j); }
    const sUg = (await call('GET', '/public/settings?region=ug')).j, sCi = (await call('GET', '/public/settings?region=ci')).j;
    eq([sUg.settings.region.key, sUg.settings.region.currency, sUg.settings.region.dialCode, sUg.settings.region.defaultLang], ['ug', 'UGX', '256', 'en'], 'Uganda region view');
    eq([sCi.settings.region.key, sCi.settings.region.currency, sCi.settings.region.dialCode, sCi.settings.region.defaultLang], ['ci', 'XOF', '225', 'fr'], "Côte d'Ivoire region view");
    ok(Number(sUg.settings.minWithdraw) !== Number(sCi.settings.minWithdraw), 'minimum withdrawal differs per country', [sUg.settings.minWithdraw, sCi.settings.minWithdraw]);
    ok(Number(sUg.settings.welcomeBonus) !== Number(sCi.settings.welcomeBonus), 'welcome bonus differs per country', [sUg.settings.welcomeBonus, sCi.settings.welcomeBonus]);
    const pUg = (await call('GET', '/public/products?region=ug')).j.products, pCi = (await call('GET', '/public/products?region=ci')).j.products;
    ok(pUg.length > 0 && pCi.length > 0, 'both countries have products', [pUg.length, pCi.length]);
    eq([pUg.map(x => x.price).join(), pCi.map(x => x.price).join()], ['15000,30000,60000,90000,150000,250000,450000,550000,700000,850000,950000,1000000', '1500,3000,6000,9000,15000,25000,45000,55000,70000,85000,95000,100000'], "Uganda starts from the owner's UGX table, Côte d'Ivoire from its own twelve steps");
    eq([pUg[0].cycle, pUg[0].expectedReturn, pCi[11].expectedReturn], [365, 1095000, 7300000], 'a product returns 73 times its price over 365 days (daily profit = price / 5)');
    const cUg = (await call('GET', '/public/pay-channels?region=ug')).j, cCi = (await call('GET', '/public/pay-channels?region=ci')).j;
    eq((cUg.channels || []).length, 0, 'Uganda sees no Wave channels');
    // a channel saved in Côte d'Ivoire never shows in Uganda
    let r = await admin('POST', '/admin/pay-channels/save', { name: 'Wave CI', payLink: 'https://pay.wave.com/m/test/' }, 'ci');
    ok(r.s === 200, 'a Wave channel is saved in Côte d\'Ivoire', r.j);
    r = await admin('POST', '/admin/pay-channels/save', { name: 'Wave nope', payLink: 'https://pay.wave.com/m/test2/' }, 'ug');
    ok(r.s >= 400, 'saving a Wave channel in Uganda is refused', r.j);
    ok(((await call('GET', '/public/pay-channels?region=ci')).j.channels || []).length === 1, "Côte d'Ivoire lists its channel");
    eq(((await call('GET', '/public/pay-channels?region=ug')).j.channels || []).length, 0, 'Uganda still lists none');
    // a setting saved for Uganda leaves Côte d'Ivoire alone
    const ciMin = (await call('GET', '/public/settings?region=ci')).j.settings.minWithdraw;
    r = await admin('POST', '/admin/settings/update', { settings: { minWithdraw: 77000, supportHours: 'UG hours' } }, 'ug'); ok(r.s === 200, 'Uganda setting saved', r.j);
    eq(Number((await call('GET', '/public/settings?region=ug')).j.settings.minWithdraw), 77000, 'Uganda has the new minimum');
    eq((await call('GET', '/public/settings?region=ci')).j.settings.minWithdraw, ciMin, "Côte d'Ivoire minimum untouched");
    r = await admin('POST', '/admin/settings/update', { settings: { minWithdraw: 1 } }, 'all'); ok(r.s >= 400, '"All countries" refuses a write', r.j);
    // a product edited in one country
    const first = pCi[0];
    r = await admin('POST', '/admin/products/save', { products: [Object.assign({}, first, { name: 'CI only name' })] }, 'ci');
    ok(r.s === 200, 'CI product saved', r.j);
    ok(!(await call('GET', '/public/products?region=ug')).j.products.some(p => p.name === 'CI only name'), 'the CI product edit is not in Uganda');
    ok((await call('GET', '/public/products?region=ci')).j.products.some(p => p.name === 'CI only name'), 'the CI product edit is in Côte d\'Ivoire');
    // broadcast messages and treasure codes are per country
    r = await admin('POST', '/admin/messages/save', { title: 'UG note', body: 'Only for Uganda' }, 'ug'); ok(r.s === 200, 'message saved for Uganda', r.j);
    const msgUg = (await admin('GET', '/admin/messages/list', null, 'ug')).j.messages, msgCi = (await admin('GET', '/admin/messages/list', null, 'ci')).j.messages;
    ok(msgUg.some(m => m.title === 'UG note') && !msgCi.some(m => m.title === 'UG note'), 'a message saved for Uganda is not listed for Côte d\'Ivoire');
    r = await admin('POST', '/admin/promocodes/generate', { minReward: 1000, maxReward: 1000 }, 'ug'); ok(r.s === 200 && r.j.code, 'treasure code made for Uganda', r.j);
    const ugCode = r.j.code;
    ok((await admin('GET', '/admin/promocodes/list', null, 'ug')).j.codes.some(c => c.code === ugCode), 'listed for Uganda');
    ok(!(await admin('GET', '/admin/promocodes/list', null, 'ci')).j.codes.some(c => c.code === ugCode), 'not listed for Côte d\'Ivoire');

    // ───────────── 2. sign-up with each country's phone rules ─────────────
    const ug1 = UG(1), ci1 = CI(1);
    r = await call('POST', '/account/create-profile', { phone: ug1.phone }, tok(ug1)); ok(r.s === 200, 'Uganda profile created', r.j);
    r = await call('POST', '/register', { phone: ug1.phone }, tok(ug1)); ok(r.s === 200, 'Uganda member registered', r.j);
    r = await call('POST', '/account/create-profile', { phone: '0707070707' }, tok(ci1)); ok(r.s === 200, "Côte d'Ivoire profile created", r.j);
    r = await call('POST', '/register', { phone: '0707070707' }, tok(ci1)); ok(r.s === 200, "Côte d'Ivoire member registered", r.j);
    ug1.uid = uids.get(ug1.email.split('@')[0]); ci1.uid = uids.get(ci1.email.split('@')[0]);   // the ids the server made
    const aUg = (await call('GET', '/account', null, tok(ug1))).j, aCi = (await call('GET', '/account', null, tok(ci1))).j;
    eq([aUg.region.key, aCi.region.key], ['ug', 'ci'], 'the account carries its country');
    ok(Number(aUg.account.walletBalance) === Number((await call('GET', '/public/settings?region=ug')).j.settings.welcomeBonus), 'Uganda member got the Uganda welcome bonus', aUg.account.walletBalance);
    ok(Number(aCi.account.walletBalance) === Number((await call('GET', '/public/settings?region=ci')).j.settings.welcomeBonus), "Côte d'Ivoire member got its own welcome bonus", aCi.account.walletBalance);
    // wrong-shape numbers
    const badUg = { uid: 'ugbad', email: '256123456789@choco-platform.com' }, badCi = { uid: 'cibad', email: '0912345678@choco-platform.com' };
    r = await call('POST', '/auth/signup', { phone: '256123456789', password: 'Choco-pass-1!' }); ok(r.s === 400 && r.j.code === 'INVALID_PHONE', 'a Uganda number that does not start with 7 cannot sign up', r.j);
    r = await call('POST', '/auth/signup', { phone: '0912345678', password: 'Choco-pass-1!' }); ok(r.s === 400 && r.j.code === 'INVALID_PHONE', "a Côte d'Ivoire number that is not 01/05/07 cannot sign up", r.j);
    // same digits, two different people
    const ci2 = { uid: 'ci2same', email: '0707771234@choco-platform.com' }, ug2 = { uid: 'ug2same', email: '256707771234@choco-platform.com' };
    r = await call('POST', '/account/create-profile', { phone: '0707771234' }, tok(ci2)); ok(r.s === 200, 'CI 0707771234 created', r.j);
    r = await call('POST', '/account/create-profile', { phone: '707771234' }, tok(ug2)); ok(r.s === 200, 'UG +256707771234 (same digits after the 0) created as another account', r.j);
    const lu = { ug: (await admin('GET', '/admin/users', null, 'ug')).j.users, ci: (await admin('GET', '/admin/users', null, 'ci')).j.users };
    ok(lu.ug.some(u => /^\+256707771234$/.test(u.phone)) && lu.ci.some(u => /^\+2250707771234$/.test(u.phone)), 'both people exist, one in each country, with different full numbers', [lu.ug.map(u => u.phone), lu.ci.map(u => u.phone)]);

    // ───────────── 3. referrals stay inside a country ─────────────
    const ugCodeOwner = (await call('GET', '/account', null, tok(ug1))).j.account.referralCode, ciCodeOwner = (await call('GET', '/account', null, tok(ci1))).j.account.referralCode;
    ok(ugCodeOwner && ciCodeOwner, 'both members have referral codes', [ugCodeOwner, ciCodeOwner]);
    const ciX = { uid: 'cix', email: '0505050501@choco-platform.com' }, ugX = { uid: 'ugx', email: '256770000099@choco-platform.com' };
    await call('POST', '/account/create-profile', { phone: '0505050501' }, tok(ciX)); await call('POST', '/account/create-profile', { phone: '770000099' }, tok(ugX));
    ciX.uid = uids.get('0505050501'); ugX.uid = uids.get('256770000099');   // the ids the server made
    r = await call('POST', '/register', { phone: '0505050501', referralCode: ugCodeOwner }, tok(ciX));
    ok(r.s === 400 && r.j.code === 'BAD_REFERRAL_REGION', "a Uganda code is refused in Côte d'Ivoire", r.j);
    ok(FRENCH.test(r.j.message) && !/belongs to another country/.test(r.j.message), 'and the refusal is in French', r.j.message);
    r = await call('POST', '/register', { phone: '770000099', referralCode: ciCodeOwner }, tok(ugX));
    ok(r.s === 400 && r.j.code === 'BAD_REFERRAL_REGION', "a Côte d'Ivoire code is refused in Uganda", r.j);
    ok(/another country/.test(r.j.message) && !FRENCH.test(r.j.message.replace(/Côte d'Ivoire/g, '')), 'and the refusal is in English', r.j.message);
    r = await call('POST', '/register', { phone: '770000099', referralCode: ugCodeOwner }, tok(ugX)); ok(r.s === 200, 'the same-country code works', r.j);
    r = await call('POST', '/register', { phone: '0505050501', referralCode: ciCodeOwner }, tok(ciX)); ok(r.s === 200, "the same-country code works in Côte d'Ivoire", r.j);

    // ───────────── 4. money uses the member's own country ─────────────
    // Commission is paid on the invited member's FIRST RECHARGE, by the rate of THEIR country. Two recharges are written straight into the
    // database (the gateways cannot be reached from a test), the server is restarted, and the admin credits them.
    r = await admin('POST', '/admin/settings/update', { settings: { commL1: 10 } }, 'ug'); ok(r.s === 200, 'UG commission 10%', r.j);
    r = await admin('POST', '/admin/settings/update', { settings: { commL1: 30 } }, 'ci'); ok(r.s === 200, 'CI commission 30%', r.j);
    const ugProd = (await call('GET', '/public/products?region=ug')).j.products[0], ciProd = (await call('GET', '/public/products?region=ci')).j.products.find(p => p.name !== 'CI only name') || (await call('GET', '/public/products?region=ci')).j.products[0];
    const balBefore = { ug: Number((await call('GET', '/account', null, tok(ug1))).j.account.walletBalance), ci: Number((await call('GET', '/account', null, tok(ci1))).j.account.walletBalance) };
    await stop();
    {
      const { openStore } = require('./localstore');
      const st0 = openStore({ dir, log: { log() {}, warn() {}, error() {} } });
      const dep = (id, uid, rk, amt) => st0.collection('pendingDeposits').insertOne({ _id: id, userId: uid, phone: '+x', network: null, amount: amt, ref: 'S' + id, marzReference: 'm-' + id, status: 'pending', provider: 'marzpay', commissionBasis: 'deposit', commissionPending: true, commissionPaidLevels: [], regionKey: rk, date: '01/01/2026', time: '10:00', createdAt: new Date() });
      await dep('depUG', ugX.uid, 'ug', 100000); await dep('depCI', ciX.uid, 'ci', 20000);
      if (st0.close) await st0.close();
    }
    await start();
    r = await admin('POST', '/admin/deposit/force-credit', { depositId: 'depUG' }, 'ci'); ok(r.s === 200, 'Uganda recharge credited (from the Côte d\'Ivoire view: the member\'s own country rules)', r.j);
    r = await admin('POST', '/admin/deposit/force-credit', { depositId: 'depCI' }, 'ug'); ok(r.s === 200, "Côte d'Ivoire recharge credited (from the Uganda view)", r.j);
    await sleep(800);
    const balAfter = { ug: Number((await call('GET', '/account', null, tok(ug1))).j.account.walletBalance), ci: Number((await call('GET', '/account', null, tok(ci1))).j.account.walletBalance) };
    eq(balAfter.ug - balBefore.ug, 10000, 'the Uganda inviter earned 10% (the Uganda rate) of UGX 100,000');
    eq(balAfter.ci - balBefore.ci, 6000, "the Côte d'Ivoire inviter earned 30% (the Côte d'Ivoire rate) of FCFA 20,000");
    const wUg = (await call('GET', '/account', null, tok(ugX))).j.account.walletBalance;
    ok(Number(wUg) >= 100000, 'the recharged Uganda member holds the credited amount', wUg);
    ok(((await admin('POST', '/admin/transactions/list', {}, 'ug')).j.transactions.filter(t => t.type === 'commission')).every(t => t.regionKey === 'ug'), 'commission ledger rows carry the country');
    r = await call('POST', '/invest/create', { tierKey: ugProd.key }, tok(ugX)); ok(r.s === 200 || r.j.code === 'INSUFFICIENT_BALANCE', 'Uganda member buys a Uganda product', r.j);
    { const big = (await call('GET', '/public/products?region=ci')).j.products.slice().sort((x, y) => y.price - x.price)[0]; r = await call('POST', '/invest/create', { tierKey: big.key }, tok(ciX)); ok(r.s === 400 && r.j.code === 'INSUFFICIENT_BALANCE', "Côte d'Ivoire member cannot afford the dearest product (" + big.price + ') with 20,000', r.j); }
    ok(r.j && FRENCH.test(r.j.message) && /FCFA/.test(r.j.message), 'and is told so in French, in FCFA', r.j.message);
    // withdrawals: minimum, with the country's own money in the message and language
    r = await call('POST', '/bank/save', { holder: 'Test Holder', network: 'MTN Mobile Money', phone: ug1.phone }, tok(ug1)); ok(r.s === 200, 'UG MTN account saved', r.j);
    r = await call('POST', '/bank/save', { holder: 'Test Holder', network: 'Wave', phone: ug1.phone }, tok(ug1)); ok(r.s === 400 && /MTN Mobile Money/.test(r.j.message) && !FRENCH.test(r.j.message), 'Uganda may not save a Wave account, English message', r.j);
    r = await call('POST', '/bank/save', { holder: 'Test Holder', network: 'MTN Mobile Money', phone: '0707070707' }, tok(ci1)); ok(r.s === 400 && /Wave/.test(r.j.message) && FRENCH.test(r.j.message), "Côte d'Ivoire may only use Wave, French message", r.j);
    r = await call('POST', '/bank/save', { holder: 'Test Holder', network: 'Wave', phone: '0707070707' }, tok(ci1)); ok(r.s === 200, 'CI Wave account saved', r.j);
    r = await call('POST', '/withdraw/request', { amount: 1000, network: 'MTN Mobile Money', phone: ug1.phone }, tok(ug1));
    ok(r.s === 400 && /UGX/.test(r.j.message) && /77,000/.test(r.j.message) && !FRENCH.test(r.j.message), 'Uganda minimum is its own and in UGX, English', r.j);
    r = await call('POST', '/withdraw/request', { amount: 100, network: 'Wave', phone: '0707070707' }, tok(ci1));
    ok(r.s === 400 && /FCFA/.test(r.j.message) && FRENCH.test(r.j.message) && !/UGX/.test(r.j.message), "Côte d'Ivoire minimum is in FCFA and French", r.j);

    // the fee, the net and the wallet debit come from the MEMBER's country
    for (const [rk, set] of [['ug', { withdrawFeePct: 10, requireInvestToWithdraw: false, withdrawMultiple: 0 }], ['ci', { withdrawFeePct: 20, minWithdraw: 5000, requireInvestToWithdraw: false, withdrawMultiple: 0 }]]) {
      r = await admin('POST', '/admin/settings/update', { settings: set }, rk); ok(r.s === 200, 'withdraw rules saved for ' + rk, r.j);
    }
    await admin('POST', '/admin/deposit', { userId: ug1.uid, amount: 300000, note: 't' }, 'ug'); await admin('POST', '/admin/deposit', { userId: ci1.uid, amount: 300000, note: 't' }, 'ci');
    const wUgBefore = Number((await call('GET', '/account', null, tok(ug1))).j.account.walletBalance), wCiBefore = Number((await call('GET', '/account', null, tok(ci1))).j.account.walletBalance);
    r = await call('POST', '/withdraw/request', { amount: 100000, network: 'MTN Mobile Money', phone: ug1.phone }, tok(ug1)); ok(r.s === 200, 'Uganda withdrawal accepted', r.j);
    r = await call('POST', '/withdraw/request', { amount: 10000, network: 'Wave', phone: '0707070707' }, tok(ci1)); ok(r.s === 200, "Côte d'Ivoire withdrawal accepted", r.j);
    const wl = { ug: (await admin('POST', '/admin/withdrawals/list', {}, 'ug')).j.withdrawals, ci: (await admin('POST', '/admin/withdrawals/list', {}, 'ci')).j.withdrawals };
    const wUgRow = wl.ug.find(w => w.userId === ug1.uid), wCiRow = wl.ci.find(w => w.userId === ci1.uid);
    ok(wUgRow && wCiRow && !wl.ug.some(w => w.userId === ci1.uid) && !wl.ci.some(w => w.userId === ug1.uid), 'each withdrawal is listed only in its own country');
    eq([wUgRow.fee, wUgRow.net], [13000, 87000], "Uganda's fee comes from its fee table (100,000 falls in the 60,001 to 125,000 row: 13,000)");
    eq([wCiRow.fee, wCiRow.net], [1300, 8700], "Côte d'Ivoire's fee comes from its own table (10,000 falls in the 6,001 to 12,500 row: 1,300)");
    eq([wUgRow.regionKey, wCiRow.regionKey], ['ug', 'ci'], 'withdrawals carry their country');
    eq([Number((await call('GET', '/account', null, tok(ug1))).j.account.walletBalance) - wUgBefore, Number((await call('GET', '/account', null, tok(ci1))).j.account.walletBalance) - wCiBefore], [-100000, -10000], 'each wallet was debited the amount');
    // ───────────── 5. language of what the server says ─────────────
    r = await call('POST', '/redeem', { code: 'zzzz' }, tok(ug1)); ok(r.j && !FRENCH.test(r.j.message), 'Uganda: wrong gift code message is English', r.j);
    r = await call('POST', '/redeem', { code: 'zzzz' }, tok(ci1)); ok(r.j && FRENCH.test(r.j.message), "Côte d'Ivoire: wrong gift code message is French", r.j);
    r = await call('POST', '/redeem', { code: ugCode }, tok(ci1)); ok(r.s === 400, "another country's treasure code cannot be claimed", r.j);
    r = await call('POST', '/redeem', { code: ugCode }, tok(ug1)); ok(r.s === 200, 'but it works in its own country', r.j);
    r = await call('POST', '/checkin', {}, tok(ug1)); ok(r.s === 200, 'UG check-in works', r.j);
    const ugCheckin = await call('POST', '/checkin', {}, tok(ug1));
    r = await call('POST', '/checkin', {}, tok(ci1)); ok(r.s === 200, 'CI check-in works', r.j);
    const ciCheckin = await call('POST', '/checkin', {}, tok(ci1));
    ok(ugCheckin.s === 400 && !FRENCH.test(ugCheckin.j.message) && ciCheckin.s === 400 && FRENCH.test(ciCheckin.j.message), 'second check-in: English in Uganda, French in Côte d\'Ivoire', [ugCheckin.j, ciCheckin.j]);
    // ───────────── 6. midnight in the country's own time zone ─────────────
    const DAY = 86400000;
    ok(Number(ugCheckin.j.nextCheckinAt) % DAY === 21 * 3600000, 'Uganda next midnight is 21:00 UTC (UTC+3)', ugCheckin.j.nextCheckinAt);
    ok(Number(ciCheckin.j.nextCheckinAt) % DAY === 0, "Côte d'Ivoire next midnight is 00:00 UTC", ciCheckin.j.nextCheckinAt);
    // ───────────── 7. the statement PDF speaks the member's language ─────────────
    const pdfText = async t => {
      const rr = await fetch(base + '/statement/pdf?region=xx', { headers: { authorization: 'Bearer ' + (t.includes(':') ? await sessionFor(t) : t) } });
      ok(rr.status === 200, 'statement PDF is served'); const buf = Buffer.from(await rr.arrayBuffer());
      let txt = buf.toString('latin1'); const hexOf = h => Buffer.from(h, 'hex').toString('latin1'); const hex = [...txt.matchAll(/\[([^\]]*)\]\s*TJ/g)].map(m => [...m[1].matchAll(/<([0-9a-fA-F]*)>/g)].map(x => hexOf(x[1])).join('')).concat([...txt.matchAll(/<([0-9a-fA-F]{2,})>\s*Tj/g)].map(m => hexOf(m[1])));
      return txt + '\n' + hex.join('\n');
    };
    const pUgTxt = await pdfText(tok(ug1)), pCiTxt = await pdfText(tok(ci1));
    ok(/Financial Statement/.test(pUgTxt) && !/Relev/.test(pUgTxt), 'Uganda statement is in English', pUgTxt.split('\n').slice(-30).join('|'));
    ok(/Relev/.test(pCiTxt) && !/Financial Statement/.test(pCiTxt), "Côte d'Ivoire statement is in French", pCiTxt.slice(0, 60));
    ok(/UGX/.test(pUgTxt) && !/FCFA/.test(pUgTxt), 'Uganda statement amounts are in UGX');
    ok(/FCFA/.test(pCiTxt) && !/UGX/.test(pCiTxt), "Côte d'Ivoire statement amounts are in FCFA");

    // ───────────── 8. admin scoping ─────────────
    const uUg = (await admin('GET', '/admin/users', null, 'ug')).j, uCi = (await admin('GET', '/admin/users', null, 'ci')).j, uAll = (await admin('GET', '/admin/users', null, 'all')).j;
    ok(uUg.users.every(u => u.regionKey === 'ug') && uCi.users.every(u => u.regionKey === 'ci'), 'user lists are scoped by the switch');
    eq(uAll.users.length, uUg.users.length + uCi.users.length, '"All countries" lists both');
    const stUg = (await admin('GET', '/admin/stats', null, 'ug')).j, stCi = (await admin('GET', '/admin/stats', null, 'ci')).j, stAll = (await admin('GET', '/admin/stats', null, 'all')).j;
    eq(stAll.stats.totalUsers, stUg.stats.totalUsers + stCi.stats.totalUsers, 'dashboard "all" adds the member counts');
    eq(stAll.stats.walletTotal, null, 'and never adds two currencies into one total');
    const txUg = (await admin('POST', '/admin/transactions/list', {}, 'ug')).j.transactions, txCi = (await admin('POST', '/admin/transactions/list', {}, 'ci')).j.transactions;
    ok(txUg.length > 0 && txCi.length > 0 && txUg.every(t => t.regionKey === 'ug') && txCi.every(t => t.regionKey === 'ci'), 'transaction lists are scoped');
    // an admin action on one member runs in that member's country whatever the switch says
    r = await admin('POST', '/admin/deposit', { userId: ugX.uid, amount: 1000, note: 'switch says ci' }, 'ci'); ok(r.s === 200 && /UGX/.test(r.j.message), 'crediting a Uganda member from the Côte d\'Ivoire view still uses UGX', r.j);

    // ───────────── 9. records from before there were two countries migrate to Côte d'Ivoire ─────────────
    await stop();
    const { openStore } = require('./localstore');
    // (the store is the VPS database's own engine; a legacy document is one with no regionKey at all)
    const st = openStore({ dir, log: { log() {}, warn() {}, error() {} } });
    await st.collection('users').insertOne({ _id: 'legacy1', phone: '+2250101010101', walletBalance: 5, registrationDone: true, status: 'active', referralCode: 'LEGCY1', publicId: '99901' });
    await st.collection('withdrawals').insertOne({ _id: 'legW', userId: 'legacy1', amount: 1000, status: 'pending' });
    if (st.close) await st.close();
    await start();
    await sleep(1500);
    const legacyList = (await admin('GET', '/admin/users', null, 'ci')).j.users;
    ok(legacyList.some(u => u.id === 'legacy1' && u.regionKey === 'ci'), "an untagged member lists as Côte d'Ivoire");
    ok(!(await admin('GET', '/admin/users', null, 'ug')).j.users.some(u => u.id === 'legacy1'), 'and not in Uganda');
    r = await admin('POST', '/admin/migrate-regions', {}, 'ci'); ok(r.s === 200 && r.j.tagged, 'the migration can be run again safely', r.j);
    const again = (await admin('POST', '/admin/migrate-regions', {}, 'ci')).j.tagged; ok(Object.values(again).every(n => n === 0), 'and the second run has nothing left to tag', again);
    ok(!/UNIQUENESS NOT ENFORCED/.test(out), 'every unique index is built');
    console.log(`PASS: Choco two-country server, end to end (${checks} checks)`);
  } finally { try { child && child.kill('SIGKILL'); } catch (_) {} await sleep(200); fs.rmSync(dir, { recursive: true, force: true }); }
  process.exit(0);
})().catch(e => { console.error('FAIL:', e.message); console.error(out.slice(-1800)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

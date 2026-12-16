'use strict';
// Multi-account guard on the REAL server. A member is flagged (no referral rewards) when another member has used the same IP address, or when they tried to save a
// withdrawal number another member already has (refused with CARD_TAKEN); the scan also finds one withdrawal number on two accounts already on file (members from
// before this update). A flagged referrer earns nothing, a flagged buyer's first purchase pays nobody, the owner can allow a member, and the switch turns it all off.
// Different members come from different IPs through X-Forwarded-For (the server trusts one proxy hop, like behind nginx).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-abuse-')), API = 5800 + Math.floor(Math.random() * 90), KEY = 'ps-admin-key-123456789012';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const B = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x) : '')); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
const J = async (m, p, b, tok, adm, ip) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}, ip ? { 'x-forwarded-for': ip } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let seq = 0;
const mem = async (ref, ip) => { const phn = '77' + String(4100000 + seq++); const su = await J('POST', '/auth/signup', { phone: phn, password: 'secret12' }, undefined, false, ip); await J('POST', '/register', { referralCode: ref || '' }, su.j.token, false, ip); const a = (await J('GET', '/account', undefined, su.j.token, false, ip)).j.account; await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 1000000, note: 'seed' }, null, true); await sleep(250); return { tok: su.j.token, uid: su.j.uid, code: a.referralCode, phn, ip }; };
const bal = async m => (await J('GET', '/account', undefined, m.tok, false, m.ip)).j.account.walletBalance;
const flags = async () => (await J('GET', '/admin/referral-flags', undefined, null, true)).j;
const flagOf = async m => ((await flags()).flags || []).find(f => f.id === m.uid);
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  eq((await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true)).s, 200, 'sign-up without an invitation code (so the test can make unrelated members)');
  const st = (await J('GET', '/public/settings')).j; const s = st.settings || st; const price = (await J('GET', '/public/products')).j.products.find(p => p.key === 'vip1').price;
  const l1 = k => Math.round(price * Number(s.commL1) / 100);
  eq(Number(s.referralAntiAbuse !== false), 1, 'the guard is on by default');

  // 0) control: two members on different addresses, nobody is flagged, the reward is paid
  const A = await mem('', '10.0.0.1'), A2 = await mem(A.code, '10.0.0.2');
  let a0 = await bal(A); ok((await J('POST', '/invest/create', { tierKey: 'vip1' }, A2.tok, false, A2.ip)).s === 200, 'A2 buys VIP1'); await sleep(1200);
  eq((await bal(A)) - a0, l1(), 'different addresses: the Level 1 reward is paid as before');
  eq((await flags()).flags.length, 0, 'nobody is flagged');

  // 1) same IP: both accounts flagged, a flagged buyer pays nobody upstream
  const X = await mem('', '20.0.0.1'), Y = await mem(X.code, '20.0.0.1');
  const fx = await flagOf(X), fy = await flagOf(Y);
  ok(fx && fy && fx.reason === 'same_ip' && fy.reason === 'same_ip' && !fx.allowed, 'two accounts on one address are both flagged: same IP', [fx, fy]);
  const x0 = await bal(X); ok((await J('POST', '/invest/create', { tierKey: 'vip1' }, Y.tok, false, Y.ip)).s === 200, 'Y still buys (nothing else is blocked)'); await sleep(1200);
  eq(await bal(X), x0, 'the referrer on the same address earns nothing');
  eq(((await J('GET', '/transactions', undefined, X.tok, false, X.ip)).j.transactions || []).filter(t => t.type === 'commission').length, 0, 'and has no reward row');
  // the same member from a new address stays flagged; a third account from that address is flagged too (the group grows)
  const Z = await mem('', '20.0.0.1'); ok((await flagOf(Z)) && (await flagOf(Z)).reason === 'same_ip', 'a third account on that address is flagged as well');

  // 2) tried a withdrawal number another member already has: refused and flagged
  const R = await mem('', '30.0.0.1'), P = await mem('', '30.0.0.2'), Q = await mem(P.code, '30.0.0.3');
  let r = await J('POST', '/bank/save', { holder: 'Rita Member', network: 'MTN Mobile Money', phone: '0771239999' }, R.tok, false, R.ip); eq(r.s, 200, 'R saves a bank number: ' + JSON.stringify(r.j));
  eq(await flagOf(R), undefined, 'saving your own number flags nobody');
  r = await J('POST', '/bank/save', { holder: 'Rita Member', network: 'MTN Mobile Money', phone: '0771239999' }, R.tok, false, R.ip); ok(r.s === 200 || r.s === 409, 'R saving the same number again is not a clash with another member'); eq(await flagOf(R), undefined, 'R is still not flagged (it is their own number)');
  r = await J('POST', '/bank/save', { holder: 'Pat Member', network: 'MTN Mobile Money', phone: '0771239999' }, P.tok, false, P.ip); eq([r.s, r.j.code], [409, 'CARD_TAKEN'], 'P tries R\'s number: refused as before');
  const fp = await flagOf(P); ok(fp && fp.reason === 'same_wallet_try' && !fp.allowed, 'and P is flagged for it', fp);
  const p0 = await bal(P); ok((await J('POST', '/invest/create', { tierKey: 'vip1' }, Q.tok, false, Q.ip)).s === 200, 'Q (P\'s invitation) buys VIP1'); await sleep(1200);
  eq(await bal(P), p0, 'the flagged referrer P earns nothing from Q');

  // 3) the owner allows P: later rewards are paid (the one missed stays missed)
  r = await J('POST', '/admin/referral-flags/override', { userId: P.uid, allow: true }, null, true); eq(r.s, 200, 'the owner allows P');
  ok((await flagOf(P)).allowed === true, 'the list shows P as allowed');
  const Q2 = await mem(P.code, '30.0.0.4'); const p1 = await bal(P); ok((await J('POST', '/invest/create', { tierKey: 'vip1' }, Q2.tok, false, Q2.ip)).s === 200, 'Q2 buys VIP1'); await sleep(1200);
  eq((await bal(P)) - p1, l1(), 'an allowed member earns again');
  r = await J('POST', '/bank/save', { holder: 'Pat Member', network: 'MTN Mobile Money', phone: '0771239999' }, P.tok, false, P.ip); eq(r.s, 409, 'P trying again is still refused');
  ok((await flagOf(P)).allowed === true, 'but an allowed member stays allowed (the owner decided)');
  r = await J('POST', '/admin/referral-flags/override', { userId: P.uid, allow: false }, null, true); eq(r.s, 200, 'the owner blocks P again');
  const Q3 = await mem(P.code, '30.0.0.5'); const p2 = await bal(P); await J('POST', '/invest/create', { tierKey: 'vip1' }, Q3.tok, false, Q3.ip); await sleep(1200); eq(await bal(P), p2, 'blocked again: no reward');
  eq((await J('POST', '/admin/referral-flags/override', { userId: P.uid }, null, true)).s, 400, 'the override needs allow true or false');
  eq((await J('POST', '/admin/referral-flags/override', { userId: P.uid, allow: true })).s, 401, 'and the owner\'s key');

  // 4) the switch: off pays everyone as before; on again blocks again
  r = await J('POST', '/admin/settings/update', { settings: { referralAntiAbuse: false } }, null, true); eq(r.s, 200, 'the guard switched off');
  const Y2 = await mem(X.code, '20.0.0.1'); const x1 = await bal(X); await J('POST', '/invest/create', { tierKey: 'vip1' }, Y2.tok, false, Y2.ip); await sleep(1200);
  eq((await bal(X)) - x1, l1(), 'guard off: the flagged referrer is paid');
  r = await J('POST', '/admin/settings/update', { settings: { referralAntiAbuse: true } }, null, true); eq(r.s, 200, 'switched on again');
  eq((await flags()).enabled, true, 'the list says the guard is on');

  // 4b) the same number used to deposit on two accounts: a manual order with the payer number flags both (live), the scan also reads old deposits
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'UG MTN' }, null, true); eq(r.s, 200, 'a payment channel to order on');
  const D1 = await mem('', '31.0.0.1'), D2 = await mem('', '31.0.0.2'), D3 = await mem('', '31.0.0.3');
  r = await J('POST', '/deposit/manual/order', { amount: 30000, network: 'MTN', phone: '0772345678' }, D1.tok, false, D1.ip); eq(r.s, 200, 'first account orders with its own number'); await sleep(500);
  eq(await flagOf(D1), undefined, 'one account on a number is fine');
  r = await J('POST', '/deposit/manual/order', { amount: 30000, network: 'MTN', phone: '+256 772 345 678' }, D2.tok, false, D2.ip); eq(r.s, 200, 'second account orders with the same number written another way'); await sleep(800);
  let f1 = await flagOf(D1), f2 = await flagOf(D2);
  ok(f1 && f2 && f1.reason === 'same_deposit_number' && f2.reason === 'same_deposit_number', 'both accounts are flagged for the shared deposit number', [f1, f2]);
  ok(/deposit number/i.test(f1.reasonText), 'the list says why', f1);
  eq(await flagOf(D3), undefined, 'an unrelated account is not flagged');
  r = await J('POST', '/deposit/manual/order', { amount: 30000, network: 'MTN', phone: '0709990001' }, D3.tok, false, D3.ip); eq(r.s, 200, 'a third account on its own number'); await sleep(500);
  eq(await flagOf(D3), undefined, 'still not flagged');

  // 5) the scan reads what is already on file (members from before this update): one withdrawal number on two accounts, IPs already recorded
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const a = src.indexOf('function referralBlockedOf'), b = src.indexOf('const _ipNoted'), c = src.indexOf('// The number a member pays FROM'), d = src.indexOf('async function markDepositFailed');
  ok(a > 0 && b > a && c > b && d > c, 'guard source found');
  const mk = (data) => { const store = JSON.parse(JSON.stringify(data)); const users = store.users; const ctx = { console, Set, Map, Array, String, Number, JSON, FieldValue: { serverTimestamp: () => 'now' }, logSecurityEvent() {},
    db: { collection: name => ({ limit() { return this; }, async get() { return { docs: Object.entries(store[name] || {}).map(([id, v]) => ({ id, data: () => v })) }; },
      doc: id => ({ async get() { const v = (store[name] || {})[id]; return { exists: !!v, data: () => v }; }, async update(u) { Object.assign(store[name][id], u); } }) }) } };
    vm.createContext(ctx); vm.runInContext(src.slice(a, b) + src.slice(c, d) + ';this.scan=scanReferralAbuse;this.flag=flagReferralBlock;', ctx); return { ctx, users }; };
  const old = mk({ users: { u1: {}, u2: {}, u3: {}, u4: { referralBlockOverride: true }, u5: {}, u6: {}, u7: {}, u8: {}, u9: {}, u10: {}, u11: {}, u12: {}, u13: {} },
    bankAccounts: { b1: { userId: 'u1', phone: '0771234567' }, b2: { userId: 'u2', phone: '0771234567' }, b3: { userId: 'u5', phone: '0705550000' } },
    withdrawals: { w1: { userId: 'u3', phone: '0709990000' }, w2: { userId: 'u4', phone: '0709990000' }, w3: { userId: 'u5', phone: '123' }, w4: { userId: 'u6', phone: '123' } },
    pendingDeposits: { p1: { userId: 'u7', phone: '0771110000', status: 'matched' }, p2: { userId: 'u8', phone: '+256771110000', status: 'failed' }, p3: { userId: 'u9', method: 'manual', senderPhone: '+256772220000' }, p4: { userId: 'u10', method: 'manual', senderPhone: 'TXabc123walletaddress' }, p5: { userId: 'u11', method: 'manual', senderPhone: 'TXabc123walletaddress' }, p6: { userId: 'u12', phone: '123' }, p7: { userId: 'u13', phone: '123' } },
    memberIps: { i1: { ip: '1.2.3.4', users: ['u5', 'u6'] }, i2: { ip: '5.6.7.8', users: ['u1'] } } });
  const res = await old.ctx.scan();
  ok(old.users.u1.referralBlocked === true && old.users.u2.referralBlocked === true && old.users.u1.referralBlockReason === 'same_wallet', 'two accounts that saved one number are flagged by the scan', old.users.u1);
  ok(old.users.u3.referralBlocked === true && old.users.u4.referralBlocked !== true, 'an earlier withdrawal to a shared number flags the member (an allowed one stays untouched)');
  ok(old.users.u5.referralBlocked === true && old.users.u6.referralBlocked === true && old.users.u5.referralBlockReason === 'same_ip', 'a shared address already recorded is flagged');
  ok(old.users.u7.referralBlocked === true && old.users.u8.referralBlocked === true && old.users.u7.referralBlockReason === 'same_deposit_number', 'an old deposit from one number on two accounts flags both, whatever the format or status', old.users.u7);
  ok(old.users.u9.referralBlocked !== true && old.users.u10.referralBlocked !== true && old.users.u11.referralBlocked !== true, 'a lone number, a wallet address and a too-short number do not flag');
  ok(old.users.u12.referralBlocked !== true && old.users.u13.referralBlocked !== true, 'a number shorter than 7 digits is ignored');
  ok(res.ipGroups === 1 && res.numberGroups >= 2 && res.depositGroups === 1 && res.flagged >= 7, 'the scan reports what it found', res);
  eq((await old.ctx.scan()).flagged, 0, 'a second scan flags nobody new');
  // the live scan button
  r = await J('POST', '/admin/referral-flags/scan', {}, null, true); eq(r.s, 200, 'the scan button works'); ok(typeof r.j.flagged === 'number', 'and answers with a count', r.j);
  eq((await J('POST', '/admin/referral-flags/scan', {})).s, 401, 'only the owner can press it');

  // 6) the other reward paths are closed for a flagged member (source checks: the spin and the team bonus)
  ok(/referralBlockedOf\(d\.data\(\), st\)\) return; const rs = await db\.collection\('users'\)\.doc\(ref\)\.get\(\); if \(rs\.exists && referralBlockedOf\(rs\.data\(\), st\)\) return; await grantWheelSpins\(ref, 'invite'/.test(src), 'no invite spin when either side is flagged');
  ok(/referralBlockedOf\(first\.data\(\), sett\)\) return \{ code: 403, body: \{ status: 'error', code: 'REFERRAL_BLOCKED'/.test(src), 'a flagged member cannot claim a team bonus');
  ok(!/Unhandled|TypeError|ReferenceError/.test(out), 'no server errors: ' + out.slice(-300));
  console.log('PASS: multi-account guard (' + n + ' checks)');
  child.kill(); process.exit(0);
})().catch(e => { console.error(e); console.error(out.slice(-800)); child.kill(); process.exit(1); });

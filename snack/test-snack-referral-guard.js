'use strict';
// Multi-account guard on the REAL Snack server (the same guard Phone Store has). A member is flagged (no referral rewards) when another member has used the same IP
// address, when they tried to save a withdrawal number another member already has (refused as before), or when the same number paid a deposit on two accounts; the scan
// also finds what is already on file (members from before this update). A flagged referrer earns nothing, a flagged buyer's purchase pays nobody upstream, a flagged
// member cannot claim a team reward and does not count toward the bot's referral targets, the owner can allow a member, and the switch turns it all off.
// Different members come from different IPs through X-Forwarded-For (the server trusts one proxy hop, like behind nginx).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-guard-')), API = 5100 + Math.floor(Math.random() * 90), KEY = 'guard-admin-key-123456';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '0', SNACK_REFERRAL_SCAN_DELAY_MS: '3600000' }) });
let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const B = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x) : '')); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
const J = async (m, p, b, tok, adm, ip) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}, ip ? { 'x-forwarded-for': ip } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
let seq = 0;
const mem = async (ref, ip) => {
  const phone = '6' + String(20000000 + seq++); const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }, undefined, false, ip);
  await J('POST', '/register', { referralCode: ref || '', pin: '123456', phone }, su.j.token, false, ip);
  const acc = (await J('GET', '/account', undefined, su.j.token, false, ip)).j.account;
  const users = (await J('GET', '/admin/users', undefined, null, true)).j.users || []; const u = users.find(z => String(z.phone).endsWith(phone));
  await J('POST', '/admin/deposit', { userId: u.id, amount: 20000 }, null, true);
  return { tok: su.j.token, code: acc.referralCode, uid: u.id, phone, ip };
};
const bal = async m => Number((await J('GET', '/account', undefined, m.tok, false, m.ip)).j.account.walletBalance);
const flags = async () => (await J('GET', '/admin/referral-flags', undefined, null, true)).j;
const flagOf = async m => ((await flags()).flags || []).find(f => f.id === m.uid);
const buy = (m) => J('POST', '/invest/create', { tierKey: 'vip1', expectedPrice: 780 }, m.tok, false, m.ip);
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/products/add-starters', {}, null, true);
  const st = (await J('GET', '/public/settings')).j; const s = st.settings || st; const price = 780;
  const l1 = () => Math.round(price * Number(s.commL1 || 25) / 100);
  eq((await flags()).enabled, true, 'the guard is on by default');

  // 0) control: two members on different addresses, nobody is flagged, the reward is paid
  const A = await mem('', '10.0.0.1'), A2 = await mem(A.code, '10.0.0.2');
  const a0 = await bal(A); eq((await buy(A2)).s, 200, 'A2 buys VIP1'); await sleep(1200);
  eq((await bal(A)) - a0, l1(), 'different addresses: the Level 1 reward is paid as before');
  eq((await flags()).flags.length, 0, 'nobody is flagged');

  // 1) same IP: both accounts flagged, a flagged buyer pays nobody upstream
  const X = await mem('', '20.0.0.1'), Y = await mem(X.code, '20.0.0.1'); await sleep(300);
  const fx = await flagOf(X), fy = await flagOf(Y);
  ok(fx && fy && fx.reason === 'same_ip' && fy.reason === 'same_ip' && !fx.allowed, 'two accounts on one address are both flagged: same IP', [fx, fy]);
  const x0 = await bal(X); eq((await buy(Y)).s, 200, 'Y still buys (nothing else is blocked)'); await sleep(1200);
  eq(await bal(X), x0, 'the referrer on the same address earns nothing');
  eq(((await J('GET', '/transactions', undefined, X.tok, false, X.ip)).j.transactions || []).filter(t => t.type === 'commission').length, 0, 'and has no reward row');
  const Z = await mem('', '20.0.0.1'); await sleep(300); ok((await flagOf(Z)) && (await flagOf(Z)).reason === 'same_ip', 'a third account on that address is flagged as well');
  // a flagged member cannot claim a team reward
  const claim = await J('POST', '/salary/claim', {}, X.tok, false, X.ip); eq([claim.s, claim.j.code], [403, 'REFERRAL_BLOCKED'], 'a flagged member cannot claim a team reward');

  // 2) tried a withdrawal number another member already has: refused and flagged
  const R = await mem('', '30.0.0.1'), P = await mem('', '30.0.0.2'), Q = await mem(P.code, '30.0.0.3');
  let r = await J('POST', '/bank/save', { holder: 'Rita Member', network: 'MTN Money', phone: '671239999' }, R.tok, false, R.ip); eq(r.s, 200, 'R saves a number: ' + JSON.stringify(r.j));
  eq(await flagOf(R), undefined, 'saving your own number flags nobody');
  r = await J('POST', '/bank/save', { holder: 'Pat Member', network: 'MTN Money', phone: '671239999' }, P.tok, false, P.ip); eq([r.s, r.j.code], [409, 'WALLET_TAKEN'], 'P tries R\'s number: refused as before');
  const fp = await flagOf(P); ok(fp && fp.reason === 'same_wallet_try' && !fp.allowed, 'and P is flagged for it', fp);
  const p0 = await bal(P); eq((await buy(Q)).s, 200, 'Q (P\'s invitation) buys VIP1'); await sleep(1200);
  eq(await bal(P), p0, 'the flagged referrer P earns nothing from Q');

  // 3) the owner allows P: later rewards are paid (the one missed stays missed)
  r = await J('POST', '/admin/referral-flags/override', { userId: P.uid, allow: true }, null, true); eq(r.s, 200, 'the owner allows P');
  ok((await flagOf(P)).allowed === true, 'the list shows P as allowed');
  const Q2 = await mem(P.code, '30.0.0.4'); const p1 = await bal(P); eq((await buy(Q2)).s, 200, 'Q2 buys VIP1'); await sleep(1200);
  eq((await bal(P)) - p1, l1(), 'an allowed member earns again');
  r = await J('POST', '/admin/referral-flags/override', { userId: P.uid, allow: false }, null, true); eq(r.s, 200, 'the owner blocks P again');
  const Q3 = await mem(P.code, '30.0.0.5'); const p2 = await bal(P); await buy(Q3); await sleep(1200); eq(await bal(P), p2, 'blocked again: no reward');
  eq((await J('POST', '/admin/referral-flags/override', { userId: P.uid }, null, true)).s, 400, 'the override needs allow true or false');
  eq((await J('POST', '/admin/referral-flags/override', { userId: P.uid, allow: true })).s, 401, 'and the owner\'s key');

  // 4) the switch: off pays everyone as before; on again blocks again
  r = await J('POST', '/admin/settings/update', { settings: { referralAntiAbuse: false } }, null, true); eq(r.s, 200, 'the guard switched off');
  const Y2 = await mem(X.code, '20.0.0.1'); const x1 = await bal(X); await buy(Y2); await sleep(1200);
  eq((await bal(X)) - x1, l1(), 'guard off: the flagged referrer is paid');
  r = await J('POST', '/admin/settings/update', { settings: { referralAntiAbuse: true } }, null, true); eq(r.s, 200, 'switched on again');
  eq((await flags()).enabled, true, 'the list says the guard is on');

  // 5) the code itself, run against a fake database: the deposit number (any format, any status), numbers already on file, addresses already recorded
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const a = src.indexOf('function referralBlockedOf'), b = src.indexOf('const _ipNoted'), c = src.indexOf('// The number a member pays FROM'), d = src.indexOf('async function markDepositFailed');
  ok(a > 0 && b > a && c > b && (d > c || d < 0), 'guard source found');
  const e = d > c ? d : src.indexOf('\n}\n', src.indexOf('async function scanReferralAbuse')) + 3;
  const mk = (data) => { const store = JSON.parse(JSON.stringify(data)); const users = store.users; const ctx = { console, Set, Map, Array, String, Number, JSON, Date, require, crypto: require('crypto'), setTimeout, FieldValue: { serverTimestamp: () => 'now' }, logSecurityEvent() {}, withLock: (k, fn) => fn(),
    db: { collection: name => ({ limit() { return this; }, async get() { return { docs: Object.entries(store[name] || {}).map(([id, v]) => ({ id, data: () => v })) }; },
      doc: id => ({ async get() { const v = (store[name] || {})[id]; return { exists: !!v, data: () => v }; }, async update(u) { Object.assign(store[name][id], u); }, async set(v) { (store[name] = store[name] || {})[id] = v; } }) }) } };
    vm.createContext(ctx); vm.runInContext(src.slice(a, b) + src.slice(c, e) + ';this.scan=scanReferralAbuse;this.flag=flagReferralBlock;this.noteDep=noteDepositNumber;this.key=depositNumberKey;this.blockedOf=referralBlockedOf;', ctx); return { ctx, users, store }; };
  const old = mk({ users: { u1: {}, u2: {}, u3: {}, u4: { referralBlockOverride: true }, u5: {}, u6: {}, u7: {}, u8: {}, u9: {}, u10: {}, u11: {}, u12: {}, u13: {} },
    bankAccounts: { b1: { userId: 'u1', phone: '671234567' }, b2: { userId: 'u2', phone: '671234567' }, b3: { userId: 'u5', phone: '605550000' } },
    withdrawals: { w1: { userId: 'u3', phone: '609990000' }, w2: { userId: 'u4', phone: '609990000' }, w3: { userId: 'u5', phone: '123' }, w4: { userId: 'u6', phone: '123' } },
    pendingDeposits: { p1: { userId: 'u7', phone: '671110000', status: 'matched' }, p2: { userId: 'u8', phone: '+237671110000', status: 'failed' }, p3: { userId: 'u9', method: 'manual', walletNumber: '+237672220000' }, p4: { userId: 'u10', method: 'manual', walletNumber: 'TXabc123walletaddress' }, p5: { userId: 'u11', phone: '67111' } },
    memberIps: { i1: { ip: '1.2.3.4', users: ['u5', 'u6'] }, i2: { ip: '5.6.7.8', users: ['u1'] } } });
  const res = await old.ctx.scan();
  ok(old.users.u1.referralBlocked === true && old.users.u2.referralBlocked === true && old.users.u1.referralBlockReason === 'same_wallet', 'two accounts that saved one number are flagged by the scan', old.users.u1);
  ok(old.users.u3.referralBlocked === true && old.users.u4.referralBlocked !== true, 'an earlier withdrawal to a shared number flags the member (an allowed one stays untouched)');
  ok(old.users.u5.referralBlocked === true && old.users.u6.referralBlocked === true && old.users.u5.referralBlockReason === 'same_ip', 'a shared address already recorded is flagged');
  ok(old.users.u7.referralBlocked === true && old.users.u8.referralBlocked === true && old.users.u7.referralBlockReason === 'same_deposit_number', 'an old deposit from one number on two accounts flags both, whatever the format or status', old.users.u7);
  ok(old.users.u9.referralBlocked !== true && old.users.u10.referralBlocked !== true && old.users.u11.referralBlocked !== true, 'a lone number, a wallet address and a too-short number do not flag');
  ok(res.ipGroups === 1 && res.numberGroups >= 2 && res.depositGroups === 1 && res.flagged >= 6, 'the scan reports what it found', res);
  eq((await old.ctx.scan()).flagged, 0, 'a second scan flags nobody new');
  // a live deposit: the same number paying from two accounts flags both at once (+237 and plain forms are the same number)
  const live = mk({ users: { m1: {}, m2: {}, m3: {} } });
  live.ctx.noteDep('m1', '671119999'); await sleep(60); eq(live.users.m1.referralBlocked, undefined, 'one account on a number is fine');
  live.ctx.noteDep('m2', '+237 6 71 11 99 99'); await sleep(120);
  ok(live.users.m1.referralBlocked === true && live.users.m2.referralBlocked === true && live.users.m2.referralBlockReason === 'same_deposit_number', 'the same number written another way on a second account flags both', live.users);
  live.ctx.noteDep('m3', '690000001'); await sleep(80); eq(live.users.m3.referralBlocked, undefined, 'an unrelated account is not flagged');
  ok(live.ctx.blockedOf({ referralBlocked: true }, {}) === true && live.ctx.blockedOf({ referralBlocked: true, referralBlockOverride: true }, {}) === false && live.ctx.blockedOf({ referralBlocked: true }, { referralAntiAbuse: false }) === false, 'allowed members and the switch-off both lift the block');
  // the live scan button
  r = await J('POST', '/admin/referral-flags/scan', {}, null, true); eq(r.s, 200, 'the scan button works'); ok(typeof r.j.flagged === 'number', 'and answers with a count', r.j);
  eq((await J('POST', '/admin/referral-flags/scan', {})).s, 401, 'only the owner can press it');

  // 6) the other reward paths: the deposit hooks are in place, and the bot's referral targets skip flagged friends and flagged members
  ok(/noteDepositNumber\(userId, phone\);/.test(src), 'the recharge number is recorded (MarzPay / PesaJet)');
  ok(/noteDepositNumber\(snap\.data\(\)\.userId, wallet\)/.test(src), 'and the manual order\'s number too');
  const tg = fs.readFileSync(path.join(__dirname, 'telegram.js'), 'utf8');
  ok(/referralBlockedOf\(v, sett\)\) return; if \(needBuy/.test(tg), 'a flagged friend does not count toward a bot target');
  ok(/referralBlockedOf\(u\.data\(\), await getSettings\(\)\)\) \{ res = \{ s: 'blocked' \}/.test(tg), 'a flagged member cannot claim a bot target');
  ok(!/Unhandled|TypeError|ReferenceError/.test(out), 'no server errors: ' + out.slice(-300));
  console.log('PASS: multi-account guard (' + n + ' checks)');
  child.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0);
})().catch(e => { console.error(e); console.error(out.slice(-800)); child.kill(); process.exit(1); });

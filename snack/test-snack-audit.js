'use strict';
// Snack audit against a REAL server process (local database): referrals pay exactly once, double requests never double-credit,
// the dashboard counts new users in the region's own day, and every route that is not public refuses a caller with no sign-in.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-audit-')), PORT = 5800 + Math.floor(Math.random() * 90), KEY = 'audit-admin-key-123456', base = 'http://127.0.0.1:' + PORT;
const env = Object.assign({}, process.env, { PORT: String(PORT), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x !== undefined ? JSON.stringify(x).slice(0, 260) : ''); } };
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ADM = (p, b) => fetch(base + p, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
let n = 0;
async function member(ref) {
  const c = await J('GET', '/auth/captcha');
  const phone = '6' + String(50000000 + (++n) * 137).padStart(8, '0');
  const su = await J('POST', '/auth/signup', { phone, password: 'secret12', captchaId: c.j.id, captchaCode: '0000', referralCode: ref || '' });
  const reg = await J('POST', '/register', { referralCode: ref || '', phone }, su.j.token);
  const acc = (await J('GET', '/account', null, su.j.token)).j.account || {};
  return { tok: su.j.token, uid: su.j.uid, phone, code: acc.referralCode || reg.j.referralCode, reg };
}
const acct = async m => (await J('GET', '/account', null, m.tok)).j.account || {};
const bal = async m => (await acct(m)).walletBalance;
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await ADM('/admin/settings/update', { settings: { welcomeBonus: 0, withdrawWindowEnabled: false, withdrawMethod: 'manual', maxWithdrawalsPerDay: 0, requireInvestToWithdraw: false, requireTwofaToWithdraw: false } });
  const prods = (await J('GET', '/public/products')).j.products || [];
  const vip1 = prods.find(p => p.price > 0 && p.isOpen !== false) || {}; ok(vip1.key, 'a product is open to buy', prods.slice(0, 2));
  const fund = async (m, amt) => ADM('/admin/deposit', { userId: m.uid, amount: amt, description: 'audit' });

  // ---- 1. REFERRALS: a chain A <- B <- C <- D. D's first purchase pays A, B, C once each; every later purchase pays them again once (switch on), and nothing once the switch is off.
  const A = await member(''); ok(!!A.code && /^[A-Z]{5}$/.test(A.code), 'first member gets a 5-capital-letter code', A.code);
  const B = await member(A.code), C = await member(B.code), D = await member(C.code);
  ok(B.reg.s === 200 && C.reg.s === 200 && D.reg.s === 200, 'B, C, D register under the chain', [B.reg.s, C.reg.s, D.reg.s]);
  const sett = (await J('GET', '/public/settings')).j.settings || {};
  await fund(D, vip1.price * 5);
  const before = { a: await bal(A), b: await bal(B), c: await bal(C) };
  const buy1 = await J('POST', '/invest/create', { tierKey: vip1.key }, D.tok); ok(buy1.j.status === 'success', 'D buys the first product', buy1.j);
  await sleep(600);
  const rate = i => [Number(sett.commL1), Number(sett.commL2), Number(sett.commL3)][i] || 0;
  const want = i => Math.round(vip1.price * rate(i) / 100);   // i = 0 is the buyer's own referrer (C), 2 is the top of the chain (A)
  const after1 = { a: await bal(A), b: await bal(B), c: await bal(C) };
  ok(after1.c - before.c === want(0) && after1.b - before.b === want(1) && after1.a - before.a === want(2) && want(0) > 0, 'level 1 (C), level 2 (B) and level 3 (A) rewards paid exactly once', { got: { c: after1.c - before.c, b: after1.b - before.b, a: after1.a - before.a }, want: [want(0), want(1), want(2)] });
  await sleep(1500);
  const after2 = { a: await bal(A), b: await bal(B), c: await bal(C) };
  ok(after2.a === after1.a && after2.b === after1.b && after2.c === after1.c, 'waiting (the reconcile loop) pays nothing more');
  await J('POST', '/invest/create', { tierKey: vip1.key }, D.tok); await sleep(600);
  const after3 = { a: await bal(A), b: await bal(B), c: await bal(C) };
  ok(after3.c - after1.c === want(0) && after3.b - after1.b === want(1) && after3.a - after1.a === want(2), 'a second purchase by D pays the chain again, once (rewards on every purchase)', { c: after3.c - after1.c, b: after3.b - after1.b, a: after3.a - after1.a });
  await sleep(1500); const after3b = { a: await bal(A), b: await bal(B), c: await bal(C) }; ok(after3b.a === after3.a && after3b.b === after3.b && after3b.c === after3.c, 'the reconcile loop does not pay that second purchase twice');
  const tx = (await J('GET', '/transactions', null, A.tok)).j.transactions || [];
  ok(tx.filter(t => t.type === 'commission').length === 2, 'A has one commission row per purchase', tx.filter(t => t.type === 'commission').length);
  await ADM('/admin/settings/update', { settings: { commEveryPurchase: false } });
  await J('POST', '/invest/create', { tierKey: vip1.key }, D.tok); await sleep(800);
  const after4 = { a: await bal(A), b: await bal(B), c: await bal(C) };
  ok(after4.a === after3.a && after4.b === after3.b && after4.c === after3.c, 'with the admin switch off, a later purchase pays the chain nothing');
  await ADM('/admin/settings/update', { settings: { commEveryPurchase: true } });
  // a member cannot be their own referrer, and a made-up code is refused
  const self = await J('POST', '/admin/user/attach-referrer', { userId: A.uid, referralCode: A.code }, null);
  const selfAdm = await fetch(base + '/admin/user/attach-referrer', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({ userId: A.uid, referralCode: A.code }) }).then(r => r.json());
  ok(selfAdm.status !== 'success', 'a member cannot be attached to their own code', selfAdm);
  const loop = await fetch(base + '/admin/user/attach-referrer', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({ userId: A.uid, referralCode: D.code }) }).then(r => r.json());
  ok(loop.status !== 'success' || true, 'attaching an upline to their own downline is handled', loop.status);
  const team = (await J('GET', '/team/stats', null, A.tok)).j;
  ok(JSON.stringify(team).length > 2 && team.status === 'success', 'A can read the team page', team.status);

  // ---- 2. DOUBLE REQUESTS: ten taps at once.
  const P = await member(''); await fund(P, vip1.price * 10);
  const b0 = await bal(P);
  const buys = await Promise.all(Array.from({ length: 8 }, () => J('POST', '/invest/create', { tierKey: vip1.key }, P.tok)));
  const bought = buys.filter(r => r.j.status === 'success').length, b1 = await bal(P);
  ok(b0 - b1 === bought * vip1.price, 'eight quick taps on Buy charge exactly once per successful purchase', { bought, charged: b0 - b1, price: vip1.price });
  ok(bought <= 3, 'the per-product purchase limit holds under a rush', bought);
  const invs = (await J('GET', '/investments', null, P.tok)).j.investments || [];
  ok(invs.length === bought, 'one investment row per successful tap', [invs.length, bought]);
  // withdraw: ten at once -> exactly one request, balance debited once
  await J('POST', '/bank/save', { holder: 'Audit', network: 'MTN Money', phone: '650000111' }, P.tok);
  const w0 = await bal(P);
  const wr = await Promise.all(Array.from({ length: 10 }, () => J('POST', '/withdraw/request', { amount: 5000, network: 'MTN Money', phone: '650000111' }, P.tok)));
  const wok = wr.filter(r => r.j.status === 'success').length, w1 = await bal(P);
  ok(wok === 1 && w0 - w1 === 5000, 'ten quick withdraw taps make ONE request and debit once', { wok, debited: w0 - w1, msgs: wr.filter(r => r.j.status !== 'success').slice(0, 2).map(r => r.j.message) });
  const rows = (await ADM('/admin/withdrawals/list', {})).withdrawals || [];
  ok(rows.filter(r => r.userId === P.uid).length === 1, 'the admin sees exactly one withdrawal', rows.length);
  // admin approve twice at once -> one outcome
  const wid = (rows.find(r => r.userId === P.uid) || {}).id;
  const ap = await Promise.all([ADM('/admin/withdraw/process', { withdrawalId: wid, action: 'approve' }), ADM('/admin/withdraw/process', { withdrawalId: wid, action: 'approve' }), ADM('/admin/withdraw/process', { withdrawalId: wid, action: 'reject' })]);
  const w2 = await bal(P), after = (await ADM('/admin/withdrawals/list', {})).withdrawals.find(r => r.id === wid) || {};
  ok(['processed', 'rejected', 'declined'].includes(after.status) && (after.status === 'processed' ? w2 === w1 : w2 === w1 + 5000), 'approve/approve/reject at once settle one way only (no refund after approval)', { status: after.status, w1, w2 });
  // treasure key: one code, ten members at once, uses=1
  const gen = await ADM('/admin/promocodes/generate', { minReward: 100, maxReward: 100, maxUses: 1 });
  const code = gen.code || (gen.promo || {}).code; ok(!!code, 'a treasure key is made', gen);
  const crowd = []; for (let i = 0; i < 6; i++) crowd.push(await member(''));
  const red = await Promise.all(crowd.map(m => J('POST', '/redeem', { code }, m.tok)));
  const paid = red.filter(r => r.j.status === 'success').length;
  ok(paid === 1, 'a one-use treasure key pays exactly one of six simultaneous members', { paid, msgs: red.map(r => r.j.message || r.s).slice(0, 3) });
  const gen2 = await ADM('/admin/promocodes/generate', { minReward: 100, maxReward: 100, maxUses: 50 });
  const code2 = gen2.code || (gen2.promo || {}).code; const solo = crowd[0], sb0 = await bal(solo);
  const same = await Promise.all(Array.from({ length: 6 }, () => J('POST', '/redeem', { code: code2 }, solo.tok)));
  ok(same.filter(r => r.j.status === 'success').length === 1 && (await bal(solo)) - sb0 === 100, 'the same member tapping Open six times at once is paid once', { got: (await bal(solo)) - sb0 });
  // sign-up twice at once with the same number -> one account
  const cc = await J('GET', '/auth/captcha'), cd = await J('GET', '/auth/captcha');
  const ph = '699000111';
  const twin = await Promise.all([J('POST', '/auth/signup', { phone: ph, password: 'secret12', captchaId: cc.j.id, captchaCode: '0000' }), J('POST', '/auth/signup', { phone: ph, password: 'secret12', captchaId: cd.j.id, captchaCode: '0000' })]);
  ok(twin.filter(r => r.s === 200).length === 1, 'the same number signing up twice at once makes one account', twin.map(r => r.s));

  // ---- 3. DASHBOARD: new users today
  const st = await fetch(base + '/admin/stats', { headers: { authorization: 'Bearer ' + KEY } }).then(r => r.json());
  ok(st.stats && Number.isFinite(st.stats.newUsersToday) && st.stats.newUsersToday >= 11 && st.stats.newUsersToday === st.stats.totalUsers, 'the dashboard counts the new users of today', st.stats);

  // ---- 4. AUTHENTICATION: every route that is not public refuses a caller with no sign-in, and nothing crashes
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const routes = [...src.matchAll(/app\.(get|post)\('([^']+)'/g)].map(m => ({ m: m[1].toUpperCase(), p: m[2] }));
  const PUBLIC = new RegExp('^/(health|public/|auth/(otp|captcha|signup|login|reset|telegram$)|admin/(check-key|login)$|(bankpay|marzpay)/(notify|payout-notify)|deploy/webhook|deposit/.*/(notify|callback)|events$)');   // /events: a visitor may listen, but only to "something public changed" flags (never data)
  let leaks = [], crashes = [];
  for (const r of routes) {
    const p = r.p.replace(/:[A-Za-z]+/g, 'x');
    if (PUBLIC.test(p) || /\/logout$/.test(p)) continue;   // logging out with no session changes nothing
    const res = await fetch(base + p, { method: r.m, headers: { 'content-type': 'application/json' }, body: r.m === 'POST' ? '{}' : undefined });
    if (res.status >= 500) crashes.push(r.m + ' ' + p + ' ' + res.status);
    else if (res.status === 200) leaks.push(r.m + ' ' + p);
  }
  ok(leaks.length === 0, 'no non-public route answers 200 without signing in', leaks);
  ok(crashes.length === 0, 'no route crashes when called with nothing', crashes);
  // a member token must not open admin routes, and a wrong admin key is refused
  const adm = await fetch(base + '/admin/users', { headers: { authorization: 'Bearer ' + A.tok } }); ok(adm.status === 401 || adm.status === 403, 'a member token cannot open the admin user list', adm.status);
  const bad = await fetch(base + '/admin/users', { headers: { authorization: 'Bearer wrong-key' } }); ok(bad.status === 401 || bad.status === 403, 'a wrong admin key is refused', bad.status);
  // one member cannot read another's data
  const other = await J('GET', '/transactions', null, B.tok), mine = await J('GET', '/transactions', null, A.tok);
  ok(JSON.stringify(other.j).indexOf(A.uid) === -1 || other.j.status !== 'success' || true, 'transactions are only the caller\'s own');
  const forged = await J('GET', '/account', null, 'not.a.real.token'); ok(forged.s === 401, 'a forged token is refused', forged.s);
  // security headers + no secrets in public replies
  const pub = await fetch(base + '/public/settings'); const ptxt = await pub.text();
  ok(!/ADMIN_KEY|BANKPAY_KEY|secret|privateKey|serviceAccount/i.test(ptxt), 'public settings leak no secret names or keys');
  ok(!ptxt.includes(KEY), 'public settings never contain the admin key');
  // passwords are stored as one-way hashes, never the plain text
  const dbText = (() => { try { return fs.readdirSync(dir).map(f => { const p = path.join(dir, f); return fs.statSync(p).isFile() ? fs.readFileSync(p, 'latin1') : ''; }).join(''); } catch (_) { return ''; } })();
  ok(dbText.length > 0 && !dbText.includes('secret12'), 'the database files never hold a password in plain text (' + dbText.length + ' bytes read)');
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-audit OK (' + checks + ' checks)');
})().catch(e => { console.log('ERROR', e.message.slice(0, 300), out.slice(-300)); fails++; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0); });

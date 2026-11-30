'use strict';
// REFERRAL CODES on the real server (own database, child process): new codes are 6 CAPITAL letters/digits (no I, O, 0, 1), unique even when many members
// register at once, registered globally (one code = one account), found whatever the case or spacing; accounts that still carry an old code are moved to
// the new format when the server starts (the old code keeps working as an alias); a member can never get another member's code; links read ?ref=.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-refcodes-')), PORT = 5400 + Math.floor(Math.random() * 90), KEY = 'refcode-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const NEW = /^[A-HJ-NP-Z2-9]{6}$/;
// 1) accounts made BEFORE the new format: written straight into the database folder while no server is running
execFileSync(process.execPath, ['-e', `
  process.env.PERSONALCARE_DATA_DIR = ${JSON.stringify(dir)};
  const { connectMongo, db, closeDb } = require('./db');
  (async () => { await connectMongo();
    const mk = (id, phone, code, extra) => db.collection('users').doc(id).set(Object.assign({ phone, status: 'active', registrationDone: true, walletBalance: 0, referralCode: code, referralCodeLower: code.toLowerCase(), referredBy: null, publicId: String(id).slice(-5), regionKey: 'ug', createdAt: new Date() }, extra || {}));
    await mk('legacy-a', '+256771000001', 'abcd2345'); await mk('legacy-b', '+256771000002', 'xyzk7894'); await mk('legacy-c', '+256771000003', 'mnpq5678');
    await closeDb(); process.exit(0); })().catch(e => { console.error(e); process.exit(1); });`], { cwd: __dirname, stdio: 'inherit' });
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined || m === 'GET' ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
let phSeq = 0; const ph = () => '0772' + String(100000 + (++phSeq)).padStart(6, '0');
async function member(ref) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { pin: '123456', referralCode: ref || '' }, su.j.token);
  const a = reg.s === 200 ? (await J('GET', '/account', undefined, su.j.token)).j.account : null; return { s: reg.s, j: reg.j, tok: su.j.token, uid: su.j.uid, code: a && a.referralCode };
}
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  // 2) the migration: the three old accounts now carry the new format, keep the old code as an alias, and each has its own
  let users; for (let i = 0; i < 40; i++) { users = (await J('GET', '/admin/users', undefined, null, true)).j.users || []; if (users.filter(u => /^legacy-/.test(u.id)).every(u => NEW.test(u.referralCode || ''))) break; await sleep(300); }
  const L = Object.fromEntries(users.filter(u => /^legacy-/.test(u.id)).map(u => [u.id, u]));
  ok(Object.values(L).length === 3 && Object.values(L).every(u => NEW.test(u.referralCode)), 'every old account got a new 6-character capital code', Object.values(L).map(u => u.referralCode));
  eq(new Set(Object.values(L).map(u => u.referralCode)).size, 3, 'and no two are the same');
  eq([L['legacy-a'].legacyReferralCodes, L['legacy-b'].legacyReferralCodes], [['ABCD2345'], ['XYZK7894']], 'the old codes are kept as aliases');
  // 3) new accounts: the new shape, unique even when many register at the same moment
  const batch = await Promise.all(Array.from({ length: 24 }, () => member('')));
  ok(batch.every(m => m.s === 200 && NEW.test(m.code)), 'every new member gets a code of the new shape', batch.filter(m => !NEW.test(m.code || '')).map(m => m.code));
  eq(new Set(batch.map(m => m.code)).size, 24, '24 members registering at once: 24 different codes');
  ok(!batch.some(m => Object.values(L).some(u => u.referralCode === m.code)), "none equals an existing member's code");
  // 4) a code leads to exactly one account, whatever the case, spaces or dashes
  const A = batch[0];
  for (const form of [A.code, A.code.toLowerCase(), ' ' + A.code.slice(0, 3) + '-' + A.code.slice(3) + ' ']) {
    const m = await member(form); ok(m.s === 200, 'a code typed as "' + form + '" is accepted', m.j);
    const det = await J('POST', '/admin/user/detail', { userId: m.uid }, null, true); eq(det.j.user.referredBy, A.uid, '"' + form + '" leads to the member who owns it');
  }
  // 5) the old codes still work (a link shared before the change), in lower case as they were written
  let m = await member('abcd2345'); ok(m.s === 200, 'the OLD code of the first old account still works', m.j); eq((await J('POST', '/admin/user/detail', { userId: m.uid }, null, true)).j.user.referredBy, 'legacy-a', 'and leads to that account');
  m = await member(L['legacy-b'].referralCode.toLowerCase()); eq((await J('POST', '/admin/user/detail', { userId: m.uid }, null, true)).j.user.referredBy, 'legacy-b', 'the new code of an old account works too');
  // 6) codes that do not exist, or are the wrong shape, are refused and never match someone by accident
  for (const bad of ['ZZZZZZ', 'ABC', '58E6B', '!!!!!!', 'abcd234', 'ABCD23456']) { m = await member(bad); ok(m.s === 400 && m.j.code === 'BAD_REFERRAL', 'refused: ' + bad, [m.s, m.j && m.j.code]); }
  m = await member('x'.repeat(200)); ok(m.s === 400, 'a very long code is refused');
  // 7) nobody can pick or change a code
  const before = (await J('GET', '/account', undefined, A.tok)).j.account.referralCode;
  await J('POST', '/account/update', { referralCode: 'AAAAAA' }, A.tok); await J('POST', '/bank/save', { referralCode: 'AAAAAA' }, A.tok);
  eq((await J('GET', '/account', undefined, A.tok)).j.account.referralCode, before, 'a member cannot set their own code');
  // 8) registering the same account twice never issues a second code
  const again = await J('POST', '/register', { pin: '123456', referralCode: '' }, A.tok); eq((await J('GET', '/account', undefined, A.tok)).j.account.referralCode, before, 'registering again keeps the same code ' + again.s);
  // 8b) the owner's check: everything is in the new format, one code per account, nothing shared
  const r = await J('POST', '/admin/referral-codes/check', { fix: true }, null, true); ok(r.s === 200 && r.j.waiting === 0 && r.j.duplicates.length === 0 && r.j.mismatched.length === 0 && r.j.newFormat === r.j.withCode, 'the owner check reports every code in the new format and none shared', r.j);
  eq((await J('POST', '/admin/referral-codes/check', {}, A.tok)).s, 401, 'a member cannot run the check');
  // 9) the app: the link is the address plus ?ref=CODE, and a link in any older form is still read
  const mod = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8'), html = fs.readFileSync(path.join(__dirname, 'user-src/index.html'), 'utf8');
  ok(/function shareLinkFor\(code\)\{ return code \? `\$\{shareOrigin\(\)\}\/\?ref=\$\{encodeURIComponent\(String\(code\)\.toUpperCase\(\)\)\}`/.test(mod), 'the shared link is <address>/?ref=CODE');
  ok(/search\.get\('inviteCode'\) \|\| search\.get\('ref'\)/.test(mod) && /\/refCode=/.test(mod) && /hp\.get\('inviteCode'\)/.test(mod), 'links in the older forms are still read');
  ok(/id="regReferral"[^>]*text-transform:uppercase/.test(html), 'the invitation code box writes capitals');
  console.log(`PASS: referral codes (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-2500)); child.kill('SIGKILL'); process.exit(1); });

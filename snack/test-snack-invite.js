'use strict';
// Invitation code: required for everyone except the very first member (decided on the server only -- the app never says so).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-inv-')), PORT = 5900 + Math.floor(Math.random() * 90), KEY = 'inv-admin-key-123456', base = 'http://127.0.0.1:' + PORT;
const env = Object.assign({}, process.env, { PORT: String(PORT), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '1' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 200) : ''); } };
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const ADM = (p, b) => fetch(base + p, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json());
  // two people press Register with no code at the same moment, on an empty system: exactly one can be the first
  const a1 = await J('POST', '/auth/signup', { phone: '0711000001', password: 'secret12' }), a2 = await J('POST', '/auth/signup', { phone: '0711000002', password: 'secret12' });
  ok(a1.s === 200 && a2.s === 200, 'on an empty system sign-up needs no code (the early check lets both through)', [a1.s, a2.s]);
  const [r1, r2] = await Promise.all([J('POST', '/register', { referralCode: '', pin: '123456', phone: '0711000001' }, a1.j.token), J('POST', '/register', { referralCode: '', pin: '123456', phone: '0711000002' }, a2.j.token)]);
  ok([r1.s, r2.s].sort().join() === '200,400', 'of two simultaneous first registrations exactly one is accepted', [r1.s, r2.s]);
  const loser = r1.s === 400 ? r2 : r1, winner = r1.s === 200 ? { t: a1.j.token, p: '0711000001' } : { t: a2.j.token, p: '0711000002' };
  const refused = r1.s === 400 ? r1 : r2; ok(refused.j.code === 'REFERRAL_REQUIRED' && refused.j.message === 'Invitation code is required', 'the other is told "Invitation code is required"', refused.j);
  const mycode = (await J('GET', '/account', null, winner.t)).j.account.referralCode; ok(!!mycode, 'the first member has a referral code of their own');
  // after that a code is needed, and a refusal makes no account
  const n1 = await J('POST', '/auth/signup', { phone: '0711000003', password: 'secret12' }); ok(n1.s === 400 && n1.j.code === 'REFERRAL_REQUIRED', 'a later sign-up with no code is refused', n1.j);
  const lg = await J('POST', '/auth/login', { phone: '0711000003', password: 'secret12' }); ok(lg.s === 401, 'and no half-made account is left behind', lg.s);
  const bad = await J('POST', '/auth/signup', { phone: '0711000003', password: 'secret12', referralCode: 'NOSUCH' }); ok(bad.s === 200, 'a typed code passes the first step');
  const rb = await J('POST', '/register', { referralCode: 'NOSUCH', pin: '123456', phone: '0711000003' }, bad.j.token); ok(rb.s === 400, 'a code that does not exist is refused at the end', rb.j);
  const rn = await J('POST', '/register', { referralCode: '', pin: '123456', phone: '0711000003' }, bad.j.token); ok(rn.s === 400 && rn.j.code === 'REFERRAL_REQUIRED', 'the server also refuses an empty code at the end (the real gate)', rn.j);
  const rg = await J('POST', '/register', { referralCode: mycode, pin: '123456', phone: '0711000003' }, bad.j.token); ok(rg.s === 200, 'the right code lets them in', rg.j);
  const st = await J('GET', '/account', null, bad.j.token); ok(st.j.account && st.j.account.registrationDone !== false, 'and the account is complete');
  // referral codes: 5 CAPITAL letters, no digits; a code typed in lower case still finds its owner
  ok(/^[A-Z]{5}$/.test(mycode), 'the first member\'s referral code is 5 capital letters', mycode);
  const code3 = (await J('GET', '/account', null, bad.j.token)).j.account.referralCode; ok(/^[A-Z]{5}$/.test(code3), 'the next member\'s referral code is 5 capital letters too', code3);
  const l4 = await J('POST', '/auth/signup', { phone: '0711000009', password: 'secret12', referralCode: mycode.toLowerCase() }); const rl4 = await J('POST', '/register', { referralCode: mycode.toLowerCase(), pin: '123456', phone: '0711000009' }, l4.j.token);
  ok(rl4.s === 200 && /^[A-Z]{5}$/.test(rl4.j.referralCode || ''), 'a code typed in lower case is accepted, and the new member gets a capital-letter code', rl4.j);
  // the owner can switch the rule off
  await ADM('/admin/settings/update', { settings: { requireInvitation: false } });
  const f = await J('POST', '/auth/signup', { phone: '0711000004', password: 'secret12' }); ok(f.s === 200, 'with the setting off, no code is needed');
  const fr = await J('POST', '/register', { referralCode: '', pin: '123456', phone: '0711000004' }, f.j.token); ok(fr.s === 200, 'and registering without a code works', fr.j);
  await ADM('/admin/settings/update', { settings: { requireInvitation: true } });
  const g = await J('POST', '/auth/signup', { phone: '0711000005', password: 'secret12' }); ok(g.s === 400, 'switched back on, the code is needed again');
  // the app never mentions the first member
  const html = fs.readFileSync(path.join(__dirname, 'user', 'index.html'), 'utf8'); const lang = fs.readFileSync(path.join(__dirname, 'user', 'lang-fr.json'), 'utf8');
  ok(!/first (member|person|user|account)|premier (membre|utilisateur)/i.test(html + lang), 'nothing in the app or its French text talks about a first member');
  child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-invite OK (' + checks + ' checks)'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message, out.slice(-300)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

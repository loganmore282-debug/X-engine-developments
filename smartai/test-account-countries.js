'use strict';
// Countries for the ACCOUNT number, the optional e-mail at sign-up, and sign-in by e-mail or number -- against the REAL server.js on the in-memory
// database. Also keeps the member app's country list equal to the server's.
//   node test-account-countries.js
const path = require('path'), Module = require('module'), fs = require('fs'), assert = require('node:assert/strict');
process.chdir(__dirname);
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...a) { return req === 'mongodb' ? path.join(__dirname, 'test-helpers', 'fake-mongodb.js') : origResolve.call(this, req, ...a); };
const BACK = 4100 + Math.floor(Math.random() * 800);
process.env.PORT = String(BACK); process.env.MONGODB_URI = 'mongodb://fake/app'; process.env.ADMIN_KEY = 'ctry-test-admin-key-123456'; process.env.NODE_ENV = 'development';
process.env.POTATO_SECRETS_DIR = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sa-ctry-'));
const realLog = console.log; console.log = () => {}; console.warn = () => {}; console.error = () => {};
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'), app = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8');
const rowsOf = (src, re) => [...re.exec(src)[1].matchAll(/\['(\w+)', ("[^"]*"|'[^']*'), '(\d+)', (\d+), (\d+)\]/g)].map(m => [m[1], m[2].slice(1, -1), m[3], +m[4], +m[5]].join('|'));
const sRows = rowsOf(server, /const ACCOUNT_COUNTRIES = \[(.*?)\]\.map/s), cRows = rowsOf(app, /var ACCOUNT_COUNTRIES = \[(.*?)\]\.map/s);
ok(sRows.length >= 50, 'a real list of countries');
eq(cRows, sRows, 'the app and the server carry the same list');
const dials = sRows.map(r => r.split('|')[2]);
for (const a of dials) for (const b of dials) if (a !== b) ok(!b.startsWith(a), `no dialling code starts another (${a} / ${b})`);
require(path.join(__dirname, 'server.js'));
const base = 'http://127.0.0.1:' + BACK, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const post = async (p, b, h) => { const r = await fetch(base + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b) }); return { code: r.status, body: await r.json().catch(() => ({})) }; };
  const pw = 'secret12'; let r;
  // countries
  r = await post('/auth/signup', { phone: '+254712345678', password: pw }); eq(r.code, 200, 'Kenya signs up');
  r = await post('/auth/signup', { phone: '+254 0712 345 678', password: pw }); eq(r.code, 409, 'the same Kenyan number is the same account');
  r = await post('/auth/login', { phone: '+254712345678', password: pw }); eq(r.code, 200, 'Kenya logs in');
  r = await post('/auth/signup', { phone: '+25471234567', password: pw }); eq(r.code, 400, 'a short Kenyan number is refused');
  r = await post('/auth/signup', { phone: '254712345679', password: pw }); eq(r.code, 400, 'another country without the plus is refused');
  r = await post('/auth/signup', { phone: '+999123456789', password: pw }); eq(r.code, 400, 'an unknown dialling code is refused');
  r = await post('/auth/signup', { phone: '0771234567', password: pw }); eq(r.code, 200, 'Uganda still signs up as before');
  r = await post('/auth/login', { phone: '+256771234567', password: pw }); eq(r.code, 200, 'and signs in with the international spelling');
  // e-mail: optional at sign-up
  r = await post('/auth/signup', { phone: '+447911123456', email: 'Anna.Smith@Example.com', password: pw }); eq(r.code, 200, 'a sign-up with an e-mail works'); const annaUid = r.body.uid;
  r = await post('/auth/login', { email: 'anna.smith@example.com', password: pw }); eq([r.code, r.body.uid], [200, annaUid], 'sign-in by e-mail (any capitals) opens the same account');
  r = await post('/auth/login', { phone: '+447911123456', password: pw }); eq([r.code, r.body.uid], [200, annaUid], 'and the number still opens it');
  r = await post('/auth/login', { login: 'ANNA.SMITH@EXAMPLE.COM', password: pw }); eq(r.code, 200, '`login` may hold either one');
  r = await post('/auth/login', { phone: 'anna.smith@example.com', password: pw }); eq(r.code, 200, 'an e-mail in the old `phone` field is read as an e-mail');
  r = await post('/auth/login', { email: 'anna.smith@example.com', password: 'wrongpass' }); eq(r.code, 401, 'a wrong password with the e-mail is refused');
  r = await post('/auth/login', { email: 'nobody@example.com', password: pw }); eq(r.code, 401, 'an unknown e-mail is refused the same way');
  r = await post('/auth/signup', { phone: '+260971234567', email: 'anna.smith@example.com', password: pw }); eq([r.code, r.body.code], [409, 'EMAIL_IN_USE'], 'the same e-mail cannot start a second account');
  r = await post('/auth/login', { phone: '+260971234567', password: pw }); eq(r.code, 401, 'and that refused sign-up left no account behind');
  r = await post('/auth/signup', { phone: '+260971234567', email: 'not-an-email', password: pw }); eq([r.code, r.body.code], [400, 'INVALID_EMAIL'], 'a bad e-mail is refused');
  r = await post('/auth/signup', { phone: '+260971234567', email: '', password: pw }); eq(r.code, 200, 'an empty e-mail box is fine (it is optional)');
  // a phone already taken must not keep the e-mail claimed
  r = await post('/auth/signup', { phone: '+260971234567', email: 'zoe@example.com', password: pw }); eq([r.code, r.body.code], [409, 'PHONE_IN_USE'], 'a taken number is refused');
  r = await post('/auth/signup', { phone: '+233201234567', email: 'zoe@example.com', password: pw }); eq(r.code, 200, 'and the e-mail it carried is still free');
  // the profile keeps the e-mail for the admin
  const reg = await post('/register', { referralCode: '' }, { authorization: 'Bearer ' + (await post('/auth/login', { email: 'zoe@example.com', password: pw })).body.token });
  ok(reg.code === 200 || reg.code === 201 || reg.body.status === 'success', 'registration finishes ' + JSON.stringify(reg.body).slice(0, 80));
  const adm = await fetch(base + '/admin/users', { headers: { authorization: 'Bearer ' + process.env.ADMIN_KEY } }).then(x => x.json());
  ok((adm.users || []).some(u => u.email === 'zoe@example.com' && u.phone === '+233201234567'), 'the admin list shows the member\'s e-mail and number');
  // admin moves a member to another country; the e-mail login keeps working
  const zoeUid = (await post('/auth/login', { email: 'zoe@example.com', password: pw })).body.uid;
  r = await post('/admin/user/set-phone', { userId: zoeUid, phone: '+2348012345678' }, { authorization: 'Bearer ' + process.env.ADMIN_KEY }); eq(r.code, 200, 'admin moves the member to a Nigeria number ' + JSON.stringify(r.body));
  r = await post('/auth/login', { phone: '+233201234567', password: pw }); eq(r.code, 401, 'the old number stops working');
  r = await post('/auth/login', { phone: '+2348012345678', password: pw }); eq(r.code, 200, 'the new number works');
  r = await post('/auth/login', { email: 'zoe@example.com', password: pw }); eq(r.code, 200, 'and the e-mail still opens the account');
  // United States / Canada (+1) is off the list: no new account, but an existing +1 member keeps signing in
  ok(!['US', 'BR', 'MX', 'AR', 'CO'].some(c => sRows.concat(cRows).some(r => r.split('|')[0] === c)), 'the United States / Canada, Brazil, Mexico, Argentina and Colombia are not in the list');
  for (const n of ['+5511912345678', '+525512345678', '+541112345678', '+573001234567']) { r = await post('/auth/signup', { phone: n, password: pw }); eq([r.code, r.body.code], [400, 'INVALID_PHONE'], n + ' can no longer open a new account'); }
  r = await post('/auth/signup', { phone: '+12025550123', password: pw }); eq([r.code, r.body.code], [400, 'INVALID_PHONE'], 'a +1 number can no longer open a new account');
  const hdr = { authorization: 'Bearer ' + process.env.ADMIN_KEY };
  r = await post('/admin/user/set-phone', { userId: zoeUid, phone: '+12025550123' }, hdr); eq(r.code, 200, 'an account that already has a +1 number can still be set up by the admin');
  r = await post('/auth/login', { phone: '+12025550123', password: pw }); eq(r.code, 200, 'and a member with a +1 number still signs in');
  r = await post('/admin/user/set-phone', { userId: zoeUid, phone: '+573001234567' }, hdr); eq(r.code, 200, 'a Colombian number that already exists can still be set by the admin');
  r = await post('/auth/login', { phone: '+573001234567', password: pw }); eq(r.code, 200, 'and that member still signs in');
  r = await post('/admin/user/set-phone', { userId: zoeUid, phone: '+2348012345678' }, hdr); eq(r.code, 200, 'put back');
  // money shows in dollars
  const tok = (await post('/auth/login', { email: 'zoe@example.com', password: pw })).body.token;
  const acc = await fetch(base + '/account', { headers: { authorization: 'Bearer ' + tok } }).then(x => x.json()).catch(() => ({}));
  ok(acc.region && acc.region.currency === 'USD' && acc.region.currencySymbol === '$', 'the account answer says USD and $ ' + JSON.stringify(acc.region || acc).slice(0, 80));
  realLog(`PASS: account countries + e-mail (${checks} checks)`); process.exit(0);
})().catch(e => { realLog('FAIL', e.message); process.exit(1); });

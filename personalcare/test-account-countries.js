'use strict';
// Country of the ACCOUNT number: list shared by server and app, prefix-free dialling codes, strict per-country lengths, Uganda's own
// shapes untouched, and a real signup + login for another country against the real server.
const fs = require('node:fs'), assert = require('node:assert/strict'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process');
const KEY = 'country-admin-key-1234567890';
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const server = fs.readFileSync(__dirname + '/server.js', 'utf8'), app = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const rowsOf = (src, re) => [...re.exec(src)[1].matchAll(/\['(\w+)', ("[^"]*"|'[^']*'), '(\d+)', (\d+), (\d+)\]/g)].map(m => [m[1], m[2].slice(1, -1), m[3], +m[4], +m[5]].join('|'));
const sRows = rowsOf(server, /const ACCOUNT_COUNTRIES = \[(.*?)\]\.map/s), cRows = rowsOf(app, /var ACCOUNT_COUNTRIES = \[(.*?)\]\.map/s);
ok(sRows.length >= 60, 'a real list of countries (' + sRows.length + ')');
eq(cRows, sRows, 'the app and the server carry the same list');
const dials = sRows.map(r => r.split('|')[2]);
ok(new Set(dials).size === dials.length, 'no dialling code is used twice');
for (const a of dials) for (const b of dials) if (a !== b) ok(!b.startsWith(a), `no dialling code starts another (${a} / ${b})`);
ok(!dials.some(d => d.startsWith('7')), 'no code starts with 7, so none can look like a bare Ugandan number');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-ctry-')), PORT = 4900 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'test' }), stdio: 'ignore' });
  const url = p => `http://127.0.0.1:${PORT}${p}`, sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(url('/health'))).ok) break; } catch (_) {} await sleep(250); }
    const post = async (p, b) => { const r = await fetch(url(p), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { code: r.status, body: await r.json().catch(() => ({})) }; };
    const pw = 'secret12';
    let r = await post('/auth/signup', { phone: '+254712345678', password: pw }); eq(r.code, 200, 'Kenya signs up');
    r = await post('/auth/signup', { phone: '+254 0712 345 678', password: pw }); eq(r.code, 409, 'the same Kenyan number (spaces, leading 0) is the same account');
    r = await post('/auth/login', { phone: '+254712345678', password: pw }); eq(r.code, 200, 'Kenya logs in');
    r = await post('/auth/login', { phone: '+254712345678', password: 'wrongpass' }); eq(r.code, 401, 'a wrong password is refused');
    r = await post('/auth/signup', { phone: '+25471234567', password: pw }); eq(r.code, 400, 'a Kenyan number one digit short is refused');
    r = await post('/auth/signup', { phone: '254712345679', password: pw }); eq(r.code, 400, 'another country without the plus is refused');
    r = await post('/auth/signup', { phone: '+999123456789', password: pw }); eq(r.code, 400, 'an unknown dialling code is refused');
    r = await post('/auth/signup', { phone: '+2348012345678', password: pw }); eq(r.code, 200, 'Nigeria signs up');
    r = await post('/auth/signup', { phone: '+447911123456', password: pw }); eq([r.code, r.body && r.body.code], [400, 'COUNTRY_NOT_OPEN'], 'a country that is not offered (United Kingdom) is refused at sign-up');
    r = await post('/auth/signup', { phone: '0771234567', password: pw }); eq(r.code, 200, 'Uganda still signs up the way it always did');
    r = await post('/auth/login', { phone: '+256771234567', password: pw }); eq(r.code, 200, 'and signs in with the international spelling too');
    r = await post('/auth/signup', { phone: '+2567712345', password: pw }); eq(r.code, 400, 'a short Ugandan number is still refused');
    // the owner can move a member to a number in another country, and the login moves with it
    const su = await post('/auth/signup', { phone: '+260971234567', password: pw }); eq(su.code, 200, 'Zambia signs up');
    const adm = async (p2, b) => { const r = await fetch(url(p2), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(b) }); return { code: r.status, body: await r.json().catch(() => ({})) }; };
    r = await adm('/admin/user/set-phone', { userId: su.body.uid, phone: '+233201234567' });
    eq(r.code, 200, 'admin moves the member to a Ghana number ' + JSON.stringify(r.body));
    r = await post('/auth/login', { phone: '+260971234567', password: pw }); eq(r.code, 401, 'the old Zambia number no longer opens it');
    r = await post('/auth/login', { phone: '+233201234567', password: pw }); eq(r.code, 200, 'the Ghana number does');
    r = await adm('/admin/user/set-phone', { userId: su.body.uid, phone: '+233123' }); eq(r.code, 400, 'a bad number is refused by the admin route too');
  } finally { child.kill(); }
  console.log(`PASS: account number countries (${checks} checks)`);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });

'use strict';
// The numbers members sign up and sign in with, country by country (the fourteen): the national length, the digits a MOBILE number starts with, the leading 0 (kept in Cote d'Ivoire and Benin, dropped
// elsewhere), Benin's old 8-digit numbers; the app and the server must agree on every input, and the real server must treat every spelling of one number as one account.
//   node test-account-numbers.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-acctnum-')), PORT = 3350 + Math.floor(Math.random() * 90), KEY = 'acctnum-admin-key-123';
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
const FX = require('./fx.js'), vm = require('node:vm');
const client = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
// ---- the app carries the same rules as the server ----
const rulesSrc = /var ACCOUNT_RULES = (\{[\s\S]*?\n\});/.exec(client)[1];
const fnSrc = /function accountNational\(iso, raw\)\{[\s\S]*?\n\}/.exec(client)[0];
const sandbox = vm.runInNewContext('(function(){ var ACCOUNT_RULES = ' + rulesSrc + ';\n' + fnSrc + '\nreturn { ACCOUNT_RULES: ACCOUNT_RULES, accountNational: accountNational }; })()');
eq(JSON.parse(JSON.stringify(sandbox.ACCOUNT_RULES)), JSON.parse(JSON.stringify(FX.PHONE_RULES)), 'the app and the server carry the same number rules');
// parity on many inputs: every country, every length, many leading digits, with zeros and spaces
let parity = 0;
for (const iso of Object.keys(FX.PHONE_RULES)) for (let len = 5; len <= 12; len++) for (let lead = 0; lead <= 9; lead++) for (const pre of ['', '0', '00']) for (const gap of ['', ' ']) {
  let digits = String(lead); while (digits.length < len) digits += String((digits.length * 7 + lead * 3) % 10);
  const raw = pre + digits.slice(0, 2) + gap + digits.slice(2);
  eq(sandbox.accountNational(iso, raw), FX.nationalOf(iso, raw), 'the app and the server agree on ' + iso + ' ' + raw); parity++;
}
console.log('  (' + parity + ' inputs agree between the app and the server)');
// ---- each country: what is accepted, what is refused ----
const valid = {
  NG: [['+234 803 123 4567', '+2348031234567'], ['+234 0803 123 4567', '+2348031234567'], ['+2347012345678', '+2347012345678'], ['+2349012345678', '+2349012345678']],
  ET: [['+251 911 234 567', '+251911234567'], ['+251 0911 234 567', '+251911234567'], ['+251711234567', '+251711234567']],
  RW: [['+250 788 123 456', '+250788123456'], ['+250 0788123456', '+250788123456'], ['+250721234567', '+250721234567']],
  KE: [['+254 712 345 678', '+254712345678'], ['+254 0712345678', '+254712345678'], ['+254 112 345 678', '+254112345678'], ['+254 0112345678', '+254112345678']],
  TZ: [['+255 754 123 456', '+255754123456'], ['+255 0754123456', '+255754123456'], ['+255 654 123 456', '+255654123456']],
  ZA: [['+27 82 123 4567', '+27821234567'], ['+27 082 123 4567', '+27821234567'], ['+27 61 123 4567', '+27611234567'], ['+27 71 123 4567', '+27711234567']],
  ZM: [['+260 97 123 4567', '+260971234567'], ['+260 097 123 4567', '+260971234567'], ['+260 77 123 4567', '+260771234567']],
  TG: [['+228 90 12 34 56', '+22890123456'], ['+228 70 12 34 56', '+22870123456'], ['+22896123456', '+22896123456']],
  SN: [['+221 77 123 45 67', '+221771234567'], ['+221 76 123 45 67', '+221761234567'], ['+221701234567', '+221701234567']],
  CI: [['+225 07 12 34 56 78', '+2250712345678'], ['+225 05 12 34 56 78', '+2250512345678'], ['+225 01 12 34 56 78', '+2250112345678']],
  BF: [['+226 70 12 34 56', '+22670123456'], ['+226 60 12 34 56', '+22660123456'], ['+226 50 12 34 56', '+22650123456']],
  CM: [['+237 6 71 23 45 67', '+237671234567'], ['+237 671234567', '+237671234567'], ['+237 69 12 34 567', '+237691234567']],
  BJ: [['+229 01 97 12 34 56', '+2290197123456'], ['+229 97 12 34 56', '+2290197123456'], ['+229 0196123456', '+2290196123456']],
};
const invalid = {
  NG: ['+2345031234567', '+234803123456', '+23480312345678', '+2346031234567'], ET: ['+251811234567', '+25191123456', '+2519112345678'], RW: ['+250688123456', '+25078812345', '+2507881234567'],
  KE: ['+254212345678', '+25471234567', '+2547123456789', '+254312345678'], TZ: ['+255812345678', '+25575412345', '+2557541234567'], ZA: ['+27921234567', '+2782123456', '+278212345678'],
  ZM: ['+260871234567', '+26097123456', '+2609712345678'], TG: ['+22850123456', '+2289012345', '+228901234567'], SN: ['+221331234567', '+22177123456', '+2217712345678'],
  CI: ['+225712345678', '+2250212345678', '+22507123456', '+22507123456789', '+2250812345678'], BF: ['+22680123456', '+2267012345', '+226701234567'], CM: ['+237771234567', '+23767123456', '+2376712345678'], BJ: ['+2290297123456', '+229971234', '+22995123456789'],
};
const ISO = { NG: '234', ET: '251', RW: '250', KE: '254', TZ: '255', ZA: '27', ZM: '260', TG: '228', SN: '221', CI: '225', BF: '226', CM: '237', BJ: '229' };
(async () => {
  await start();
  try {
    let n = 0, r; const pw = 'secret12';
    const post = (p, b) => J('POST', p, b);
    for (const iso of Object.keys(valid)) {
      const canon = new Set(valid[iso].map(v => v[1]));
      for (const [typed, want] of valid[iso]) {
        const got = FX.nationalOf(iso, typed.replace('+' + ISO[iso], ''));
        eq(got && '+' + ISO[iso] + got, want, iso + ': ' + typed + ' is ' + want);
      }
      // the real server: sign up with one spelling, sign in with the others -> the same account
      const first = valid[iso][0];
      r = await post('/auth/signup', { phone: first[0], password: pw }); eq(r.s, 200, iso + ': ' + first[0] + ' signs up');
      for (const [typed, want] of valid[iso].slice(1)) {
        if (want !== first[1]) continue;
        r = await post('/auth/login', { phone: typed, password: pw }); eq(r.s, 200, iso + ': ' + typed + ' signs in to the same account');
        r = await post('/auth/signup', { phone: typed, password: pw }); eq(r.s, 409, iso + ': and cannot sign up again');
      }
      for (const bad of invalid[iso]) { r = await post('/auth/signup', { phone: bad, password: pw }); eq([r.s, r.j && r.j.code], [400, 'INVALID_PHONE'], iso + ': ' + bad + ' is refused at sign-up'); r = await post('/auth/login', { phone: bad, password: pw }); ok(r.s >= 400, iso + ': ' + bad + ' is refused at sign-in', r.s); n++; }
    }
    // Cote d'Ivoire keeps its 0: the stored number has it, and the number without it is NOT the same account
    r = await post('/auth/login', { phone: '+225 712345678', password: pw }); ok(r.s >= 400, 'a Cote d\'Ivoire number without its 0 is not accepted');
    // Uganda is as it always was
    r = await post('/auth/signup', { phone: '0771234567', password: pw }); eq(r.s, 200, 'Uganda: 0771234567 signs up'); r = await post('/auth/login', { phone: '+256771234567', password: pw }); eq(r.s, 200, 'and signs in as +256 771 234 567');
    r = await post('/auth/signup', { phone: '0671234567', password: pw }); eq(r.s, 400, 'Uganda: a number that does not start 7 is refused');
    // the country of each stored number is right (it decides the money)
    for (const iso of Object.keys(valid)) eq(FX.countryOfPhone(valid[iso][0][1]).iso, iso, iso + ': the stored number belongs to ' + iso);
    console.log('PASS: account numbers of the fourteen countries: length, mobile prefix, leading 0 (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

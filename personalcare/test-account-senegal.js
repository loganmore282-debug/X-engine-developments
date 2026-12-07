'use strict';
// The one account number of this app: Senegal, +221, nine digits starting with 7 (70, 75, 76, 77, 78).
// The app (accountNational) and the real server must agree on every input, and the real server must treat every spelling of one number as one account.
//   node test-account-senegal.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('node:vm'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-acctsn-')), PORT = 3350 + Math.floor(Math.random() * 90), KEY = 'acctsn-admin-key-123';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const client = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const server = fs.readFileSync(__dirname + '/server.js', 'utf8');
// ---- the app carries the Senegal rule, and only that ----
const rulesSrc = /var ACCOUNT_RULES = (\{[\s\S]*?\});\nfunction accountNational/.exec(client)[1];
const fnSrc = /function accountNational\(iso, raw\)\{[\s\S]*?\n\}/.exec(client)[0];
const sandbox = vm.runInNewContext('(function(){ var ACCOUNT_RULES = ' + rulesSrc + ';\n' + fnSrc + '\nreturn { ACCOUNT_RULES: ACCOUNT_RULES, accountNational: accountNational }; })()');
eq(Object.keys(sandbox.ACCOUNT_RULES), ['SN'], 'the app knows one country');
ok(/ACCOUNT_COUNTRIES = \[\{ iso: 'SN', name: 'Senegal', dial: '221'/.test(client), 'the app lists Senegal, +221');
ok(/ACCOUNT_COUNTRIES = \[\s*\(process\.env\.PERSONALCARE_TEST_REGION[^\n]*\['SN', 'Senegal', '221', 9, 9\]/.test(server), 'the server lists Senegal, +221');
const valid = [['77 123 45 67', '771234567'], ['0771234567', '771234567'], ['221771234567', '771234567'], ['+221 77 123 45 67', '771234567'], ['70 123 45 67', '701234567'], ['75 123 45 67', '751234567'], ['76 123 45 67', '761234567'], ['78 123 45 67', '781234567']];
for (const [typed, want] of valid) eq(sandbox.accountNational('SN', typed.replace(/^\+?221/, '')), want, 'the app reads ' + typed);
for (const bad of ['331234567', '77123456', '7712345678', '12345', '', 'abc', '821234567']) eq(sandbox.accountNational('SN', bad), null, 'the app refuses ' + JSON.stringify(bad));
(async () => {
  await start();
  try {
    const pw = 'secret12';
    const a = await J('POST', '/auth/signup', { phone: '77 123 45 67', password: pw });
    ok(a.j && a.j.status === 'success' && a.j.token, 'a Senegalese number signs up (' + JSON.stringify(a.j).slice(0, 120) + ')');
    for (const again of ['771234567', '0771234567', '221771234567', '+221 77 123 45 67', '+221771234567']) {
      const r = await J('POST', '/auth/signup', { phone: again, password: pw });
      ok(r.j && r.j.status === 'error', 'the same number typed as ' + again + ' is the same account, not a second one');
    }
    for (const bad of ['+256771234567', '0771234567890', '331234567', '12345', '77123456']) {
      const r = await J('POST', '/auth/signup', { phone: bad, password: pw });
      ok(r.j && r.j.status === 'error', 'a number that is not Senegalese is refused: ' + bad);
    }
    for (const login of ['771234567', '0771234567', '+221771234567']) {
      const r = await J('POST', '/auth/login', { phone: login, password: pw });
      ok(r.j && r.j.status === 'success', 'signing in with ' + login + ' reaches the account');
    }
    await J('POST', '/register', { referralCode: '', pin: '123456' }, a.j.token);
    const u = await J('GET', '/account', null, a.j.token);
    eq(u.j.account.phone, '+221771234567', 'the account number is stored as +221 and nine digits');
    // the app and the server agree on whether an input is a number at all (a fresh sign-up for each valid one, a refusal for the rest)
    let parity = 0;
    for (const raw of ['701234567', '751234567', '761234567', '781234567', '791234567', '331234567', '77123456', '7712345678', '821234567']) {
      const appSays = !!sandbox.accountNational('SN', raw);
      const r = await J('POST', '/auth/signup', { phone: raw, password: pw });
      const serverSays = !!(r.j && r.j.status === 'success');
      eq(serverSays, appSays, 'the app and the server agree on ' + raw);
      parity++;
    }
    console.log('  (' + parity + ' inputs checked against the server)');
    console.log('PASS: Senegal account numbers (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.error(e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

'use strict';
// The one account number of this app: Ethiopia, +251, nine digits starting with 9 or 7.
// The app (accountNational) and the real server must agree on every input, and the real server must treat every spelling of one number as one account.
//   node test-account-ethiopia.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('node:vm'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-acctet-')), PORT = 3350 + Math.floor(Math.random() * 90), KEY = 'acctsn-admin-key-123';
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
// ---- the app carries the Ethiopia rule, and only that ----
const rulesSrc = /var ACCOUNT_RULES = (\{[\s\S]*?\});\nfunction accountNational/.exec(client)[1];
const fnSrc = /function accountNational\(iso, raw\)\{[\s\S]*?\n\}/.exec(client)[0];
const sandbox = vm.runInNewContext('(function(){ var ACCOUNT_RULES = ' + rulesSrc + ';\n' + fnSrc + '\nreturn { ACCOUNT_RULES: ACCOUNT_RULES, accountNational: accountNational }; })()');
eq(Object.keys(sandbox.ACCOUNT_RULES), ['ET'], 'the app knows one country');
ok(/ACCOUNT_COUNTRIES = \[\{ iso: 'ET', name: 'Ethiopia', dial: '251'/.test(client), 'the app lists Ethiopia, +251');
ok(/ACCOUNT_COUNTRIES = \[\s*\(process\.env\.PERSONALCARE_TEST_REGION[^\n]*\['ET', 'Ethiopia', '251', 9, 9\]/.test(server), 'the server lists Ethiopia, +251');
const valid = [['91 234 56 78', '912345678'], ['0912345678', '912345678'], ['251912345678', '912345678'], ['+251 91 234 56 78', '912345678'], ['70 123 45 67', '701234567'], ['71 123 45 67', '711234567'], ['99 123 45 67', '991234567'], ['93 123 45 67', '931234567']];
for (const [typed, want] of valid) eq(sandbox.accountNational('ET', typed.replace(/^\+?251/, '')), want, 'the app reads ' + typed);
for (const bad of ['331234567', '77123456', '7712345678', '12345', '', 'abc', '821234567']) eq(sandbox.accountNational('ET', bad), null, 'the app refuses ' + JSON.stringify(bad));
(async () => {
  await start();
  try {
    const pw = 'secret12';
    const a = await J('POST', '/auth/signup', { phone: '91 234 56 78', password: pw });
    ok(a.j && a.j.status === 'success' && a.j.token, 'an Ethiopian number signs up (' + JSON.stringify(a.j).slice(0, 120) + ')');
    for (const again of ['912345678', '0912345678', '251912345678', '+251 91 234 56 78', '+251912345678']) {
      const r = await J('POST', '/auth/signup', { phone: again, password: pw });
      ok(r.j && r.j.status === 'error', 'the same number typed as ' + again + ' is the same account, not a second one');
    }
    for (const bad of ['+256771234567', '0912345678901', '331234567', '12345', '91234567', '812345678']) {
      const r = await J('POST', '/auth/signup', { phone: bad, password: pw });
      ok(r.j && r.j.status === 'error', 'a number that is not Ethiopian is refused: ' + bad);
    }
    for (const login of ['912345678', '0912345678', '+251912345678']) {
      const r = await J('POST', '/auth/login', { phone: login, password: pw });
      ok(r.j && r.j.status === 'success', 'signing in with ' + login + ' reaches the account');
    }
    await J('POST', '/register', { referralCode: '', pin: '123456' }, a.j.token);
    const u = await J('GET', '/account', null, a.j.token);
    eq(u.j.account.phone, '+251912345678', 'the account number is stored as +251 and nine digits');
    // the app and the server agree on whether an input is a number at all (a fresh sign-up for each valid one, a refusal for the rest)
    let parity = 0;
    for (const raw of ['701234567', '711234567', '921234567', '931234567', '991234567', '331234567', '91234567', '9123456789', '821234567', '801234567']) {
      const appSays = !!sandbox.accountNational('ET', raw);
      const r = await J('POST', '/auth/signup', { phone: raw, password: pw });
      const serverSays = !!(r.j && r.j.status === 'success');
      eq(serverSays, appSays, 'the app and the server agree on ' + raw);
      parity++;
    }
    console.log('  (' + parity + ' inputs checked against the server)');
    console.log('PASS: Ethiopia account numbers (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.error(e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

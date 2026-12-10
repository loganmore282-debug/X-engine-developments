'use strict';
// Create Account OTP: the OTP button asks /auth/otp for a 5-digit code (a picture + the digits); /auth/signup refuses a missing, wrong or reused code,
// and accepts the right one once. Runs the real server.js on the VPS-style local database.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-otp-')), PORT = 3900 + Math.floor(Math.random() * 90), base = 'http://127.0.0.1:' + PORT;
const env = Object.assign({}, process.env, { PORT: String(PORT), ADMIN_KEY: 'otp-admin-key-123456', NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '1' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, checks = 0; const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 200) : ''); } };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const g = await (await fetch(base + '/auth/otp')).json();
  ok(g.status === 'success' && /^\d{5}$/.test(g.code) && g.id && /^data:image\/svg\+xml;base64,/.test(g.image), 'OTP is 5 digits with an id and a picture', g);
  let r = await post('/auth/signup', { phone: '0911000001', password: 'secret12' });
  ok(r.s === 400 && r.j.code === 'OTP_REQUIRED', 'no OTP is refused', r);
  r = await post('/auth/signup', { phone: '0911000001', password: 'secret12', otpId: g.id, otp: g.code === '00000' ? '11111' : '00000' });
  ok(r.s === 400 && r.j.code === 'BAD_OTP' && r.j.message === 'Incorrect OTP, please retry', 'a wrong OTP is refused', r);
  r = await post('/auth/signup', { phone: '0911000001', password: 'secret12', otpId: g.id, otp: g.code });
  ok(r.s === 400 && r.j.code === 'BAD_OTP', 'a used-up OTP cannot be tried again', r);
  const g2 = await (await fetch(base + '/auth/otp')).json();
  r = await post('/auth/signup', { phone: '0911000001', password: 'secret12', otpId: g2.id, otp: g2.code });
  ok(r.s === 200 && r.j.status === 'success' && r.j.token, 'the right OTP creates the account', r);
  r = await post('/auth/signup', { phone: '0911000001', password: 'secret12', otpId: g2.id, otp: g2.code });
  ok(r.s === 400, 'the same OTP is never accepted twice', r);
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-otp OK (' + checks + ' checks)');
})().catch(e => { console.log('ERROR', e.message, out.slice(-600)); fails++; }).finally(() => { child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0); });

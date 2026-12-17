const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-ref-')), PORT = 5000 + Math.floor(Math.random() * 90), KEY = 'ref-admin-key-123456', base = 'http://127.0.0.1:' + PORT; const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '0' }) });
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const ADM = { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }; const A = (p, b) => fetch(base + p, { method: 'POST', headers: ADM, body: JSON.stringify(b || {}) }).then(r => r.json());
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await A('/admin/products/add-starters', {});
  const mk = async (phone, ref) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: ref || '', pin: '123456', phone }, su.j.token); const acc = (await J('GET', '/account', null, su.j.token)).j.account; return { t: su.j.token, code: acc.referralCode, id: acc.id || acc.userId, phone }; };
  const a = await mk('611000001'), b = await mk('611000002', a.code), c = await mk('611000003', b.code), d = await mk('611000004', c.code);
  const bal = async u => Number(((await J('GET', '/account', null, u.t)).j.account || {}).walletBalance);
  const us = ((await (await fetch(base + '/admin/users', { headers: ADM })).json()).users) || [];
  for (const x of [a, b, c, d]) { const u = us.find(z => z.phone.endsWith(x.phone.slice(1))); x.id = u.id; }
  await A('/admin/deposit', { userId: d.id, amount: 10000 });
  const before = [await bal(a), await bal(b), await bal(c)];
  const r = await J('POST', '/invest/create', { tierKey: 'vip1', expectedPrice: 780 }, d.t); console.log('buy:', r.s, JSON.stringify(r.j).slice(0, 90));
  const after = [await bal(a), await bal(b), await bal(c)];
  console.log('commissions A(L3) B(L2) C(L1):', after.map((x, i) => x - before[i]));
  ok(after[2] - before[2] === 195, 'L1 (25% of 780) = 195'); ok(after[1] - before[1] === 23, 'L2 (3% of 780 = 23.40) is paid in whole francs: 23'); ok(after[0] - before[0] === 16, 'L3 (2% of 780 = 15.60) is paid in whole francs: 16');
  const r2 = await J('POST', '/invest/create', { tierKey: 'vip1', expectedPrice: 780 }, d.t); const r3 = await J('POST', '/invest/create', { tierKey: 'vip1', expectedPrice: 780 }, d.t); const r4 = await J('POST', '/invest/create', { tierKey: 'vip1', expectedPrice: 780 }, d.t);
  ok(r4.s >= 400, 'the 4th purchase of vip-1 is refused (limit 3): ' + (r4.j.message || '')); 
  const t = await J('GET', '/team', null, c.t); console.log('team route:', t.s, JSON.stringify(t.j).slice(0, 160));
  const reg = await J('POST', '/auth/signup', { phone: '611000001', password: 'secret12' }); ok(reg.s === 409 || reg.s >= 400, 'registering the same phone again is refused: ' + reg.s);
  const e1 = await J('POST', '/auth/signup', { phone: '0811000009', password: 'secret12' }); ok(e1.s === 400, 'a number that does not start with 6 is refused: ' + (e1.j.message || '').slice(0, 70));
  const e2 = await J('POST', '/auth/signup', { phone: '711000009', password: 'secret12' }); ok(e2.s === 400, '9 digits not starting with 6 are refused');
  const e3 = await J('POST', '/auth/signup', { phone: '+237 6 11 00 00 11', password: 'secret12' }); ok(e3.s === 200, 'the international form +237 6 11 00 00 11 is accepted');
  const l = await J('POST', '/auth/login', { phone: '611000011', password: 'secret12' }); ok(l.s === 200, 'and logs in with the plain 611000011');
  child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0);
})();

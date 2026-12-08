'use strict';
// Payout wallets the owner marks Unavailable (Admin > Payment): M-Pesa and CBE are unavailable by default; an unavailable wallet cannot be saved or withdrawn to,
// the owner can switch each one on or off, bad lists are refused, and the member page lists them greyed out with the word Unavailable. Real server (child process).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-wun-')), PORT = 4700 + Math.floor(Math.random() * 90), KEY = 'wun-admin-key-123456', base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m) => { n++; assert.ok(c, m); };
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) }); child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); } await sleep(1200);
  const su = await J('POST', '/auth/signup', { phone: '911223344', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); const T = su.j.token;
  let ps = (await J('GET', '/public/settings')).j.settings; eq(ps.unavailableWallets, ['M-Pesa', 'Commercial Bank of Ethiopia'], 'M-Pesa and CBE are unavailable by default, and the app is told');
  let r = await J('POST', '/bank/save', { holder: 'Abebe Kebede', network: 'M-Pesa', phone: '0911223344' }, T); eq(r.s, 400, 'an unavailable wallet cannot be bound'); ok(/M-Pesa is unavailable at the moment/.test(r.j.message), 'with a clear message: ' + r.j.message);
  r = await J('POST', '/bank/save', { holder: 'Abebe Kebede', network: 'Commercial Bank of Ethiopia', phone: '1000123456789' }, T); eq([r.s, /CBE is unavailable/.test(r.j.message)], [400, true], 'CBE is refused too (shown as CBE)');
  r = await J('POST', '/bank/save', { holder: 'Abebe Kebede', network: 'Telebirr', phone: '0911223344' }, T); eq(r.s, 200, 'Telebirr (available) saves');
  r = await J('POST', '/admin/settings/update', { settings: { unavailableWallets: ['Bogus'] } }, null, true); eq(r.s, 400, 'a made-up wallet in the list is refused');
  r = await J('POST', '/admin/settings/update', { settings: { unavailableWallets: 'M-Pesa' } }, null, true); eq(r.s, 400, 'a list that is not a list is refused');
  r = await J('POST', '/admin/settings/update', { settings: { unavailableWallets: ['Commercial Bank of Ethiopia'] } }, null, true); eq(r.s, 200, 'the owner makes M-Pesa available again');
  r = await J('POST', '/bank/save', { holder: 'Abebe Kebede', network: 'M-Pesa', phone: '0911223344' }, T); eq(r.s, 200, 'M-Pesa now saves');
  r = await J('POST', '/admin/settings/update', { settings: { unavailableWallets: ['Telebirr', 'Telebirr'] } }, null, true); eq(r.s, 200, 'the owner marks Telebirr unavailable');
  ps = (await J('GET', '/public/settings')).j.settings; eq(ps.unavailableWallets, ['Telebirr'], 'the app is told, without duplicates');
  r = await J('POST', '/bank/save', { holder: 'Abebe Kebede', network: 'Telebirr', phone: '0911223344' }, T); eq(r.s, 400, 'Telebirr can no longer be bound');
  // a withdrawal to a wallet that is unavailable is refused (the member saved M-Pesa while it was available; now it is not)
  r = await J('POST', '/admin/settings/update', { settings: { unavailableWallets: ['M-Pesa'] } }, null, true);
  await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 200000, note: 't' }, null, true); await J('POST', '/admin/settings/update', { settings: { withdrawWindowEnabled: false, requireInvestToWithdraw: false, minWithdraw: 1000, withdrawMultiple: 0 } }, null, true);
  r = await J('POST', '/withdraw/request', { amount: 20000, network: 'M-Pesa', phone: '+251911223344' }, T); eq([r.s, /M-Pesa is unavailable at the moment/.test(String(r.j && r.j.message))], [400, true], 'a withdrawal to a wallet that is unavailable is refused with the same message (' + (r.j && r.j.message) + ')');
  r = await J('POST', '/admin/settings/update', { settings: { unavailableWallets: [] } }, null, true); r = await J('POST', '/withdraw/request', { amount: 20000, network: 'M-Pesa', phone: '+251911223344' }, T); ok(r.s === 200 || !/unavailable at the moment/.test(String(r.j && r.j.message)), 'with the wallet available again the unavailable message is gone (' + r.s + ' ' + (r.j && r.j.message) + ')');
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'); ok(/sett\.unavailableWallets\.includes\(rawNetwork\)/.test(src), 'the withdrawal route checks the wallet too');
  console.log(`PASS: unavailable payout wallets (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

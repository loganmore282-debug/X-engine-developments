'use strict';
// Admin credit is a gift: it reaches the wallet but never the team deposits; a product the admin gives is flagged as a gift.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-gift-')), PORT = 5900 + Math.floor(Math.random() * 90), KEY = 'inv-admin-key-123456', base = 'http://127.0.0.1:' + PORT;
const env = Object.assign({}, process.env, { PORT: String(PORT), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '1' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 200) : ''); } };
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const ADM = (p, b, m) => fetch(base + p, { method: m || 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) }).then(r => r.json());
  const mk = async (phone, code) => { const a = await J('POST', '/auth/signup', { phone, password: 'secret12', referralCode: code || '' }); const r = await J('POST', '/register', { referralCode: code || '', phone }, a.j.token); return { t: a.j.token, code: (await J('GET', '/account', null, a.j.token)).j.account.referralCode, id: (await J('GET', '/account', null, a.j.token)).j.account.id || (await J('GET', '/account', null, a.j.token)).j.account.userId, reg: r.s }; };
  const up = await mk('611000001'), dn = await mk('611000002', up.code);
  ok(up.reg === 200 && dn.reg === 200, 'upline and downline exist', [up.reg, dn.reg]);
  const users = (await ADM('/admin/users', null, 'GET')); const list = users.users || users.list || [];
  const downRow = list.find(u => String(u.phone || '').replace(/\D/g, '').endsWith('611000002')); ok(!!downRow, 'the admin can find the downline', Object.keys(users));
  const uid = downRow && (downRow.id || downRow.userId);
  // admin credit: wallet goes up, team deposits do not
  const before = (await J('GET', '/team/stats', null, up.t)).j.teamDeposits;
  const cr = await ADM('/admin/deposit', { userId: uid, amount: 5000, note: 'gift' }); ok(cr.status === 'success', 'the admin credit goes through', cr);
  const acc = (await J('GET', '/account', null, dn.t)).j.account; ok(Number(acc.walletBalance) === 5000, 'the wallet holds the credit', acc.walletBalance); ok(Number(acc.totalDeposited || 0) === 0, 'but the member\'s recharge total did not move', acc.totalDeposited);
  const after = (await J('GET', '/team/stats', null, up.t)).j.teamDeposits; ok(after === before, 'and the upline\'s team deposits did not move', [before, after]);
  // "Recalculate totals" must not turn the gift back into a deposit
  const rc = await ADM('/admin/users/recount', null, 'GET'); ok(rc.status === 'success', 'Recalculate totals runs', rc);
  const after2 = (await J('GET', '/team/stats', null, up.t)).j.teamDeposits; ok(after2 === before, 'a recalculation keeps it out of the team deposits', [before, after2]);
  const acc2 = (await J('GET', '/account', null, dn.t)).j.account; ok(Number(acc2.walletBalance) === 5000, 'and the wallet is still right after the recalculation', acc2.walletBalance);
  // a product the admin gives is flagged as a gift for the member's Income page
  const prods = (await J('GET', '/public/products', null, dn.t)).j.products || []; ok(prods.length > 0, 'there are products to give');
  const gr = await ADM('/admin/user/grant-asset', { userId: uid, tierKey: prods[0].key, requestId: 'giftreq0001' }); ok(gr.status === 'success', 'the admin gives a product', gr);
  const inv = (await J('GET', '/investments', null, dn.t)).j.investments || []; ok(inv.length === 1 && inv[0].granted === true, 'the member sees it flagged as a gift', inv[0]);
  // the app draws it with a Gift tag and the Purchase / Expire line
  const js = fs.readFileSync(path.join(__dirname, 'user-src', 'original_module.js'), 'utf8');
  ok(/sn-tg gift">Gift</.test(js) && /Purchase: /.test(js) && /Expire: /.test(js) && />Lock period</.test(js), 'the Income card has the Gift tag, the Lock period box and the Purchase / Expire line');
  child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-gift OK (' + checks + ' checks)'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message, e.cause && e.cause.message, out.slice(-400)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

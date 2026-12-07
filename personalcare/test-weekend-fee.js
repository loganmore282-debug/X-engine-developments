process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Senegal
'use strict';
// The weekend withdrawal fee: an admin-editable percentage charged on Saturday and Sunday (the member's own country's clock) instead of the normal fee.
// Blank = the normal fee all week. The pick is made on the server; the app and the admin panel carry the same rule.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process');
const KEY = 'weekendfee-admin-key-1234567890';
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const server = fs.readFileSync(__dirname + '/server.js', 'utf8'), app = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8'), admin = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
// ── the server's own picking function, run on its own source ──
const a = server.indexOf('function withdrawFeeFor('), b = server.indexOf('\n}\n', a) + 3;
ok(a > 0, 'withdrawFeeFor is in the server');
const Fv = vm.runInNewContext(server.slice(a, b) + '\n({ withdrawFeeFor })', { Date, Number, tzOffMs: () => 180 * 60000 }).withdrawFeeFor;
const F = (s, t) => JSON.parse(JSON.stringify(Fv(s, t)));
const at = (iso) => Date.parse(iso);   // UTC instants; Uganda is UTC+3
const base = { withdrawFeePct: 15, weekendFeePct: 30 };
eq(F(base, at('2026-11-27T12:00:00Z')), { pct: 15, weekend: false }, 'Friday noon: the normal fee');
eq(F(base, at('2026-11-27T20:59:00Z')), { pct: 15, weekend: false }, 'Friday 23:59 in Uganda: still the normal fee');
eq(F(base, at('2026-11-27T21:00:00Z')), { pct: 30, weekend: true }, 'Saturday 00:00 in Uganda: the weekend fee begins');
eq(F(base, at('2026-11-28T12:00:00Z')), { pct: 30, weekend: true }, 'Saturday: the weekend fee');
eq(F(base, at('2026-11-29T20:59:00Z')), { pct: 30, weekend: true }, 'Sunday 23:59 in Uganda: the weekend fee');
eq(F(base, at('2026-11-29T21:00:00Z')), { pct: 15, weekend: false }, 'Monday 00:00 in Uganda: the normal fee again');
eq(F({ withdrawFeePct: 15, weekendFeePct: null }, at('2026-11-28T12:00:00Z')), { pct: 15, weekend: false }, 'no weekend fee set: the normal fee on Saturday too');
eq(F({ withdrawFeePct: 15 }, at('2026-11-28T12:00:00Z')), { pct: 15, weekend: false }, 'an old settings record without the field: the normal fee');
eq(F({ withdrawFeePct: 15, weekendFeePct: 0 }, at('2026-11-28T12:00:00Z')), { pct: 0, weekend: true }, 'a weekend fee of 0 is a real value (free weekends)');
// ── the same rule in the app and the admin panel ──
ok(/function weekendFeeSet\(/.test(app) && /function isWeekendNow\(\)/.test(app) && /getUTCDay\(\)/.test(app), 'the app knows the weekend');
ok(/if \(weekendFeeSet\(s\) && isWeekendNow\(\)\) return/.test(app), 'the fee the app shows and the amount it calculates use the weekend fee on a weekend');
ok(/Weekend fee \(Saturday and Sunday\): \$\{esc\(Number\(s\.weekendFeePct\)\)\}%/.test(app) && /rows\.push\('Weekend fee \(Saturday and Sunday\): '/.test(app), 'the Withdraw page and the welcome notice say what the weekend fee is');
ok(/id="sWkFee"/.test(admin) && /weekendFeePct:\$\('sWkFee'\)\.value\.trim\(\)/.test(admin), 'Admin -> Settings has the weekend fee box and sends it on save');
ok(/feeNow = withdrawFeeFor\(sett, Date\.now\(\), undefined\)/.test(server) && /feePct, weekendFee: feeNow\.weekend/.test(server), 'the withdrawal request uses it and records which fee was charged');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-wk-')), PORT = 5100 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'test' }), stdio: 'ignore' });
  const url = p => `http://127.0.0.1:${PORT}${p}`, sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(url('/health'))).ok) break; } catch (_) {} await sleep(250); }
    const J = async (m, p, body, tok, adm) => { const r = await fetch(url(p), { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
    let r = await J('POST', '/admin/settings/update', { settings: { weekendFeePct: 120 } }, null, true); eq(r.s, 400, 'a weekend fee of 120% is refused');
    r = await J('POST', '/admin/settings/update', { settings: { weekendFeePct: 'abc' } }, null, true); eq(r.s, 400, 'a weekend fee that is not a number is refused');
    r = await J('POST', '/admin/settings/update', { settings: { weekendFeePct: '' } }, null, true); eq(r.s, 200, 'blank is accepted');
    r = await J('GET', '/public/settings'); eq(r.j.settings.weekendFeePct, null, 'blank means no weekend fee (null)');
    r = await J('POST', '/admin/settings/update', { settings: { weekendFeePct: '25', withdrawFeePct: 10, minWithdraw: 1000, requireInvestToWithdraw: false, withdrawWindowEnabled: false, withdrawMultiple: 0, maxWithdrawalsPerMonth: 0, welcomeBonus: 0 } }, null, true); eq(r.s, 200, '25 is accepted');
    r = await J('GET', '/public/settings'); eq([r.j.settings.weekendFeePct, r.j.settings.withdrawFeePct], [25, 10], 'the app is told both fees');
    // a real withdrawal today: the fee charged is the one the rule gives for today in Uganda
    const su = await J('POST', '/auth/signup', { phone: '0771234567', password: 'secret12' });
    await J('POST', '/register', { pin: '123456' }, su.j.token);
    await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 50000, note: 'test' }, null, true);
    r = await J('POST', '/bank/save', { holder: 'A Tester', network: 'MTN Mobile Money', phone: '0771234567' }, su.j.token); eq(r.s, 200, 'a payout number is bound ' + JSON.stringify(r.j).slice(0, 80));
    r = await J('POST', '/withdraw/request', { amount: 10000, network: 'MTN Mobile Money', phone: '0771234567', pin: '123456' }, su.j.token);
    eq(r.s, 200, 'a withdrawal is accepted ' + JSON.stringify(r.j).slice(0, 120));
    const day = new Date(Date.now() + 180 * 60000).getUTCDay(), wantPct = (day === 0 || day === 6) ? 25 : 10;
    const wl = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals || [];
    const w = wl[0] || {};
    eq([w.amount, w.fee, w.net, w.feePct, w.weekendFee], [10000, 10000 * wantPct / 100, 10000 - 10000 * wantPct / 100, wantPct, wantPct === 25], `today (day ${day}) the fee charged is ${wantPct}% and it is recorded on the withdrawal`);
  } finally { child.kill(); }
  console.log(`PASS: weekend withdrawal fee (${checks} checks)`);
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });

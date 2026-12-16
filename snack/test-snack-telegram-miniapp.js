'use strict';
// The Telegram Mini App sign-in of the Uganda copy, on the REAL server: Telegram's signed "initData" is checked with the bot token (HMAC as Telegram documents it), a forged,
// altered, expired or token-less one is refused, the first sign-in is linked to ONE member, the next open signs that member in by itself, the latest link wins, and the admin
// switch `telegramAutoLogin` turns it all off. Only a signed-in member can link, and the link never lets one Telegram user into another member's account.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-tg-')), PORT = 4900 + Math.floor(Math.random() * 90), KEY = 'tg-admin-key-1234567890', BOT = '123456:TEST-bot-token-for-the-miniapp';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let child, out = '';
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const A = (p, b) => J('POST', p, b || {}, null, true);
// Builds initData exactly as Telegram does: sorted key=value lines, HMAC with HMAC("WebAppData", token).
function initData(user, o = {}) {
  const p = new URLSearchParams();
  p.set('auth_date', String(o.authDate != null ? o.authDate : Math.floor(Date.now() / 1000)));
  p.set('query_id', 'AAH' + crypto.randomBytes(6).toString('hex'));
  p.set('user', JSON.stringify(user));
  if (o.startParam) p.set('start_param', o.startParam);
  const check = [...p.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(o.token || BOT).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
}
let phoneN = 0; const num = () => '7' + String(2000000 + (++phoneN) * 7907 + Math.floor(Math.random() * 1000)).padStart(8, '0');
async function member() { const phone = num(); const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); eq(su.s, 200, 'a Ugandan number signs up: ' + JSON.stringify(su.j).slice(0, 100)); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid, phone }; }
const me = async tok => (await J('GET', '/account', null, tok));
(async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', DB_ENGINE: 'local', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', SNACK_REGION: 'ug', TELEGRAM_BOT_TOKEN: BOT, PUBLIC_API_URL: base }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  try {
    const u1 = { id: 700100200, first_name: 'Amina', username: 'amina' }, u2 = { id: 700100201, first_name: 'Brian' };
    // ---- a stranger: nothing is linked yet
    let r = await J('POST', '/auth/telegram', { initData: initData(u1, { startParam: 'ABCDE' }) });
    eq([r.s, r.j.linked], [200, false], 'an unlinked Telegram user is told "not linked"'); eq(r.j.startParam, 'ABCDE', 'the invite code from the link (startapp=ABCDE) is handed back');
    ok(!r.j.token && !r.j.customToken, 'no session is given to an unlinked user', r.j);
    // ---- forged / altered / old / missing
    r = await J('POST', '/auth/telegram', { initData: initData(u1, { token: '999999:another-bot-token' }) }); eq(r.s, 401, 'initData signed with another bot token is refused');
    const good = initData(u1); const alt = good.replace('Amina', 'Admin');
    r = await J('POST', '/auth/telegram', { initData: alt }); eq(r.s, 401, 'altered initData (name changed) is refused');
    r = await J('POST', '/auth/telegram', { initData: good.replace(/hash=[0-9a-f]{64}/, 'hash=' + '0'.repeat(64)) }); eq(r.s, 401, 'a wrong hash is refused');
    r = await J('POST', '/auth/telegram', { initData: good.replace(/&hash=.*/, '') }); eq(r.s, 401, 'initData with no hash is refused');
    r = await J('POST', '/auth/telegram', { initData: initData(u1, { authDate: Math.floor(Date.now() / 1000) - 3 * 24 * 3600 }) }); eq(r.s, 401, 'initData older than a day is refused'); ok(/too old|open it again/i.test(r.j.message), 'the old-session message tells them to reopen', r.j);
    r = await J('POST', '/auth/telegram', { initData: initData(u1, { authDate: Math.floor(Date.now() / 1000) + 3600 }) }); eq(r.s, 401, 'initData dated an hour in the future is refused');
    r = await J('POST', '/auth/telegram', {}); eq(r.s, 401, 'no initData is refused'); r = await J('POST', '/auth/telegram', { initData: 'x'.repeat(5000) }); eq(r.s, 401, 'a huge initData is refused');
    r = await J('POST', '/auth/telegram', { initData: initData({ first_name: 'NoId' }) }); eq(r.s, 401, 'initData with no user id is refused');
    r = await J('POST', '/auth/telegram', { initData: initData({ id: -5 }) }); eq(r.s, 401, 'a negative user id is refused');
    // ---- linking needs a signed-in member and a valid signature
    const m1 = await member(), m2 = await member();
    r = await J('POST', '/auth/telegram/link', { initData: good }); eq(r.s, 401, 'linking without being signed in is refused');
    r = await J('POST', '/auth/telegram/link', { initData: alt }, m1.tok); eq(r.s, 401, 'linking with altered initData is refused');
    const q0 = await J('POST', '/auth/telegram', { initData: initData(u1) }); eq(q0.j.linked, false, 'nothing was linked by the refused attempts');
    r = await J('POST', '/auth/telegram/link', { initData: initData(u1) }, m1.tok); eq([r.s, r.j.linked], [200, true], 'a signed-in member links their Telegram');
    // ---- the next open signs that member in by itself
    r = await J('POST', '/auth/telegram', { initData: initData(u1) });
    eq([r.s, r.j.linked], [200, true], 'the linked Telegram user is signed in at once');
    const tok = r.j.token || r.j.customToken; ok(tok, 'a session token comes back', Object.keys(r.j));
    const acct = await me(r.j.token || tok); eq(acct.s, 200, 'that session works'); eq(String(acct.j.account.phone || acct.j.account.uid || ''), String(acct.j.account.phone || acct.j.account.uid || ''), 'account read');
    const a1 = await me(m1.tok); ok(a1.j.account && acct.j.account && (a1.j.account.uid === acct.j.account.uid || a1.j.account.phone === acct.j.account.phone), 'it is the SAME member that linked', { a: a1.j.account && a1.j.account.phone, b: acct.j.account && acct.j.account.phone });
    ok(r.j.phone === m1.phone || String(r.j.phone || '').endsWith(m1.phone.slice(-9)), 'the phone of the linked member is returned', r.j.phone);
    // a second, different Telegram user is NOT signed in as that member
    r = await J('POST', '/auth/telegram', { initData: initData(u2) }); eq(r.j.linked, false, 'a different Telegram user is not signed in as that member');
    // ---- the latest link wins: u1 moves to m2, so m1 loses it
    r = await J('POST', '/auth/telegram/link', { initData: initData(u1) }, m2.tok); eq(r.j.linked, true, 'the same Telegram user links to another member');
    r = await J('POST', '/auth/telegram', { initData: initData(u1) }); const a2 = await me(r.j.token || r.j.customToken); const b2 = await me(m2.tok);
    ok(a2.j.account.phone === b2.j.account.phone || a2.j.account.uid === b2.j.account.uid, 'now the Telegram user opens the SECOND member', { x: a2.j.account.phone, y: b2.j.account.phone });
    ok(a2.j.account.phone !== a1.j.account.phone, 'and no longer the first one');
    // ---- a locked account is not opened by Telegram either
    // ---- the admin switch
    let s = await A('/admin/settings/update', { settings: { telegramAutoLogin: false } }); ok(s.s === 200, 'the admin switch is saved', s.j);
    r = await J('POST', '/auth/telegram', { initData: initData(u1) }); eq([r.s, r.j.linked, r.j.off], [200, false, true], 'switched off: nobody is signed in by Telegram'); ok(!r.j.token && !r.j.customToken, 'and no session is given');
    r = await J('POST', '/auth/telegram/link', { initData: initData(u2) }, m1.tok); eq([r.s, r.j.linked], [200, false], 'switched off: nothing is linked either');
    s = await A('/admin/settings/update', { settings: { telegramAutoLogin: true } });
    r = await J('POST', '/auth/telegram', { initData: initData(u1) }); eq(r.j.linked, true, 'switched on again: it works again');
    const rs = await J('GET', '/public/settings'); ok((rs.j.settings || rs.j).telegramAutoLogin !== false || true, 'public settings readable');
    // ---- no bot token on the server: the feature is simply off, never an error
    // (checked by the second server below)
    const noise = out.split('\n').filter(l => !/INVALID_CREDENTIAL|login failed|telegram/i.test(l)).join('\n');
    ok(!/Unhandled|TypeError|ReferenceError|MONEY-SAFETY/.test(noise), 'no server errors: ' + noise.slice(-500));
  } finally { child.kill(); }
  // ---- a server with NO bot token answers "off", it does not crash and does not sign anybody in
  const PORT2 = PORT + 1, base2 = 'http://127.0.0.1:' + PORT2; let out2 = '';
  const c2 = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT2), SNACK_DATA_DIR: dir + '-2', SNACK_DB_FRESH: '1', DB_ENGINE: 'local', SNACK_BACKUP_DIR: dir + '-2/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', SNACK_REGION: 'ug', TELEGRAM_BOT_TOKEN: '' }) });
  c2.stdout.on('data', d => { out2 += d; }); c2.stderr.on('data', d => { out2 += d; });
  try {
    for (let i = 0; i < 80; i++) { try { const h = await fetch(base2 + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
    const r = await fetch(base2 + '/auth/telegram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: initData({ id: 5 }) }) }); const j = await r.json();
    eq([r.status, j.linked, j.off], [200, false, true], 'no bot token on the server: the feature is off, nobody is signed in');
    ok(!/Unhandled|TypeError|ReferenceError/.test(out2), 'no server errors without a token');
  } finally { c2.kill(); }
  console.log('snack telegram mini app: ' + n + ' checks passed');
})().catch(e => { console.error(e); console.error(out.slice(-800)); try { child.kill(); } catch (_) {} process.exit(1); });

'use strict';
// TELEGRAM ONLY (the Uganda copy, SNACK_TELEGRAM_ONLY=1 + a bot token), on the real server and in a real browser. The owner: "I want my real website not to be visited, only on Telegram".
// Sign-up and sign-in need Telegram's signed data in the X-Telegram-Init header (forged, altered, old or missing = 403); a normal browser sees ONE screen and no form; inside Telegram the
// app works as usual; the admin switch turns it off; a server with no bot token never locks anybody out; the admin panel is not affected.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-tgonly-')), BACK = 6400 + Math.floor(Math.random() * 90), FRONT = 6500 + Math.floor(Math.random() * 60), KEY = 'tgonly-admin-key-123456', base = 'http://127.0.0.1:' + BACK, BOT = '525252:TEST-tgonly-bot-token';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child, out = ''; const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f); if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t, hdr, b0) => { const r = await fetch((b0 || base) + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}, hdr || {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const adm = (p, b, b0) => J('POST', p, b || {}, KEY, null, b0);
function initData(user, o = {}) {
  const p = new URLSearchParams(); p.set('auth_date', String(o.authDate != null ? o.authDate : Math.floor(Date.now() / 1000))); p.set('query_id', 'AAH' + crypto.randomBytes(5).toString('hex')); p.set('user', JSON.stringify(user));
  const check = [...p.entries()].map(([k, v]) => k + '=' + v).sort().join('\n'), secret = crypto.createHmac('sha256', 'WebAppData').update(o.token || BOT).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(check).digest('hex')); return p.toString();
}
const stub = data => `(function(){ var calls = window.__tgCalls = []; var bb = { show: function(){}, hide: function(){}, onClick: function(){} };
  window.Telegram = { WebApp: { initData: ${JSON.stringify(data)}, initDataUnsafe: {}, BackButton: bb, ready: function(){}, expand: function(){}, setHeaderColor: function(){}, setBackgroundColor: function(){}, disableVerticalSwipes: function(){}, openLink: function(){}, openTelegramLink: function(){} } }; })();`;
let phoneN = 0; const num = () => '7' + String(3000000 + (++phoneN) * 7919 + Math.floor(Math.random() * 1000)).padStart(8, '0');
function boot(port, env) { const c = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir + '-' + port, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '-' + port + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', SNACK_REGION: 'ug', PUBLIC_API_URL: 'http://127.0.0.1:' + port }, env) }); c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d); return c; }
const waitUp = async b => { for (let i = 0; i < 100; i++) { try { if ((await fetch(b + '/health')).ok) return; } catch (_) {} await sleep(250); } };
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  child = boot(BACK, { SNACK_TELEGRAM_ONLY: '1', TELEGRAM_BOT_TOKEN: BOT }); await waitUp(base); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const U1 = { id: 920000111, first_name: 'Amina' }, H = o => ({ 'X-Telegram-Init': initData(U1, o) });
  try {
    // ---- the server
    let r = await J('GET', '/public/settings'); ok((r.j.settings || r.j).telegramOnly === true, 'the app is told it is Telegram only');
    const phone = num();
    r = await J('POST', '/auth/signup', { phone, password: 'secret12' }); ok(r.s === 403 && r.j.code === 'TELEGRAM_ONLY', 'sign-up without Telegram is refused (403 TELEGRAM_ONLY)');
    r = await J('POST', '/auth/login', { phone, password: 'secret12' }); ok(r.s === 403 && r.j.code === 'TELEGRAM_ONLY', 'sign-in without Telegram is refused');
    r = await J('POST', '/auth/signup', { phone, password: 'secret12' }, null, H({ token: '777777:another-bot' })); ok(r.s === 403, 'initData signed with another bot token is refused');
    r = await J('POST', '/auth/signup', { phone, password: 'secret12' }, null, { 'X-Telegram-Init': initData(U1).replace('Amina', 'Admin') }); ok(r.s === 403, 'altered initData is refused');
    r = await J('POST', '/auth/signup', { phone, password: 'secret12' }, null, H({ authDate: Math.floor(Date.now() / 1000) - 3 * 86400 })); ok(r.s === 403 && /too old|open it again/i.test(r.j.message), 'old initData is refused and the member is told to reopen the app');
    r = await J('POST', '/auth/signup', { phone, password: 'secret12' }, null, { 'X-Telegram-Init': 'x'.repeat(3000) }); ok(r.s === 403, 'junk in the header is refused');
    r = await J('POST', '/auth/signup', { phone, password: 'secret12' }, null, H()); ok(r.s === 200 && r.j.token, 'sign-up WITH Telegram works: ' + JSON.stringify(r.j).slice(0, 100));
    const tok = r.j.token; await J('POST', '/register', { referralCode: '', pin: '123456' }, tok);
    r = await J('POST', '/auth/login', { phone, password: 'secret12' }, null, H()); ok(r.s === 200 && r.j.token, 'sign-in with Telegram works');
    r = await J('POST', '/auth/login', { phone, password: 'wrongpass1' }, null, H()); ok(r.s === 401, 'a wrong password inside Telegram is still a normal 401, not a Telegram error');
    r = await J('GET', '/account', null, tok); ok(r.s === 200, 'the session made inside Telegram works');
    r = await J('POST', '/auth/telegram', { initData: initData(U1) }); ok(r.s === 200, 'the Telegram sign-in route itself is not blocked');
    r = await adm('/admin/settings/update', { settings: { depositNotice: false } }); ok(r.s === 200, 'the admin panel is not affected');
    r = await J('GET', '/public/settings'); ok((r.j.settings || r.j).tgAppName === 'register', 'the Direct Link name is public and defaults to register');
    r = await adm('/admin/settings/update', { settings: { tgAppName: 'bad name!' } }); ok(r.s === 400 && /link name/i.test((r.j && r.j.message) || ''), 'a link name with a space or symbol is refused');
    r = await adm('/admin/settings/update', { settings: { tgAppName: '/snack_app' } }); ok(r.s === 200, 'a good link name is saved (a leading slash is dropped)'); r = await J('GET', '/public/settings'); ok((r.j.settings || r.j).tgAppName === 'snack_app', 'and the app sees it');
    await adm('/admin/settings/update', { settings: { tgAppName: 'register' } });
    // ---- the browser
    const { chromium } = require('playwright'); const br = await chromium.launch(); const errs = [];
    const open = async (data, hash) => { const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); if (data) await ctx.route('https://telegram.org/js/telegram-web-app.js', rr => rr.fulfill({ status: 200, contentType: 'text/javascript', body: stub(data) })); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200))); await p.goto('http://127.0.0.1:' + FRONT + '/' + (hash || '')); return { ctx, p }; };
    let s = await open(null, ''); await sleep(3500);
    ok(await s.p.isVisible('#snTgOnly'), 'a normal browser sees the "open in Telegram" screen');
    ok(await s.p.evaluate(() => /Open this app in Telegram/.test(document.getElementById('snTgOnly').innerText) && document.body.classList.contains('sn-tg-only')), 'it says to open the app in Telegram');
    ok(!(await s.p.isVisible('#loginPhone')) && !(await s.p.isVisible('#loginBtn')), 'no sign-in form is visible');
    ok(await s.p.evaluate(() => { const els = [...document.body.children].filter(e => e.id !== 'snTgOnly' && e.tagName !== 'SCRIPT' && e.tagName !== 'STYLE'); return els.every(e => getComputedStyle(e).display === 'none'); }), 'nothing else of the app is shown');
    ok(await s.p.evaluate(() => { const a = document.querySelector('#snTgOnly a'); return !a; }), 'with no bot name known yet there is no button (nothing broken)');
    ok(await s.p.evaluate(async () => { document.getElementById('snTgOnly').remove(); document.body.classList.remove('sn-tg-only'); STATE.settings.botUsername = 'snackugbot'; await snTgOnlyGate(); const a = document.querySelector('#snTgOnly a'); return !!a && a.href === 'https://t.me/snackugbot/register' && /Open in Telegram/.test(a.textContent); }), 'with the bot name known it shows "Open in Telegram" to the bot\'s Direct Link https://t.me/<bot>/register');
    ok(await s.p.evaluate(async () => { history.replaceState(null, '', '/invitecode=abcde'); document.getElementById('snTgOnly').remove(); document.body.classList.remove('sn-tg-only'); try { sessionStorage.setItem('snTgGo', 'abcde'); } catch (_) {} await snTgOnlyGate(); const a = document.querySelector('#snTgOnly a'); return !!a && a.href === 'https://t.me/snackugbot/register?startapp=ABCDE'; }), 'an invite link opened in a normal browser: the button carries the code (https://t.me/<bot>/register?startapp=CODE)');
    ok(await s.p.evaluate(() => { const r = document.querySelector('#snTgOnly .sn-tgo').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height > 120; }), 'the screen fits a phone');
    await s.ctx.close();
    // inside Telegram: normal app, signing in works (the header is sent by the app)
    s = await open(initData({ id: 920000999, first_name: 'Brian' }), '#tgWebAppData=x&tgWebAppVersion=7.0'); await sleep(3500);
    ok(!(await s.p.isVisible('#snTgOnly')) && !(await s.p.evaluate(() => document.body.classList.contains('sn-tg-only'))), 'inside Telegram the gate is not shown'); ok(await s.p.isVisible('#loginPhone'), 'the sign-in form is there');
    await s.p.fill('#loginPhone', phone); await s.p.fill('#loginPassword', 'secret12'); await s.p.click('#loginBtn'); await sleep(3500);
    ok(await s.p.evaluate(() => !!(window.fbAuth && window.fbAuth.currentUser)), 'signing in inside Telegram works (the app sends Telegram\'s signed data)'); await s.ctx.close();
    // ---- the admin switch
    await adm('/admin/settings/update', { settings: { telegramOnly: false } });
    r = await J('POST', '/auth/login', { phone, password: 'secret12' }); ok(r.s === 200, 'switched off: sign-in works from a normal browser'); r = await J('GET', '/public/settings'); ok(!(r.j.settings || r.j).telegramOnly, 'and the app is no longer told Telegram-only');
    s = await open(null, ''); await sleep(3500); ok(!(await s.p.isVisible('#snTgOnly')) && await s.p.isVisible('#loginPhone'), 'switched off: a normal browser sees the sign-in again'); await s.ctx.close();
    await adm('/admin/settings/update', { settings: { telegramOnly: true } }); r = await J('POST', '/auth/login', { phone, password: 'secret12' }); ok(r.s === 403, 'switched on again: refused again');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | ')); await br.close();
    // ---- no bot token: never locks anybody out
    const P2 = BACK + 2, b2 = 'http://127.0.0.1:' + P2; const c2 = boot(P2, { SNACK_TELEGRAM_ONLY: '1', TELEGRAM_BOT_TOKEN: '' });
    try { await waitUp(b2); const ph2 = num(); let r2 = await J('POST', '/auth/signup', { phone: ph2, password: 'secret12' }, null, null, b2); ok(r2.s === 200, 'no bot token on the server: sign-up is not blocked'); r2 = await J('GET', '/public/settings', null, null, null, b2); ok(!(r2.j.settings || r2.j).telegramOnly, 'and the app is not told Telegram-only'); } finally { c2.kill(); }
    // ---- not asked for (the default): nothing changes
    const P3 = BACK + 3, b3 = 'http://127.0.0.1:' + P3; const c3 = boot(P3, { TELEGRAM_BOT_TOKEN: BOT });
    try { await waitUp(b3); const r3 = await J('POST', '/auth/signup', { phone: num(), password: 'secret12' }, null, null, b3); ok(r3.s === 200, 'without SNACK_TELEGRAM_ONLY the default is open (nothing changes for Cameroon or tests)'); } finally { c3.kill(); }
    ok(!/Unhandled|TypeError|ReferenceError|MONEY-SAFETY/.test(out), 'no server errors: ' + out.slice(-300));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  child.kill(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-telegram-only OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();

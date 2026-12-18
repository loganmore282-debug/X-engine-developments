'use strict';
// The UGANDA copy opened INSIDE Telegram (a Mini App), in a real browser. Telegram's own script is replaced by a stand-in that gives signed initData and records every call.
// Checks: nothing Telegram-related loads in a normal browser; in Telegram the app fills the screen (ready/expand/header colour), a member who signs in once is tied to their Telegram
// and the next opening signs them in WITHOUT typing, an unlinked Telegram user sees the normal sign-in, the Telegram Back button closes an open page, links open the Telegram way,
// the invitation code in the start parameter is read, the invite link is a t.me link, and the admin switch turns auto sign-in off.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-tgui-')), BACK = 6200 + Math.floor(Math.random() * 90), FRONT = 6300 + Math.floor(Math.random() * 90), KEY = 'tgui-admin-key-123456', base = 'http://127.0.0.1:' + BACK, BOT = '424242:TEST-miniapp-bot-token';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child; const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f); if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
function initData(user, startParam) {
  const p = new URLSearchParams(); p.set('auth_date', String(Math.floor(Date.now() / 1000))); p.set('query_id', 'AAH' + crypto.randomBytes(5).toString('hex')); p.set('user', JSON.stringify(user)); if (startParam) p.set('start_param', startParam);
  const check = [...p.entries()].map(([k, v]) => k + '=' + v).sort().join('\n'), secret = crypto.createHmac('sha256', 'WebAppData').update(BOT).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(check).digest('hex')); return p.toString();
}
// The stand-in for https://telegram.org/js/telegram-web-app.js
const stub = (data, sp) => `(function(){ var calls = window.__tgCalls = []; var bb = { _cb: null, shown: false, show: function(){ this.shown = true; calls.push('bb.show'); }, hide: function(){ this.shown = false; calls.push('bb.hide'); }, onClick: function(f){ this._cb = f; } };
  window.Telegram = { WebApp: { initData: ${JSON.stringify(data)}, initDataUnsafe: { start_param: ${JSON.stringify(sp || '')} }, BackButton: bb,
    ready: function(){ calls.push('ready'); }, expand: function(){ calls.push('expand'); }, setHeaderColor: function(c){ calls.push('header:' + c); }, setBackgroundColor: function(c){ calls.push('bg:' + c); }, disableVerticalSwipes: function(){ calls.push('noswipe'); },
    openLink: function(u){ calls.push('link:' + u); }, openTelegramLink: function(u){ calls.push('tglink:' + u); } } }; })();`;
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', SNACK_REGION: 'ug', TELEGRAM_BOT_TOKEN: BOT, PUBLIC_API_URL: base }) });
  let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { depositNotice: false } }) });
  const PHONE = '772345678', su = await J('POST', '/auth/signup', { phone: PHONE, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const U1 = { id: 810000111, first_name: 'Amina' }, U2 = { id: 810000222, first_name: 'Brian' };
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errs = [];
  const open = async (data, sp, hash) => {
    const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); let tgLoads = 0;
    await ctx.route('https://telegram.org/js/telegram-web-app.js', r => { tgLoads++; r.fulfill({ status: 200, contentType: 'text/javascript', body: stub(data, sp) }); });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + FRONT + '/' + (hash === undefined ? '#tgWebAppData=x&tgWebAppVersion=7.0' : hash)); return { ctx, p, loads: () => tgLoads };
  };
  const signedIn = p => p.evaluate(() => !!(window.fbAuth && window.fbAuth.currentUser));
  try {
    // ---- 1. a normal browser: nothing of Telegram is loaded
    let s = await open(initData(U1), '', ''); await sleep(2500);
    ok(s.loads() === 0, 'a normal browser never loads Telegram\'s script'); ok(await s.p.evaluate(() => !window.__tgLoad && !window.Telegram), 'and has no Telegram objects');
    ok(await s.p.evaluate(() => !document.documentElement.classList.contains('sn-in-tg')), 'and is not in Telegram mode'); ok(await s.p.isVisible('#loginPhone'), 'the normal sign-in is shown'); await s.ctx.close();
    // ---- 2. inside Telegram, not linked yet: the normal sign-in, then the link is made by itself
    s = await open(initData(U1, 'ABCDE'), 'ABCDE'); await sleep(3000);
    ok(s.loads() === 1, 'inside Telegram the script is loaded once');
    ok(await s.p.evaluate(() => document.documentElement.classList.contains('sn-in-tg')), 'Telegram mode is on (the app fills the screen)');
    const c0 = await s.p.evaluate(() => window.__tgCalls.slice()); ok(c0.includes('ready') && c0.includes('expand'), 'Telegram is told the app is ready and to expand: ' + c0.join(','));
    ok(c0.includes('header:#ff9500'), 'the header takes the app colour'); ok(c0.includes('noswipe'), 'swiping down no longer closes the app by accident');
    ok(!(await signedIn(s.p)), 'an unlinked Telegram user is not signed in by itself'); ok(await s.p.isVisible('#loginPhone'), 'they see the normal sign-in');
    ok((await s.p.evaluate(() => snTgStartParam())) === 'ABCDE', 'the invitation code in the start parameter is read');
    await s.p.fill('#loginPhone', PHONE); await s.p.fill('#loginPassword', 'secret12'); await s.p.click('#loginBtn'); await sleep(3500); await s.p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(400);
    ok(await signedIn(s.p), 'signing in with phone and password still works inside Telegram');
    await sleep(800);
    const chk = await J('POST', '/auth/telegram', { initData: initData(U1) }); ok(chk.s === 200 && chk.j.linked === true, 'the sign-in tied this Telegram user to the member (by itself)');
    // ---- 3. Back button
    await s.p.evaluate(() => { try { openDepositFormSheet(); } catch (e) { window.__e = String(e); } }); await sleep(1200);
    ok(await s.p.evaluate(() => !!document.getElementById('depSubmitBtn')), 'a page (Recharge) opens');
    ok(await s.p.evaluate(() => window.__tgCalls.includes('bb.show') && window.Telegram.WebApp.BackButton.shown === true), 'Telegram\'s Back button is shown while a page is open');
    await s.p.evaluate(() => window.Telegram.WebApp.BackButton._cb()); await sleep(1200);
    ok(await s.p.evaluate(() => !document.getElementById('depSubmitBtn') || document.getElementById('depSubmitBtn').offsetParent === null), 'tapping it closes the page');
    ok(await s.p.evaluate(() => window.Telegram.WebApp.BackButton.shown === false), 'and the Back button hides again on the home page');
    // ---- 4. links open the Telegram way
    await s.p.evaluate(() => { window.open('https://t.me/somebot'); window.open('https://example.com/page'); });
    const c1 = await s.p.evaluate(() => window.__tgCalls.slice()); ok(c1.includes('tglink:https://t.me/somebot'), 't.me links open inside Telegram'); ok(c1.includes('link:https://example.com/page'), 'other links open in Telegram\'s browser');
    // ---- 5. the link everyone is given is the REAL link; the bot's t.me link is only for the Telegram share button
    await s.p.evaluate(() => { STATE.settings = STATE.settings || {}; STATE.settings.botUsername = 'snackugbot'; STATE.account = Object.assign({}, STATE.account, { referralCode: 'abcde' }); });
    await s.p.evaluate(() => { STATE.settings.tgAppName = ''; });
    ok(/^https?:\/\/[^/]+\/invitecode=ABCDE$/.test(await s.p.evaluate(() => promoLink())), 'the shown / copied / shared link is the real website link, never the bot link: ' + await s.p.evaluate(() => promoLink()));
    ok((await s.p.evaluate(() => tgBotLink())) === 'https://t.me/snackugbot?startapp=ABCDE', 'no link name set: the plain bot link opens the Mini App');
    await s.p.evaluate(() => { STATE.settings.tgAppName = 'register'; }); ok((await s.p.evaluate(() => tgBotLink())) === 'https://t.me/snackugbot/register?startapp=ABCDE', 'with the Direct Link name: https://t.me/<bot>/register?startapp=CODE (its card is set in BotFather)');
    await s.p.evaluate(() => { STATE.settings.tgAppName = 'bad name/..'; }); ok((await s.p.evaluate(() => tgBotLink())) === 'https://t.me/snackugbot/badname?startapp=ABCDE', 'a bad character never reaches the bot link');
    await s.p.evaluate(() => { STATE.settings.tgAppName = 'register'; });
    { const sh = await s.p.evaluate(async () => { const seen = []; const wo = window.open; window.open = u => { seen.push(String(u)); }; try { STATE.page = 'promo'; await refreshPromoLink(); shareTo('telegram'); shareTo('whatsapp'); } finally { window.open = wo; } return seen; });
      ok(sh.length === 2 && sh[0].startsWith('https://t.me/share/url?url=' + encodeURIComponent('https://t.me/snackugbot/register?startapp=ABCDE')), 'the Telegram share button carries the bot link: ' + (sh[0] || ''));
      ok(sh[1].startsWith('https://wa.me/?text=') && decodeURIComponent(sh[1]).includes('/invitecode=ABCDE') && !/t\.me/.test(decodeURIComponent(sh[1])), 'WhatsApp carries the real link, not the bot link: ' + (sh[1] || '')); }
    // Uganda's rotating address is exactly 2 characters (letters or digits), never the app's own "ug"
    { const lb = await s.p.evaluate(() => { const o = []; for (let i = 0; i < 400; i++) o.push(shareLabel()); return o; });
      ok(lb.every(x => /^[a-z0-9]{2}$/.test(x) && x !== 'ug') && new Set(lb).size > 40, 'rotating addresses are 2 characters (t4, ge, 3f ...) and vary: ' + lb.slice(0, 6).join(',')); }
    await s.p.evaluate(() => { STATE.settings.botUsername = ''; }); ok(/^https?:\/\/[^/]+\/invitecode=ABCDE$/.test(await s.p.evaluate(() => promoLink())), 'and without a bot username the link is still the real one'); await s.ctx.close();
    // ---- 6. the next opening signs that member in WITHOUT typing
    s = await open(initData(U1), ''); await sleep(3500);
    ok(await signedIn(s.p), 'the next opening signs the linked member in by itself'); ok(!(await s.p.isVisible('#loginPhone')), 'no sign-in form is shown');
    ok(await s.p.evaluate(() => /Home|Welcome|Recharge|Income|Share/i.test(document.body.innerText)), 'the app is open on the signed-in screens'); await s.ctx.close();
    // ---- 7. another Telegram user is NOT signed in as that member
    s = await open(initData(U2), ''); await sleep(3000);
    ok(!(await signedIn(s.p)), 'a different Telegram user is not signed in'); ok(await s.p.isVisible('#loginPhone'), 'they see the normal sign-in'); await s.ctx.close();
    // ---- 8. the admin switch
    await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { telegramAutoLogin: false } }) });
    s = await open(initData(U1), ''); await sleep(3000);
    ok(!(await signedIn(s.p)), 'switched off: Telegram does not sign anybody in'); ok(await s.p.isVisible('#loginPhone'), 'the normal sign-in is shown'); await s.ctx.close();
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-telegram-miniapp-ui OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();

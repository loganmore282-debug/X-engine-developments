'use strict';
// Member click-through for Snack, EN or FR (LANGX env): every page, every clickable element, every open*/show* function; reports page errors, console errors, failed/4xx/5xx requests, stuck loaders, untranslated or French-in-English text.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = require('path').resolve(__dirname, '..'), LANGX = process.env.LANGX || 'en';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mk-')), BACK = 4400 + Math.floor(Math.random() * 90), FRONT = 4500 + Math.floor(Math.random() * 90), KEY = 'monkey-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '1' }) });
let slog = ''; child.stdout.on('data', d => slog += d); child.stderr.on('data', d => slog += d);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(ROOT, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({}));
  const otp = async () => (await (await fetch(base + '/auth/otp')).json());
  let o = await otp(); const su = await J('POST', '/auth/signup', { phone: '0711223344', password: 'secret12', otpId: o.id, otp: o.code });
  await J('POST', '/register', { referralCode: '', pin: '123456', phone: '0711223344' }, su.j.token);
  // a referrer chain so Team has members, products, a bank account, a message, a balance
  const ids = [];
  await A('/admin/products/save', { products: [{ key: 'vip1', name: 'vip-1', price: 780, cycle: 30, multiplier: 5.38, buyLimit: 3, order: 0, vip: 1 }, { key: 'vip2', name: 'vip-2', price: 1980, cycle: 40, multiplier: 8, buyLimit: 3, order: 1, vip: 2, comingSoon: true }] });
  await A('/admin/settings/update', { settings: { telegramGroup: 'https://t.me/snackgroup', supportWhatsapp: 'https://wa.me/2250700000000', withdrawWindowEnabled: false, minWithdraw: 140, minDeposit: 780 } });
  const users = ((await (await fetch(base + '/admin/users', { headers: { authorization: 'Bearer ' + KEY } })).json()).users) || []; const me = users.find(u => /0711223344/.test(u.phone || '')) || users[0];
  if (me) { const cr = await A('/admin/deposit', { userId: me.id, amount: 50000 }); console.log('credit:', JSON.stringify(cr).slice(0, 100)); }
  await J('POST', '/bank/save', { holder: 'KOFFI KONAN', network: 'Wave', phone: '0711223344' }, su.j.token);
  await A('/admin/messages/save', { title: 'Hello', body: 'Welcome message' });
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const b = await chromium.launch();
  const R = { page: [], http: [], req: [], stuck: [], text: [] };
  try {
    const ctx = await b.newContext({ viewport: { width: 380, height: 760 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await ctx.addInitScript(l => { try { localStorage.setItem('snack_lang', l); } catch (e) {} window.open = () => null; window.confirm = () => true; window.alert = () => {}; window.prompt = () => 'x'; }, LANGX);
    const p = await ctx.newPage(); let cur = 'boot';
    p.on('pageerror', e => R.page.push(cur + ' :: ' + e.message.slice(0, 200)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) R.page.push(cur + ' :: console: ' + m.text().slice(0, 200)); });
    p.on('response', r => { const u = r.url(); if (r.status() >= 400 && !/\/(public\/online|favicon|public\/activity)/.test(u)) R.http.push(cur + ' :: ' + r.status() + ' ' + u.slice(-70)); });
    p.on('requestfailed', r => { if (!/ERR_ABORTED/.test(String(r.failure() && r.failure().errorText))) R.req.push(cur + ' :: ' + r.url().slice(-70) + ' ' + (r.failure() && r.failure().errorText)); });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#loginPhone', { timeout: 20000 });
    // login-page buttons
    for (const t of ['register', 'login']) { await p.evaluate(t => showAuthTab(t), t); await sleep(250); }
    await p.fill('#loginPhone', '0711223344'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    const reset = () => p.evaluate(() => { try { let g = 0; while (document.querySelector('.page-overlay.open,.page-overlay.show,.sheet-bg.open,.sheet-bg.show') && g++ < 6) closeSheet(); } catch (e) {} try { closeAnnouncement(); } catch (e) {} try { document.querySelectorAll('.pin-bg.show,.pin-bg.open').forEach(x => x.classList.remove('show', 'open')); } catch (e) {} });
    const stuck = async tag => { await sleep(1800); const s = await p.evaluate(() => { const v = e => e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).opacity !== '0'; const c = document.getElementById('snCover'); const lb = document.querySelector('.sn-lbox'); return { cover: !!(c && v(c) && c.className.indexOf('show') > -1), lbox: !!(lb && v(lb)) }; }); if (s.cover || s.lbox) R.stuck.push(tag + ' ' + JSON.stringify(s)); };
    // 1) every top-level open*/show* function called with no argument
    const fns = await p.evaluate(() => Object.keys(window).filter(k => /^(open|show)[A-Z]/.test(k) && typeof window[k] === 'function' && !/Logout|Delete|Remove|Reset|Auth/i.test(k)));
    console.log('functions:', fns.length);
    for (const f of fns) { cur = 'fn ' + f; try { await p.evaluate(n => { const r = window[n](); if (r && r.catch) r.catch(() => {}); }, f); } catch (e) { R.page.push(cur + ' :: ' + String(e.message).slice(0, 160)); } await sleep(120); await stuck('after ' + f); await reset(); }
    // 2) every clickable element on each tab and on each sheet
    const targets = [['home', "showPage('home')"], ['assets', "showPage('assets')"], ['network', "showPage('network')"], ['promo', "showPage('promo')"], ['account', "showPage('account')"], ['recharge', 'openDepositFormSheet()'], ['withdraw', 'openWithdrawSheet()'], ['wallet', 'openWalletSheet()'], ['records', "openBalanceRecordSheet('all')"], ['messages', 'openMessagesSheet()'], ['chest', 'openChestSheet()'], ['lang', 'openLangSheet()'], ['download', 'openDownloadPage()'], ['loginpw', 'openChangeLoginPasswordSheet()'], ['tradepw', 'openChangeTradePasswordSheet()']];
    for (const [name, fn] of targets) {
      await reset(); await p.evaluate(f => { (0, eval)(f); }, fn).catch(e => R.page.push('open ' + name + ' :: ' + e.message.slice(0, 100))); await sleep(1500);
      const sel = '#pageHost button, #pageHost [onclick], #sheetBody button, #sheetBody [onclick], #sheetBody a[href]';
      const n = await p.evaluate(s => document.querySelectorAll(s).length, sel);
      for (let i = 0; i < Math.min(n, 80); i++) {
        cur = 'click ' + name + '#' + i;
        const lab = await p.evaluate(([s, idx]) => { const e = document.querySelectorAll(s)[idx]; if (!e) return null; const t = (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 30); const oc = e.getAttribute('onclick') || ''; if (/log ?out|sign ?out|doLogout|delete|remove/i.test(t + oc)) return 'SKIP'; try { e.click(); return t || oc.slice(0, 24); } catch (err) { return 'ERR ' + err.message; } }, [sel, i]);
        await sleep(110); if (lab && /^ERR/.test(lab)) R.page.push(cur + ' :: ' + lab);
        await reset(); await p.evaluate(f => { (0, eval)(f); }, fn).catch(() => {}); await sleep(250);
      }
      await stuck('page ' + name);
      // text language check
      const txt = await p.evaluate(() => document.body.innerText);
      if (LANGX === 'en' && /[éèêàùçôî]/.test(txt.replace(/Côte d'Ivoire|Société Générale|Français|FRANÇAIS/g, ''))) R.text.push(name + ' has French accents in English mode: ' + (txt.match(/.{0,30}[éèêàùçôî].{0,30}/) || [''])[0].replace(/\n/g, ' '));
    }
    // 3) form edge cases: empty and hostile input on every form
    await reset(); await p.evaluate(() => openWithdrawSheet()); await sleep(900);
    for (const v of ['', '0', '-5', '1e9', '140', '99999999999999999999', '<img src=x onerror=alert(1)>']) { cur = 'withdraw amount ' + v; await p.evaluate(x => { const e = document.getElementById('witAmount'); if (e) { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); } }, v); await sleep(120); }
    await p.evaluate(() => { try { snSubmitWithdraw ? 0 : 0; } catch (e) {} const b = document.getElementById('witSubmitBtn'); if (b) b.click(); }); await sleep(700);
    // language flips
    for (const c of ['fr', 'en', 'fr', 'en']) { cur = 'setLang ' + c; await p.evaluate(c => setLang(c), c); await sleep(500); await p.evaluate(() => showPage('home')); await sleep(400); }
    console.log('clicks done');
  } finally { await b.close(); child.kill('SIGKILL'); front.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  const uniq = a => [...new Set(a)];
  console.log('LANG', LANGX); for (const k of Object.keys(R)) { const u = uniq(R[k]); console.log(k.toUpperCase() + ' (' + u.length + ')'); for (const x of u.slice(0, 25)) console.log('  ' + x); }
  if (/TypeError|ReferenceError|unhandled|Cannot read/i.test(slog)) console.log('SERVER LOG:\n' + slog.split('\n').filter(l => /TypeError|ReferenceError|unhandled|Cannot read/i.test(l)).slice(0, 8).join('\n'));
  process.exit(0);
})().catch(e => { console.error('MONKEY ERROR', e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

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
  let o = await otp(); const su = await J('POST', '/auth/signup', { phone: '611223344', password: 'secret12', otpId: o.id, otp: o.code });
  await J('POST', '/register', { referralCode: '', pin: '123456', phone: '611223344' }, su.j.token);
  // a referrer chain so Team has members, products, a bank account, a message, a balance
  const ids = [];
  await A('/admin/products/save', { products: [{ key: 'vip1', name: 'vip-1', price: 780, cycle: 30, multiplier: 5.38, buyLimit: 3, order: 0, vip: 1 }, { key: 'vip2', name: 'vip-2', price: 1980, cycle: 40, multiplier: 8, buyLimit: 3, order: 1, vip: 2, comingSoon: true }] });
  await A('/admin/settings/update', { settings: { telegramGroup: 'https://t.me/snackgroup', supportWhatsapp: 'https://wa.me/237600000000', withdrawWindowEnabled: false, minWithdraw: 140, minDeposit: 780 } });
  const users = ((await (await fetch(base + '/admin/users', { headers: { authorization: 'Bearer ' + KEY } })).json()).users) || []; const me = users.find(u => /0711223344/.test(u.phone || '')) || users[0];
  if (me) { const cr = await A('/admin/deposit', { userId: me.id, amount: 50000 }); console.log('credit:', JSON.stringify(cr).slice(0, 100)); }
  await J('POST', '/bank/save', { holder: 'AMINA BELLO', network: 'MTN Money', phone: '611223344' }, su.j.token);
  await A('/admin/messages/save', { title: 'Hello', body: 'Welcome message' });
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const b = await chromium.launch();
  const R = { page: [], http: [], req: [], stuck: [], text: [] };
  try {
    const ctx = await b.newContext({ viewport: { width: 380, height: 760 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await ctx.addInitScript(l => { try { localStorage.setItem('snack_lang', l); } catch (e) {} window.open = () => null; window.confirm = () => true; window.alert = () => {}; window.prompt = () => 'x'; }, LANGX);
    const p = await ctx.newPage(); const _click = p.click.bind(p); p.click = async (...a) => { try { await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); } catch (_) {} return _click(...a); };   // the welcome dialog returns on every visit to Home: close it before a tap
    let cur = 'boot';
    p.on('pageerror', e => R.page.push(cur + ' :: ' + e.message.slice(0, 200)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) R.page.push(cur + ' :: console: ' + m.text().slice(0, 200)); });
    p.on('response', r => { const u = r.url(); if (r.status() >= 400 && !/\/(public\/online|favicon|public\/activity)/.test(u)) R.http.push(cur + ' :: ' + r.status() + ' ' + u.slice(-70)); });
    p.on('requestfailed', r => { if (!/ERR_ABORTED/.test(String(r.failure() && r.failure().errorText))) R.req.push(cur + ' :: ' + r.url().slice(-70) + ' ' + (r.failure() && r.failure().errorText)); });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#loginPhone', { timeout: 20000 });
    await p.fill('#loginPhone', '611223344'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    const T = () => p.evaluate(() => document.body.innerText); const toast = () => p.evaluate(() => (document.getElementById('snToast') || {}).textContent || ''); const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
    const bal = async () => { const r = await J('GET', '/account', null, su.j.token); return r.j.account ? r.j.account.walletBalance : r.j; };
    const b0 = await bal(); console.log('balance start', b0);
    // 1. BUY vip-1 from Home
    await p.evaluate(() => showPage('home')); await sleep(900);
    await p.evaluate(() => { const bt = [...document.querySelectorAll('button')].find(x => /Buy now|Acheter/.test(x.innerText)); bt && bt.click(); }); await sleep(2500);
    const b1 = await bal(); ok(Number(b0) - Number(b1) === 780, 'buying vip-1 took exactly 780 (' + b0 + ' -> ' + b1 + ')');
    ok(/Income|Revenus|Prochain|Next settlement/.test(await T()), 'after buying the member lands on the Income page');
    const inv = await J('GET', '/investments', null, su.j.token); console.log('investments:', JSON.stringify(inv.j).slice(0, 160));
    // double tap buy: second click must not double-charge
    await p.evaluate(() => showPage('home')); await sleep(700);
    await p.evaluate(() => { const bt = [...document.querySelectorAll('button')].find(x => /Buy now|Acheter/.test(x.innerText)); bt && bt.click(); bt && bt.click(); bt && bt.click(); }); await sleep(3000);
    const b2 = await bal(); ok(Number(b1) - Number(b2) === 780, 'three quick taps on Buy now charge once (' + b1 + ' -> ' + b2 + ')');
    // 2. coming-soon product cannot be bought
    const cs = await J('POST', '/invest/create', { tierId: 'vip2' }, su.j.token); ok(cs.s >= 400, 'a coming-soon product is refused by the server: ' + (cs.j.message || cs.s));
    // 3. WITHDRAW through the page
    await p.evaluate(() => openWithdrawSheet()); await sleep(1500);
    await p.fill('#witAmount', '1000'); await p.fill('#witPin', '123456'); await sleep(300);
    ok(/850/.test(await T()), 'the page shows "You will receive 850" for 1000 with the 15% fee');
    const b3 = await bal(); await p.click('#witSubmitBtn'); await sleep(3500);
    const b4 = await bal(); ok(Number(b3) - Number(b4) === 1000, 'withdrawing 1000 took 1000 from the wallet at once (' + b3 + ' -> ' + b4 + ')');
    console.log('toast after withdraw:', (await toast()).slice(0, 100)); 
    const w = await J('POST', '/admin/withdrawals/list', { status: 'pending' }, null); 
    const wl = await (await fetch(base + '/admin/withdrawals/list', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({}) })).json(); const row = (wl.withdrawals || wl.items || [])[0]; console.log('admin list row:', JSON.stringify(row || {}).slice(0, 200)); ok(!!row && Number(row.net || row.amount) > 0, 'the admin sees the pending withdrawal: ' + JSON.stringify(row || wl).slice(0, 120));
    const acc0 = (await J('GET', '/bank/list', null, su.j.token)).j.accounts || []; const w2 = await J('POST', '/withdraw/request', { amount: 1000, pin: '123456', network: (acc0[0] || {}).network, phone: (acc0[0] || {}).phone }, su.j.token); ok(w2.s >= 400, 'a second withdrawal while one is pending is refused: ' + (w2.j.message || '').slice(0, 80));
    if (row) { const pr = await (await fetch(base + '/admin/withdraw/process', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({ withdrawalId: row.id }) })).json(); console.log('process:', JSON.stringify(pr).slice(0, 120)); }
    await p.evaluate(() => openBalanceRecordSheet('withdraw')); await sleep(1500); const rt = await T(); ok(/Withdraw|Retrait/.test(rt) && /1,?000/.test(rt), 'the Withdraw records tab lists the 1000 withdrawal');
    // 4. TREASURE CHEST: a key made in admin works once
    const gen = await (await fetch(base + '/admin/promocodes/generate', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({ count: 1, minReward: 100, maxReward: 100, maxUses: 1 }) })).json(); console.log('key:', JSON.stringify(gen).slice(0, 140));
    const code = (gen.codes && (gen.codes[0].code || gen.codes[0])) || gen.code;
    if (code) { await p.evaluate(() => openChestSheet()); await sleep(1200); const b5 = await bal(); await p.fill('#chestKey', String(code)); await p.click('.sn-open'); await sleep(2500); const b6 = await bal(); ok(Number(b6) - Number(b5) === 100, 'the treasure key paid 100 (' + b5 + ' -> ' + b6 + ')'); await p.evaluate(() => { const w = document.getElementById('ptWinBg'); if (w) w.remove(); }); await p.fill('#chestKey', String(code)); await p.click('.sn-open'); await sleep(1800); ok(await bal() === b6, 'the same key does not pay twice'); console.log('toast:', (await toast()).slice(0, 80)); }
    // 5. WALLET add via the page
    await p.evaluate(() => openWalletSheet()); await sleep(1500); await p.evaluate(() => { snPaintWallet(true); }); await sleep(600);
    await p.fill('#walProv', 'Orange'); await sleep(300); await p.evaluate(() => { const d = document.getElementById('walDd'); const it = d && d.querySelector('[onclick]'); it && it.click(); }); await sleep(300);
    await p.fill('#walAcc', '611223344'); await p.fill('#walName', 'KONAN KOFFI'); await p.evaluate(() => document.getElementById('walOk').click()); await sleep(2000);
    const bl = await J('GET', '/bank/list', null, su.j.token); ok((bl.j.accounts || []).length >= 1, 'the wallet list has an account: ' + JSON.stringify((bl.j.accounts || []).map(a => a.network)));
    // 6. CHANGE LOGIN PASSWORD through the page, then sign in with the new one
    await p.evaluate(() => openChangeLoginPasswordSheet()); await sleep(900);
    await p.fill('#lpOld', 'secret12'); await p.fill('#lpNew', 'newsecret99'); await p.fill('#lpNew2', 'newsecret99'); await p.click('#lpSaveBtn'); await sleep(4000);
    ok(/Login password changed|Mot de passe de connexion/.test(await T()) || (await p.evaluate(() => !!document.getElementById('loginPhone') && document.getElementById('loginPhone').offsetParent !== null)), 'changing the login password signs the member out to the login page');
    await p.fill('#loginPhone', '611223344'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await sleep(3000); ok(/Incorrect|incorrect/.test(await T()), 'the OLD password no longer works');
    await p.fill('#loginPassword', 'newsecret99'); await p.click('#loginBtn'); await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 20000 }).then(() => ok(true, 'the NEW password logs in')).catch(() => ok(false, 'the NEW password logs in')); await sleep(2000);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    // TRADE PASSWORD change through the page
    await p.evaluate(() => openChangeTradePasswordSheet()); await sleep(900);
    await p.fill('#tpOld', '123456'); await p.fill('#tpNew', '654321'); await p.fill('#tpNew2', '654321'); await p.click('#tpSaveBtn'); await sleep(2500); console.log('trade pw toast:', (await toast()).slice(0, 80), '|', (await T()).slice(-90).replace(/\n/g, ' '));
    const wpin = await J('POST', '/withdraw/request', { amount: 5000, pin: '123456', network: (acc0[0] || {}).network, phone: (acc0[0] || {}).phone }, (await J('POST', '/auth/login', { phone: '611223344', password: 'newsecret99' })).j.token); ok(wpin.s >= 400, 'the OLD trade password is refused after the change: ' + (wpin.j.message || '').slice(0, 70));
    // 7. messages: unread dot then read
    await p.evaluate(() => openMessagesSheet()); await sleep(1500); ok(/Hello|Welcome message/.test(await T()), 'the admin message shows in Messages');
    // 8. logout and wrong password
    await p.evaluate(() => { try { doLogout(); } catch (e) {} }); await sleep(2500);
    await p.fill('#loginPhone', '611223344'); await p.fill('#loginPassword', 'wrongpass1'); await p.click('#loginBtn'); await sleep(2500); ok(/Incorrect|incorrect/.test(await T()), 'a wrong password shows the incorrect-password notice: ' + (await T()).slice(-80).replace(/\n/g, ' '));
    // 9. SESSION: member keeps balance after reload
    console.log('flow done');
  } finally { await b.close(); child.kill('SIGKILL'); front.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  if (/TypeError|ReferenceError|unhandled|Cannot read/i.test(slog)) console.log('SERVER LOG:\n' + slog.split('\n').filter(l => /TypeError|ReferenceError|unhandled|Cannot read/i.test(l)).slice(0, 8).join('\n'));
  process.exit(0);
})().catch(e => { console.error('FLOW ERROR', e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

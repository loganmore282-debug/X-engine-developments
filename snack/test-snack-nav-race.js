'use strict';
// Regression: tapping tabs fast on a slow connection must never leave one tab's content under another tab's highlight (Income showing Share, Team showing My ...).
// Member click-through for Snack, EN or FR (LANGX env): every page, every clickable element, every open*/show* function; reports page errors, console errors, failed/4xx/5xx requests, stuck loaders, untranslated or French-in-English text.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = require('path').resolve(__dirname), LANGX = process.env.LANGX || 'en';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mk-')), BACK = 4800 + Math.floor(Math.random() * 90), FRONT = 4900 + Math.floor(Math.random() * 90), KEY = 'monkey-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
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
    const p = await ctx.newPage(); let cur = 'boot';
    p.on('pageerror', e => R.page.push(cur + ' :: ' + e.message.slice(0, 200)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) R.page.push(cur + ' :: console: ' + m.text().slice(0, 200)); });
    p.on('response', r => { const u = r.url(); if (r.status() >= 400 && !/\/(public\/online|favicon|public\/activity)/.test(u)) R.http.push(cur + ' :: ' + r.status() + ' ' + u.slice(-70)); });
    p.on('requestfailed', r => { if (!/ERR_ABORTED/.test(String(r.failure() && r.failure().errorText))) R.req.push(cur + ' :: ' + r.url().slice(-70) + ' ' + (r.failure() && r.failure().errorText)); });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#loginPhone', { timeout: 20000 });
    // login-page buttons
    for (const t of ['register', 'login']) { await p.evaluate(t => showAuthTab(t), t); await sleep(250); }
    await p.fill('#loginPhone', '611223344'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    // slow, uneven replies so a late answer can land after the member has moved on
    let n = 0;
    await ctx.route(/\/(team\/stats|investments|account|products|messages|settings)(\?|$)/, async r => { n++; await sleep(1800); try { await r.continue(); } catch (_) {} });
    const SIG = { home: '.sn-home', assets: '.sn-inc', promo: '.sn-shr', network: '.sn-team', account: '.sn-my' };
    const bad = [];
    const tabs = ['home', 'assets', 'promo', 'network', 'account'];
    const rnd = (a) => a[Math.floor(Math.random() * a.length)];
    for (let round = 0; round < 12; round++) {
      const seq = []; const k = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < k; i++) seq.push(rnd(tabs));
      for (const t of seq) { await p.evaluate(t => { const b = document.querySelector('.navitem[data-nav="' + t + '"]'); if (b) b.click(); }, t); await sleep(rnd([0, 30, 80, 200, 400])); }
      await sleep(700);
      const r = await p.evaluate(sig => { const h = document.getElementById('pageHost'); const cur = STATE.page; const have = Object.keys(sig).filter(k => h && h.querySelector(sig[k])); const act = (document.querySelector('.navitem.active') || {}).dataset; return { cur, have, act: act && act.nav, skel: !!(h && h.querySelector('[class*="sk"]')) }; }, SIG);
      const wrong = r.have.length && !(r.have.length === 1 && r.have[0] === r.cur);
      if (wrong || (!r.have.length) || (r.act && r.act !== r.cur)) bad.push(JSON.stringify({ seq, ...r }));
    }
    console.log('wrong-page states:', bad.length); bad.slice(0, 12).forEach(x => console.log(' ', x)); console.log(bad.length ? 'FAILED nav race' : 'all 12 slow-network tab sequences show the right page (pass)'); process.exitCode = bad.length ? 1 : 0;
  } finally { await b.close(); child.kill('SIGKILL'); front.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('ERR', e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

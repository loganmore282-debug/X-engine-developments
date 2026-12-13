'use strict';
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = require('path').resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-adm-')), BACK = 4600 + Math.floor(Math.random() * 90), FRONT = 4700 + Math.floor(Math.random() * 90), KEY = 'shot-admin-key-123456';
const base = 'http://127.0.0.1:' + BACK, sleep = ms => new Promise(r => setTimeout(r, ms)); let child = null;
async function start() { child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), SNACK_DATA_DIR: dir, DB_ENGINE: 'local', SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '0', ADMIN_KEY: KEY, NODE_ENV: 'development' }) }); child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('no start'); }
const J = async (m, p, b, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.jpg': 'image/jpeg' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  if (req.url.startsWith('/adm/')) { const af = req.url.split('?')[0].slice(5) || 'index.html'; fs.readFile(path.join(ROOT, 'admin', path.normalize(af)), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(af)] || 'text/html; charset=utf-8' }); res.end(buf); }); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(ROOT, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  await start();
  const su = await J('POST', '/auth/signup', { phone: '611223344', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456', phone: '611223344' }, su.j.token);
  const su2 = await J('POST', '/auth/signup', { phone: '611223355', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456', phone: '611223355' }, su2.j.token);
  const ADM = { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' };
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: ADM, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({}));
  await A('/admin/products/add-starters', {});
  await A('/admin/settings/update', { settings: { withdrawWindowEnabled: false, minWithdraw: 140, minDeposit: 780 } });
  const us = ((await (await fetch(base + '/admin/users', { headers: ADM })).json()).users) || []; for (const u of us) await A('/admin/deposit', { userId: u.id, amount: 20000 });
  await J('POST', '/bank/save', { holder: 'AMINA BELLO', network: 'MTN Money', phone: '611223344' }, su.j.token);
  await J('POST', '/invest/create', { tierId: 'vip1' }, su.j.token);
  await J('POST', '/withdraw/request', { amount: 1000, network: 'MTN Money', phone: '611223344', pin: '123456' }, su.j.token);
  await A('/admin/messages/save', { title: 'Hello', body: 'Welcome message' });
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  const report = { page: [], http: [], req: [] };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 860 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { window.open = () => null; window.confirm = () => true; window.alert = () => {}; window.prompt = () => 'x'; });
    const p = await ctx.newPage();
    let cur = 'boot';
    p.on('pageerror', e => report.page.push(cur + ' :: ' + e.message.slice(0, 200)));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) report.page.push(cur + ' :: console: ' + m.text().slice(0, 200)); });
    p.on('response', r => { const u = r.url(); if (r.status() >= 400 && !/\/(public\/online|favicon)/.test(u)) report.http.push(cur + ' :: ' + r.status() + ' ' + u.slice(-60)); });
    p.on('requestfailed', r => { if (!/ERR_ABORTED/.test(String(r.failure() && r.failure().errorText))) report.req.push(cur + ' :: ' + r.url().slice(-60) + ' ' + (r.failure() && r.failure().errorText)); });
    await p.goto('http://127.0.0.1:' + FRONT + '/adm/index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#keyInput', { timeout: 15000 }); await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await sleep(2500);
    const tabs = await p.evaluate(() => [...document.querySelectorAll('.tab[data-tab]')].map(t => t.dataset.tab));
    console.log('tabs:', tabs.join(','));
    for (const t of tabs) {
      cur = 'tab ' + t;
      await p.evaluate(x => document.querySelector('.tab[data-tab="' + x + '"]').click(), t); await sleep(1800);
      const n = await p.evaluate(() => document.querySelectorAll('#content button, #content [onclick], #content summary, #content select').length);
      console.log(t, 'controls', n, 'len', await p.evaluate(() => document.getElementById('content').innerText.length));
      for (let i = 0; i < Math.min(n, 80); i++) {
        cur = 'click ' + t + '#' + i;
        const lab = await p.evaluate(idx => { const e = document.querySelectorAll('#content button, #content [onclick], #content summary, #content select')[idx]; if (!e) return null; const tx = (e.innerText || '').trim().slice(0, 30); if (/delete database|wipe|log ?out/i.test(tx)) return 'SKIP ' + tx; try { e.click(); } catch (er) { return 'ERR ' + er.message; } return tx; }, i);
        await sleep(200);
        if (lab && /^ERR/.test(lab)) report.page.push(cur + ' :: ' + lab);
        await p.evaluate(() => { document.querySelectorAll('.modal-bg,.modal,.overlay').forEach(m => { const c = m.querySelector('[data-close],.close,button.ghost'); }); try { if (typeof closeModal === 'function') closeModal(); } catch (e) {} });
        const still = await p.evaluate(x => !!document.querySelector('.tab.active[data-tab="' + x + '"]'), t);
        if (!still) await p.evaluate(x => document.querySelector('.tab[data-tab="' + x + '"]').click(), t);
        await sleep(100);
      }
    }
    console.log('clicks done');console.log(JSON.stringify(report, null, 1).slice(0, 6000));
  } finally { await browser.close(); try { child.kill('SIGKILL'); } catch (_) {} front.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  process.exit(0);
})().catch(e => { console.error(e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

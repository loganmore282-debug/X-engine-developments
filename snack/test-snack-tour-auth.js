'use strict';
// The ONE tutorial on the Create Account page: it lights the OTP box (the field and its OTP button), once per device, only while Create Account is the tab on screen,
// never on Login, with a single OK, in French too. The real server + the built app in a phone-sized browser.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-ui-')), BACK = 3900 + Math.floor(Math.random() * 90), FRONT = 3990 + Math.floor(Math.random() * 50), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const env = Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '1' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 200) : ''); } };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); await ctx.addInitScript(() => { try { localStorage.setItem('snTourForce', '1'); } catch (_) {} });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const layer = () => p.evaluate(() => { const t = document.getElementById('snTour'); if (!t) return null; const h = t.querySelector('.tr-h').getBoundingClientRect(), r = document.querySelector('#registerPane .pa-otp').getBoundingClientRect(); return { title: t.querySelector('.tr-ti').textContent, text: t.querySelector('.tr-tx').textContent, nx: t.querySelector('.tr-nx').textContent, skip: getComputedStyle(t.querySelector('.tr-sk')).display, hole: [Math.round(h.left), Math.round(h.top), Math.round(h.width), Math.round(h.height)], row: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }; });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500);
    ok(await p.evaluate(() => document.getElementById('authScreen').style.display !== 'none'), 'the login page shows');
    await sleep(2500); ok(!(await layer()), 'Login has no tutorial');
    await p.evaluate(() => showAuthTab('register')); await sleep(900);
    ok(!(await layer()), 'the tutorial waits a moment after the page opens (not on the first frame)');
    let L = null; for (let i = 0; i < 20 && !L; i++) { await sleep(400); L = await layer(); }
    ok(!!L, 'Create Account opens its tutorial'); await sleep(1200); L = (await layer()) || L;   // the lit box opens out from its middle: measure it once it has settled
    ok(L && L.title === 'Your OTP code' && /Tap OTP/.test(L.text) && /yourself/.test(L.text), 'it says what the OTP is for: ' + JSON.stringify(L));
    ok(L && L.nx === 'OK' && L.skip === 'none', 'one step: a single OK, no Skip/Next');
    ok(L && Math.abs(L.hole[0] - (L.row[0] - 6)) <= 2 && Math.abs(L.hole[1] - (L.row[1] - 6)) <= 2 && Math.abs(L.hole[2] - (L.row[2] + 12)) <= 3 && Math.abs(L.hole[3] - (L.row[3] + 12)) <= 3, 'the lit box sits exactly on the OTP row (field + button)', L);
    ok(L && L.row[1] > 0 && L.row[1] + L.row[3] < 780, 'the OTP row is fully on screen', L && L.row);
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '-auth.png' });
    await p.evaluate(() => document.querySelector('#snTour .tr-nx').click()); await sleep(1200);
    ok(!(await layer()), 'OK ends it'); ok(await p.evaluate(() => localStorage.getItem('snTour_auth_otp')) === '1', 'it is remembered (shown once)');
    await p.evaluate(() => { showAuthTab('login'); showAuthTab('register'); }); await sleep(3500); ok(!(await layer()), 'it never comes back after OK');
    // leaving for Login while it is up stops it
    await p.evaluate(() => { localStorage.removeItem('snTour_auth_otp'); showAuthTab('login'); showAuthTab('register'); }); let M = null; for (let i = 0; i < 20 && !M; i++) { await sleep(400); M = await layer(); }
    ok(!!M, 'it can be shown again when its flag is cleared');
    await p.evaluate(() => showAuthTab('login')); await sleep(600); ok(!(await layer()), 'going to Login stops the tutorial');
    // after a reload with the flag set nothing shows
    await p.evaluate(() => localStorage.setItem('snTour_auth_otp', '1')); await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(3000);
    await p.evaluate(() => showAuthTab('register')); await sleep(3500); ok(!(await layer()), 'after a reload it stays away');
    // French
    const cf = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); await cf.addInitScript(() => { try { localStorage.setItem('snTourForce', '1'); localStorage.setItem('snack_lang', 'fr'); } catch (_) {} });
    const q = await cf.newPage(); await q.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500); await q.evaluate(() => showAuthTab('register'));
    let F = null; for (let i = 0; i < 25 && !F; i++) { await sleep(400); F = await q.evaluate(() => { const t = document.getElementById('snTour'); return t ? { t: t.querySelector('.tr-ti').textContent, x: t.querySelector('.tr-tx').textContent, n: t.querySelector('.tr-nx').textContent } : null; }); }
    ok(F && F.t === 'Votre code OTP' && /Touchez OTP/.test(F.x) && F.n === 'OK', 'in French', F);
    // the admin switch turns it off
    await fetch(base + '/admin/settings/update', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({ settings: { tutorialOn: false } }) });
    const co = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); await co.addInitScript(() => { try { localStorage.setItem('snTourForce', '1'); } catch (_) {} });
    const o = await co.newPage(); await o.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500); await o.evaluate(() => showAuthTab('register')); await sleep(4000);
    ok(!(await o.$('#snTour')), 'the admin switch off: no tutorial');
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await b.close(); front.close(); child.kill(); }
  console.log(fails ? 'FAILED (' + fails + ')\n' + out.slice(-800) : 'snack-tour-auth OK (' + checks + ' checks)'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); child.kill(); process.exit(1); });

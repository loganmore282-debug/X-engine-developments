'use strict';
// The short invite link: https://<address>/invitecode=<CODE> opens Register with the code already typed in (any letter case, and the older forms still work), and the Share page makes links of exactly that shape.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-invl-')), BACK = 3700 + Math.floor(Math.random() * 90), FRONT = 3790 + Math.floor(Math.random() * 90), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const env = Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '1' });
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
  const post = (p, b, t) => fetch(base + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: JSON.stringify(b || {}) }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
  const c = await (await fetch(base + '/auth/captcha')).json(); const su = await post('/auth/signup', { phone: '611000001', password: 'secret12', captchaId: c.id, captchaCode: '0000' }); await post('/register', { referralCode: '', phone: '611000001' }, su.j.token);
  const code = (await (await fetch(base + '/account', { headers: { authorization: 'Bearer ' + su.j.token } })).json()).account.referralCode; ok(/^[A-Z]{5}$/.test(code), 'the first member has a 5-letter code', code);
  const { chromium } = require('playwright'); const b = await chromium.launch(); const errs = [];
  for (const [label, url, want] of [['short link', '/invitecode=' + code, code], ['short link in lower case', '/invitecode=' + code.toLowerCase(), code.toLowerCase()], ['older /refCode= link', '/refCode=' + code, code], ['older hash link', '/#/inviteRegister?invitecode=' + code, code]]) {
    const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + FRONT + url, { waitUntil: 'load' }); await p.waitForSelector('#regReferral', { timeout: 15000 }); await sleep(500);
    const r = await p.evaluate(() => { const f = document.getElementById('regReferral'), vis = el => !!(el && el.offsetParent); return { v: f.value, show: vis(f), url: location.pathname }; });
    ok(r.v.toUpperCase() === want.toUpperCase() && r.show, label + ' opens Register with the code typed in', r); await ctx.close();
  }
  // signed in, the Share page makes the short link on this address
  const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'load' }); await p.waitForSelector('#loginPhone', { timeout: 15000 });
  await p.fill('#loginPhone', '611000001'); await p.fill('#loginPassword', 'secret12'); await p.evaluate(() => doLogin && doLogin());
  await p.waitForSelector('.pt-bottom-nav, .sn-nav, #nav', { timeout: 20000 }).catch(() => {}); await sleep(1500);
  await p.evaluate(() => { try { closeAnnouncement && closeAnnouncement(); } catch (_) {} });
  const link = await p.evaluate(async () => { await (typeof refreshPromoLink === 'function' ? refreshPromoLink() : 0); return promoLink(); });
  ok(link === 'http://127.0.0.1:' + FRONT + '/invitecode=' + code, 'the Share page makes the short link', link);
  ok(errs.length === 0, 'no script errors', errs);
  await b.close();
  console.log(fails ? 'FAILED ' + fails + ' of ' + checks : 'invite link: all ' + checks + ' checks pass'); process.exitCode = fails ? 1 : 0;
})().catch(e => { console.log('ERROR', e.message.slice(0, 400), out.slice(-300)); process.exitCode = 1; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} try { front.close(); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} setTimeout(() => process.exit(process.exitCode || 0), 200); });

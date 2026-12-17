'use strict';
// Live push in the real app: a balance change appears on the phone within a second even though the safety-net timer only runs every 8 seconds.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-rtui-')), BACK = 3900 + Math.floor(Math.random() * 90), FRONT = 3990 + Math.floor(Math.random() * 50), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const env = Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0' });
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
  const c = await (await fetch(base + '/auth/captcha')).json();
  const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '669968158', password: 'secret12', referralCode: '', captchaId: c.id, captchaAnswer: c.answer }) })).json();
  await fetch(base + '/register', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + su.token }, body: JSON.stringify({ referralCode: '', phone: '669968158' }) });
  const { chromium } = require('playwright'); const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const streams = []; p.on('request', r => { if (/\/events$/.test(r.url())) streams.push(r.url()); });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(2800);
    await p.fill('#loginPhone', '669968158'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 });
    await sleep(6000); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    ok(streams.length >= 1, 'the app opens the live stream after sign-in', streams);
    const alive = await p.evaluate(() => rtAlive()); ok(alive === true, 'and treats it as alive', alive);
    const poll = await p.evaluate(() => livePollMs()); ok(poll >= 8000, 'so the polling timer only runs as a safety net (>= 8 s)', poll);
    const ul = await (await fetch(base + '/admin/users', { headers: { authorization: 'Bearer ' + KEY } })).json(); const row = (ul.users || ul.list || []).find(u => String(u.phone || '').replace(/\D/g, '').endsWith('669968158')); const acc = row && (row.id || row.userId); ok(!!acc, 'the admin can find the member', Object.keys(ul));
    const w0 = await p.evaluate(() => Number(STATE.account.walletBalance) || 0);
    const t0 = Date.now(); const cr = await (await fetch(base + '/admin/deposit', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({ userId: acc, amount: 7000, note: 'live' }) })).json();
    ok(cr.status === 'success', 'the admin credits the member', cr);
    let dt = -1; while (Date.now() - t0 < 6000) { const w = await p.evaluate(() => Number(STATE.account.walletBalance) || 0); if (w === w0 + 7000) { dt = Date.now() - t0; break; } await sleep(40); }
    ok(dt >= 0 && dt < 1500, 'the new balance is on the phone within 1.5 s (not the 8 s timer)', dt);
    console.log('balance reached the phone in', dt, 'ms');
    // a settings change repaints for a signed-in member too
    await fetch(base + '/admin/settings/update', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify({ settings: { brandName: 'Zesty' } }) });
    let bn = ''; const t1 = Date.now(); while (Date.now() - t1 < 6000) { bn = await p.evaluate(() => String((STATE.settings || {}).brandName || '')); if (bn === 'Zesty') break; await sleep(40); }
    ok(bn === 'Zesty', 'a public change reaches the phone as quickly', [bn, Date.now() - t1]);
    // signing out closes the stream and stops the timer
    const closed = await p.evaluate(() => { stopLiveRefresh(); return { ctl: _rt.ctl === null, alive: rtAlive() }; }); ok(closed.ctl && !closed.alive, 'signing out closes the stream', closed);
    // coming back online / the tab returning opens it again
    await p.evaluate(() => { startLiveRefresh(); }); await sleep(600); ok(await p.evaluate(() => rtAlive()), 'it opens again when the live loop starts', 1);
    const errs = await p.evaluate(() => (window.__errs || []).length); ok(errs === 0, 'no page errors', errs);
  } finally { await b.close(); }
  child.kill('SIGKILL'); front.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-realtime-ui OK (' + checks + ' checks)'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message, out.slice(-400)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });

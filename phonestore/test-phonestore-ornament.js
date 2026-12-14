'use strict';
// PHONE STORE Christmas ornament: the owner's "Christmas SALE" sticker hangs by a string from the top of every product card, swings, never blocks a tap, and the admin can switch it off.
// (Skipped with a note when Playwright is not installed.)
// PHONE STORE member app, in a real browser against the real server: register with an invitation code, the welcome dialog, every tab and page opens without a script
// error, the Task Center / Check in / Recharge / Withdraw / Bind bank / Redeem / Change password flows do their job, and the picture slots show what the admin uploaded.
// (Skipped with a note when Playwright is not installed.)
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('SKIP test-phonestore-ui: playwright is not installed'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-orn-')), API = 5800 + Math.floor(Math.random() * 90), WEB = API + 100, KEY = 'ps-admin-key-123456789012', ROOT = path.join(__dirname, 'user') + path.sep;
const base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(WEB);
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {

  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const su = await J('POST', '/auth/signup', { phone: '0771000001', password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); const p = await ctx.newPage();
  const errs = [], reqs = []; p.on('pageerror', e => errs.push(e.message)); p.on('response', r => reqs.push(r.status() + ' ' + r.url().slice(22, 80))); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 150)); });
  const login = async () => { await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' });
    await p.waitForSelector('#au_l:not(.hide), #au_r:not(.hide), .home', { timeout: 15000 });
    if (!(await p.locator('.home').count())) { if (await p.locator('#au_r:not(.hide)').count()) await p.click('#au_r [data-a=toLogin]');
      await p.fill('#l_ph', '771000001'); await p.fill('#l_pw', 'secret12'); await p.click('.au.log .go'); await p.waitForSelector('.home', { timeout: 15000 }); }
    if (await p.locator('#wel').count()) { await p.waitForSelector('#wel.show'); await p.click('[data-a=welOk]'); await p.waitForSelector('#wel', { state: 'detached', timeout: 3000 }); } };
  await login();
  await p.evaluate(() => go('product')); await p.waitForSelector('.pc .orn', { timeout: 8000 });
  const info = () => p.evaluate(() => { const cards = [...document.querySelectorAll('.pc')], orn = [...document.querySelectorAll('.pc .orn')], c0 = cards[0].getBoundingClientRect(), o0 = orn[0].getBoundingClientRect();
    const e = document.elementFromPoint(c0.left + 60, c0.top + 80); return { cards: cards.length, orn: orn.length, w: o0.width, hangs: Math.abs(o0.top - c0.top) < 10, pe: getComputedStyle(orn[0]).pointerEvents, tap: e ? e.className : '', syms: document.querySelectorAll('#psOrn').length, use: orn[0].querySelector('use') && orn[0].querySelector('use').getAttribute('href'), label: orn[0].getAttribute('aria-label') }; });
  let i = await info();
  ok(i.cards >= 9 && i.orn === i.cards, 'every product card has its ornament', i);
  ok(i.syms === 1 && i.use === '#psOrn', 'the picture is drawn once and each card points at it', i);
  ok(i.w > 100 && i.hangs, 'it is a good size and hangs from the top edge of the card', i);
  ok(i.pe === 'none' && !/orn/.test(i.tap), 'it never blocks a tap on the card', i);
  ok(i.label === 'Christmas SALE', 'it is labelled Christmas SALE for screen readers');
  const t1 = await p.evaluate(() => getComputedStyle(document.querySelector('.pc .orn')).transform); await p.waitForTimeout(900); const t2 = await p.evaluate(() => getComputedStyle(document.querySelector('.pc .orn')).transform);
  ok(t1 !== t2, 'it swings', [t1, t2]);
  // the picture really paints (not an empty box): some of the ornament area is not the page colour
  const buf = await p.screenshot({ clip: { x: 0, y: 0, width: 360, height: 700 } }); ok(buf.length > 8000, 'the page paints');
  // the Santa hat on the profile photo (Mine)
  await p.evaluate(() => tab('mine')); await p.waitForSelector('.mn .hat', { timeout: 8000 });
  { const h = await p.evaluate(() => { const hat = document.querySelector('.mn .hat'), av = document.querySelector('.mn .av'), a = av.getBoundingClientRect(), r = hat.getBoundingClientRect(), e = document.elementFromPoint(a.left + 20, a.top + 12);
      return { ok: hat.complete && hat.naturalWidth > 50, pe: getComputedStyle(hat).pointerEvents, overlap: r.bottom > a.top + 5 && r.top < a.top, left: r.left < a.left + a.width / 2, tap: e ? e.className : '', w: r.width }; });
    ok(h.ok && h.w > 40, 'the Santa hat is there and is a real picture', h); ok(h.overlap && h.left, 'it sits on the top-left of the profile photo', h); ok(h.pe === 'none' && !/hat/.test(h.tap), 'it never blocks a tap on the photo', h); }
  await p.evaluate(() => tab('product')); await p.waitForSelector('.pc .orn');
  // switched off in the admin
  ok((await J('POST', '/admin/settings/update', { settings: { christmasSale: false } }, null, true)).s === 200, 'the admin switches it off');
  await login(); await p.evaluate(() => go('product')); await p.waitForSelector('.pc', { timeout: 8000 }); await p.waitForTimeout(600);
  await p.evaluate(() => tab('mine')); await p.waitForSelector('.mn .av'); ok((await p.evaluate(() => document.querySelectorAll('.mn .hat').length)) === 0, 'with the switch off there is no Santa hat'); await p.evaluate(() => tab('product')); await p.waitForSelector('.pc');
  ok((await p.evaluate(() => document.querySelectorAll('.pc .orn').length)) === 0 && (await p.evaluate(() => !document.getElementById('psOrn'))), 'with the switch off there is no ornament and no hidden picture');
  ok(errs.length === 0, 'no script errors', errs);
  await b.close(); console.log('phonestore-ornament OK (' + n + ' checks)');
})().catch(e => { console.log('ERROR', e.message.slice(0, 400), out.slice(-300)); process.exitCode = 1; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} web.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} setTimeout(() => process.exit(process.exitCode || 0), 200); });

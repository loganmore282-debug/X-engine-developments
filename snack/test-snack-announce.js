'use strict';
// The welcome dialog belongs to Home and to a signed-in member: when its picture is slow, it must not open over another page or after a log out.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-ann-')), BACK = 3700 + Math.floor(Math.random() * 90), FRONT = 3790 + Math.floor(Math.random() * 90), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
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
  const A = (pth, bd) => fetch(base + pth, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(bd || {}) }).then(r => r.json()).catch(() => ({}));
  await A('/admin/products/add-starters', {});
  const mk = async phone => { const c = await (await fetch(base + '/auth/captcha')).json(); const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, password: 'secret12', captchaId: c.id, captchaCode: '0000' }) })).json();
    await fetch(base + '/register', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + su.token }, body: JSON.stringify({ referralCode: '', phone }) }); };
  await mk('669968158'); await mk('669968159');
  const { chromium } = require('playwright'); const b = await chromium.launch();
  const annOpen = p => p.evaluate(() => { const e = document.getElementById('annBg'); return !!(e && e.classList.contains('show')); });
  const open = async (phone, delayMs) => {
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    // the welcome picture is slow: it lands delayMs after the app asks for it
    await p.route('**/public/announcement-image*', async route => { await sleep(delayMs); route.continue().catch(() => {}); });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(2800);
    await p.fill('#loginPhone', phone); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 });
    return { ctx, p };
  };
  try {
    // 1. the member leaves Home while the picture is still coming: the dialog must not open over Income; it opens when they are back on Home
    { const { ctx, p } = await open('669968158', 6000);
      await sleep(1800); await p.evaluate(() => showPage('assets')); await sleep(1200);
      ok(!(await annOpen(p)), 'on another page before the picture arrives: no dialog yet');
      await sleep(7500);
      ok(!(await annOpen(p)), 'the late picture does not open the dialog over Income');
      ok(await p.evaluate(() => STATE.page) === 'assets', 'the member is still on Income');
      await p.evaluate(() => showPage('home')); await sleep(2600);
      ok(await annOpen(p), 'back on Home the welcome dialog opens');
      await p.evaluate(() => showPage('promo')); await sleep(900);
      ok(!(await annOpen(p)), 'leaving Home closes the dialog');
      await ctx.close(); }
    // 2. the member logs out while the picture is still coming: the dialog must not appear on the sign-in page
    { const { ctx, p } = await open('669968159', 6000);
      await sleep(1500); await p.evaluate(() => doLogout()); await sleep(1500);
      const onAuth = await p.evaluate(() => document.getElementById('authScreen').style.display !== 'none');
      ok(onAuth, 'after logging out the sign-in page shows');
      await sleep(8000);
      ok(!(await annOpen(p)), 'the late picture does not open the dialog after a log out');
      ok(await p.evaluate(() => document.getElementById('authScreen').style.display !== 'none'), 'still on the sign-in page');
      await ctx.close(); }
    // 3. normal speed: the dialog opens on Home as always
    { const { ctx, p } = await open('669968158', 0); await sleep(3500);
      ok(await annOpen(p) && await p.evaluate(() => STATE.page) === 'home', 'at normal speed the dialog opens on Home');
      await ctx.close(); }
    // 4. the safety net: a cover left up, a scroll lock nobody holds and a dialog on the wrong page all clear themselves
    { const { ctx, p } = await open('669968158', 0); await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
      await p.evaluate(() => showPage('assets')); await sleep(1500);
      await p.evaluate(() => { const c = document.getElementById('snCover'); c.className = 'show'; window._snCoverEnd = 0; document.body.style.overflow = 'hidden'; document.documentElement.style.overflow = 'hidden'; document.getElementById('annBg').classList.add('show'); });
      await sleep(4200);
      const st = await p.evaluate(() => ({ cover: document.getElementById('snCover').classList.contains('show'), lock: document.body.style.overflow, ann: document.getElementById('annBg').classList.contains('show') }));
      ok(!st.cover, 'a cover left up is cleared by itself', st); ok(st.lock !== 'hidden', 'a scroll lock nobody holds is released', st); ok(!st.ann, 'a dialog stuck on the wrong page is closed', st);
      await ctx.close(); }
    // 5. the app is opened again by a returning member (real loader timing): start-up loader, then OUR loader (the cover), then the welcome dialog -- it must not go missing
    { const { ctx, p } = await open('669968158', 0); await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
      await p.reload({ waitUntil: 'domcontentloaded' });
      await p.evaluate(() => { window.__tl = []; const t0 = performance.now(); let last = ''; window.__iv = setInterval(() => { const ls = document.getElementById('loadingScreen'), c = document.getElementById('snCover'), a = document.getElementById('annBg'); const st = (ls && ls.style.display !== 'none' ? 'L' : '-') + (c && c.classList.contains('show') ? 'C' : '-') + (a && a.classList.contains('show') ? 'A' : '-'); if (st !== last) { window.__tl.push([Math.round(performance.now() - t0), st]); last = st; } }, 30); });
      await sleep(9000);
      const tl = await p.evaluate(() => window.__tl), firstA = tl.find(x => x[1][2] === 'A'), lastL = [...tl].reverse().find(x => x[1][0] === 'L'), lastC = [...tl].reverse().find(x => x[1][1] === 'C' && x[1][2] !== 'A');
      ok(!!firstA, 'a returning member: the welcome dialog opens after the app opens', tl);
      ok(firstA && lastL && firstA[0] > lastL[0], 'the dialog comes after the start-up loader is gone', tl);
      ok(firstA && lastC && firstA[0] >= lastC[0], 'the dialog comes after our own loader (the cover) was up', tl);
      ok(await p.evaluate(() => typeof _annAfterLoader === 'undefined' || _annAfterLoader === false), 'nothing is left waiting for the loader');
      await ctx.close(); }
  } finally { await b.close(); }
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-announce OK (' + checks + ' checks)');
})().catch(e => { console.log('ERROR', e.message.slice(0, 300), out.slice(-300)); fails++; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} front.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0); });

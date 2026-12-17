'use strict';
// PAGE LINKS: https://<host>/share, /team, /income ... open that page of the app once the member is signed in. Checks (1) the shared list, (2) the nginx file answers every
// path with the app, (3) the admin-only list route, (4) in a phone-sized browser EVERY slug opens its page (path form, ?go= form and Telegram's go_<slug> start parameter),
// the address goes back to the plain app, a start parameter go_<slug> is never taken for an invitation code, a signed-out member lands on the page after logging in,
// (Admin > Banners > Page links is checked in test-snack-pesajet-admin.js, which already signs in to the admin.)
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { PAGES, SLUGS } = require('./pagelinks.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-pl-')), BACK = 4300 + Math.floor(Math.random() * 90), FRONT = 4400 + Math.floor(Math.random() * 90), ADMIN = 4500 + Math.floor(Math.random() * 90), KEY = 'pl-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const env = Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 220) : ''); } };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const serve = (root, port) => new Promise(r => { const s = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, rr => { res.writeHead(rr.statusCode, rr.headers); rr.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';   // like nginx: a page path is answered with the app
  fs.readFile(path.join(__dirname, root, path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
}); s.listen(port, '127.0.0.1', () => r(s)); });
const A = (pth, bd) => fetch(base + pth, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(bd || {}) }).then(async r => Object.assign({ _s: r.status }, await r.json().catch(() => ({})))).catch(() => ({}));
(async () => {
  // 1) the shared list
  ok(PAGES.length >= 10 && new Set(SLUGS).size === SLUGS.length && SLUGS.every(s => /^[a-z]{2,12}$/.test(s)), 'the list has unique lower-case slugs', SLUGS);
  ok(['home', 'share', 'team', 'income', 'my', 'recharge', 'withdraw', 'messages', 'wallet', 'records', 'treasure', 'password'].every(s => SLUGS.includes(s)), 'it has every page the owner can ask for');
  // 2) nginx answers every path with the app (and still keeps the invite link)
  const ngx = execFileSync(process.execPath, ['deploy/make-nginx.js', 'prod', 'app.example.com', 'adminpath1'], { cwd: __dirname }).toString();
  const m = /location ~\* \^\/\(([a-z|]+)\)\/\?\$ \{[\s\S]*?rewrite \^ \/index\.html break;/.exec(ngx); ok(!!m, 'nginx has one rule for the page paths that serves the app');
  ok(m && m[1].split('|').sort().join() === SLUGS.slice().sort().join(), 'and it lists exactly the shared slugs', m && m[1]);
  ok(/location ~\* \^\/invitecode=/.test(ngx), 'the invite link rule is still there');
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  // 3) the admin-only list
  { const no = await fetch(base + '/admin/page-links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); ok(no.status === 401, 'the page list needs the admin key (anyone else gets 401)', no.status);
    const r = await A('/admin/page-links'); ok(r.status === 'success' && r.pages.length === PAGES.length && r.pages.every(p => p.slug && p.name), 'the admin gets the list', r); }
  const front = await serve('user', FRONT);
  const { chromium } = require('playwright'); const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const url = s => 'http://127.0.0.1:' + FRONT + s;
    const PH = '622' + String(100000 + Math.floor(Math.random() * 899999));
    await p.goto(url('/'), { waitUntil: 'domcontentloaded' }); await sleep(3000);
    // a signed-out member opens /share: the link waits, then the page opens after the login
    await p.goto(url('/share'), { waitUntil: 'domcontentloaded' }); await sleep(3000);
    ok(/Login/i.test(await p.evaluate(() => document.body.innerText)), 'signed out: /share shows the login first');
    { const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: PH, password: 'secret12' }) })).json();
      await fetch(base + '/register', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + su.token }, body: JSON.stringify({ referralCode: '', phone: PH }) }); }
    await p.fill('#loginPhone', PH); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await sleep(6000);
    ok((await p.evaluate(() => STATE.page)) === 'promo', 'after logging in, the Share page opened by itself', await p.evaluate(() => STATE.page));
    ok(await p.evaluate(() => location.pathname) === '/', 'and the address went back to the plain app', await p.evaluate(() => location.pathname));
    // every slug, in the three forms (signed in now: a reload keeps the session)
    const want = { home: s => s.page === 'home', share: s => s.page === 'promo', team: s => s.page === 'network', income: s => s.page === 'assets', my: s => s.page === 'account', recharge: s => !!s.dep, withdraw: s => !!s.wd, messages: s => !!s.msg, wallet: s => !!s.wal, records: s => !!s.rec, treasure: s => !!s.chest, password: s => !!s.pw };
    const snap = () => p.evaluate(() => { const t = document.body.innerText, sh = (document.getElementById('sheetBg') || { classList: { contains: () => false } }).classList.contains('show'), h = (document.getElementById('sheetTitle') || {}).innerText || '';
      return { page: STATE.page, dep: (sh && /Deposit|Recharge/i.test(h)) || /Deposits are not available right now/i.test(t), wd: sh && /Withdraw/i.test(h), msg: sh && /Messages/i.test(h), wal: sh && /Bind Bank|Wallet/i.test(h), rec: sh && /^(All|Record)/i.test(h.trim()), chest: sh && /Treasure/i.test(h), pw: sh && /Password/i.test(h), title: h }; });
    for (const form of ['path', 'query', 'tg']) {
      for (const slug of SLUGS) {
        const u = form === 'path' ? '/' + slug : form === 'query' ? '/?go=' + slug : '/#tgWebAppStartParam=go_' + slug;
        await p.goto('about:blank'); await p.goto(url(u), { waitUntil: 'domcontentloaded' }); await sleep(3600);
        const s = await snap(); if (process.env.PLDEBUG) console.log('DBG', form, slug, JSON.stringify(s), await p.evaluate(() => [...document.querySelectorAll('.sheet-bg.show,.page-overlay.show,.sn-page.show,[class*="overlay"].show')].map(e => (e.id || e.className).toString().slice(0, 40)).join('|'))); ok(want[slug](s), form + ': /' + slug + ' opens its page', s);
      }
    }
    // a start parameter go_<page> is never taken for an invitation code
    await p.goto(url('/#tgWebAppStartParam=go_share'), { waitUntil: 'domcontentloaded' }); await sleep(1500);
    ok(!(await p.evaluate(() => STATE.refCode || '')), 'go_share is not read as a referral code', await p.evaluate(() => STATE.refCode));
    // an unknown path is just the app (nothing opens, nothing breaks)
    await p.goto(url('/nothere'), { waitUntil: 'domcontentloaded' }); await sleep(3000); ok((await p.evaluate(() => STATE.page)) === 'home', 'an unknown path opens Home');
    ok(errs.length === 0, 'no page errors in the app: ' + errs.slice(0, 2).join(' | '));
    // the ADMIN panel: Banners > Page links lists every path with its full link and a Copy button
    const adm = await serve('admin', ADMIN);
    try {
      const ap = await (await b.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block' })).newPage(); const aerrs = []; ap.on('pageerror', e => aerrs.push(e.message));
      await ap.addInitScript("try{localStorage.setItem('snack_admin_lang','en')}catch(e){}");
      await ap.goto('http://127.0.0.1:' + ADMIN + '/index.html'); await sleep(1200); await ap.fill('#keyInput', KEY); await ap.click('#loginBtn'); await ap.waitForSelector('#shell:not(.hidden)'); await sleep(2500);
      await ap.click('[data-tab="banners"]'); await sleep(2500);
      const rows = await ap.evaluate(() => [...document.querySelectorAll('#plRows tr')].map(r => r.innerText.replace(/\s+/g, ' ').trim()));
      ok(rows.length === SLUGS.length, 'admin: one row per page (' + SLUGS.length + ')', rows.length);
      ok(SLUGS.every(sl => rows.some(r => r.includes('/' + sl) && /https?:\/\/[^ ]+\/ ?/.test(r))), 'admin: every row shows its path and a full link', rows.slice(0, 2));
      ok((await ap.evaluate(() => document.querySelectorAll('#plRows button').length)) >= SLUGS.length, 'admin: every row has a Copy button');
      await ap.fill('#plOrigin', 'https://example.org'); await ap.dispatchEvent('#plOrigin', 'input'); await sleep(400);
      ok((await ap.evaluate(() => document.getElementById('plRows').innerText)).includes('https://example.org/share'), 'admin: changing the address rewrites the full links');
      ok(aerrs.length === 0, 'no page errors in the admin: ' + aerrs.slice(0, 2).join(' | '));
    } finally { adm.close(); }
  } finally { await b.close(); front.close(); }
  console.log(fails ? 'page links: ' + fails + ' of ' + checks + ' checks FAILED' : 'page links: all ' + checks + ' checks pass'); process.exitCode = fails ? 1 : 0;
})().catch(e => { console.log('FAILED:', e.message.slice(0, 900), '\n--- server log tail:', out.slice(-500)); process.exitCode = 1; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} });

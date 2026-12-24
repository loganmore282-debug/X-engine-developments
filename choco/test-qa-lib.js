'use strict';
// QA kit: the REAL server (test-choco-lib harness: local database, fresh, controllable clock) + the BUILT member app (user/) and BUILT admin (admin/) in real
// Chromium. The apps' API origin (https://api.choco.example.com) is proxied, request by request, to the real local server (nothing is stubbed), and every
// request is logged (status, milliseconds) so tests can report 4xx/5xx and slow calls.
//   const qa = await require('./test-qa-lib').start();  const p = await qa.page({ region:'ug', member:m, width:390 });  ...  await qa.stop();
const fs = require('fs'), path = require('path'), http = require('http');
const { harness, sleep } = require('./test-choco-lib');
const { chromium } = require('playwright');
const API = 'https://api.choco.example.com';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.css': 'text/css' };
const SHOTS = process.env.QA_SHOTS || '/tmp/claude-0/s/928644339500/scratchpad/choco-c';
function serve(root) {
  const s = http.createServer((q, r) => {
    let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/') || !path.extname(f)) f = path.join(f, 'index.html');
    fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); r.end(d); });
  });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res(s)));
}
async function start(opts) {
  opts = opts || {};
  fs.mkdirSync(SHOTS, { recursive: true });
  const h = harness('qa', {}); await h.start(opts.env || {});
  const userSrv = await serve(path.join(__dirname, 'user')), adminSrv = await serve(path.join(__dirname, 'admin'));
  const browser = await chromium.launch();
  const qa = { h, browser, shots: SHOTS, userUrl: 'http://127.0.0.1:' + userSrv.address().port + '/index.html', adminUrl: 'http://127.0.0.1:' + adminSrv.address().port + '/index.html', pages: [], findings: [] };
  qa.find = (sev, title, detail) => { qa.findings.push({ sev, title, detail }); console.log('FINDING ' + sev + ' ' + title + (detail ? ' :: ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : '')); };
  qa.stop = async () => { try { await browser.close(); } catch (_) {} userSrv.close(); adminSrv.close(); await h.stop(); };
  // a signed-in session as the app writes it after /auth/login
  qa.session = async m => {
    const r = await h.call('POST', '/auth/login', { phone: m.email.split('@')[0], password: m.password });
    if (r.s !== 200) throw new Error('login failed ' + JSON.stringify(r.j));
    return { token: r.j.token, uid: r.j.uid, authTime: r.j.authTime, expiresAt: r.j.expiresAt, email: m.email };
  };
  // open the member (or admin) app. o: region, member (signed up through h.signup), width, height, dpr, admin, locale, tz, init (script), mobile
  qa.page = async o => {
    o = o || {};
    const region = o.region || (o.member && o.member.region) || 'ug';
    const ctx = await browser.newContext({ viewport: { width: o.width || 390, height: o.height || 844 }, deviceScaleFactor: o.dpr || 1, serviceWorkers: 'block', timezoneId: region === 'ug' ? 'Africa/Kampala' : 'Africa/Abidjan', locale: region === 'ug' ? 'en-GB' : 'fr-FR', hasTouch: o.touch !== false, isMobile: o.mobile !== false && !o.admin, reducedMotion: o.motion ? 'no-preference' : 'reduce', acceptDownloads: true });
    const page = await ctx.newPage(); page._ctx = ctx;
    const log = page.qa = { errors: [], warns: [], bad: [], slow: [], reqs: [], consoleErr: [], failed: [], region };
    page.on('pageerror', e => log.errors.push(String(e).slice(0, 400)));
    page.on('console', m => { const t = m.type(), x = m.text(); if (t === 'error') log.consoleErr.push(x.slice(0, 300)); else if (t === 'warning') log.warns.push(x.slice(0, 300)); });
    page.on('requestfailed', r => log.failed.push(r.method() + ' ' + r.url().slice(0, 120) + ' ' + (r.failure() && r.failure().errorText)));
    let down = false; page.setServerDown = v => { down = v; }; let delay = 0; page.setDelay = v => { delay = v; };
    await page.route(API + '/**', async route => {
      const rq = route.request(), u = new URL(rq.url()), t0 = Date.now();
      if (down) return route.abort('connectionrefused');
      if (delay) await sleep(delay);
      const headers = {}; for (const [k, v] of Object.entries(rq.headers())) if (!/^(host|origin|referer|content-length|connection|accept-encoding|sec-|user-agent)/.test(k)) headers[k] = v;
      let res, buf;
      try {
        res = await fetch(h.base + u.pathname + u.search, { method: rq.method(), headers, body: ['GET', 'HEAD'].includes(rq.method()) ? undefined : rq.postData() || undefined });
        buf = Buffer.from(await res.arrayBuffer());
      } catch (e) { return route.abort('connectionrefused'); }
      const ms = Date.now() - t0, rec = { m: rq.method(), p: u.pathname, q: u.search, s: res.status, ms };
      log.reqs.push(rec); if (res.status >= 400) log.bad.push(rec); if (ms > 300) log.slow.push(rec);
      const rh = {}; res.headers.forEach((v, k) => { if (!/^(content-encoding|content-length|transfer-encoding|connection)$/.test(k)) rh[k] = v; });
      await route.fulfill({ status: res.status, headers: rh, body: buf });
    });
    await page.route(/fonts\.googleapis|fonts\.gstatic/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await ctx.addInitScript("try{localStorage.setItem('choco_region','" + region + "');}catch(e){}");
    if (o.member && !o.signedOut) {
      const s = await qa.session(o.member); await ctx.addInitScript('try{sessionStorage.setItem("choco_auth_session",' + JSON.stringify(JSON.stringify(s)) + ');}catch(e){}');
    }
    if (o.init) await ctx.addInitScript(o.init);
    if (!o.nogoto) { await page.goto((o.admin ? qa.adminUrl : qa.userUrl) + (o.hash || ''), { waitUntil: 'commit' }); await page.waitForTimeout(o.wait || 2500); }
    qa.pages.push(page); return page;
  };
  // A member with a realistic history: bought two products, a 3-level team below them, a saved payout account, a PIN, tokens, points, notifications.
  // n = a number that keeps the phone numbers of different seeds apart (use 1 for the first seed of a country).
  qa.seed = async (region, n) => {
    n = n || 1; const mk = region === 'ug' ? h.UG : h.CI, base = n * 20, rk = region;
    const prods = (await h.call('GET', '/public/products?region=' + rk)).j.products.filter(p => p.isOpen && p.status === 'active');
    const up = await h.signup(mk(base + 1), { fund: 1000000 }), main = await h.signup(mk(base + 2), { fund: 20000000, ref: up.refCode });
    const l1 = [], l2 = [], l3 = [];
    for (let i = 0; i < 3; i++) l1.push(await h.signup(mk(base + 3 + i), { fund: 3000000, ref: main.refCode }));
    l2.push(await h.signup(mk(base + 8), { fund: 3000000, ref: l1[0].refCode })); l3.push(await h.signup(mk(base + 9), { fund: 3000000, ref: l2[0].refCode }));
    for (const x of [l1[0], l2[0], l3[0]]) await h.post(x, '/invest/create', { tierKey: prods[0].key });
    await h.post(main, '/invest/create', { tierKey: prods[0].key }); await h.post(main, '/invest/create', { tierKey: prods[1].key });
    await h.post(main, '/checkin', {});
    const net = region === 'ug' ? 'MTN Mobile Money' : 'Wave';
    await h.post(main, '/bank/save', { network: net, phone: main.phone, holder: 'Amina Nakato' });
    await h.post(main, '/account/withdrawal-pin', { pin: '2468' });
    await h.post(main, '/account/profile', { name: region === 'ug' ? 'Amina Nakato' : 'Kouassi Adjoua' });
    await h.admin('POST', '/admin/wheel/grant-tokens', { userId: main.uid, count: 2 }, rk);
    await h.admin('POST', '/admin/points/adjust', { userId: main.uid, delta: 640 }, rk);
    await h.admin('POST', '/admin/messages/save', { title: region === 'ug' ? 'Welcome to Choco' : 'Bienvenue sur Choco', body: region === 'ug' ? 'Thank you for joining. Pick a product and watch your balance grow.' : 'Merci de nous avoir rejoints. Choisissez un produit.' }, rk);
    await h.admin('POST', '/admin/promocodes/generate', { minReward: 1000, maxReward: 1000, maxUses: 50 }, rk).then(r => { main.giftCode = r.j && r.j.code; });
    main.net = net; main.pin = '2468'; main.prods = prods; main.team = { l1, l2, l3 }; main.upline = up; return main;
  };
  qa.shot = async (page, name, full) => { const f = path.join(SHOTS, name + '.png'); await page.screenshot({ path: f, fullPage: !!full }).catch(() => {}); return f; };
  return qa;
}
module.exports = { start, sleep, SHOTS, API };

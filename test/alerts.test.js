'use strict';
// The News badge, the install / notification banner, the Help "Get the app" card, the service worker and how a push shows up on the phone. Run: NODE_PATH=$(npm root -g) node test/alerts.test.js [outDir]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright'); const fakes = require('./fakes');
const out = process.argv[2] || path.join(os.tmpdir(), 'kt-alerts'); fs.mkdirSync(out, { recursive: true });
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
(async () => {
  const f = fakes(), fp = await f.start(), port = 3500 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/d', TIPS_BACKUP_DIR: dir + '/b', TIPS_SECRETS_FILE: dir + '/none.js', KT_PUSH_ALLOW_LOCAL: '1', KT_PUSH_INSECURE_TEST: '1' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => (await (await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json());
  const post = (t, extra) => A('/news', 'POST', Object.assign({ title: t, body: 'Body of ' + t + '.', notify: false }, extra || {}));
  const png = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'public', 'favicon-48.png')).toString('base64');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); const P256 = b64u(ecdh.getPublicKey()), AUTH = b64u(crypto.randomBytes(16));
  // a stand-in for the browser's push service so the notification flow can run without Google's servers
  const stub = `(() => { const P = ${JSON.stringify(P256)}, AU = ${JSON.stringify(AUTH)}; window.__perm = 'default'; window.__sub = null; window.__asked = 0;
    Object.defineProperty(Notification, 'permission', { get: () => window.__perm, configurable: true });
    Notification.requestPermission = async () => { window.__asked++; if (window.__willDeny) { window.__perm = 'denied'; return 'denied'; } window.__perm = 'granted'; return 'granted'; };
    PushManager.prototype.getSubscription = async function () { return window.__sub; };
    PushManager.prototype.subscribe = async function (o) { window.__subOpts = { uvo: o.userVisibleOnly, keyLen: o.applicationServerKey ? o.applicationServerKey.length : 0 }; const ep = 'https://127.0.0.1:9/fake/' + Math.random().toString(36).slice(2); window.__sub = { endpoint: ep, toJSON: () => ({ endpoint: ep, keys: { p256dh: P, auth: AU } }), unsubscribe: async () => { window.__sub = null; return true; } }; return window.__sub; };
  })();`;
  const b = await chromium.launch(); const mk = async (opts, init) => { const ctx = await b.newContext(Object.assign({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 2 }, opts || {})); if (init) await ctx.addInitScript(init); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.__errs = errs; return { ctx, p }; };
  try {
    await post('Old one'); await sleep(5); await post('Old two');
    // ---------- 1. the News badge ----------
    { const { ctx, p } = await mk(); await p.goto(U + '/'); await p.waitForSelector('.nav [data-go="#/news"]'); await sleep(900);
      ok((await p.locator('.nav .nbdg').count()) === 0, 'a new visitor has nothing unread (the articles already there do not count)');
      await post('Fresh 1'); await p.waitForSelector('.nav [data-go="#/news"] .nbdg', { timeout: 8000 }); ok((await p.locator('.nav .nbdg').innerText()) === '1', 'a new article shows the number 1 on the News icon, live');
      await post('Fresh 2'); await p.waitForFunction(() => (document.querySelector('.nav .nbdg') || {}).textContent === '2', null, { timeout: 8000 }); ok(true, 'a second one makes it 2');
      await sleep(500); const g = await p.evaluate(() => { const it = document.querySelector('.nav [data-go="#/news"]').getBoundingClientRect(), sv = document.querySelector('.nav [data-go="#/news"] svg').getBoundingClientRect(), bd = document.querySelector('.nav .nbdg').getBoundingClientRect(), cs = getComputedStyle(document.querySelector('.nav .nbdg')); return { bl: bd.left, bt: bd.top, br: bd.right, bb: bd.bottom, sl: sv.left, sr: sv.right, st: sv.top, sb: sv.bottom, il: it.left, ir: it.right, w: bd.width, h: bd.height, bg: cs.backgroundColor, col: cs.color, vw: innerWidth }; });
      ok(g.bl > (g.sl + g.sr) / 2 - 1 && g.bl < g.sr && g.bb < (g.st + g.sb) / 2 + 3 && g.br < g.ir + 1 && g.br < g.vw, 'the badge sits at the top right corner of the News icon, inside the News tab (' + [g.bl, g.bt, g.br, g.bb].map(x => Math.round(x)).join(',') + ' icon ' + [g.sl, g.st, g.sr, g.sb].map(x => Math.round(x)).join(',') + ')');
      ok(g.bg === 'rgb(156, 232, 0)' && g.col === 'rgb(17, 37, 0)' && g.w >= 16 && g.w <= 20 && g.h === 17, 'lime circle with dark number like the betslip badge (' + g.bg + ' ' + g.w + 'x' + g.h + ')');
      await p.screenshot({ path: out + '/badge-light.png' });
      await p.click('.nav [data-go="#/news"]'); await p.waitForSelector('.nw'); await sleep(500); ok((await p.locator('.nav .nbdg').count()) === 0, 'opening News clears the badge'); ok((await p.locator('.nw').count()) === 4, 'all four articles are listed');
      await post('While reading'); await p.waitForFunction(() => document.querySelectorAll('.nw').length === 5, null, { timeout: 8000 }); await sleep(500); ok((await p.locator('.nav .nbdg').count()) === 0, 'an article that arrives while News is open is read at once: no badge');
      await p.reload(); await p.waitForSelector('.nw'); await sleep(900); ok((await p.locator('.nav .nbdg').count()) === 0, 'after a reload nothing is unread');
      await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.nav'); await sleep(400);
      for (let i = 0; i < 10; i++) { await post('Many ' + i); await sleep(5); } await p.waitForFunction(() => (document.querySelector('.nav .nbdg') || {}).textContent === '9+', null, { timeout: 10000 }); ok(true, 'ten new articles show 9+');
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll with the badge'); ok(p.__errs.length === 0, 'no page errors: ' + p.__errs.join('|')); await ctx.close(); }
    // ---------- 2. install banner (Android / desktop Chrome) ----------
    { const { ctx, p } = await mk(); await p.goto(U + '/'); await p.waitForSelector('.nav'); await sleep(2800);
      ok((await p.locator('.ibar').count()) === 0 || !(await p.locator('.ibar.in b').innerText()).includes('Install'), 'no install banner until the browser offers installing');
      await p.evaluate(() => { const ev = new Event('beforeinstallprompt'); ev.prompt = () => { window.__prompted = (window.__prompted || 0) + 1; return Promise.resolve(); }; ev.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(ev); });
      await p.waitForSelector('.ibar.in', { timeout: 4000 }); await sleep(450);
      const t = await p.evaluate(() => { const e = document.querySelector('.ibar'), r = e.getBoundingClientRect(), a = document.getElementById('app').getBoundingClientRect(), bt = document.querySelector('.ibb').getBoundingClientRect(); return { title: e.querySelector('b').textContent, sub: e.querySelector('small').textContent, btn: document.querySelector('.ibb').textContent, top: r.top, h: r.height, w: r.width, appTop: a.top, img: e.querySelector('img').getAttribute('src'), bw: bt.width, hasX: !!e.querySelector('.ibx'), vw: innerWidth, ib: document.documentElement.classList.contains('ib') }; });
      ok(t.title === 'Install pawaTips' && t.btn === 'Install' && t.hasX && t.img === '/icon-192.png' && t.top === 0 && t.h === 64 && t.w === 360 && t.appTop === 64 && t.ib, 'the install bar slides in at the top: app icon, title, Install button and X; the page moves down 64px (' + JSON.stringify(t) + ')');
      await p.screenshot({ path: out + '/install-light.png' });
      await p.click('.ibb'); await sleep(600); ok((await p.evaluate(() => window.__prompted)) === 1, 'Install asks the browser to install');
      ok((await p.locator('.ibar.in').count()) === 0 || !(await p.locator('.ibar.in b').innerText()).includes('Install'), 'after installing the install bar is gone');
      await ctx.close(); }
    { const { ctx, p } = await mk(); await p.goto(U + '/'); await p.waitForSelector('.nav'); await sleep(2800);
      await p.evaluate(() => { const ev = new Event('beforeinstallprompt'); ev.prompt = () => Promise.resolve(); ev.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(ev); }); await p.waitForSelector('.ibar.in');
      await p.click('.ibx'); await sleep(600); ok((await p.locator('.ibar').count()) === 0 && (await p.evaluate(() => document.documentElement.classList.contains('ib'))) === false && (await p.evaluate(() => document.getElementById('app').getBoundingClientRect().top)) === 0, 'the X closes the bar and the page moves back up');
      const x = await p.evaluate(() => Number(localStorage.getItem('kt_ib_x'))); ok(x > Date.now() + 6 * 86400000 && x < Date.now() + 8 * 86400000, 'it stays away for 7 days');
      await p.reload(); await p.waitForSelector('.nav'); await sleep(2800); await p.evaluate(() => { const ev = new Event('beforeinstallprompt'); ev.prompt = () => Promise.resolve(); ev.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(ev); }); await sleep(700);
      ok((await p.locator('.ibar').count()) === 0, 'after a reload the closed bar does not come back'); await ctx.close(); }
    // ---------- 3. iPhone Safari: the same bar and button; the how-to only appears as a short message on the tap ----------
    { const { ctx, p } = await mk({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1' }); await p.goto(U + '/'); await p.waitForSelector('.ibar.in', { timeout: 6000 }); await sleep(400);
      const t = await p.evaluate(() => ({ b: document.querySelector('.ibar b').textContent, s: document.querySelector('.ibar small').textContent, btn: !!document.querySelector('.ibb') }));
      ok(t.b === 'Install pawaTips' && !/Share|Home Screen/.test(t.s) && t.btn, 'on an iPhone the bar has the same wording and an Install button, no instructions in it'); await p.screenshot({ path: out + '/install-ios.png' });
      await p.click('.ibb'); await p.waitForSelector('.toast'); ok(/Share/.test(await p.locator('.toast').innerText()) && /Home Screen/.test(await p.locator('.toast').innerText()), 'tapping Install on an iPhone shows one short message: tap Share, then Add to Home Screen');
      await p.goto(U + '/#/help'); await p.waitForSelector('#happ'); const hs = await p.locator('#happ').innerText(); ok(/Install the app/.test(hs) && /Notifications/.test(hs) && !/Share button|Safari|Open the browser|https|first/.test(hs), 'Help on an iPhone: two plain rows with no instructions: ' + JSON.stringify(hs));
      await p.click('#happ [data-app=push]'); await p.waitForSelector('.toast'); ok(/Home Screen first/.test(await p.locator('.toast').innerText()), 'tapping Notifications on an iPhone that has not installed the app says to add it to the Home Screen first'); await ctx.close(); }
    { const { ctx, p } = await mk({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1' }, `Object.defineProperty(navigator, 'standalone', { get: () => true });`); await p.goto(U + '/'); await p.waitForSelector('.nav'); await sleep(3000); ok((await p.locator('.ibar').count()) === 0, 'in the installed iPhone app there is no install bar'); await ctx.close(); }
    // ---------- 4. notifications: banner, subscribing, Help switch ----------
    { const { ctx, p } = await mk({}, stub); await p.goto(U + '/'); await p.waitForSelector('.nav'); await sleep(500);
      await p.waitForSelector('.ibar.in', { timeout: 6000 }); await sleep(450);
      const t = await p.evaluate(() => ({ b: document.querySelector('.ibar b').textContent, s: document.querySelector('.ibar small').textContent, btn: document.querySelector('.ibb').textContent })); ok(t.b === 'Turn on notifications' && t.btn === 'Turn on' && /news/i.test(t.s) && /tips win/.test(t.s), 'a bar offers to turn on notifications: ' + JSON.stringify(t)); await p.screenshot({ path: out + '/notify-light.png' });
      ok((await p.evaluate(() => window.__asked)) === 0, 'the browser permission box is not shown until the person taps');
      await p.click('.ibb'); await sleep(1500); ok((await p.evaluate(() => window.__asked)) === 1, 'tapping Turn on asks for permission once');
      const so = await p.evaluate(() => window.__subOpts); ok(so && so.uvo === true && so.keyLen === 65, 'it subscribes with the site key (65 bytes), userVisibleOnly');
      ok((await A('/settings')).pushSubs === 1, 'the server now has this phone\'s subscription'); ok((await p.locator('.ibar').count()) === 0, 'the bar goes away');
      await p.goto(U + '/#/help'); await p.waitForSelector('#happ'); await sleep(700); const rows = await p.evaluate(() => [...document.querySelectorAll('#happ .hr')].map(r => ({ t: r.querySelector('b').textContent, s: r.querySelector('small').textContent, sw: r.querySelector('.nsw') ? r.querySelector('.nsw').classList.contains('on') : null })));
      ok(rows.length === 2 && rows[0].t === 'Install the app' && rows[1].t === 'Notifications' && rows[1].sw === true && rows[1].s === 'News and won tickets.', 'Help > Get the app: Install row, and Notifications is On: ' + JSON.stringify(rows)); await p.screenshot({ path: out + '/help-on.png' });
      await p.click('#happ [data-app=push]'); await sleep(1200); ok((await A('/settings')).pushSubs === 0 && (await p.locator('#happ .nsw.on').count()) === 0, 'the Help switch turns notifications off and the server forgets the phone');
      await p.click('#happ [data-app=push]'); await sleep(1500); ok((await A('/settings')).pushSubs === 1 && (await p.locator('#happ .nsw.on').count()) === 1, 'and on again');
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on Help'); ok(p.__errs.length === 0, 'no page errors: ' + p.__errs.join('|')); await ctx.close(); }
    { const { ctx, p } = await mk({}, stub); await p.goto(U + '/'); await p.waitForSelector('.ibar.in', { timeout: 6000 }); await p.evaluate(() => { window.__willDeny = true; }); await p.click('.ibb'); await sleep(1200);
      ok((await p.locator('.ibar').count()) === 0 && (await A('/settings')).pushSubs === 1, 'if the person says no, the bar goes away and nothing is saved');
      const x = await p.evaluate(() => Number(localStorage.getItem('kt_nb_x'))); ok(x > Date.now() + 13 * 86400000, 'and does not ask again for 14 days');
      await p.goto(U + '/#/help'); await p.waitForSelector('#happ'); await sleep(600); ok(!/Blocked|settings/.test(await p.locator('#happ').innerText()) && (await p.locator('#happ .nsw').count()) === 1 && (await p.locator('#happ .nsw.on').count()) === 0, 'Help keeps a plain Notifications switch (off) with no instructions');
      await p.click('#happ [data-app=push]'); await p.waitForSelector('.toast'); ok(/blocked/i.test(await p.locator('.toast').innerText()), 'tapping it after a refusal shows one short message: blocked for this site'); await ctx.close(); }
    // a plain (non-secure) address like the VPS link: no instruction text anywhere, a short message on tap
    { const { ctx, p } = await mk({}); await p.goto(U + '/#/help'); await p.waitForSelector('#happ'); await sleep(500); const t = await p.locator('#happ').innerText();
      ok(/Install the app/.test(t) && /Install/.test(t) && /Notifications/.test(t) && !/menu|three dots|https|secure|Needs/i.test(t), 'Help on a plain address: Install button and Notifications, no go-here-do-this text: ' + JSON.stringify(t));
      await p.click('#happ [data-app=install]'); await p.waitForSelector('.toast'); ok(/cannot install/.test(await p.locator('.toast').innerText()), 'tapping Install where the browser cannot shows one short message'); await ctx.close(); }
    // ---------- 5. the service worker, and how a push looks ----------
    { const { ctx, p } = await mk(); await p.goto(U + '/'); await p.waitForSelector('.nav'); await sleep(1500);
      const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/'); return r ? { scope: r.scope, state: r.active && r.active.state, script: r.active && r.active.scriptURL } : null; }); ok(sw && sw.state === 'activated' && /\/sw\.js$/.test(sw.script) && sw.scope === U + '/', 'the service worker is installed for the whole site: ' + JSON.stringify(sw));
      const mf = await (await fetch(U + '/manifest.webmanifest')).json(); ok(mf.display === 'standalone' && mf.start_url === '/' && mf.icons.some(i => i.sizes === '192x192') && mf.icons.some(i => i.sizes === '512x512') && mf.name === 'pawaTips', 'the app manifest is complete'); const swr = await fetch(U + '/sw.js'); ok(swr.headers.get('cache-control') === 'no-cache' && /javascript/.test(swr.headers.get('content-type')), 'sw.js is never cached');
      await ctx.close(); }
    // The worker's own code run against a stand-in for the browser's worker object (headless Chromium never grants notification permission, so the real thing cannot be shown there).
    { const vm = require('vm'); const handlers = {}, shown = [], opened = [], origin = 'https://pawatips.example';
      const sandbox = { URL, self: { location: { origin }, skipWaiting: () => {}, clients: { claim: () => Promise.resolve(), matchAll: async () => sandbox.__clients, openWindow: async u => { opened.push(u); return {}; } }, registration: { showNotification: async (t, o) => { shown.push({ t, o }); } }, addEventListener: (n, f) => { handlers[n] = f; } }, __clients: [] };
      vm.createContext(sandbox); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8'), sandbox);
      const push = async data => { const ps = []; handlers.push({ data: { json: () => (typeof data === 'string' ? JSON.parse(data) : data), text: () => String(data) }, waitUntil: x => ps.push(x) }); await Promise.all(ps); return shown[shown.length - 1]; };
      const n = await push({ kind: 'news', title: 'Big weekend: Arsenal at home', body: 'Our team has the full list of picks.', image: '/n/abc?v=1', url: '/#/n/abc', tag: 'news-abc' });
      ok(n.t === 'Big weekend: Arsenal at home' && n.o.body === 'Our team has the full list of picks.' && n.o.image === '/n/abc?v=1' && n.o.icon === '/icon-192.png' && n.o.badge === '/favicon-48.png' && n.o.tag === 'news-abc' && n.o.data.url === '/#/n/abc' && !n.o.vibrate, 'a news push shows the title, text, the article picture and the site icon: ' + JSON.stringify(n.o));
      const w = await push({ kind: 'win', title: 'Your tips won!', body: 'VVIP: 3 of 4 tips won. Tap to see the results.', url: '/#/o/zzz', tag: 'win-zzz', image: 'https://evil.example/x.png' });
      ok(w.t === 'Your tips won!' && /3 of 4/.test(w.o.body) && w.o.image === undefined && w.o.data.url === '/#/o/zzz' && Array.isArray(w.o.vibrate), 'a won-ticket push shows the score, vibrates, and refuses a picture from another site');
      const e = await push({ title: 'x'.repeat(500), body: 'y'.repeat(900), url: 'https://evil.example/phish' }); ok(e.t.length === 120 && e.o.body.length === 240 && e.o.data.url === '/', 'a very long message is cut, and a link to another site falls back to the home page');
      const t = await push('not json at all'); ok(t.t === 'pawaTips' && t.o.body === 'not json at all', 'a message that is not JSON still shows as plain text');
      // tapping a notification: reuse an open window, else open a new one
      let focused = 0, navigated = null; sandbox.__clients = [{ url: origin + '/#/', focus: async () => { focused++; return { navigate: async u => { navigated = u; } }; } }];
      let closed = 0; { const ps = []; handlers.notificationclick({ notification: { close: () => closed++, data: { url: '/#/n/abc' } }, waitUntil: x => ps.push(x) }); await Promise.all(ps); }
      ok(closed === 1 && focused === 1 && navigated === origin + '/#/n/abc' && opened.length === 0, 'tapping a notification focuses the open app and goes to the article');
      sandbox.__clients = []; { const ps = []; handlers.notificationclick({ notification: { close: () => {}, data: { url: '/#/o/zzz' } }, waitUntil: x => ps.push(x) }); await Promise.all(ps); } ok(opened[0] === origin + '/#/o/zzz', 'with the app closed, it opens the site at the right page');
    }
  } catch (e) { ok(false, 'crashed: ' + e.stack.split('\n').slice(0, 6).join(' | ')); }
  await b.close(); srv.kill(); console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

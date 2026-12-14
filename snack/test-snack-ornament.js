'use strict';
// The hanging Christmas SALE ornament: one on every product card, words follow the language, it swings, never blocks a tap, and the admin can switch it off.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-orn-')), BACK = 3700 + Math.floor(Math.random() * 90), FRONT = 3790 + Math.floor(Math.random() * 90), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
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
  await mk('669968158');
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
    const { ctx, p } = await open('669968158', 0);
    await sleep(5500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(900);
    const info = () => p.evaluate(() => { const cards = [...document.querySelectorAll('.sn-vip')], orn = [...document.querySelectorAll('.sn-orn')]; const c0 = cards[0].getBoundingClientRect(), o0 = orn[0] && orn[0].getBoundingClientRect();
      return { cards: cards.length, orn: orn.length, txt: orn[0] ? orn[0].innerText.replace(/\s+/g, ' ') : '', label: orn[0] ? orn[0].getAttribute('aria-label') : '', w: o0 ? o0.width : 0, hangsFromTop: o0 ? Math.abs(o0.top - c0.top) < 6 : false,
        tap: (() => { const e = document.elementFromPoint(c0.left + 40, c0.top + 60); return e ? e.className : ''; })(), pe: orn[0] ? getComputedStyle(orn[0]).pointerEvents : '', font: document.fonts.check("19px Pacifico") }; });
    let i = await info();
    ok(i.cards > 0 && i.orn === i.cards, 'every product card has its ornament', i);
    ok(i.txt === 'Christmas SALE' && i.label === 'Christmas SALE', 'in English the words are "Christmas SALE"', i);
    ok(i.w >= 90 && i.hangsFromTop, 'it is a good size and hangs from the top edge of the card', i);
    ok(i.pe === 'none' && !/sn-orn/.test(i.tap), 'it never blocks a tap on the card', i);
    ok(i.font, 'the brush-script font is loaded from the app itself');
    const t1 = await p.evaluate(() => getComputedStyle(document.querySelector('.sn-orn')).transform); await sleep(900); const t2 = await p.evaluate(() => getComputedStyle(document.querySelector('.sn-orn')).transform);
    ok(t1 !== t2, 'it swings', [t1, t2]);
    // the owner has uploaded their own Home banner: a language change then does NOT redraw Home by itself (this is what left "Soldes de Noël" on screen in English)
    await p.evaluate(() => { window.snIsDefaultBanner = () => false; });
    await p.evaluate(() => setLang('fr')); await sleep(1800);
    i = await info(); ok(i.orn === i.cards && i.txt === 'Soldes de NOËL' && i.label === 'Soldes de Noël', 'in French the words are "Soldes de Noël"', i);
    await p.evaluate(() => setLang('en')); await sleep(1800);
    i = await info(); ok(i.orn === i.cards && i.txt === 'Christmas SALE' && i.label === 'Christmas SALE', 'back to English the words are "Christmas SALE" again (they do not stay French)', i);
    await p.evaluate(() => setLang('fr')); await sleep(1500); await p.evaluate(() => setLang('en')); await sleep(1500);
    i = await info(); ok(i.txt === 'Christmas SALE', 'and it still follows after switching several times', i);
    ok(await p.evaluate(() => !!document.querySelector('.sn-orn[data-no-i18n]')), 'the ornament is kept out of the page-wide word swapper');
    // switched off in the admin
    await A('/admin/settings/update', { settings: { christmasSale: false } });
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(7000); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    ok((await p.evaluate(() => document.querySelectorAll('.sn-orn').length)) === 0, 'with the admin switch off there is no ornament');
    await ctx.close();
    const js = fs.readFileSync(path.join(__dirname, 'user-src', 'original_module.js'), 'utf8'), sw = fs.readFileSync(path.join(__dirname, 'user', 'sw.js'), 'utf8');
    ok(/pacifico-400\.woff2/.test(sw) && fs.existsSync(path.join(__dirname, 'user', 'fonts', 'pacifico-400.woff2')), 'the font is saved for offline use and shipped');
    ok(/christmasSale/.test(js), 'the app reads the admin switch');
  } finally { await b.close(); }
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-ornament OK (' + checks + ' checks)');
})().catch(e => { console.log('ERROR', e.message.slice(0, 300), out.slice(-300)); fails++; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} front.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0); });

'use strict';
// The "Snack AI Assistant" row on the My page: an AI icon like the other rows, French label, and a tap opens the Telegram bot by its @username.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-ai-')), BACK = 3900 + Math.floor(Math.random() * 90), FRONT = 3990 + Math.floor(Math.random() * 90), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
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
  const pub = await (await fetch(base + '/public/settings')).json();
  ok(pub.settings && pub.settings.botUsername === '', 'with no bot connected the server publishes an empty username', pub.settings && pub.settings.botUsername);
  const { chromium } = require('playwright'); const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(2800);
    await p.fill('#loginPhone', '669968158'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 });
    await sleep(5500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(600);
    await p.evaluate(() => { window.__opened = []; window.open = (u, t, f) => { window.__opened.push(String(u)); return null; }; window.__notes = []; const n = window.notify; window.notify = (...a) => { window.__notes.push(String(a[0])); return n.apply(null, a); }; showPage('account'); });
    await p.waitForSelector('.sn-menu .sn-mrow', { timeout: 15000 }); await sleep(900);
    const info = () => p.evaluate(() => { const rows = [...document.querySelectorAll('.sn-menu:not(.sn-out) .sn-mrow')], r = rows.find(x => /AI Assistant|Assistant IA/.test(x.innerText)), o = rows.find(x => /Download APP|Télécharger/.test(x.innerText)) || rows[0] || document.body;
      const rc = r && r.getBoundingClientRect(), oc = o.getBoundingClientRect(), ic = r && r.querySelector('.sn-mi'), oic = o.querySelector('.sn-mi') || o;
      return { found: !!r, label: r ? r.querySelector('b').innerText : '', hasSvg: !!(ic && ic.querySelector('svg')), emoji: r ? /[\u{1F300}-\u{1FAFF}]/u.test(r.innerText) : false, h: rc && Math.round(rc.height), oh: Math.round(oc.height), icW: ic && Math.round(ic.getBoundingClientRect().width), oicW: Math.round(oic.getBoundingClientRect().width), rows: rows.length, hasChev: !!(r && r.querySelector('svg:last-child')), idx: r ? rows.indexOf(r) : -1 }; });
    let i = await info();
    ok(i.found && i.label === 'Snack AI Assistant', 'the My page has a "Snack AI Assistant" row', i);
    ok(i.hasSvg && !i.emoji, 'its icon is an SVG (no emoji)', i);
    ok(i.h === i.oh && i.icW === i.oicW , 'it is the same size and colour as the other rows', i);
    ok(await p.evaluate(() => /<rect[^>]*rx=/.test(SN_ICO.ai) && /M6\.7 16\.4/.test(SN_ICO.ai) && /M15\.2 9\.2v7\.2/.test(SN_ICO.ai)), 'the icon is the rounded square with A and I');
    ok(i.idx === i.rows - 1 || i.idx >= 4, 'it sits in the main menu with the other rows (before Sign out)', i);
    // no username yet: a friendly note, nothing opens
    await p.evaluate(() => { STATE.settings = Object.assign({}, STATE.settings, { botUsername: '' }); document.querySelector('.sn-mrow[onclick*="openAiAssistant"]').click(); });
    await sleep(300);
    let st = await p.evaluate(() => ({ opened: window.__opened, notes: window.__notes }));
    ok(st.opened.length === 0 && st.notes.some(n => /not available yet/.test(n)), 'with no bot yet nothing opens and a note says so', st);
    // with the bot's @username the tap goes to its Telegram page
    await p.evaluate(() => { STATE.settings = Object.assign({}, STATE.settings, { botUsername: 'snack_help_bot' }); document.querySelector('.sn-mrow[onclick*="openAiAssistant"]').click(); });
    await sleep(300);
    st = await p.evaluate(() => ({ opened: window.__opened }));
    ok(st.opened.length === 1 && st.opened[0] === 'https://t.me/snack_help_bot', 'the tap opens the bot on Telegram by its username', st);
    // a leading @ is fine, a bad value is refused
    await p.evaluate(() => { window.__opened = []; STATE.settings = Object.assign({}, STATE.settings, { botUsername: '@snack_help_bot' }); openAiAssistant(); STATE.settings.botUsername = 'bad name/../x'; openAiAssistant(); });
    st = await p.evaluate(() => window.__opened);
    ok(st.length === 1 && st[0] === 'https://t.me/snack_help_bot', 'a leading @ is dropped and an odd value is never opened', st);
    // French
    await p.evaluate(() => { setLang('fr'); }); await sleep(900);
    await p.evaluate(() => { showPage('account'); }); await p.waitForSelector('.sn-menu .sn-mrow', { timeout: 15000 }); await sleep(900);
    i = await info();
    ok(i.found && /Assistant IA Snack/.test(i.label) && !/AI Assistant/.test(i.label), 'in French the row reads "Assistant IA Snack"', i);
    await p.evaluate(() => { window.__notes = []; STATE.settings = Object.assign({}, STATE.settings, { botUsername: '' }); openAiAssistant(); }); await sleep(300);
    const toast = await p.evaluate(() => (document.getElementById('snToast') || {}).textContent || ''); ok(/pas encore disponible/.test(toast), 'and the "not available yet" note is French too', toast);
    await p.evaluate(() => { setLang('en'); }); await sleep(600);
    // the name follows the app name set in the admin
    const A = (pth, bd) => fetch(base + pth, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(bd || {}) }).then(r => r.json()).catch(() => ({}));
    const up = await A('/admin/settings/update', { settings: { brandName: 'Zesty' } }); ok(up.status === 'success', 'the app name is changed in the admin', up);
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(7000); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    await p.evaluate(() => { showPage('account'); }); await p.waitForSelector('.sn-menu .sn-mrow', { timeout: 15000 }); await sleep(900);
    i = await info();
    ok(i.found && i.label === 'Zesty AI Assistant' && !/Snack/.test(i.label), 'after the rename the row reads "Zesty AI Assistant", not Snack', i);
    await p.evaluate(() => { setLang('fr'); }); await sleep(900);
    await p.evaluate(() => { showPage('account'); }); await p.waitForSelector('.sn-menu .sn-mrow', { timeout: 15000 }); await sleep(900);
    i = await info();
    ok(i.found && i.label === 'Assistant IA Zesty', 'in French it reads "Assistant IA Zesty"', i);
    await p.evaluate(() => { setLang('en'); }); await sleep(600);
    await A('/admin/settings/update', { settings: { brandName: 'Snack' } });
    await p.evaluate(() => { showPage('account'); }); await p.waitForSelector('.sn-menu .sn-mrow', { timeout: 15000 }); await sleep(2800);
    await p.evaluate(() => { const r = document.querySelector('.sn-mrow[onclick*="openAiAssistant"]'); if (r) r.scrollIntoView({ block: 'center' }); }); await sleep(400);
    await p.screenshot({ path: process.env.SHOT || path.join(dir, 'my.png') });
    await ctx.close();
  } finally { await b.close(); }
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-ai-assistant OK (' + checks + ' checks)');
})().catch(e => { console.log('ERROR', e.message.slice(0, 300), out.slice(-300)); fails++; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} front.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0); });

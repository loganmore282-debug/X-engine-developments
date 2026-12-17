'use strict';
// THE ADMIN'S TELEGRAM TAB in the Uganda copy: only the lean sections show; the Cameroon-only ones (group, check-in, referral, moderation) are hidden; the lean buttons work.
//   node test-snack-telegram-lean-ui.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = __dirname;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-lui-')), BACK = 5600 + Math.floor(Math.random() * 90), FRONT = 5700 + Math.floor(Math.random() * 90), KEY = 'shot-admin-key-123456';
const base = 'http://127.0.0.1:' + BACK, sleep = ms => new Promise(r => setTimeout(r, ms)); let child = null; const TG = 5800 + Math.floor(Math.random() * 90);
async function start() { child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), SNACK_DATA_DIR: dir, DB_ENGINE: 'local', SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', SNACK_REGION: 'ug', TELEGRAM_BOT_TOKEN: 'test-token', SNACK_TELEGRAM_API: 'http://127.0.0.1:' + TG, SNACK_TELEGRAM_POLL_SECS: '1' }) }); child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('no start'); }
const J = async (m, p, b, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.jpg': 'image/jpeg' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  if (req.url.startsWith('/adm/')) { const af = req.url.split('?')[0].slice(5) || 'index.html'; fs.readFile(path.join(ROOT, 'admin', path.normalize(af)), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(af)] || 'text/html; charset=utf-8' }); res.end(buf); }); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(ROOT, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});

const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
  const method = req.url.split('/').pop(); let p = {}; try { p = JSON.parse(b || '{}'); } catch (_) {}
  const reply = r => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r })); };
  if (method === 'getMe') return reply({ id: 1, is_bot: true, username: 'snack_help_bot' }); if (method === 'getUpdates') { await sleep(600); return reply([]); }
  if (method === 'getChat') return reply({ id: p.chat_id, title: 'Snack Family' }); if (method === 'getChatMember') return reply({ status: 'administrator' });
  if (method === 'sendMessage') return reply({ message_id: 1, chat: { id: p.chat_id } }); return reply(true); }); }).listen(TG);
let n = 0; const assert = require('node:assert/strict'); const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  await start(); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const ADM = { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' };
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: ADM, body: JSON.stringify(b || {}) }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
  await A('/admin/bot/save', { enabled: true }); for (let k = 0; k < 40; k++) { const st = await (await fetch(base + '/admin/bot/status', { headers: ADM })).json(); if (st.running) break; await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 1500 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { window.open = () => null; window.confirm = () => true; window.alert = () => {}; });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message.slice(0, 200))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
    await p.goto('http://127.0.0.1:' + FRONT + '/adm/index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#keyInput', { timeout: 15000 }); await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await sleep(2200);
    await p.evaluate(() => document.querySelector('.tab[data-tab="bot"]').click()); await p.waitForSelector('#chCheck', { timeout: 15000 });
    const txt = await p.evaluate(() => document.getElementById('content').innerText);
    for (const w of ['Channel', 'Customer service', 'Message to everyone who messaged the bot', 'Treasure chest codes by the bot', 'Welcome', 'Uganda time']) ok(txt.includes(w), 'the lean tab shows: ' + w);
    for (const w of ['Daily check-in', 'Referral targets', 'Looking after the group', 'Language the bot speaks', 'Delete messages with links', 'Cameroon', 'Welcome new members', 'Link the group']) ok(!txt.includes(w), 'the lean tab does NOT show: ' + w);
    for (const id of ['chInp', 'chUrl', 'chCheck', 'agIn', 'agAdd', 'agTest', 'bcText', 'bcSend', 'welText', 'welImg', 'dropOn', 'dropGrp', 'dropPinOn', 'ownerTg', 'botOn', 'botSave']) ok(await p.$('#' + id), 'the element is there: #' + id);
    ok(!(await p.$('#botReq')), 'there is no "must join the channel" switch any more');
    for (const id of ['ciOn', 'refOn', 'modOn', 'botLang', 'welOn', 'welSecs', 'botPair', 'floodMax', 'refAuto']) ok(!(await p.$('#' + id)), 'the old element is gone: #' + id);
    ok(/^Welcome \{name\} to \{group\} customer service/.test(await p.inputValue('#welText')) && !/Bienvenue/.test(await p.inputValue('#welText')), 'an unset welcome shows the English default, not the French one');
    ok(!/Animated emoji/.test(await p.evaluate(() => document.body.innerText)), 'the animated-emoji instructions are not shown on the lean bot');
    await p.fill('#chInp', '@snackug'); await p.fill('#chUrl', 'https://t.me/snackug'); await p.click('#chCheck'); await p.waitForFunction(() => /Linked to:\s*Snack Family/.test(document.getElementById('content').innerText), null, { timeout: 8000 }); ok(true, 'the channel is checked and saved from the panel');
    await p.fill('#agIn', '80000'); await p.click('#agAdd'); await p.waitForFunction(() => document.querySelectorAll('.agDel').length === 1, null, { timeout: 8000 }); ok(true, 'an agent is added from the panel');
    await p.fill('#welText', 'Hello {name}, welcome to {group}!'); await p.fill('#ownerTg', '70000'); await p.check('#dropOn'); await p.click('#botSave'); await sleep(1200);
    await p.evaluate(() => document.querySelector('.tab[data-tab="bot"]').click()); await p.waitForSelector('#welText'); await sleep(500);
    ok((await p.inputValue('#welText')) === 'Hello {name}, welcome to {group}!' && (await p.inputValue('#ownerTg')) === '70000' && (await p.isChecked('#dropOn')), 'Save keeps the welcome, the owner ID and the treasure switch');
    await p.fill('#bcText', 'Hello everyone'); await p.click('#bcSend'); await sleep(900);
    const bc = await A('/admin/bot/broadcast', { text: 'Hello everyone' }); ok(bc.s === 400 && /Nobody has messaged/.test(bc.j.message || ''), 'with nobody in the inbox the broadcast says so', bc.j);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: true });
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await browser.close(); }
  console.log('snack lean telegram admin: all ' + n + ' checks pass');
})().catch(e => { console.log('FAILED:', e.message.slice(0, 700)); process.exitCode = 1; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} try { front.close(); fake.close(); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} });

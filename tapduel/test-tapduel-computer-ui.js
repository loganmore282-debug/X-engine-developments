'use strict';
// TAP DUEL PLAY THE COMPUTER in a real browser: the lobby shows a second button (only while the owner has the computer on); it starts a round at once with no searching; the opponent
// is shown as a robot called Computer; there is no emoji row against it; the result and the history name the Computer; the button disappears when the owner switches the computer off.
//   node test-tapduel-computer-ui.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-cpuui-')), API = 6000 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'cpu-ui-admin-key-123456789', ROOT = __dirname + '/user/';
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_COUNTDOWN_MS: '4000', TAPDUEL_PUSH_FAKE: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
web.on('upgrade', (req, socket, head) => { const up = require('net').connect(API, '127.0.0.1', () => { up.write(req.method + ' ' + req.url.replace(/^\/k7x2/, '') + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); up.write(head); socket.pipe(up); up.pipe(socket); }); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); });
web.listen(WEB, '127.0.0.1');
const sleep = ms => new Promise(r => setTimeout(r, ms)), B_ = 'http://127.0.0.1:' + API;
const J = async (m, p, b, tok, adm) => { const r = await fetch(B_ + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const EMO = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'], ANIM = ['spin', 'cry', 'pop', 'drop', 'clap', 'down', 'up', 'shake', 'glow', 'jit'];

(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(B_ + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    const mk = async (ph) => { const su = await J('POST', '/auth/signup', { phone: ph, password: 'secret12' }); return su.j; };
    const a = await mk('+256771000001'); await J('POST', '/register', { referralCode: '' }, a.token);
    await J('POST', '/admin/deposit', { userId: a.uid, amount: 100000, note: 't' }, null, true);
    const saveC = (o) => J('POST', '/admin/tapduel/save', Object.assign({ enabled: true, stakes: [2500, 5000], seconds: [6], feePct: 10, maxTps: 12, needsDeposit: true }, o), null, true);
    eq((await saveC({ computerOn: true, computerLevel: 'easy', computerRanks: true })).s, 200, 'saved');
    const open = async (ph) => { const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); } catch (e) {} });
      await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await p.waitForSelector('#au_l:not(.hide)'); await p.fill('#l_ph', ph); await p.fill('#l_pw', 'secret12'); await p.press('#l_pw', 'Enter'); await p.waitForSelector('.home .td-stake', { timeout: 20000 }); return p; };
    const p = await open('771000001');
    ok(await p.locator('#tdGoCpu').count() === 1, 'the lobby has a Play the computer button'); ok(/Play the computer/.test(await p.locator('#tdGoCpu').innerText()), 'it says so');
    const shot = process.env.TD_SHOTS; if (shot) { await p.evaluate(() => { var b = document.getElementById('tdGoCpu'); if (b) b.scrollIntoView({ block: 'center' }); }); await sleep(400); await p.screenshot({ path: shot + '/computer-lobby.png' }); }
    await p.click('.td-stake >> nth=0'); const t0 = Date.now(); await p.click('#tdGoCpu');
    await p.waitForSelector('.td-cd', { timeout: 20000 }); ok(Date.now() - t0 < 6000, 'the match was found at once (no searching wait)', Date.now() - t0);
    ok(/Computer/.test(await p.locator('.td-cd .td-who.opp').innerText()), 'the opponent is called Computer'); eq(await p.locator('.td-cd .td-who.opp .td-av.cpu').count(), 1, 'with the robot picture');
    eq(await p.locator('#tdEmo').count(), 0, 'no emoji row against the computer');
    await p.waitForSelector('#tdPad', { timeout: 20000 }); eq(await p.locator('#tdEmo').count(), 0, 'nor in the battle');
    if (shot) await p.screenshot({ path: shot + '/computer-battle.png' });
    const box = await p.locator('#tdPad').boundingBox(); const t1 = Date.now(); while (Date.now() - t1 < 5600) { try { await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); } catch (_) { break; } await sleep(90); }
    await p.waitForSelector('.td-res', { timeout: 30000 }); eq(await p.locator('#tdEmo').count(), 0, 'no emoji row on the result');
    if (shot) await p.screenshot({ path: shot + '/computer-result.png' });
    const resTxt = await p.locator('.td-res').innerText(); ok(/Computer/.test(resTxt), 'the result names the Computer', resTxt.slice(0, 200));
    // the lobby again: history says Computer
    await p.evaluate(() => { S.stack = []; tab('home'); }); await p.waitForSelector('.home .td-stake'); await p.evaluate(() => tdHomeTab('my')); await sleep(300); ok(/Computer/.test(await p.locator('#tdHomeList').innerText()), 'My Duels lists the round against Computer', (await p.locator('#tdHomeList').innerText()).slice(0, 120));
    // the owner switches it off: the button goes
    eq((await saveC({ computerOn: false })).s, 200, 'computer off'); await p.evaluate(() => { S.stack = []; tab('home'); loadDuelConfig && loadDuelConfig(true); }); await sleep(800); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('.home .td-stake', { timeout: 20000 });
    eq(await p.locator('#tdGoCpu').count(), 0, 'the button is gone while the computer is off');
    eq(errs, [], 'no script errors in the app');
  } finally { await browser.close(); }
  console.log('PASS: Tap Duel play the computer in the app (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); web.close(); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });

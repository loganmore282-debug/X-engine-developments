'use strict';
// MATATU: the phone screens AND the real server together (no stand-ins): quit, one phone losing its line, both phones losing their line.
//   node test-matatu-linkflow.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-conn-')), API = 5700 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'ui-admin-key-123456789012', ROOT = __dirname + '/user/', SHOTS = process.argv[2] || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_PUSH_FAKE: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
web.on('upgrade', (req, socket, head) => { const up = require('net').connect(API, '127.0.0.1', () => { up.write(req.method + ' ' + req.url.replace(/^\/k7x2/, '') + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); up.write(head); socket.pipe(up); up.pipe(socket); }); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://127.0.0.1:' + API, J = async (m, p, b, tok, adm) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 20, disconnectSecs: 3, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 30, pairLimit: 50 }, null, true);
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 50000, note: 'test' }, null, true); return su.j; };
    await mk('+256773000001'); await mk('+256774000002');
    const open = async (ph, vw, vh) => {
      const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const p = await ctx.newPage(); p._ctx = ctx; p._w = vw;
      p.on('pageerror', e => errs.push(String(e.message))); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
      await p.addInitScript(() => {
        try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {}
        window.__sfx = []; const of = window.fetch; window.fetch = function (u, o) { const r = of.apply(this, arguments); const m = /\/sound\/([a-z_0-9]+)\.mp3/.exec(String(u)); return m ? r.then(x => { const oa = x.arrayBuffer.bind(x); x.arrayBuffer = () => oa().then(ab => { ab.__n = m[1]; return ab; }); return x; }) : r; };
        class AC { constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
          resume() { return Promise.resolve(); }
          decodeAudioData(ab, ok) { const b = { __n: ab.__n, duration: 1, length: 44100, sampleRate: 44100, numberOfChannels: 1 }; if (ok) ok(b); return Promise.resolve(b); }
          createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {} }; }
          createBufferSource() { const o = { buffer: null, connect() {}, stop() {}, start() { window.__sfx.push(o.buffer && o.buffer.__n); } }; return o; } }
        window.AudioContext = AC; window.webkitAudioContext = AC;
      });
      await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' });
      await p.waitForSelector('#l_ph', { timeout: 20000 });
      await p.fill('#l_ph', ph); await p.fill('#l_pw', 'secret12'); await p.click('#au_l .go'); await p.waitForSelector('.home .td-stake', { timeout: 25000 }); return p;
    };
    const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, p._w + '-' + name + '.png') }); };
    const A = await open('773000001', 390, 780), Bp = await open('774000002', 320, 640);
    const start = async () => {
      for (const p of [A, Bp]) { await p.evaluate(async () => { try { if (window._mtShow) window._mtShow.stop(); } catch (e) {} await tdLobby(); }); await p.waitForSelector('.home .td-stake', { timeout: 8000 }); }
      await A.click('.td-stake >> nth=1'); await A.click('#tdGo'); await A.waitForSelector('.td-find', { timeout: 8000 });
      await Bp.click('.td-stake >> nth=1'); await Bp.click('#tdGo');
      await A.waitForSelector('#mtTable', { timeout: 10000 }); await Bp.waitForSelector('#mtTable', { timeout: 10000 }); await sleep(1200);
    };
    const res = async (p, ms) => { await p.waitForSelector('.td-res', { timeout: ms || 15000 }); await sleep(500); return p.locator('.td-res').innerText(); };

    // 1. QUIT: A leaves, A loses, B wins the pot
    await start();
    await A.click('#mtQuit'); await A.waitForSelector('#mtQuitSheet.on'); await A.click('#mtQleave');
    const qa = await res(A), qb = await res(Bp);
    ok(/You lost/.test(qa) && /left the game/i.test(qa), 'quit: the quitter sees a loss and that they left', qa.slice(0, 160));
    ok(/You won/.test(qb) && /left the game/i.test(qb), 'quit: the other player wins and is told the player left', qb.slice(0, 160));
    ok(/pot|wallet/i.test(qb), 'quit: the winner is told the pot is theirs', qb.slice(0, 200));

    // 2. ONE PHONE LOSES ITS LINE for longer than the limit (3 s here): it loses, the other is told the player disconnected
    await start();
    await Bp._ctx.setOffline(true);
    const da = await res(A, 20000);
    ok(/You won/.test(da) && /Player disconnected/.test(da), 'one phone offline past the limit: the other wins and reads "Player disconnected"', da.slice(0, 200));
    await Bp._ctx.setOffline(false);
    const db = await res(Bp, 20000);
    ok(/You lost/.test(db) && /disconnected/i.test(db), 'the phone that was offline sees that it lost by being disconnected once the line is back', db.slice(0, 200));

    // 2b. a short glitch (shorter than the limit) costs nothing
    await start();
    await Bp._ctx.setOffline(true); await sleep(1300); await Bp._ctx.setOffline(false); await sleep(2500);
    ok(await A.locator('.td-res').count() === 0 && await Bp.locator('.td-res').count() === 0, 'a line that drops for 1.3 s (limit 3 s) does not end the game');
    ok(await Bp.locator('#mtConn').count() === 0, 'and the connection screen is gone once the line is back');
    await A.click('#mtQuit'); await A.waitForSelector('#mtQuitSheet.on'); await A.click('#mtQleave'); await res(A); await res(Bp);

    // 3. BOTH PHONES lose their line: the game is cancelled and both fees go back
    await start();
    await Promise.all([A._ctx.setOffline(true), Bp._ctx.setOffline(true)]);
    await sleep(4800);
    await Promise.all([A._ctx.setOffline(false), Bp._ctx.setOffline(false)]);
    const ca = await res(A, 20000), cb = await res(Bp, 20000);
    ok(/Game cancelled/.test(ca) && /Game cancelled/.test(cb), 'both phones offline past the limit: the game is cancelled for both', [ca.slice(0, 120), cb.slice(0, 120)]);
    ok(!/You won|You lost/.test(ca + cb), 'and nobody is told they won or lost');
    ok(await A.evaluate(() => document.querySelectorAll('body > canvas').length) === 0 && await Bp.evaluate(() => document.querySelectorAll('body > canvas').length) === 0, 'no confetti on a cancelled game');
    eq(errs.filter(e => !/WebSocket|net::|Failed to fetch/i.test(e)), [], 'no script errors on either phone');
    console.log(`all ${n} checks pass`);
  } catch (e) { console.error('FAIL', e.message); console.error(errs.slice(0, 6)); console.error(out.split('\n').slice(-14).join('\n')); process.exitCode = 1; }
  await browser.close(); child.kill(); web.close(); setTimeout(() => process.exit(process.exitCode || 0), 300);
})();

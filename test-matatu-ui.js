'use strict';
// MATATU member app in a real browser against the real server: two phones, Home -> the lobby -> Find player -> the table -> a whole game played through the screens -> the result.
// Saves a picture of each screen to the folder given as the first argument (when there is one).   node test-matatu-ui.js [pictures-folder]
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-ui-')), API = 5600 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'ui-admin-key-123456789012', ROOT = __dirname + '/user/', SHOTS = process.argv[2] || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_PUSH_FAKE: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
web.on('upgrade', (req, socket, head) => { const up = require('net').connect(API, '127.0.0.1', () => { up.write(req.method + ' ' + req.url.replace(/^\/k7x2/, '') + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); up.write(head); socket.pipe(up); up.pipe(socket); }); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://127.0.0.1:' + API, J = async (m, p, b, tok, adm) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 20, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 30, pairLimit: 50 }, null, true);
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 50000, note: 'test' }, null, true); return su.j; };
    await mk('+256771000001'); await mk('+256772000002');
    const open = async (ph) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const p = await ctx.newPage();
      p.on('pageerror', e => errs.push(String(e.message))); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
      await p.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {} });
      // a stand-in speaker: it records WHICH sound file is started (the game files are fetched by name, so the name is tagged on the bytes)
      await p.addInitScript(() => {
        window.__sfx = []; const of = window.fetch; window.fetch = function (u, o) { const r = of.apply(this, arguments); const m = /\/sound\/([a-z_0-9]+)\.mp3/.exec(String(u)); return m ? r.then(x => { const oa = x.arrayBuffer.bind(x); x.arrayBuffer = () => oa().then(ab => { ab.__n = m[1]; return ab; }); return x; }) : r; };
        class AC { constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
          resume() { return Promise.resolve(); }
          decodeAudioData(ab, ok) { const b = { __n: ab.__n, duration: 1, length: 44100, sampleRate: 44100, numberOfChannels: 1 }; if (ok) ok(b); return Promise.resolve(b); }
          createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {} }; }
          createBufferSource() { const o = { buffer: null, connect() {}, stop() {}, start() { window.__sfx.push(o.buffer && o.buffer.__n); } }; return o; } }
        window.AudioContext = AC; window.webkitAudioContext = AC;
      });
      await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' });
      await p.waitForSelector('#au_l:not(.hide) #l_ph, #l_ph', { timeout: 20000 });
      await p.fill('#l_ph', ph); await p.fill('#l_pw', 'secret12'); await p.click('#au_l .go'); await p.waitForSelector('.home .td-stake', { timeout: 25000 }); return p;
    };
    const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
    const A = await open('771000001'), Bp = await open('772000002');
    const home = await A.locator('.home').innerText();
    ok(/Deposit/.test(home) && /Withdraw/.test(home) && /Find player/.test(home) && /Live Games/.test(home) && /My Games/.test(home), 'Home has Deposit, Withdraw, the Matatu lobby, Live Games and My Games', home.slice(0, 200));
    ok(!/boost/i.test(await A.evaluate(() => document.body.innerText)), 'no boost anywhere on Home');
    eq(await A.locator('.nav button').allInnerTexts(), ['Home', 'Ranks', 'Team', 'Account'], 'the four tabs are still there');
    await shot(A, '01-home');
    await A.click('.home .rl'); await sleep(350); ok(/How Matatu works/.test(await A.locator('#tdRules').innerText()), 'the rules sheet explains Matatu'); await shot(A, '02-rules'); await A.click('.td-x'); await sleep(300);
    await A.click('.td-stake >> nth=1'); await A.click('#tdGo'); await A.waitForSelector('.td-find', { timeout: 8000 }); await sleep(500); await shot(A, '03-searching');
    ok(/Finding a player/.test(await A.locator('.td-find').innerText()), 'searching screen');
    await Bp.click('.td-stake >> nth=1'); await Bp.click('#tdGo');
    await A.waitForSelector('#mtTable', { timeout: 10000 }); await Bp.waitForSelector('#mtTable', { timeout: 10000 });
    await sleep(250); await shot(A, '04-dealing'); await sleep(900); await shot(A, '05-table-A'); await shot(Bp, '05-table-B');
    eq(await A.locator('.mt-hand .mt-c').count(), 5, 'five cards in hand'); eq(await Bp.locator('.mt-hand .mt-c').count(), 5, 'five cards on the other phone too');
    ok(/your turn|their turn|dealing/i.test(await A.locator('.mt-turn em').innerText()), 'the turn label is there');
    // play the whole game through the screens: the phone whose turn it is plays the first card it was offered, picks, passes or cuts
    let askSeen = false, moves = 0, shots = 0;
    const step = async (p) => {
      const st = await p.evaluate(() => { const v = _td.view; if (!v || v.phase !== 'playing' || !v.yourTurn) return null; const c = v.g.can || {}; return { cut: !!c.cut, play: c.play || [], draw: !!c.draw, pass: !!c.pass }; });
      if (!st) return false;
      if (st.cut && moves >= 4 && Math.random() < .9) { await p.evaluate(() => mtSend({ t: 'cut' })); return true; }
      if (st.play.length) { const c = st.play[0]; await p.click('.mt-hand .mt-c[data-c="' + c + '"]'); if (c.startsWith('A')) { await p.waitForSelector('#mtSheet.on'); if (!askSeen) { askSeen = true; await sleep(300); await shot(p, '06-ace-picker'); } await p.click('.mt-suits button >> nth=0'); } return true; }
      if (st.draw) { await p.click('.mt-stock'); return true; }
      if (st.pass) { await p.click('.mt-pile'); return true; }
      return false;
    };
    for (let i = 0; i < 400; i++) {
      const done = await A.evaluate(() => _td.phase === 'done') && await Bp.evaluate(() => _td.phase === 'done'); if (done) break;
      const a = await step(A), b = await step(Bp); if (a || b) { moves++; if (moves === 6 && shots === 0) { shots = 1; await shot(A, '07-midgame-A'); await shot(Bp, '07-midgame-B'); } }
      await sleep(60);
    }
    await A.waitForSelector('.td-res', { timeout: 15000 }); await Bp.waitForSelector('.td-res', { timeout: 15000 }); await sleep(700);
    const cvA = await A.evaluate(() => document.querySelectorAll('body > canvas').length), cvB = await Bp.evaluate(() => document.querySelectorAll('body > canvas').length);
    const winText = await A.locator('.td-res').innerText(), drawGame = /draw/i.test(winText) && /draw/i.test(await Bp.locator('.td-res').innerText());
    ok(drawGame || cvA + cvB === 1, 'the confetti canvas runs on the winner phone only', [cvA, cvB]);
    if (cvA) await shot(A, '08-confetti-winner'); else if (cvB) await shot(Bp, '08-confetti-winner');
    const ra = await A.locator('.td-res').innerText(), rb = await Bp.locator('.td-res').innerText();
    ok(/You won!|You lost|draw/i.test(ra) && /You won!|You lost|draw/i.test(rb), 'both phones show a result', [ra.slice(0, 60), rb.slice(0, 60)]);
    ok(/Fair shuffle proof/.test(ra), 'the fair-shuffle proof is on the result');
    ok(moves > 3, 'a real game was played through the screens', moves);
    const sfA = await A.evaluate(() => window.__sfx), sfB = await Bp.evaluate(() => window.__sfx);
    ok(sfA.filter(x => x === 'mt_play').length >= 2 && sfB.filter(x => x === 'mt_play').length >= 2, 'the card-play sound plays on both phones (mine at the tap, theirs from the events)', [sfA.length, sfB.length]);
    ok(sfA.concat(sfB).filter(x => x === 'mt_win').length === 1 || /draw/i.test(ra), 'exactly one phone (the winner) hears the win cheer', [sfA.filter(x => x === 'mt_win').length, sfB.filter(x => x === 'mt_win').length]);
    ok(sfA.concat(sfB).every(x => ['mt_play', 'mt_draw', 'mt_ask', 'mt_no', 'mt_win', 'trade', 'sel', 'dur', 'win'].includes(x)), 'only known sounds are played', sfA.concat(sfB).filter((x, i, a) => a.indexOf(x) === i));
    await shot(A, '08-result-A'); await shot(Bp, '08-result-B');
    const wa = (await J('GET', '/account', undefined, (await J('POST', '/auth/login', { phone: '+256771000001', password: 'secret12' })).j.token)).j.account.walletBalance, wb = (await J('GET', '/account', undefined, (await J('POST', '/auth/login', { phone: '+256772000002', password: 'secret12' })).j.token)).j.account.walletBalance;
    eq(wa + wb, 100000, 'the two wallets still add up to 100,000: nothing appears or vanishes'); ok(wa !== wb || /draw/i.test(ra), 'the winner was paid');
    // back to the lobby, then the pages that stayed: Account (no Boost), Game history
    await A.click('.td-res .td-btn.alt'); await sleep(600); await A.waitForSelector('.home .td-stake'); await A.evaluate(() => { S.stack = []; tab('account'); }); await sleep(500);
    const acc = await A.locator('.mn').innerText(); ok(!/boost/i.test(acc) && /Matatu history/.test(acc), 'Account has Matatu history and no Boost', acc.slice(0, 200)); await shot(A, '09-account');
    await A.evaluate(() => { go('duels'); }); await sleep(700); ok(/WIN|LOSS|DRAW/.test(await A.locator('.pg').innerText()), 'Game history lists the game'); await shot(A, '10-history');
    eq(errs.filter(e => !/WebSocket|net::|Failed to fetch/i.test(e)), [], 'no script errors on either phone');
    console.log(`all ${n} checks pass`);
  } catch (e) { console.error('FAIL', e.message); console.error(errs.slice(0, 6)); console.error(out.split('\n').slice(-14).join('\n')); process.exitCode = 1; }
  await browser.close(); child.kill(); web.close(); setTimeout(() => process.exit(process.exitCode || 0), 300);
})();

'use strict';
// TEST ONLY: two real phones (390 x 780) on a real server with the cards of each game written by the test (mt-scripted-deal.js). Used by test-matatu-motion-ui.js.
//   const rig = await require('./test-helpers/mt-rig.js').start({ audio: true });
//   const S = await rig.startGame({ hands: [[...], [...]], top: '9S', stock: [...], cutCard: '5H', turn: 0 });   // S[0] = the phone of seat 0
//   ... rig.tap(S[0], '7H') ... await rig.stop();
// audio: true replaces AudioContext in every page by a recorder (window.__snd = [{ name, gain, at }]) that decodes the real mp3 files, so a test can see WHICH sound was started and how loud.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
exports.start = async function (opt) {
  opt = opt || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-rig-')), API = (() => { const bad = new Set([6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697]);   /* ports Chrome refuses to open (ERR_UNSAFE_PORT) */
    for (;;) { const a = 6100 + Math.floor(Math.random() * 300); if (!bad.has(a) && !bad.has(a + 320)) return a; } })(), WEB = API + 320, KEY = 'rig-admin-key-123456789012', WROOT = path.join(ROOT, 'user') + '/';
  const SCRIPT = path.join(dir, 'deal.json'), SHOTS = opt.shots || '';
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const child = spawn(process.execPath, ['-r', path.join(__dirname, 'mt-scripted-deal.js'), 'server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_PUSH_FAKE: '1', MT_SCRIPT_FILE: SCRIPT }) });
  let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
    if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
    let f = path.join(WROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(WROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = WROOT + 'index.html';
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.mp3': 'audio/mpeg', '.webp': 'image/webp' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
  web.on('upgrade', (req, socket, head) => { const up = require('net').connect(API, '127.0.0.1', () => { up.write(req.method + ' ' + req.url.replace(/^\/k7x2/, '') + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); up.write(head); socket.pipe(up); up.pipe(socket); }); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const B = 'http://127.0.0.1:' + API;
  const J = async (m, p, b, tok, adm) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  for (let i = 0; i < 100; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  const SAVE = { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 60, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 30 };
  await J('POST', '/admin/tapduel/save', SAVE, null, true);
  const toks = {};
  const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 900000, note: 'test' }, null, true); toks[phone] = su.j.token; return su.j; };
  await mk('+256771000001'); await mk('+256772000002');
  const AUDIO = () => {   // runs in the page before anything else: a recording AudioContext that still decodes the real files
    const Real = window.AudioContext || window.webkitAudioContext; window.__snd = [];
    class Rec {
      constructor() { this.r = new Real(); this.destination = this.r.destination; this.state = 'running'; }
      get currentTime() { return this.r.currentTime; } get sampleRate() { return this.r.sampleRate; }
      resume() { return Promise.resolve(); } decodeAudioData(ab, ok, no) { return this.r.decodeAudioData(ab, ok, no); }
      createGain() { return this.r.createGain(); }
      createBufferSource() { const s = this.r.createBufferSource(), st = s.start.bind(s), me = this; let g = null; const cn = s.connect.bind(s);
        s.connect = function (n) { g = n; return cn(n); };
        s.start = function () { let name = ''; try { const bf = window.SND && window.SND.buf; for (const k in bf) if (bf[k] === s.buffer) name = k; } catch (_) {} window.__snd.push({ name, dur: s.buffer ? s.buffer.duration : 0, gain: g && g.gain ? g.gain.value : null, at: Date.now() }); return st.apply(s, arguments); };
        return s; }
    }
    window.AudioContext = Rec; window.webkitAudioContext = Rec;
  };
  const open = async (ph, ctxOpt) => {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, ctxOpt || {})); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(String(e.message))); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
    await p.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {} });
    if (opt.audio) await p.addInitScript(AUDIO);
    await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' });
    await p.waitForSelector('#l_ph', { timeout: 20000 });
    await p.fill('#l_ph', ph); await p.fill('#l_pw', 'secret12'); await p.click('#au_l .go'); await p.waitForSelector('.home .td-stake', { timeout: 25000 }); p._tok = toks['+256' + ph]; return p;
  };
  const A = await open('771000001', opt.ctx), Bp = await open('772000002', opt.ctx);
  const rig = { A, Bp, J, sleep, errs, SAVE, API, WEB, KEY, dir, browser, open };
  rig.shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  rig.startGame = async (deal, rules) => {
    await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, rules || {}), null, true);
    fs.writeFileSync(SCRIPT, JSON.stringify(deal));
    for (const p of [A, Bp]) { await p.evaluate(() => { if (_td.phase !== 'lobby' && window.tdLobby) tdLobby(); }); await p.waitForSelector('.home .td-stake', { timeout: 10000 }); }
    await sleep(300);
    for (const p of [A, Bp]) await p.evaluate(() => loadDuelConfig(true));
    await sleep(300);
    await A.click('.td-stake >> nth=1'); await A.click('#tdGo'); await A.waitForSelector('.td-find', { timeout: 8000 }); await Bp.click('.td-stake >> nth=1'); await Bp.click('#tdGo');
    await A.waitForSelector('#mtTable', { timeout: 10000 }); await Bp.waitForSelector('#mtTable', { timeout: 10000 }); await sleep(1500);
    for (const p of [A, Bp]) await p.waitForFunction(() => _td.view && _td.view.phase === 'playing' && !(_td.view.dealIn > 0), null, { timeout: 8000 });
    await sleep(600);
    const me = await A.evaluate(() => _td.view.me); return me === 0 ? [A, Bp] : [Bp, A];
  };
  rig.endGame = async (S) => { for (const p of S) { const seat = await p.evaluate(() => _td.seat); if (!seat) continue; const r = await J('POST', '/duel/quit', { seat }, p._tok); if (r.s === 200) break; } await sleep(500); await rig.toLobby(); };
  rig.toLobby = async () => { for (const p of [A, Bp]) { await p.waitForSelector('.td-res', { timeout: 10000 }).catch(() => {}); await p.evaluate(() => { if (window.tdLobby) tdLobby(); }); } await sleep(300); };
  rig.tap = async (p, c) => { await p.click('.mt-hand .mt-c[data-c="' + c + '"]'); };
  rig.stop = async () => { try { await browser.close(); } catch (_) {} child.kill(); web.close(); };
  rig.log = () => out;
  return rig;
};

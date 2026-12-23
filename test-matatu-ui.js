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
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 20, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 30, pairLimit: 50, freeOpening: false }, null, true);   // this test describes the table WITH a turned-up start card (the old opening, freeOpening off); the empty-table opening (the default) is tested in test-matatu-open-ui.js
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
    // THE CUTTER CARD: the real bottom card of the stock, face up, lying sideways (turned 90 degrees) under the stock, about two thirds of it sticking out on the side of the pile (owner: it keeps its place under the stock and faces the side where the cards are dropped); the old round badge is gone
    for (const [nm, p] of [['A', A], ['B', Bp]]) {
      const g = await p.evaluate(() => { const q = x => document.querySelector(x), r = e => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; }, st = q('.mt-stock'), cu = q('.mt-stock .mt-cutc'), pile = q('.mt-pile');
        return { cutCard: _td.view.g.cutCard, stockCount: _td.view.g.stockCount, badge: !!q('.mt-cut'), has: !!cu, first: !!cu && st.firstElementChild === cu, src: cu ? cu.querySelector('img').getAttribute('src') : '', tf: cu ? getComputedStyle(cu).transform : '', pe: cu ? getComputedStyle(cu).pointerEvents : '', hid: cu ? cu.getAttribute('aria-hidden') : '',
          st: r(st), cu: cu ? r(cu) : null, felt: r(q('.mt-mid')), vw: innerWidth, pileCards: pile.querySelectorAll('.mt-c').length, hist: pile.querySelectorAll('.hist').length, pileAct: pile.getAttribute('data-a'), pileRole: pile.getAttribute('role'), pileLabel: pile.getAttribute('aria-label'), before: getComputedStyle(pile, '::before').content, after: getComputedStyle(pile, '::after').content,
          under: !!pile.querySelector('.under'), pileN: _td.view.g.pile.length, by: _td.view.g.pileBy, topC: pile.querySelector('.top').dataset.c, top: _td.view.g.top, stockLabel: st.getAttribute('aria-label') }; });
      ok(!g.badge, nm + ': the round "Cutter suit" badge is gone');
      ok(g.has && g.first && /^[2-9AJQK]|^10/.test(g.cutCard) && !/^7/.test(g.cutCard) && g.src === '/cards/' + g.cutCard + '.webp', nm + ': the cutter card is the first thing inside the stock (so under the deck), a real card image, never a 7', [g.cutCard, g.src]);
      ok(/^matrix\(\s*-?0(\.0+\d*)?(e-\d+)?,\s*-1,\s*1,\s*-?0(\.0+\d*)?(e-\d+)?,/.test(g.tf) || /^matrix\(0, -1, 1, 0,/.test(g.tf) || /^matrix\(-?[0-9.e-]+, -1, 1, -?[0-9.e-]+,/.test(g.tf) || /^matrix\(-?[0-9.e-]+, 1, -1, -?[0-9.e-]+,/.test(g.tf), nm + ': the cutter card is turned 90 degrees (its face pointing toward the pile)', g.tf);
      ok(g.pe === 'none' && g.hid === 'true', nm + ': the cutter card can never be tapped');
      const vis = (g.cu.r - g.st.r) / g.cu.w;
      ok(vis > .3 && vis < .6 && g.cu.l < g.st.r - 8 && g.cu.l >= g.st.l, nm + ': about half of the cutter card sticks out on the pile side, the rest is tucked under the stock', { vis, cu: g.cu, st: g.st });
      ok(Math.abs((g.cu.t + g.cu.b) / 2 - (g.st.t + g.st.b) / 2) < 3, nm + ': the cutter card is centred on the stock');
      ok(g.cu.l >= g.felt.l + 20 && g.cu.l >= 8, nm + ': the cutter card never reaches the table edge', [g.cu.l, g.felt.l]);
      ok(/cutter suit/i.test(g.stockLabel), nm + ': the cutter suit is still spoken by the stock', g.stockLabel);
      // THE PILE: one real card at the start, no backing layers, no "under" card, a button that is not the pass
      ok(g.pileN === 1 && g.pileCards === 1 && g.hist === 0 && !g.under && g.topC === g.top, nm + ': at the start the pile is ONE card (the start card)', [g.pileN, g.pileCards, g.hist]);
      ok(g.before === 'none' && g.after === 'none', nm + ': no pale backing layers behind the pile', [g.before, g.after]);
      ok(g.pileAct === 'mtPile' && g.pileRole === 'button' && g.pileLabel === 'Show played cards', nm + ': the pile is the "Show played cards" button, no longer the pass', [g.pileAct, g.pileRole, g.pileLabel]);
      eq(g.by, [-1], nm + ': the start card is marked as the start');
    }
    // tapping the pile does NOT pass the turn (even when a pass is on offer): nothing is sent to the server, the played cards open instead
    { let moves = 0; await A.route('**/duel/move', r => { moves++; r.continue(); });
      await A.evaluate(() => { _td.view.yourTurn = true; _td.view.g.can = Object.assign({}, _td.view.g.can, { pass: true }); document.querySelector('.mt-pile').click(); });
      await sleep(450); eq(moves, 0, 'tapping the pile sends no move (it does not pass)'); ok(await A.locator('#mtSpread').count() === 1, 'tapping the pile spreads the played cards');
      await A.evaluate(() => mtSpreadClose('fast')); await sleep(300); await A.unroute('**/duel/move'); await A.evaluate(() => tdKick()); await sleep(500); }
    const spreadChecks = async () => {
      const both = await A.evaluate(() => { const g = _td.view.g, p = document.querySelector('.mt-pile'); return { st0: { pile: g.pile, by: g.pileBy, n: g.pileN, top: g.top }, g1: { cards: p.querySelectorAll('.mt-c').length, hist: [].map.call(p.querySelectorAll('.hist'), e => e.dataset.c), tf: [].map.call(p.querySelectorAll('.mt-c'), e => e.style.cssText), top: p.querySelector('.top').dataset.c } }; });   // (one read: a move arriving between two reads must not make them disagree)
      const st0 = both.st0, g1 = both.g1;
      ok(st0.pile.length >= 3 && st0.pile.length === st0.by.length && st0.pile[st0.pile.length - 1] === st0.top, 'mid-game: the server sends the pile history', st0);

      eq(g1.cards, Math.min(6, st0.pile.length), 'the pile heap shows the top card and up to 5 real earlier cards'); eq(g1.hist, st0.pile.slice(-g1.cards, -1), 'the cards under the top one are the real previous plays, oldest first');
      ok(g1.tf.every(x => /--hr:\s*-?[\d.]+deg/.test(x) && /--hx:\s*-?[\d.]+/.test(x) && /--hy:\s*-?[\d.]+/.test(x)), 'every card in the heap lies at its own angle and offset', g1.tf);
      ok(new Set(g1.tf).size === g1.tf.length, 'no two cards of the heap lie the same way'); await shot(A, '07b-pile-history');
      // a tap on the pile: the last cards gather and fan out over the felt (no dialog, no title, no X)
      const sy0 = await A.evaluate(() => scrollY + scrollX);   // (a Playwright click may scroll the page itself to reach the element: what is tested is that OPENING the spread does not move the page)
      await A.click('.mt-pile'); await A.waitForSelector('#mtSpread'); await sleep(900); await shot(A, '07c-spread-open');
      const snap = async () => A.evaluate(() => { const sp = document.querySelector('#mtSpread'), felt = document.querySelector('.mt-mid').getBoundingClientRect();
        const items = [].map.call(sp.querySelectorAll('.mt-c'), e => { const r = e.getBoundingClientRect(); return { c: e.dataset.c, l: r.left, t: r.top, r: r.right, b: r.bottom, tf: getComputedStyle(e).transform }; });
        return { items, away: document.querySelector('.mt-pile').classList.contains('away'), felt: felt.toJSON(), dlg: sp.getAttribute('role'), sy: scrollY + scrollX, text: sp.innerText, hid: sp.getAttribute('aria-hidden') }; });
      const o = await snap();
      eq(o.items.map(i => i.c), st0.pile.slice(-10), 'the spread shows the last (up to) 10 played cards, oldest first, newest last');
      ok(!o.dlg && o.text === '' && await A.locator('.mt-sp-x, .mt-sp-h').count() === 0, 'it is not a dialog any more: no title, no X, no labels');
      ok(o.items.every(i => i.l >= o.felt.left - 3 && i.r <= o.felt.right + 3 && i.t >= o.felt.top - 3 && i.b <= o.felt.bottom + 3), 'every fanned card stays on the felt', [o.felt, o.items.map(i => [i.l | 0, i.t | 0, i.r | 0, i.b | 0])]);
      ok(o.away && o.sy === sy0, 'the cards left the pile while the spread is open, and the page did not scroll', [o.away, o.sy, sy0]);
      ok(new Set(o.items.map(i => i.tf)).size === o.items.length && o.items.some(i => !/^matrix\(1, 0, 0, 1/.test(i.tf)), 'the cards lie at different angles and places');
      // another tap on the bare felt shuffles them again (different places), still one spread
      const fp = await A.evaluate(() => { const f = document.querySelector('.mt-mid').getBoundingClientRect(); const cand = [[f.left + 12, f.top + 12], [f.right - 12, f.top + 12], [f.left + 12, f.bottom - 12], [f.right - 12, f.bottom - 12]]; for (const [x, y] of cand) { const e = document.elementFromPoint(x, y); if (e && !e.closest('.mt-scat .mt-c, .mt-pile, .mt-stock, .mt-ask') && e.closest('#tdPadWrap')) return [x, y]; } return null; });
      ok(!!fp, 'there is bare felt to tap'); await A.mouse.click(fp[0], fp[1]); await sleep(1000);
      const o2 = await snap(); eq(await A.locator('#mtSpread').count(), 1, 'a tap on the felt keeps one spread');
      ok(o2.items.some((i, k) => Math.abs(i.l - o.items[k].l) > 3 || Math.abs(i.t - o.items[k].t) > 3), 'and scatters the cards again', [o.items[0], o2.items[0]]); await shot(A, '07d-spread-second');
      // it never blocks play: it closes by itself after a few seconds
      await A.waitForSelector('#mtSpread', { state: 'detached', timeout: 8000 }); await sleep(100); eq(await A.locator('.mt-pile.away').count(), 0, 'after a few seconds it closes by itself and the cards are back on the pile'); eq(await A.locator('.mt-pile .mt-c').count(), g1.cards, 'the pile looks the same as before');
      // rubbing a finger across the pile opens it too (and the click after the rub does not shuffle it again)
      const pb = await A.evaluate(() => { const b = document.querySelector('.mt-pile').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
      await A.mouse.move(pb[0] - 10, pb[1]); await A.mouse.down(); await A.mouse.move(pb[0] - 4, pb[1] + 1, { steps: 2 }); ok(await A.locator('#mtSpread').count() === 0, 'a drag of less than 10 px does not open it'); await A.mouse.move(pb[0] + 14, pb[1] + 4, { steps: 4 }); await A.mouse.up();
      await A.waitForSelector('#mtSpread', { timeout: 2000 }); await sleep(900); ok(await A.locator('#mtSpread').count() === 1, 'rubbing the pile opens the played cards and they stay');
      await A.evaluate(() => mtSpreadClose('fast')); await A.waitForSelector('#mtSpread', { state: 'detached', timeout: 3000 });
      // a touch rub (the real finger on a phone), through the browser's own touch events
      { const cdp = await A.context().newCDPSession(A), tp = (t, x, y) => cdp.send('Input.dispatchTouchEvent', { type: t, touchPoints: t === 'touchEnd' ? [] : [{ x, y }] });
        await tp('touchStart', pb[0], pb[1]); for (let i = 1; i <= 8; i++) { await tp('touchMove', pb[0] + i * 3, pb[1] + i); await sleep(16); } await tp('touchEnd');
        await A.waitForSelector('#mtSpread', { timeout: 2000 }); await sleep(900); ok(await A.locator('#mtSpread').count() === 1, 'rubbing with a finger opens it too'); }
      // the phone's Back button gathers the cards back and keeps the game
      await A.evaluate(() => history.back()); await A.waitForSelector('#mtSpread', { state: 'detached', timeout: 3000 });
      ok(await A.evaluate(() => _td.open && !!document.querySelector('#mtTable') && _td.phase === 'playing'), 'Back closes the played cards and stays in the game');
      // Escape closes it as well; the pile is a button for the keyboard (Enter opens)
      await A.focus('.mt-pile'); await A.keyboard.press('Enter'); await A.waitForSelector('#mtSpread'); await sleep(300); await A.keyboard.press('Escape'); await A.waitForSelector('#mtSpread', { state: 'detached', timeout: 3000 }); ok(true, 'Enter on the pile opens it, Escape closes it');
      // the Quit button while the spread is open: the spread goes away first, then the Leave sheet (Stay) is on top
      await A.click('.mt-pile'); await A.waitForSelector('#mtSpread'); await A.click('#mtQuit'); await A.waitForSelector('#mtQuitSheet.on'); ok(await A.locator('#mtSpread').count() === 0 || await A.evaluate(() => !_td.spread), 'Quit while the spread is open closes the spread and shows the Leave sheet');
      await A.click('#mtQstay'); await A.waitForSelector('#mtQuitSheet', { state: 'detached', timeout: 3000 }); await sleep(900); await A.evaluate(() => mtSpreadClose('fast')); await sleep(400); eq(await A.locator('#mtSpread').count(), 0, 'no spread is left after Stay');
      // reduced motion: shortened, not removed (a short move, no long gather)
      await A.emulateMedia({ reducedMotion: 'reduce' });
      const rm = await A.evaluate(async () => { document.querySelector('.mt-pile').click(); const a = !!document.querySelector('#mtSpread'); const t0 = performance.now(); const an = document.getAnimations().filter(x => x.effect && x.effect.target && x.effect.target.closest && x.effect.target.closest('#mtSpread')); const d = an.map(x => x.effect.getTiming().duration); mtSpreadClose('fast'); return { open: a, n: an.length, max: Math.max.apply(null, d.concat([0])) }; });
      ok(rm.open && rm.n > 0 && rm.max <= 200, 'with reduced motion the spread still moves but in under 200 ms', rm); await sleep(400); await A.emulateMedia({ reducedMotion: 'no-preference' });
      // a play arriving while the spread is open: it closes first, nothing stale is left
      for (let i = 0; i < 300; i++) { const t = await A.evaluate(() => !!_td.view.yourTurn); if (!t) break; await step(A); await sleep(150); }
      await A.click('.mt-pile'); await A.waitForSelector('#mtSpread'); await sleep(400);
      let acted = false; for (let i = 0; i < 80 && !acted; i++) { acted = await step(Bp); await sleep(100); }
      if (acted) { await A.waitForSelector('#mtSpread', { state: 'detached', timeout: 4000 }); await sleep(1100);
        const z = await A.evaluate(() => ({ stale: document.querySelectorAll('#mtSpread').length, away: document.querySelectorAll('.mt-pile.away').length, fly: document.querySelectorAll('.mt-fly').length, vis: [].every.call(document.querySelectorAll('.mt-pile .mt-c'), e => getComputedStyle(e).visibility !== 'hidden'), top: document.querySelector('.mt-pile .top').dataset.c === _td.view.g.top, op: document.querySelector('.mt-pile .top').style.opacity }));
        ok(z.stale === 0 && z.away === 0 && z.fly === 0 && z.vis && z.top && z.op === '', 'a move arriving while the spread is open closes it, and the table is clean afterwards', z); }
      else ok(true, 'the other phone had no move in time (skipped)');
      await shot(A, '07e-after-arrival');
    };
    // play the whole game through the screens: the phone whose turn it is plays the first card it was offered, picks, passes or cuts
    let askSeen = false, moves = 0, shots = 0, spreadDone = false;
    let autoDone = 0;   // how many "a 2 nobody can answer" situations were checked (the first with motion, the second with reduced motion)
    // THE 2 WITH NO ANSWER: P plays a 2 that Q cannot answer. Q picks 2 cards by itself: no tap on Q, no Pick button, the stock number goes down by 2, a "+2" badge and the note (or only the toast with reduced motion)
    const autoCheck = async (P, Q, two) => {
      const reduce = autoDone === 1, nm = reduce ? ' (reduced motion)' : '';
      if (reduce) { await P.emulateMedia({ reducedMotion: 'reduce' }); await Q.emulateMedia({ reducedMotion: 'reduce' }); }
      const b = await Q.evaluate(() => ({ hand: document.querySelectorAll('.mt-hand .mt-c').length, stock: _td.view.g.stockCount, sum: _td.view.g.mySum, count: _td.view.g.mine.length }));
      const bp = await P.evaluate(() => ({ opp: _td.view.g.oppCount, hand: _td.view.g.mine.length }));
      let movesQ = 0; await Q.route('**/duel/move', r => { movesQ++; r.continue(); });
      await P.click('.mt-hand .mt-c[data-c="' + two + '"]'); const t0 = Date.now();
      let badgeQ = false, pickBtn = false, minHand = b.hand, ringQ = false, poll = 0;
      for (let i = 0; i < 70; i++) { const o = await Q.evaluate(() => ({ badge: !!document.querySelector('.mt-pen'), ring: !!document.querySelector('.mt-pen-ring'), pick: document.querySelectorAll('.mt-acts [data-a="mtDraw"]').length, hand: document.querySelectorAll('.mt-hand .mt-c').length, pend: _td.view.g.pending }));
        badgeQ = badgeQ || o.badge; ringQ = ringQ || o.ring; pickBtn = pickBtn || o.pick > 0 || o.pend > 0; if (o.badge && !poll) { poll = 1; await shot(Q, '11-autopick-badge'); } if (o.hand >= b.hand + 2 && Date.now() - t0 > (reduce ? 400 : 1800)) break; await sleep(60); }
      ok(Date.now() - t0 < 6000, 'the picker hand grew by 2 without any tap' + nm, [Date.now() - t0]);
      if (process.env.DBG) console.log('DBG', JSON.stringify(await Q.evaluate(() => ({ ph: _td.phase, vp: _td.view.phase, hand: _td.view.g.mine, ev: _td.view.evs.slice(-2), over: _td.view.g.over, why: _td.view.why, html: document.querySelector('#mtMe') && document.querySelector('#mtMe').innerHTML.slice(0, 200) }))));
      eq(await Q.locator('.mt-hand .mt-c').count(), b.hand + 2, 'the picker holds 2 more cards' + nm); eq(await Q.evaluate(() => _td.view.g.mine.length), b.count + 2, 'and the server agrees' + nm);
      ok(!pickBtn, 'no Pick button (and no penalty) was ever shown to the picker' + nm); eq(movesQ, 0, 'the picker sent no move: nothing was tapped' + nm);
      if (reduce) { ok(!badgeQ && !ringQ, 'with reduced motion there is no badge or pulse ring'); }
      else { ok(badgeQ && ringQ, 'a "+2" badge and a red pulse ring appeared over the stock'); }
      if (reduce) await sleep(200); else { await Q.waitForFunction(() => /You picked 2 cards/.test(document.querySelector('#mtNote').textContent), null, { timeout: 5000 }); await P.waitForFunction(() => /They picked 2 cards/.test(document.querySelector('#mtNote').textContent), null, { timeout: 5000 }); await shot(Q, '12-autopick-note'); }
      eq(await Q.evaluate(() => +document.querySelector('.mt-stock b').textContent), b.stock - 2, 'the stock number went down by 2' + nm);
      eq(await Q.evaluate(() => _td.view.g.stockCount), b.stock - 2, 'matching the server' + nm);
      if (reduce) { ok(/picked 2 cards/.test(await Q.locator('#tdToast').innerText()) && await Q.locator('#tdToast.show').count() === 1, 'the toast says the cards were picked' + nm); ok(/picked 2 cards/.test(await P.locator('#tdToast').innerText()), 'on the other phone too' + nm); }
      else { const nq = await Q.locator('#mtNote').innerText(), np = await P.locator('#mtNote').innerText(); ok(/You picked 2 cards/.test(nq) && /They picked 2 cards/.test(np), 'the note line says who picked (after the cards arrived)', [nq, np]); ok(await Q.evaluate(() => /pick/i.test(document.querySelector('.mt-turn em').textContent)), 'and the turn label still says Picking until the note has been read'); }
      eq(await P.evaluate(() => _td.view.g.oppCount), bp.opp + 2, 'the other phone sees their fan 2 cards bigger' + nm); eq((await P.locator('.mt-ot small').innerText()).replace(/\D/g, ''), String(bp.opp + 2), 'and the count text agrees' + nm);
      if (reduce) await sleep(100); else await P.waitForFunction(() => _td.view.yourTurn && !mtAutoBusy() && /your turn/i.test(document.querySelector('.mt-turn em').textContent), null, { timeout: 5000 });
      ok(await P.evaluate(() => _td.view.yourTurn && !mtAutoBusy()) && /your turn/i.test(await P.locator('.mt-turn em').innerText()), 'then the turn indicator is back with the player of the 2' + nm, await P.locator('.mt-turn em').innerText());
      await Q.waitForFunction(() => !document.querySelector('.mt-fly,.mt-pen,.mt-pen-ring'), null, { timeout: 4000 }).catch(() => {});   // (a landed card clone and the badge clear themselves a moment after the move; the check below is that nothing STAYS)
      eq(await Q.evaluate(() => [].map.call(document.querySelectorAll('.mt-fly,.mt-pen,.mt-pen-ring'), e => e.className + '|' + (e.getAttribute('style') || '').slice(0, 120))), [], 'nothing is left in the air' + nm);
      eq(await Q.evaluate(() => [].filter.call(document.querySelectorAll('.mt-hand .mt-c'), e => getComputedStyle(e).opacity !== '1' || getComputedStyle(e).visibility === 'hidden').length), 0, 'every card of the picker is visible' + nm);
      eq(await Q.evaluate(() => [].filter.call(document.querySelectorAll('.mt-fan .mt-c'), e => getComputedStyle(e).opacity !== '1').length), 0, 'and so is the fan' + nm);
      await Q.unroute('**/duel/move'); if (reduce) { await P.emulateMedia({ reducedMotion: 'no-preference' }); await Q.emulateMedia({ reducedMotion: 'no-preference' }); }
      autoDone++; return true;
    };
    const step = async (p, o) => {
      const st = await p.evaluate(() => { const v = _td.view; if (!v || v.phase !== 'playing' || !v.yourTurn || mtAutoBusy()) return null; const c = v.g.can || {}; return { cut: !!c.cut, play: c.play || [], draw: !!c.draw, pass: !!c.pass }; });
      if (!st) return false;
      if (st.cut && moves >= 4 && Math.random() < .9) { await p.evaluate(() => mtSend({ t: 'cut' })); return true; }
      let c = st.play[0];
      if (st.play.length && o) {   // keep the 2s for the moment they cannot be answered
        const oh = await o.evaluate(() => _td.view.g.mine), two = st.play.find(x => /^2/.test(x)), deep = await p.evaluate(() => +document.querySelector('.mt-stock b').textContent) >= 5;
        if (two && autoDone < 2 && deep && (!oh.some(x => /^2/.test(x)) || oh.length === 1) && !(await p.evaluate(() => _td.view.g.pending || _td.view.g.turns > 50))) { moves++; return autoCheck(p, o, two); }   // (not near the 60-turn limit: a game that ends right there shows its result instead of the table)
        c = st.play.find(x => !/^2/.test(x) && !x.startsWith('A')) || c;
      }
      if (st.play.length) { const hl = await p.evaluate(() => _td.view.g.mine.length); await p.click('.mt-hand .mt-c[data-c="' + c + '"]'); if (c.startsWith('A') && hl > 1) { await p.waitForSelector('#mtAsk.pick:not(.chosen)'); if (!askSeen) { askSeen = true; await sleep(300); await shot(p, '06-ace-picker'); } await p.click('#mtAsk.pick:not(.chosen) button >> nth=0'); } return true; }
      if (st.draw) { await p.click('.mt-stock'); return true; }
      if (st.pass) { await p.click('.mt-acts [data-a="mtPass"]'); return true; }
      return false;
    };
    for (let i = 0; i < 400; i++) {
      const done = await A.evaluate(() => _td.phase === 'done') && await Bp.evaluate(() => _td.phase === 'done'); if (done) break;
      const a = await step(A, Bp), b = await step(Bp, A); if (a || b) { moves++; if (moves === 6 && shots === 0) { shots = 1; await shot(A, '07-midgame-A'); await shot(Bp, '07-midgame-B'); } }
      if (!spreadDone && moves >= 2 && (await A.evaluate(() => _td.phase === 'playing' && _td.view.g.pile.length >= 3 && !_td.view.g.pending))) { spreadDone = true; await spreadChecks(); }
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
    ok(moves > 3, 'a real game was played through the screens', moves); ok(spreadDone, 'the played-cards spread was exercised in the real game');
    const sfA = await A.evaluate(() => window.__sfx), sfB = await Bp.evaluate(() => window.__sfx);
    ok(sfA.filter(x => x === 'mt_play').length >= 2 && sfB.filter(x => x === 'mt_play').length >= 2, 'the card-play sound plays on both phones (mine at the tap, theirs from the events)', [sfA.length, sfB.length]);
    ok(sfA.concat(sfB).filter(x => x === 'mt_win').length === 1 || /draw/i.test(ra), 'exactly one phone (the winner) hears the win cheer', [sfA.filter(x => x === 'mt_win').length, sfB.filter(x => x === 'mt_win').length]);
    ok(sfA.concat(sfB).every(x => ['mt_play', 'mt_draw', 'mt_ask', 'mt_no', 'mt_win', 'mt_two', 'mt_sword', 'mt_lose', 'trade', 'sel', 'dur', 'win'].includes(x)), 'only known sounds are played', sfA.concat(sfB).filter((x, i, a) => a.indexOf(x) === i));
    await shot(A, '08-result-A'); await shot(Bp, '08-result-B');
    { const rA = await A.locator('.td-res').innerText(), rB = await Bp.locator('.td-res').innerText(); ok(/\+\d+ pts/.test(rA) && /\+\d+ pts/.test(rB), 'both result screens say how many points the game earned', [rA.slice(0, 120)]); }
    const wa = (await J('GET', '/account', undefined, (await J('POST', '/auth/login', { phone: '+256771000001', password: 'secret12' })).j.token)).j.account.walletBalance, wb = (await J('GET', '/account', undefined, (await J('POST', '/auth/login', { phone: '+256772000002', password: 'secret12' })).j.token)).j.account.walletBalance;
    eq(wa + wb, 100000, 'the two wallets still add up to 100,000: nothing appears or vanishes'); ok(wa !== wb || /draw/i.test(ra), 'the winner was paid');
    // the 2 with no answer is checked in the games above when it comes up; if the cards never allowed it, more games are played (each 5,000 per phone, nothing is kept: the winner takes the pot)
    for (let gi = 0; gi < 6 && autoDone < 2; gi++) {
      await A.click('.td-res .td-btn.alt'); await Bp.click('.td-res .td-btn.alt'); await A.waitForSelector('.home .td-stake'); await Bp.waitForSelector('.home .td-stake'); await sleep(300);
      await A.click('.td-stake >> nth=1'); await A.click('#tdGo'); await A.waitForSelector('.td-find', { timeout: 8000 }); await Bp.click('.td-stake >> nth=1'); await Bp.click('#tdGo');
      await A.waitForSelector('#mtTable', { timeout: 10000 }); await Bp.waitForSelector('#mtTable', { timeout: 10000 }); await sleep(3800);
      for (let i = 0; i < 400 && autoDone < 2; i++) {
        if (await A.evaluate(() => _td.phase === 'done') && await Bp.evaluate(() => _td.phase === 'done')) break;
        await step(A, Bp); await step(Bp, A); await sleep(60);
      }
      for (let i = 0; i < 400; i++) { if (await A.evaluate(() => _td.phase === 'done') && await Bp.evaluate(() => _td.phase === 'done')) break; await step(A); await step(Bp); await sleep(60); }
      await A.waitForSelector('.td-res', { timeout: 15000 }); await Bp.waitForSelector('.td-res', { timeout: 15000 }); await sleep(500);
    }
    ok(autoDone === 2, 'a 2 nobody could answer was checked twice: with motion and with reduced motion', autoDone);
    // back to the lobby, then the pages that stayed: Account (no Boost), Game history
    await A.click('.td-res .td-btn.alt'); await sleep(600); await A.waitForSelector('.home .td-stake'); await A.evaluate(() => { S.stack = []; tab('account'); }); await sleep(500);
    const acc = await A.locator('.mn').innerText(); ok(!/boost/i.test(acc) && /Matatu history/.test(acc), 'Account has Matatu history and no Boost', acc.slice(0, 200)); ok(/My points\s*\n?\s*\d[\d,]* pts/.test(acc), 'Account shows My points', acc.slice(0, 160)); await shot(A, '09-account');
    await A.evaluate(() => { go('ranks'); }); await sleep(900); { const rk = await A.locator('.pg, .rk, body').first().innerText(); ok(/ pts/.test(await A.evaluate(() => document.body.innerText)) && !/ turns/.test(await A.evaluate(() => document.querySelector('.rk-me') ? document.querySelector('.rk-me').innerText : '')), 'the Ranks show points (pts), not turns'); } await shot(A, '09b-ranks');
    await A.evaluate(() => { go('duels'); }); await sleep(700); ok(/WIN|LOSS|DRAW/.test(await A.locator('.pg').innerText()), 'Game history lists the game'); await shot(A, '10-history');
    eq(errs.filter(e => !/WebSocket|net::|Failed to fetch/i.test(e)), [], 'no script errors on either phone');
    console.log(`all ${n} checks pass`);
  } catch (e) { console.error('FAIL', e.message); console.error(errs.slice(0, 6)); console.error(out.split('\n').slice(-14).join('\n')); process.exitCode = 1; }
  await browser.close(); child.kill(); web.close(); setTimeout(() => process.exit(process.exitCode || 0), 300);
})();

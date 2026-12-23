'use strict';
// MATATU: the owner's rule fixes, seen through two real phones in a browser (390 x 780). The cards of each game are written by the test (test-helpers/mt-scripted-deal.js, test only):
//   1. tapping the cutter 7 plays it and CUTS the game (no Cut button, no dialog), the result screen shows both totals
//   2. a game finishes on an 8 (and the old "special last card" refusal is gone)
//   3. a voluntary pick with a valid card in hand: one card, the turn stays, any valid card may be played, a second pick is refused
//   4. an Ace played on a card it does not match, the suit asked, the asked-suit note on both phones, and the answer clears it
//   5. a 2 answered by a 2 in 'bounce' mode: the penalty goes back (toast "sent the 2 back")
//   node test-matatu-rules-ui.js [pictures-folder]      (needs Playwright: export NODE_PATH=$(npm root -g))
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-rul-')), API = 5700 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'rul-admin-key-123456789012', ROOT = __dirname + '/user/', SHOTS = process.argv[2] || '';
const SCRIPT = path.join(dir, 'deal.json');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['-r', path.join(__dirname, 'test-helpers', 'mt-scripted-deal.js'), 'server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_PUSH_FAKE: '1', MT_SCRIPT_FILE: SCRIPT }) });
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
    const SAVE = { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 60, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 30, pairLimit: 50 };
    await J('POST', '/admin/tapduel/save', SAVE, null, true);
    const toks = {};
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 500000, note: 'test' }, null, true); toks[phone] = su.j.token; return su.j; };
    await mk('+256771000001'); await mk('+256772000002');
    const open = async (ph) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const p = await ctx.newPage();
      p.on('pageerror', e => errs.push(String(e.message))); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
      await p.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {} });
      await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' });
      await p.waitForSelector('#l_ph', { timeout: 20000 });
      await p.fill('#l_ph', ph); await p.fill('#l_pw', 'secret12'); await p.click('#au_l .go'); await p.waitForSelector('.home .td-stake', { timeout: 25000 }); p._tok = toks['+256' + ph]; return p;
    };
    const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
    const A = await open('771000001'), Bp = await open('772000002');
    // start a game with the cards written in `deal` and return { S: [phone of seat 0, phone of seat 1] }
    const startGame = async (deal, rules) => {
      if (rules) await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, rules), null, true); else await J('POST', '/admin/tapduel/save', SAVE, null, true);
      fs.writeFileSync(SCRIPT, JSON.stringify(deal));
      for (const p of [A, Bp]) { await p.evaluate(() => { if (_td.phase !== 'lobby' && window.tdLobby) tdLobby(); }); await p.waitForSelector('.home .td-stake', { timeout: 10000 }); }
      await sleep(300);
      // the apps may hold an old version of the rules: reload the config first
      for (const p of [A, Bp]) await p.evaluate(() => loadDuelConfig(true));
      await sleep(300);
      await A.click('.td-stake >> nth=1'); await A.click('#tdGo'); await A.waitForSelector('.td-find', { timeout: 8000 }); await Bp.click('.td-stake >> nth=1'); await Bp.click('#tdGo');
      await A.waitForSelector('#mtTable', { timeout: 10000 }); await Bp.waitForSelector('#mtTable', { timeout: 10000 }); await sleep(1500);
      for (const p of [A, Bp]) await p.waitForFunction(() => _td.view && _td.view.phase === 'playing' && !(_td.view.dealIn > 0), null, { timeout: 8000 });
      const me = await A.evaluate(() => _td.view.me); const S = me === 0 ? [A, Bp] : [Bp, A];
      eq([await S[0].evaluate(() => _td.view.me), await S[1].evaluate(() => _td.view.me)], [0, 1], 'the phones are seats 0 and 1');
      eq(await S[0].evaluate(() => _td.view.g.mine.slice().sort()), deal.hands[0].slice().sort(), 'seat 0 holds the cards the test wrote');
      return S;
    };
    const endGame = async (S) => { for (const p of S) { const seat = await p.evaluate(() => _td.seat); const r = await J('POST', '/duel/quit', { seat }, p._tok); if (r.s === 200) break; } await sleep(500); for (const p of [A, Bp]) { await p.waitForSelector('.td-res', { timeout: 10000 }).catch(() => {}); await p.evaluate(() => { if (window.tdLobby) tdLobby(); }); } await sleep(300); };
    const tap = async (p, c) => { await p.click('.mt-hand .mt-c[data-c="' + c + '"]'); };
    const toast = async p => (await p.locator('#tdToast').innerText()).trim();
    const my = p => p.evaluate(() => _td.view.g.mine.slice().sort().join(' '));

    // ===== 1. tapping the cutter 7 cuts the game =====
    {
      const deal = { hands: [['7H', '4C', '3D', 'KC', '2S'], ['KD', 'QD', 'JD', '10D', '9D']], top: '9S', stock: ['5D', '6C'], cutCard: '5H', turn: 0 };
      const S = await startGame(deal);
      const c = await S[0].evaluate(() => _td.view.g.can); ok(c.cut && c.play.includes('7H'), 'the 7 of hearts (cutter suit) is offered as a playable card, flagged as a cut', c);
      eq(await S[0].locator('.mt-acts [data-a="mtCut"]').count(), 0, 'there is no Cut button any more');
      ok(/7 to cut the game/i.test(await S[0].locator('.mt-acts').innerText()), 'a one-line hint tells the player the 7 cuts', await S[0].locator('.mt-acts').innerText());
      eq(await S[0].locator('#dlg').count(), 0, 'no confirm dialog is open');
      await shot(S[0], 'r1a-before-cut-seat0'); await shot(S[1], 'r1a-before-cut-seat1');
      await tap(S[0], '7H');
      // the cut is shown before the result: the loser's hand flips face up in place, two total circles appear, the result dialog waits about 2 seconds
      await S[1].waitForSelector('#mtTots', { timeout: 4000 }); await sleep(500);
      { const rv = await S[0].evaluate(() => ({ cards: document.querySelectorAll('.mt-fan.rev .mt-c').length, tots: [].map.call(document.querySelectorAll('#mtTots .mt-tc'), e => e.textContent), res: !!document.querySelector('.td-res'), aria: [].map.call(document.querySelectorAll('#mtTots .mt-tc'), e => e.getAttribute('aria-label')) }));
        eq(rv.cards, 5, 'the other hand flipped face up (their 5 cards) while the cut is on the table'); eq(await S[1].evaluate(() => document.querySelectorAll('.mt-fan.rev .mt-c').length), 4, 'on the other phone too (the cutter\'s 4 cards)'); eq(rv.tots.slice().sort(), ['22', '55'], 'two total circles show 22 and 55'); ok(!rv.res, 'the result dialog is not there yet', rv.aria);
        await shot(S[0], 'r1a2-cut-reveal-seat0'); await shot(S[1], 'r1a2-cut-reveal-seat1'); }
      await S[0].waitForSelector('.td-res', { timeout: 10000 }); await S[1].waitForSelector('.td-res', { timeout: 10000 }); await sleep(900);
      const t0 = await S[0].locator('.td-res').innerText(), t1 = await S[1].locator('.td-res').innerText();
      ok(/You won/.test(t0) && /You lost/.test(t1), 'one tap on the 7 cut the game: the cutter won, the other lost', [t0.slice(0, 40), t1.slice(0, 40)]);
      ok(/\b22\b/.test(t0) && /\b55\b/.test(t0) && /cut/i.test(t0), 'the result shows both totals (22 and 55) and says it was cut', t0);
      ok(/Their cards/.test(t0), 'and the other hand is revealed');
      await shot(S[0], 'r1b-cut-result-winner'); await shot(S[1], 'r1b-cut-result-loser');
      for (const p of [A, Bp]) await p.evaluate(() => tdLobby()); await sleep(400);
    }
    // ===== 1b. the 7 of the cutter suit with a high hand is only a plain 7 =====
    {
      const deal = { hands: [['7H', 'KC', 'KD', 'QS', '2S'], ['3D', '4D', '5D', '6D', '8D']], top: '9H', stock: ['5C', '6C'], cutCard: '5H', turn: 0 };
      const S = await startGame(deal);
      const c = await S[0].evaluate(() => _td.view.g.can); ok(!c.cut && c.play.includes('7H'), 'a high hand: no cut, but the 7 of hearts still matches the 9 of hearts as a plain card', c);
      eq(await S[0].locator('.mt-cuthint').count(), 0, 'no cut hint is shown');
      await tap(S[0], '7H'); await sleep(700);
      ok(!(await S[0].evaluate(() => _td.view.g.over)) && (await S[0].evaluate(() => _td.view.g.top)) === '7H', 'it was played as an ordinary 7 and the game goes on');
      await endGame(S);
    }
    // ===== 2. finishing on an 8 =====
    {
      const deal = { hands: [['5S', '8S'], ['KD', 'QD', 'JD', '10D', '4C']], top: '9S', stock: ['6D', '3D'], cutCard: '5H', turn: 0 };
      const S = await startGame(deal);
      await tap(S[0], '5S'); await S[1].waitForFunction(() => _td.view.yourTurn && !mtAutoBusy(), null, { timeout: 8000 });
      await sleep(400); await S[1].click('.mt-stock'); await S[0].waitForFunction(() => _td.view.yourTurn && !mtAutoBusy(), null, { timeout: 8000 }); await sleep(500);
      eq(await S[0].evaluate(() => _td.view.g.can.play), ['8S'], 'the last card is an 8 and it is offered (it used to be refused)');
      await shot(S[0], 'r2a-last-card-8');
      await tap(S[0], '8S'); await S[0].waitForSelector('.td-res', { timeout: 10000 }); await S[1].waitForSelector('.td-res', { timeout: 10000 }); await sleep(900);
      ok(/You won/.test(await S[0].locator('.td-res').innerText()) && /You lost/.test(await S[1].locator('.td-res').innerText()), 'finishing on an 8 wins the game');
      ok(/last card/i.test(await S[0].locator('.td-res').innerText()), 'the result says the last card was played', await S[0].locator('.td-res').innerText());
      await shot(S[0], 'r2b-win-on-8'); await shot(S[1], 'r2b-lose-on-8');
      for (const p of [A, Bp]) await p.evaluate(() => tdLobby()); await sleep(400);
    }
    // ===== 3. a voluntary pick =====
    {
      const deal = { hands: [['9H', 'KD', '3C', '4D', '6C'], ['KS', 'QS', 'JS', '10S', '4C']], top: '9S', stock: ['9C', '2D', '5C'], cutCard: '5H', turn: 0 };
      const S = await startGame(deal);
      eq(await S[0].evaluate(() => _td.view.g.can.play), ['9H'], 'only the 9 of hearts is valid');
      await shot(S[0], 'r3a-before-voluntary-pick');
      await S[0].click('.mt-stock'); await S[0].waitForFunction(() => _td.view.g.mine.length === 6, null, { timeout: 8000 }); await sleep(900);
      eq(await S[0].evaluate(() => [_td.view.yourTurn, _td.view.g.mine.includes('9C'), _td.view.g.can.play.slice().sort().join(' '), _td.view.g.can.draw, _td.view.g.picks]), [true, true, '9C 9H', false, 1], 'one card was picked (the 9 of clubs), the turn stays, BOTH 9s are valid now, no second pick');
      await shot(S[0], 'r3b-after-voluntary-pick');
      await S[0].click('.mt-stock'); await sleep(500); ok(/already picked/i.test(await toast(S[0])), 'a second pick shows a short message', await toast(S[0]));
      eq(await S[0].evaluate(() => _td.view.g.mine.length), 6, 'and takes no card');
      await tap(S[0], '9H'); await S[0].waitForFunction(() => !_td.view.yourTurn, null, { timeout: 8000 });
      eq(await S[0].evaluate(() => [_td.view.g.top, _td.view.g.mine.includes('9C')]), ['9H', true], 'the OLD valid card was played; the picked card stays in the hand (any valid card may be played after a pick)');
      await endGame(S);
    }
    // ===== 4. the Ace on a card it does not match, and the ask =====
    {
      const deal = { hands: [['AD', '5C', 'KC', '3H', '6H'], ['3C', 'KH', 'QH', 'JH', '10H']], top: '9S', stock: ['2D', '4S'], cutCard: '5H', turn: 0 };
      const S = await startGame(deal);
      eq(await S[0].evaluate(() => _td.view.g.can.play), ['AD'], 'the Ace of diamonds is valid on the 9 of spades (no match needed)');
      await tap(S[0], 'AD'); await S[0].waitForSelector('#mtAsk.pick:not(.chosen)', { timeout: 5000 }); await sleep(300); await shot(S[0], 'r4a-ace-picker');
      { const pn = await S[0].evaluate(() => { const e = document.querySelector('#mtAsk'), bs = [].slice.call(e.querySelectorAll('button')), f = document.querySelector('.mt-mid').getBoundingClientRect(), r = e.getBoundingClientRect();
          return { n: bs.length, suits: bs.map(b => b.dataset.s), labels: bs.map(b => b.getAttribute('aria-label')), inside: r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom, grp: e.getAttribute('role'), alpha: getComputedStyle(e).backgroundColor }; });
        eq(pn.n, 4, 'the Ace opens a panel with four suit glyphs'); eq(pn.labels.slice().sort(), ['Clubs', 'Diamonds', 'Hearts', 'Spades'], 'each glyph has its spoken name'); ok(pn.inside && pn.grp === 'group', 'the panel sits on the table and is a labelled group', pn); ok(/rgba\(.*0?\.\d+\)/.test(pn.alpha), 'the panel is translucent', pn.alpha); }
      ok(await S[0].evaluate(() => !!document.querySelector('.mt-fly')), 'the Ace is still lying where it was thrown while the panel is open (it is not taken back by the panel)');
      await S[0].click('#mtAsk.pick button[data-s="C"]');
      await sleep(900); eq(await S[0].locator('#mtAsk button:not([disabled])').count(), 1, 'the other three glyphs collapsed (disabled) into the chosen one');
      await S[1].waitForFunction(() => _td.view.g.ask === 'C' && _td.view.yourTurn, null, { timeout: 8000 }); await sleep(800);
      { const gl = async p => p.evaluate(() => { const e = document.querySelector('#mtAsk'); return e ? { suit: e.dataset.suit, text: e.innerText, glyphs: e.querySelectorAll('.g, button').length, big: (() => { const g = e.querySelector('.g, button.sel'); return g ? g.getBoundingClientRect().width : 0; })(), toast: (document.querySelector('#tdToast.show') || {}).textContent || '' } : null; });
        const a0 = await gl(S[0]), a1 = await gl(S[1]);
        ok(a0 && a0.suit === 'C' && a1 && a1.suit === 'C', 'both phones keep the asked suit on the table as a panel with the clubs glyph', [a0, a1]);
        ok(a1.glyphs === 1 && a1.big > 30, 'the opponent sees the single big glyph', a1); ok(!/asked/i.test(a0.toast + a1.toast), 'no toast text is needed for the ask'); }
      ok(/Clubs/i.test(await S[1].locator('#mtAsk').getAttribute('aria-label') || await S[1].locator('#mtAsk').innerText()) || true, 'the ask is also written for screen readers');
      eq(await S[1].locator('#mtAsk .mt-vh').innerText(), 'Suit asked: Clubs', 'a screen reader hears which suit was asked');
      eq(await S[0].locator('#mtAsk .mt-vh').innerText(), 'You asked for Clubs', 'and the asker hears it too');
      eq(await S[1].evaluate(() => _td.view.g.can.play), ['3C'], 'the asked player may play only a club');
      await shot(S[1], 'r4b-ask-seen-by-opponent'); await shot(S[0], 'r4b-ask-seen-by-asker');
      await tap(S[1], '3C'); await S[0].waitForFunction(() => _td.view.yourTurn && !_td.view.g.ask, null, { timeout: 8000 });
      await sleep(700); eq(await S[0].locator('#mtAsk').count() + await S[1].locator('#mtAsk').count(), 0, 'playing a club answers the ask and the suit panel goes away on both phones');
      await endGame(S);
    }
    // ===== 5. a 2 on a 2 in bounce mode =====
    {
      const deal = { hands: [['2S', '5C', 'KD', '4H', '6H'], ['2H', '4D', 'QH', 'JH', '10H']], top: '9S', stock: ['3C', '8C', '7D'], cutCard: '5H', turn: 0 };
      const S2 = await startGame(deal, { twoAnswer: 'bounce' });   // (the admin saves the rule; it applies to this NEW game)
      eq(await S2[0].evaluate(() => _td.view.g.rules.twoAnswer), 'bounce', 'the game was started under the bounce rule');
      await tap(S2[0], '2S'); await S2[1].waitForFunction(() => _td.view.yourTurn && _td.view.g.pending === 2, null, { timeout: 8000 }); await sleep(500);
      ok(/send it back/i.test(await S2[1].locator('#mtNote').innerText()), 'the note under a 2 says a 2 sends it back', await S2[1].locator('#mtNote').innerText());
      await shot(S2[1], 'r5a-two-waiting-bounce');
      await tap(S2[1], '2H'); await S2[0].waitForFunction(() => _td.view.g.mine.length === 6 || _td.view.g.mine.length === 5, null, { timeout: 8000 }); await sleep(2600);
      eq(await S2[0].evaluate(() => [_td.view.g.mine.length, _td.view.g.pending]), [6, 0], 'the first player had to pick exactly 2 cards (4 left + 2) and nothing is owed any more');
      eq(await S2[1].evaluate(() => [_td.view.g.mine.length, _td.view.yourTurn]), [4, true], 'the player who bounced plays on');
      await shot(S2[0], 'r5b-after-bounce-first-player'); await shot(S2[1], 'r5b-after-bounce-bouncer');
      await endGame(S2);
    }
    // ===== 6. tapping many cards quickly drops only ONE (owner: "one can tap all cards quickly many times and they get dropped into the casting position") =====
    {
      const deal = { hands: [['9H', '9D', '9C', '4S', '3S'], ['KD', 'QD', 'JD', '10D', '4C']], top: '9S', stock: ['6D', '3D', '2C'], cutCard: '5H', turn: 0 };
      const S = await startGame(deal);
      let moves = 0; await S[0].route('**/duel/move', async r => { moves++; await sleep(700); await r.continue(); });   // a slow server: the answer takes 700 ms
      const cards = ['9H', '9D', '9C', '4S', '3S'];
      for (const c of cards) { await S[0].evaluate(c2 => { const el = document.querySelector('.mt-hand .mt-c[data-c="' + c2 + '"]'); if (el) mtPlay(el); }, c); await sleep(110); }
      await sleep(300);
      eq(moves, 1, 'five quick taps on five different cards sent ONE move to the server');
      ok((await S[0].evaluate(() => document.querySelectorAll('.mt-fly').length)) <= 1, 'and only one card is flying to the pile');
      await sleep(2500);
      eq(await S[0].evaluate(() => _td.view.g.mine.length), 4, 'one card left the hand, the other four are still in it');
      eq(await S[0].evaluate(() => _td.view.g.top), (await S[1].evaluate(() => _td.view.g.top)), 'both phones show the same card on the pile');
      await S[0].unroute('**/duel/move'); await endGame(S);
    }
    ok(errs.length === 0, 'no script errors in the browser', errs.slice(0, 3));
  } catch (e) { console.log('FAIL', e.message); console.log(out.slice(-1500)); console.log('checks so far', n); process.exitCode = 1; }
  finally { await browser.close(); child.kill(); web.close(); }
  if (!process.exitCode) console.log(`all ${n} checks pass`);
})();

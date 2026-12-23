'use strict';
// MATATU: the EMPTY-TABLE opening (freeOpening, the default), on two real phones in a browser (390 x 780). The cards are written by the test (test-helpers/mt-rig.js, "top": null = an empty table).
//   1. both phones show the dashed empty slot, no card on the table, the stock is the rest of the deck, nothing is turned up; the hint says "You start. Play any card." / "Waiting for <player> to start..."
//   2. the first player's whole hand glows, the stock cannot be picked from, the empty pile does nothing when tapped
//   3. the first card (it matches nothing) flies in on BOTH phones; the second player must match it
//   4. the specials as the first card: a 2 (auto pick), an Ace (the suit panel, then the ask), the cutter 7 (cuts at once)
//   5. a first player who is too slow gets the lowest plain card played for them
//   6. a whole game from an empty table, played through the screens
//   node test-matatu-open-ui.js [pictures-folder]      (needs Playwright: export NODE_PATH=$(npm root -g))
const assert = require('node:assert/strict');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
(async () => {
  const rig = await require('./test-helpers/mt-rig.js').start({ audio: false, shots: process.argv[2] || '' }), sleep = rig.sleep, shot = rig.shot, tap = rig.tap;
  const note = p => p.locator('#mtNote').innerText().then(t => t.trim());
  const slotInfo = p => p.evaluate(() => { const pl = document.querySelector('.mt-pile'), r = pl.getBoundingClientRect(), cs = getComputedStyle(pl); return { slot: pl.classList.contains('slot'), cards: pl.querySelectorAll('.mt-c').length, w: r.width, h: r.height, outline: cs.outlineStyle, outlineW: cs.outlineWidth, vis: cs.display !== 'none' && cs.visibility !== 'hidden', label: pl.getAttribute('aria-label'), turnup: document.querySelectorAll('.mt-pile .turnup').length, dealing: pl.classList.contains('dealing'), top: _td.view.g.top, pile: _td.view.g.pile.length, pileN: _td.view.g.pileN, stock: _td.view.g.stockCount, stockTxt: document.querySelector('.mt-stock b').textContent, rule: _td.view.g.rules.freeOpening }; });
  let S;
  try {
    // ===== 1 + 2 + 3: the opening =====
    const deal = { hands: [['9S', '2D', '8C', 'JH', 'KD'], ['3S', '4H', '5C', '6D', 'QH']], top: null, stock: ['5D', '6C', '7D', '10C'], cutCard: '5H', turn: 0 };
    S = await rig.startGame(deal);
    const tags = await Promise.all(S.map(p => p.evaluate(() => _td.view.opp.tag)));
    for (const k of [0, 1]) {
      const g = await slotInfo(S[k]);
      ok(g.slot && g.cards === 0 && g.top === null && g.pile === 0 && g.pileN === 0 && g.rule === true, 'phone ' + k + ': the table is EMPTY (no card in the pile, top null, pile empty, the rule says freeOpening)', g);
      ok(g.vis && g.w > 40 && g.h > 60 && g.outline === 'dashed' && parseFloat(g.outlineW) >= 1, 'phone ' + k + ': the empty pile is a visible soft DASHED slot the size of a card', [g.w, g.h, g.outline]);
      ok(g.turnup === 0 && !g.dealing, 'phone ' + k + ': nothing is turned up (no turn-up animation, no start card)');
      eq([g.stock, g.stockTxt], [52 - 10 - 0, String(42 - 0)], 'phone ' + k + ': the stock shows 42 (the whole rest of the deck; nothing was taken for a start card)');
      ok(/empty/i.test(g.label), 'the empty pile is named "The table is empty" for screen readers', g.label);
      ok((await S[k].locator('.mt-stock .mt-cutc').count()) === 1, 'phone ' + k + ': the cutter card is still tucked under the stock');
    }
    // the deal animation itself (the test server deals in 0.3 s, so the table is repainted here as if the phone had joined with 3 s of dealing left): 10 cards served, the slot stays, nothing is turned up, the stock counts down to 42
    { const dd = await S[0].evaluate(async () => { const v = JSON.parse(JSON.stringify(_td.view)); v.dealIn = 3000; _td.dealRun = null; tdPaintTable(v, false); const pl = document.querySelector('.mt-pile'), first = { run: [_td.dealRun.turnUp, _td.dealRun.extra, _td.dealRun.cards], cls: pl.className, tu: document.querySelectorAll('.mt-pile .turnup').length, stock: document.querySelector('.mt-stock b').textContent };
        await new Promise(r => setTimeout(r, 1900)); return Object.assign(first, { stockEnd: document.querySelector('.mt-stock b').textContent, clsEnd: document.querySelector('.mt-pile').className }); });
      eq(dd.run, [false, 10, 10], 'the deal plan: 10 cards served, no turn-up step'); ok(/slot/.test(dd.cls) && !/dealing/.test(dd.cls) && dd.tu === 0, 'while the cards are served the empty slot is already there and is not faded out', dd);
      eq([dd.stock, dd.stockEnd], ['52', '42'], 'the stock counts 52 while the cards are served and settles on 42 (no 11th card for a start card)'); ok(/slot/.test(dd.clsEnd), 'and the slot is still there after the deal', dd.clsEnd);
      await S[0].evaluate(() => { _td.dealRun = { id: _td.view.duelId, end: 0, total: 0 }; tdPaintTable(_td.view, false); }); await sleep(200); }
    eq(await note(S[0]), 'You start. Play any card.', 'the first player is told: You start. Play any card.');
    eq(await note(S[1]), 'Waiting for ' + tags[1] + ' to start...', 'the other player is told who they wait for');
    await shot(S[0], 'o1-empty-table-first-player'); await shot(S[1], 'o1-empty-table-second-player');
    // the whole hand glows for the first player, and nothing is dimmed
    { const cls = await S[0].evaluate(() => [].map.call(document.querySelectorAll('.mt-hand .mt-c'), e => ({ c: e.dataset.c, ok: e.classList.contains('ok'), dim: e.classList.contains('dim') })));
      ok(cls.length === 5 && cls.every(x => x.ok && !x.dim), 'the first player\'s WHOLE hand is playable (every card glows)', cls);
      const cls2 = await S[1].evaluate(() => [].map.call(document.querySelectorAll('.mt-hand .mt-c'), e => e.classList.contains('ok'))); ok(cls2.every(x => !x), 'the other player\'s cards do not glow yet'); }
    // the stock cannot be picked from; the empty pile does nothing
    { let moves = 0; await S[0].route('**/duel/move', r => { moves++; r.continue(); });
      ok(!(await S[0].evaluate(() => document.querySelector('.mt-stock').classList.contains('go'))), 'the stock does not glow (picking is not on offer)');
      await S[0].click('.mt-stock'); await sleep(300); eq(moves, 0, 'tapping the stock sends nothing'); eq((await S[0].locator('#tdToast').innerText()).trim(), 'The table is empty. Play any card.', 'and says: The table is empty. Play any card.');
      await S[0].click('.mt-pile'); await sleep(350); eq(await S[0].locator('#mtSpread').count(), 0, 'tapping the empty pile spreads nothing'); eq(moves, 0, '...and sends nothing');
      await S[0].mouse.click(20, 400); await sleep(300); eq(await S[0].locator('#mtSpread').count(), 0, 'a tap on the bare felt spreads nothing either');
      await S[0].unroute('**/duel/move'); }
    // the first card matches nothing: it is accepted; it flies on BOTH phones
    await tap(S[0], '9S');
    await S[0].waitForFunction(() => (_td.flies || []).length > 0, null, { polling: 'raf', timeout: 2000 }); ok(true, 'my own first card flies from my hand to the empty slot');
    await S[1].waitForFunction(() => (_td.flies || []).some(f => !f.mine && f.c === '9S'), null, { polling: 'raf', timeout: 4000 }); ok(true, 'on the other phone the first card flies in as well (FACE UP, from their fan)');
    { const fl = await S[1].evaluate(() => { const f = document.querySelector('.mt-fly'); return f ? { img: (f.querySelector('img') || {}).src || '', back: !!f.querySelector('.back') } : null; }); ok(fl && /9S\.webp/.test(fl.img) && !fl.back, 'the arriving card is face up (9S)', fl); }
    await sleep(120); await shot(S[0], 'o2-first-card-in-flight-mine'); await shot(S[1], 'o2-first-card-in-flight-theirs');
    for (const p of S) await p.waitForFunction(() => _td.view.g.top === '9S' && !document.querySelector('.mt-fly'), null, { timeout: 8000 });
    await sleep(400);
    for (const k of [0, 1]) { const g = await slotInfo(S[k]); ok(!g.slot && g.cards === 1 && g.top === '9S' && g.pileN === 1 && g.outline === 'none', 'phone ' + k + ': the first card lies on the table, the empty slot is gone', g); }
    eq(await S[0].evaluate(() => _td.view.g.pileBy), [1], 'the first card is marked as mine on my phone'); eq(await S[1].evaluate(() => _td.view.g.pileBy), [0], 'and as theirs on the other');
    ok(/^(Waiting for|)/.test(await note(S[1])) && !/start/.test(await note(S[1])) && !/start/.test(await note(S[0])), 'the "start" hints are gone once a card is on the table', [await note(S[0]), await note(S[1])]);
    await shot(S[0], 'o3-after-first-card-mine'); await shot(S[1], 'o3-after-first-card-theirs');
    // the second player must match it: 4H does not (9S), 3S does (same suit)
    { const can = await S[1].evaluate(() => _td.view.g.can); eq(can.play, ['3S'], 'the second player may play only the card that matches the first one (3S, the same suit)');
      let moves = 0; await S[1].route('**/duel/move', r => { moves++; r.continue(); });
      await tap(S[1], '4H'); await sleep(300); eq(moves, 0, 'a card that does not match is not even sent'); eq((await S[1].locator('#tdToast').innerText()).trim(), 'That card does not match', 'and the phone says so');
      await S[1].unroute('**/duel/move'); await tap(S[1], '3S'); await S[0].waitForFunction(() => _td.view.g.top === '3S', null, { timeout: 8000 }); ok(true, 'the matching card is accepted'); }
    await rig.endGame(S);

    // ===== 4a: the first card is a 2 =====
    S = await rig.startGame({ hands: [['2S', '4C', '5D', '6H', '9C'], ['KD', '3H', '4S', '5S', '8D']], top: null, stock: ['QC', '10H', '9H'], cutCard: '5H', turn: 0 });
    await tap(S[0], '2S');
    await S[1].waitForFunction(() => _td.view.g.mine.length === 7, null, { timeout: 8000 }); await S[0].waitForFunction(() => _td.view.g.oppCount === 7 && _td.view.yourTurn, null, { timeout: 8000 });
    ok(true, 'a first 2 works: the other player picked 2 cards at once and the turn is back with the first player'); await sleep(900); await shot(S[0], 'o4a-first-card-a-two-mine'); await shot(S[1], 'o4a-first-card-a-two-theirs');
    await rig.endGame(S);
    // ===== 4b: the first card is an Ace =====
    S = await rig.startGame({ hands: [['AD', '4C', '5D', '6H', '9C'], ['KD', '3H', '4S', '5S', '8D']], top: null, stock: ['QC', '10H', '9H'], cutCard: '5C', turn: 0 });
    await tap(S[0], 'AD'); await S[0].waitForSelector('.mt-ask button', { timeout: 3000 }); ok(true, 'a first Ace opens the suit panel'); await sleep(500); await shot(S[0], 'o4b-first-ace-suit-panel');
    await S[0].click('.mt-ask button[data-s="S"]'); await S[1].waitForFunction(() => _td.view.g.ask === 'S' && _td.view.g.top === 'AD', null, { timeout: 8000 });
    eq(await S[1].evaluate(() => _td.view.g.can.play.slice().sort()), ['4S', '5S'], 'the other player must answer the asked suit (spades)');
    await rig.endGame(S);
    // ===== 4c: the first card is the cutter 7 with a low rest =====
    S = await rig.startGame({ hands: [['7H', '2C', '3D', '4S', 'AD'], ['KD', 'QD', 'JD', '10D', '9D']], top: null, stock: ['QC', '10H'], cutCard: '5H', turn: 0 });
    ok(await S[0].evaluate(() => _td.view.g.can.cut && _td.view.g.can.play.length === 5), 'the cutter 7 is offered as the opening card (the rest of the hand is 10)');
    await tap(S[0], '7H'); await S[0].waitForSelector('.td-res', { timeout: 10000 }); await S[1].waitForSelector('.td-res', { timeout: 10000 }); ok(true, 'playing the cutter 7 first cuts at once: both phones show the result'); await shot(S[0], 'o4c-first-card-cut-result');
    await rig.toLobby();

    // ===== 5: a first player who is too slow =====
    S = await rig.startGame({ hands: [['KS', '2C', '9D', '3H', 'QC'], ['3C', '4D', '5H', '6H', '7C']], top: null, stock: ['QD', '10H'], cutCard: '5C', turn: 0 }, { turnSecs: 2, maxTimeouts: 3 });
    for (const p of S) await p.waitForFunction(() => _td.view.g.top === '3H', null, { timeout: 9000 }); ok(true, 'the idle first player had the lowest plain card (3H) played for them');
    await rig.endGame(S);

    // ===== 6: a whole game from an empty table =====
    await rig.J('POST', '/admin/tapduel/save', Object.assign({}, rig.SAVE, { turnSecs: 30 }), null, true);
    await fs_noop();
    S = await rig.startGame({ hands: [['9S', '2D', '8C', 'JH', 'KD'], ['3S', '4H', '5C', '6D', 'QH']], top: null, stock: ['5D', '6C', '7D', '10C', '4D', '9H', 'AC'], cutCard: '5H', turn: 1 });
    eq(await S[1].evaluate(() => _td.view.yourTurn), true, 'seat 1 starts this time (the first seat is whoever the server picked)');
    const stepOne = async (p) => p.evaluate(async () => { const v = _td.view; if (!v || v.phase !== 'playing' || !v.yourTurn || v.dealIn > 0) return false; const can = v.g.can; if (can.cut) { window.mtPlay(document.querySelector('.mt-hand .mt-c[data-c="' + can.play.find(c => /^7/.test(c) && c.slice(-1) === v.g.cutSuit) + '"]')); return true; }
      if (can.play.length) { const c = can.play[0]; const el = document.querySelector('.mt-hand .mt-c[data-c="' + c + '"]'); if (!el) return false; if (/^A/.test(c) && v.g.mine.length > 1) { window.mtPlay(el); await new Promise(r => setTimeout(r, 700)); const b = document.querySelector('.mt-ask button'); if (b) { b.click(); return true; } return false; } window.mtPlay(el); return true; }
      if (can.draw) { window.mtDraw(); return true; } return false; });
    let done = false; for (let i = 0; i < 400 && !done; i++) { for (const p of S) { if (await p.locator('.td-res').count()) { done = true; break; } await stepOne(p); } await sleep(160); }
    ok(done, 'a whole game from an empty table played to the end through the screens'); await sleep(600); await shot(S[0], 'o6-whole-game-result');
    ok(await S[0].locator('.td-res').count() === 1 && await S[1].locator('.td-res').count() === 1, 'both phones show the result');
    eq(rig.errs, [], 'no script errors in any phone');
    console.log(`all ${n} checks pass`); await rig.stop(); setTimeout(() => process.exit(0), 200);
  } catch (e) { console.error('FAIL', e.message); console.error(rig.errs.slice(0, 6)); console.error(rig.log().split('\n').slice(-10).join('\n')); process.exitCode = 1; await rig.stop(); setTimeout(() => process.exit(1), 200); }
  async function fs_noop() {}
})();

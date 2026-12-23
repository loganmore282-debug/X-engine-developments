'use strict';
// The Matatu rules, one rule at a time, then thousands of random games. Run: node test-matatu-engine.js
const crypto = require('node:crypto');
const E = require('./matatu-engine');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const seed = () => crypto.randomBytes(32).toString('hex');
// a game with the hands, table and stock written by the test (the cutter suit is hearts unless said otherwise)
function game(p) {
  // (most tests below write a start card on the table: they run with the OLD opening, freeOpening false, unless p.o says otherwise; `top: null` writes an empty table for the new opening)
  const g = E.newGame(seed(), Object.assign({ freeOpening: p.top !== null }, p.o)); g.hands = [p.a.slice(), p.b.slice()]; g.table = p.top === null ? [] : [p.top]; g.by = p.top === null ? [] : [-1]; g.stock = (p.stock || ['3S', '4S', '5S', '6S', '9S', 'KS', '4H', '6C', '5D', '9C', '10C', 'QC']).slice();
  g.cutSuit = p.cut || 'H'; g.turn = p.turn == null ? 0 : p.turn; g.pending = p.pending || 0; g.ask = p.ask || null; g.startedAt = 1000; return g;
}
const mv = (g, s, m, t) => E.apply(g, s, m, t || 2000);

// ---------- setup ----------
{
  const s = seed(), g = E.newGame(s, { freeOpening: false });
  ok(g.hands[0].length === 5 && g.hands[1].length === 5, 'each player gets 5 cards');
  ok(g.table.length === 1 && !['2', '7', '8', 'J', 'A'].includes(E.rankOf(g.table[0])), 'freeOpening false: the first tabled card is a plain one');
  const all = [].concat(g.hands[0], g.hands[1], g.stock, g.table); ok(all.length === 52 && new Set(all).size === 52, 'all 52 cards, none twice');
  const f = E.newGame(s); ok(f.o.freeOpening === true && f.table.length === 0 && f.by.length === 0 && f.stock.length === 42 && E.top(f) === null, 'the default is an EMPTY table: nothing is turned up, the whole rest of the deck (42 cards) is the stock');
  ok([].concat(f.hands[0], f.hands[1], f.stock).length === 52 && new Set([].concat(f.hands[0], f.hands[1], f.stock)).size === 52, 'freeOpening: 52 cards, none twice');
  ok(E.suitOf(g.stock[0]) === g.cutSuit, 'the cutter suit is the suit of the bottom card of the stock');
  ok(g.commit === E.commitOf(s) && g.commit !== s, 'the commitment is the hash of the seed');
  const g2 = E.newGame(s, { freeOpening: false }); ok(JSON.stringify(g2.hands) === JSON.stringify(g.hands) && g2.first === g.first && g2.table[0] === g.table[0] && JSON.stringify(E.newGame(s)) === JSON.stringify(E.newGame(s)), 'the same seed gives the same deal');
  ok(E.newGame(seed()).hands[0].join() !== g.hands[0].join() || E.newGame(seed()).hands[1].join() !== g.hands[1].join(), 'another seed gives another deal');
  let threw = false; try { E.newGame('nope'); } catch (_) { threw = true; } ok(threw, 'a bad seed is refused');
  // the deck is unbiased: over many shuffles every card lands on top about equally often
  const top = {}; for (let i = 0; i < 5200; i++) { const d = E.deckFor(seed()); top[d[51]] = (top[d[51]] || 0) + 1; }
  const counts = Object.values(top); ok(counts.length === 52 && Math.max(...counts) < 160 && Math.min(...counts) > 50, 'the shuffle is even (each card on top about 100 times: ' + Math.min(...counts) + ' to ' + Math.max(...counts) + ')');
}
// ---------- valid cards ----------
{
  let g = game({ a: ['5H', '9C', 'KD'], b: ['3C', '4C'], top: '9S' });
  ok(!mv(g, 0, { t: 'play', c: '5H' }).ok, 'a card that matches neither suit nor number is refused');
  ok(mv(g, 0, { t: 'play', c: '9C' }).ok && E.top(g) === '9C' && g.turn === 1, 'the same number is valid and the turn passes');
  g = game({ a: ['5S', '9C', 'KD'], b: ['3C', '4C'], top: '9S' }); ok(mv(g, 0, { t: 'play', c: '5S' }).ok, 'the same suit is valid');
  g = game({ a: ['5S', '9C'], b: ['3C'], top: '9S', turn: 1 }); ok(!mv(g, 0, { t: 'play', c: '5S' }).ok, 'playing out of turn is refused');
  ok(!mv(g, 1, { t: 'play', c: '5S' }).ok, 'a card you do not hold is refused');
  ok(!mv(g, 1, { t: 'play', c: 'ZZ' }).ok && !mv(g, 1, { t: 'nope' }).ok, 'nonsense moves are refused');
}
// ---------- picking: one card per pick, also with a valid card in hand; any valid card may be played afterwards ----------
{
  let g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '9H'] });   // the top of the stock is 9H: it matches the 9S
  ok(E.options(g, 0).draw && !E.options(g, 0).play.length, 'with no valid card the player may pick');
  let r = mv(g, 0, { t: 'draw' }); ok(r.ok && g.hands[0].includes('9H') && g.drawn === '9H' && g.turn === 0 && r.ev.length === 1 && r.ev[0].n === 1, 'a picked card that fits keeps the turn');
  ok(E.options(g, 0).play.join() === '9H' && !E.options(g, 0).draw && !E.options(g, 0).pass, 'after a pick: play it; no second pick; no pass button');
  ok(!mv(g, 0, { t: 'draw' }).ok, 'no second pick');
  ok(mv(g, 0, { t: 'play', c: '9H' }).ok && g.turn === 1, 'and playing it passes the turn');
  g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '9H'] }); mv(g, 0, { t: 'draw' }); r = mv(g, 0, { t: 'pass' }); ok(r.ok && g.turn === 1 && g.hands[0].includes('9H'), 'the old {pass} move still ends the turn after a pick (old callers only)');
  g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: ['9H', '4C'] }); r = mv(g, 0, { t: 'draw' }); ok(r.ok && g.turn === 1 && g.hands[0].length === 3 && g.drawn === null, 'a pick that leaves nothing valid passes the turn at once');
  // a valid card in hand: the player may still pick (one card), and then any valid card may be played
  g = game({ a: ['9H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '5S'] });
  ok(E.options(g, 0).draw && E.options(g, 0).play.join() === '9H', 'with a valid card in hand the player may still pick');
  r = mv(g, 0, { t: 'draw' }); ok(r.ok && g.turn === 0 && g.hands[0].join() === '9H,KD,5S' && g.picks === 1, 'a voluntary pick takes ONE card and the turn goes on');
  ok(E.options(g, 0).play.join() === '9H,5S' && !E.options(g, 0).draw, 'now both the old and the new valid card may be played, and no second pick');
  ok(!mv(g, 0, { t: 'draw' }).ok, 'a second voluntary pick is refused (default one per turn)');
  ok(mv(g, 0, { t: 'play', c: '9H' }).ok && g.turn === 1 && g.hands[0].join() === 'KD,5S', 'any valid card of the hand may be played after the pick (not only the picked one)');
  g = game({ a: ['9H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '6D'] }); mv(g, 0, { t: 'draw' });
  ok(g.turn === 0 && E.options(g, 0).play.join() === '9H', 'a voluntary pick of a useless card keeps the turn while a valid card is held');
  ok(mv(g, 0, { t: 'pass' }).ok && g.turn === 1, '(the old pass move may still end it)');
  g = game({ a: ['9H', 'KD'], b: ['3C'], top: '9S' }); ok(!mv(g, 0, { t: 'pass' }).ok, 'you cannot forfeit without picking');
  // the number of voluntary picks is a setting
  g = game({ a: ['9H', 'KD'], b: ['3C'], top: '9S', o: { maxVoluntaryPicks: 0 } }); ok(!E.options(g, 0).draw && !mv(g, 0, { t: 'draw' }).ok, 'maxVoluntaryPicks 0 = the old rule: no pick while a card can be played');
  g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '9H'], o: { maxVoluntaryPicks: 0 } }); mv(g, 0, { t: 'draw' });
  ok(g.turn === 0 && !E.options(g, 0).draw, 'with 0, a forced pick that fits still gets exactly one pick');
  g = game({ a: ['9H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '6D', '3H', '2H'], o: { maxVoluntaryPicks: 2 } });
  ok(mv(g, 0, { t: 'draw' }).ok && mv(g, 0, { t: 'draw' }).ok && !mv(g, 0, { t: 'draw' }).ok && g.hands[0].length === 4, 'with 2 the player may pick twice, not three times');
  // a pick still works when the stock is empty only if the table can refill it; a voluntary pick with nothing to pick is refused
  g = game({ a: ['9H', 'KD'], b: ['3C'], top: '9S', stock: [] }); g.table = ['9S']; ok(!E.options(g, 0).draw && !mv(g, 0, { t: 'draw' }).ok, 'no voluntary pick when no card is left anywhere');
  // picks start again with every turn
  g = game({ a: ['9H', 'KD'], b: ['9D', 'QS'], top: '9S', stock: ['4C', '6D', '3H', '2H'] }); mv(g, 0, { t: 'draw' }); mv(g, 0, { t: 'play', c: '9H' }); mv(g, 1, { t: 'draw' });
  ok(g.picks === 1 && g.turn === 1, 'the other player has a pick of their own');
  mv(g, 1, { t: 'play', c: '9D' }); ok(g.turn === 0 && g.picks === 0 && E.options(g, 0).draw, 'and the count starts again on the next turn');
}
// ---------- the Ace asks for a suit ----------
{
  let g = game({ a: ['AS', '5C', 'KD'], b: ['3C', '4D', 'QH'], top: '9S' });
  ok(!mv(g, 0, { t: 'play', c: 'AS' }).ok, 'an Ace needs a named suit');
  ok(mv(g, 0, { t: 'play', c: 'AS', suit: 'H' }).ok && g.ask === 'H' && g.turn === 1, 'the Ace asks for hearts');
  ok(!mv(g, 1, { t: 'play', c: '3C' }).ok && !mv(g, 1, { t: 'play', c: '4D' }).ok, 'the asked player may only play the asked suit');
  ok(E.options(g, 1).play.join() === 'QH', 'the phone is shown only the hearts');
  ok(mv(g, 1, { t: 'play', c: 'QH' }).ok && g.ask === null, 'playing the asked suit clears the ask');
  g = game({ a: ['AS', '5C', 'KD'], b: ['3C', '4D'], top: '9S' }); mv(g, 0, { t: 'play', c: 'AS', suit: 'H' });
  ok(E.options(g, 1).draw, 'with no card of the asked suit the player picks');
  g = game({ a: ['AS'], b: ['3C'], top: '9S', o: { lastCardRule: 'strict' } }); ok(!mv(g, 0, { t: 'play', c: 'AS', suit: 'H' }).ok, 'under the strict last-card rule an Ace cannot be the last card');
}
// ---------- the Ace plays on ANY card, and how it is asked for ----------
{
  let g = game({ a: ['AD', '5C'], b: ['3C', '4D', 'QH'], top: '9S' });
  ok(E.options(g, 0).play.join() === 'AD', 'an Ace of another suit and another number is valid on the table card');
  ok(E.fits(g, 'AD') && E.fits(g, 'AH') && !E.fits(g, '5C'), 'an Ace fits any card; a 5 of clubs on a 9 of spades does not');
  let r = mv(g, 0, { t: 'play', c: 'AD', suit: 'C' }); ok(r.ok && g.ask === 'C' && g.turn === 1 && E.top(g) === 'AD' && r.ev.some(e => e.t === 'ask' && e.suit === 'C'), 'playing it names the suit and the ask is set');
  ok(E.options(g, 1).play.join() === '3C' && !E.options(g, 1).play.includes('4D'), 'the opponent is shown only the asked suit');
  // the ask stays across a failed pick and a pick by the asker's turn, and goes only when the asked suit is played
  g = game({ a: ['AD', '5C'], b: ['3H', '4D'], top: '9S', stock: ['KC', '6S', '9H'] }); mv(g, 0, { t: 'play', c: 'AD', suit: 'C' });
  mv(g, 1, { t: 'draw' }); ok(g.ask === 'C' && g.turn === 0 && g.hands[1].length === 3, 'the opponent picks a card that is not a club: the turn goes back and the ask stays up');
  g = game({ a: ['AD', '5C', '6C'], b: ['3H', '4D'], top: '9S', stock: ['KC', '4S'] }); mv(g, 0, { t: 'play', c: 'AD', suit: 'C' }); mv(g, 1, { t: 'draw' }); mv(g, 0, { t: 'play', c: '5C' });
  ok(g.ask === null && g.turn === 1, 'a card of the asked suit played by anyone ends the ask');
  // under an ask an Ace must be of the asked suit (default)
  g = game({ a: ['AD'], b: ['AH', 'AC', '3C'], top: '9S', turn: 1, ask: 'C' });
  ok(E.options(g, 1).play.join() === 'AC,3C' && !E.fits(g, 'AH'), 'under an ask for clubs the Ace of hearts is not valid, the Ace of clubs is');
  ok(!mv(g, 1, { t: 'play', c: 'AH', suit: 'S' }).ok, 'and an Ace of the wrong suit is refused');
  r = mv(g, 1, { t: 'play', c: 'AC', suit: 'D' }); ok(r.ok && g.ask === 'D' && g.turn === 0, 'the Ace of clubs answers the ask and asks for diamonds');
  g = game({ a: ['AD'], b: ['AH', '3C'], top: '9S', turn: 1, ask: 'C', o: { aceUnderAsk: 'any' } }); ok(E.options(g, 1).play.join() === 'AH,3C' && mv(g, 1, { t: 'play', c: 'AH', suit: 'S' }).ok && g.ask === 'S', 'aceUnderAsk "any": an Ace may answer any ask and replaces it');
  // an Ace cannot answer a 2 penalty (only a 2 can)
  g = game({ a: ['AD', '2S'], b: ['2H', 'AC', '4D'], top: '9S', pending: 2, turn: 1 }); ok(E.options(g, 1).play.join() === '2H', 'under a penalty only a 2 is valid, not an Ace');
}

// ---------- the 2: the opponent picks two AUTOMATICALLY, unless they hold a 2 to answer with ----------
{
  // no 2 in the other hand: the two cards are picked at once, inside the same move, and the turn comes back to the player of the 2
  let g = game({ a: ['2S', '5S', 'KD'], b: ['3C', '4D', 'QH'], top: '9S', stock: ['KC', '5D', '6H', '9D'] });
  const before = g.hands[1].length, tw = g.turns; let r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.pending === 0 && g.turn === 0 && g.hands[1].length === before + 2 && E.top(g) === '2S', 'a 2 with no answer: the opponent picks 2 cards at once and the turn comes back');
  ok(r.ev.length === 2 && r.ev[0].t === 'play' && r.ev[1].t === 'draw' && r.ev[1].seat === 1 && r.ev[1].n === 2 && r.ev[1].auto === true && r.ev[1].cards.join() === '9D,6H' && g.hands[1].slice(-2).join() === '9D,6H', 'the events are the play, then an automatic draw of the opponent with the cards (top of the stock first)');
  ok(g.turns === tw + 2 && g.string === false && g.drawn === null && g.lastAt === 2000 && !g.over, 'two turns were spent (the 2 and the pick), no string or picked card is left over');
  ok(E.options(g, 1).draw === false && !E.options(g, 1).play.length && E.options(g, 0).play.length > 0, 'nothing is owed any more: the other phone has no Pick button, the player of the 2 plays on');
  ok(E.view(g, 1).pending === 0 && E.view(g, 1).can.draw === false, 'the view of the picker never shows a penalty it cannot answer');
  ok(r.ev[1].cards.every(c => !E.view(g, 0).mine.includes(c)), 'the picked cards are in the picker hand only');
  // the same with the turn counter at the limit: the pick may end the game by the turn limit but still happens
  g = game({ a: ['2S', '5C', 'KD'], b: ['3C', '4D', 'QH'], top: '9S', stock: ['KC', '5D', '6H', '9D'], o: { maxTurns: 2 } }); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.over && g.reason === 'turn limit' && g.hands[1].length === 5 && r.ev.some(e => e.t === 'draw' && e.auto), 'the automatic pick counts as a turn: it can be the turn that reaches the limit');
  g = game({ a: ['2S', '5C', 'KD'], b: ['3C', '4D', 'QH'], top: '9S', stock: ['KC', '5D', '6H', '9D'], o: { maxTurns: 1 } }); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.over && g.reason === 'turn limit' && g.hands[1].length === 3 && g.pending === 2 && !r.ev.some(e => e.t === 'draw'), 'if the 2 itself reached the turn limit the game is over and nothing is picked');
  // a playable 2 in the other hand: they choose (answer, or pick by hand)
  g = game({ a: ['2S', '5C', 'KD'], b: ['2H', '4D', 'QH'], top: '9S' }); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.pending === 2 && g.turn === 1 && r.ev.length === 1 && g.hands[1].length === 3, 'a 2 against a hand with a 2: nothing is picked for them, they choose');
  ok(E.options(g, 1).play.join() === '2H' && E.options(g, 1).draw, 'a 2 may answer a 2, whatever its suit, or they may pick');
  ok(!mv(g, 1, { t: 'play', c: '4D' }).ok, 'under a penalty only a 2 may be played');
  const g2 = JSON.parse(JSON.stringify(g)); r = mv(g, 1, { t: 'play', c: '2H' }); ok(r.ok && g.pending === 0 && g.turn === 0 && r.ev.some(e => e.t === 'silenced') && !r.ev.some(e => e.t === 'draw'), 'the answering 2 silences the penalty (no pick, no auto pick)');
  ok(E.top(g) === '2H' && g.hands[1].length === 2, 'and the play goes on from that 2');
  r = mv(g2, 1, { t: 'draw' }); ok(r.ok && g2.hands[1].length === 5 && g2.pending === 0 && g2.turn === 0 && r.ev.length === 1 && r.ev[0].t === 'draw' && !r.ev[0].auto, 'or they pick by hand: 2 cards, the turn is over, and that event is not marked automatic');
  // a stack: the answer is itself a 2 and the first player has no answer: THEY pick? no, the answering 2 silences, nobody picks
  g = game({ a: ['2S', '2D', '5C', 'KD'], b: ['2H', '4D', 'QH'], top: '9S' }); mv(g, 0, { t: 'play', c: '2S' }); r = mv(g, 1, { t: 'play', c: '2H' });
  ok(r.ok && g.pending === 0 && g.turn === 0 && g.hands[0].length === 3, 'a stack of 2s: the answer ends the penalty and nobody is made to pick');
  // a LONE last 2 can never be played, so it cannot answer: the picker picks automatically
  g = game({ a: ['2S', '5C'], b: ['2H'], top: '9S', stock: ['KC', '5D', '6H'], o: { lastCardRule: 'strict' } }); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.pending === 0 && g.turn === 0 && g.hands[1].length === 3 && r.ev[1].auto && r.ev[1].cards.join() === '6H,5D', 'strict last card: a lone 2 cannot answer, so the player holding only a 2 picks automatically');
  // the picker holds two cards, one of them a 2: the 2 may be played, so they choose
  g = game({ a: ['2S', '5C'], b: ['2H', '4D'], top: '9S' }); r = mv(g, 0, { t: 'play', c: '2S' }); ok(g.pending === 2 && g.turn === 1 && g.hands[1].length === 2, 'two cards with a 2 among them: they choose');
  // a hand of one 2 plus a string: an 8 played by the same player first, then the 2: still automatic
  g = game({ a: ['8S', '2S', '5C'], b: ['3C', '4D'], top: '9S', stock: ['KC', '5D', '6H'] }); mv(g, 0, { t: 'play', c: '8S' }); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.turn === 0 && g.hands[1].length === 4 && g.string === false, 'a 2 played after an 8 string also makes the opponent pick automatically');
  // the Ace asks a suit; a later 2 clears it as usual and the auto pick leaves no ask behind
  g = game({ a: ['2S', '5C', 'KD'], b: ['3C', '4D'], top: '9S', ask: 'S', stock: ['KC', '5D', '6H'] }); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.ask === null && g.pending === 0 && g.hands[1].length === 4, 'a 2 played on an asked suit clears the ask and the pick is automatic');
  // the timeout paths: a 2 played for a player whose clock ran out also picks for the other player
  g = game({ a: ['2S', 'KC'], b: ['3C', '4D'], top: '9S', o: { maxTimeouts: 3 }, stock: ['KC', '5D', '6H'] }); r = E.timeout(g, 0, 5000);
  ok(r.ok && g.timeouts[0] === 1 && r.ev[0].t === 'timeout' && r.ev.some(e => e.t === 'draw' && e.auto) && g.turn === 0 && g.hands[1].length === 4, 'a timeout that plays a 2 also makes the opponent pick, and the miss is counted for the player who was slow');
  g = game({ a: ['2S', 'KC'], b: ['3C', '4D'], top: '9S', o: { maxTimeouts: 3 }, stock: ['KC', '5D', '6H'] }); g.timeouts = [0, 2]; mv(g, 0, { t: 'play', c: '2S' });
  ok(g.timeouts[1] === 2 && g.timeouts[0] === 0, 'the automatic pick is not a move of the picker: their missed-turn count is left alone');
  // not enough cards anywhere to pick all of them: no automatic pick, the penalty waits and they pick what exists by hand (as before)
  g = game({ a: ['2S', '5C'], b: ['3C', '4D'], top: '9S', stock: [] }); g.table = ['9S']; r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.pending === 2 && g.turn === 1 && r.ev.length === 1 && g.hands[1].length === 2 && E.options(g, 1).draw, 'one card short (empty stock, only one card under the 2): no automatic pick, the penalty waits for the other player (the old behaviour)');
  r = mv(g, 1, { t: 'draw' }); ok(r.ok && g.hands[1].length === 3 && g.pending === 0 && g.turn === 0 && r.ev[0].n === 1 && !r.ev[0].auto, 'who then picks the cards that exist by hand');
  g = game({ a: ['2S', '5C'], b: ['3C', '4D'], top: '9S', stock: ['KC'] }); g.table = ['9S']; r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.pending === 0 && g.hands[1].length === 4 && r.ev[1].auto && r.ev[1].cards.join() === 'KC,9S', 'with exactly enough (the last stock card and the card under the 2) the automatic pick happens');
  // the stock holds one card and the table below the top holds more: the stock is used up, then the table is reshuffled into a new stock, all in the same automatic pick
  g = game({ a: ['2S', '5C'], b: ['3C', 'QD'], top: '9S', stock: ['KC'] }); g.table = ['4D', '6D', '8D', '9S']; const tb = g.table.slice(); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.pending === 0 && g.turn === 0 && g.hands[1].length === 4 && r.ev[1].auto && r.ev[1].cards.length === 2 && r.ev[1].cards[0] === 'KC' && E.top(g) === '2S' && g.table.length === 1, 'a penalty larger than the stock takes the last card, then the reshuffled table (automatic)');
  ok(tb.slice(0, 4).includes(r.ev[1].cards[1]) && g.stock.length === 3, 'the second card came from the reshuffled table, three cards are left in the new stock');
  const all = [].concat(g.hands[0], g.hands[1], g.stock, g.table); ok(all.length === 9 && new Set(all).size === all.length, 'no card is lost or doubled around the automatic pick');
  // the game ends only by emptying: a 2 can never be the last card, so a 2 never ends the game
  g = game({ a: ['2S', '5C'], b: ['3C', '4D'], top: '9S' }); mv(g, 0, { t: 'play', c: '2S' }); ok(!g.over && g.hands[0].length === 1, 'playing the second-to-last card as a 2 does not end the game: the player is left with one card');
  g = game({ a: ['2S'], b: ['3C', '4D'], top: '9S', o: { lastCardRule: 'strict' } }); ok(!mv(g, 0, { t: 'play', c: '2S' }).ok, 'strict: the last card can never be a 2');
  ok(!E.options(g, 0).play.includes('2S'), 'and the phone does not offer it');
  // a lone 2 cannot answer, and with a penalty owed and a manual draw state nothing else changes
  g = game({ a: ['2S', '5C'], b: ['2H'], top: '9S', stock: ['KC', '5D', '6H'], o: { lastCardRule: 'strict' } }); mv(g, 0, { t: 'play', c: '2S' }); ok(!mv(g, 1, { t: 'play', c: '2H' }).ok, 'strict: a lone 2 is not playable (and there is nothing left to answer anyway)');
  g = game({ a: ['2S', '5C'], b: ['3C', '4D'], top: '9S', pending: 2, turn: 1 }); ok(E.options(g, 1).draw && !E.options(g, 1).play.length, 'a penalty state from outside still offers the pick (manual path kept)');
  r = mv(g, 1, { t: 'draw' }); ok(r.ok && g.hands[1].length === 4 && r.ev[0].auto === undefined, 'the manual pick still works and is not marked automatic');
}
// ---------- a 2 on a 2: 'silence' (default) or 'bounce' ----------
{
  const mk = o => game({ a: ['2S', '5C', 'KD'], b: ['2H', '4D', 'QH'], top: '9S', stock: ['KC', '5D', '6H', '9D'], o });
  // default = silence: the answering 2 cancels the penalty, nobody picks
  let g = mk(); mv(g, 0, { t: 'play', c: '2S' }); let r = mv(g, 1, { t: 'play', c: '2H' });
  ok(g.o.twoAnswer === 'silence' && r.ok && g.pending === 0 && g.turn === 0 && g.hands[0].length === 2 && g.hands[1].length === 2 && r.ev.some(e => e.t === 'silenced') && !r.ev.some(e => e.t === 'bounce' || e.t === 'draw'), 'silence (default): the answering 2 cancels the penalty, nobody picks, the first player moves');
  g = mk({ twoAnswer: 'silence' }); mv(g, 0, { t: 'play', c: '2S' }); mv(g, 1, { t: 'play', c: '2H' }); ok(g.pending === 0 && g.hands[0].length === 2, 'silence set by name behaves the same');
  // bounce: the exactly-2 penalty goes back to the player of the first 2, who has no 2 and picks (automatically)
  g = mk({ twoAnswer: 'bounce' }); mv(g, 0, { t: 'play', c: '2S' }); ok(g.pending === 2 && g.turn === 1, 'bounce: the first 2 waits for an answer as usual');
  r = mv(g, 1, { t: 'play', c: '2H' });
  ok(r.ok && g.pending === 0 && g.hands[0].length === 4 && g.hands[1].length === 2 && E.top(g) === '2H', 'bounce: the answering 2 sends the penalty back, the first player (no 2) picks exactly 2 cards');
  ok(r.ev.map(e => e.t).join() === 'play,bounce,draw' && r.ev[2].seat === 0 && r.ev[2].n === 2 && r.ev[2].auto === true && r.ev[2].cards.join() === '9D,6H', 'the events: play, bounce, then the automatic pick of the FIRST player');
  ok(g.turn === 1 && g.hands[0].slice(-2).join() === '9D,6H', 'then the turn goes to the player of the last 2 (the one who bounced)');
  ok(E.view(g, 1).pending === 0 && E.view(g, 0).can.draw === false, 'nothing is owed afterwards');
  // bounce again: the first player holds another 2 and chooses: bounce back (a pick is never 4)
  g = game({ a: ['2S', '2D', '5C', 'KD'], b: ['2H', '4D', 'QH'], top: '9S', stock: ['KC', '5D', '6H', '9D'], o: { twoAnswer: 'bounce' } }); mv(g, 0, { t: 'play', c: '2S' }); r = mv(g, 1, { t: 'play', c: '2H' });
  ok(r.ok && g.pending === 2 && g.turn === 0 && E.options(g, 0).play.join() === '2D' && E.options(g, 0).draw && !r.ev.some(e => e.t === 'draw'), 'bounce: a first player who holds a 2 may bounce it again (the penalty is still 2, nobody picked yet)');
  r = mv(g, 0, { t: 'play', c: '2D' }); ok(r.ok && g.pending === 0 && g.hands[1].length === 4 && g.turn === 0 && r.ev[2].seat === 1 && r.ev[2].n === 2, 'the second bounce: the other player (no 2 left) picks exactly 2, never 4, and the turn goes to the player of the last 2');
  // ... or the first player picks the 2 cards by hand
  g = game({ a: ['2S', '2D', '5C', 'KD'], b: ['2H', '4D', 'QH'], top: '9S', stock: ['KC', '5D', '6H', '9D'], o: { twoAnswer: 'bounce' } }); mv(g, 0, { t: 'play', c: '2S' }); mv(g, 1, { t: 'play', c: '2H' }); r = mv(g, 0, { t: 'draw' });
  ok(r.ok && g.pending === 0 && g.hands[0].length === 5 && g.turn === 1 && !r.ev[0].auto, 'bounce: or the first player picks the 2 cards by hand, then the turn goes to the player of the last 2');
  // bounce when the 2 that answers is the answerer's last card: they empty their hand and win
  g = game({ a: ['2S', '5C', 'KD'], b: ['2H'], top: '9S', stock: ['KC', '5D', '6H'], o: { twoAnswer: 'bounce' } }); mv(g, 0, { t: 'play', c: '2S' });
  ok(g.pending === 2 && g.turn === 1 && E.options(g, 1).play.join() === '2H', 'a lone 2 may answer (default last-card rule)');
  r = mv(g, 1, { t: 'play', c: '2H' }); ok(g.over && g.winner === 1 && g.reason === 'emptied' && !r.ev.some(e => e.t === 'draw'), 'and finishing on it wins at once, whatever the two-answer mode');
  // the turn limit and the stock: the bounced pick still works with a short stock
  g = game({ a: ['2S', '5C'], b: ['2H', '4D'], top: '9S', stock: ['KC'], o: { twoAnswer: 'bounce' } }); g.table = ['3D', '9S']; mv(g, 0, { t: 'play', c: '2S' }); mv(g, 1, { t: 'play', c: '2H' });
  ok(g.hands[0].length === 3 && g.pending === 0 && [].concat(g.hands[0], g.hands[1], g.stock, g.table).length === 7, 'a bounced pick with a short stock reshuffles the table as usual and loses no card');
  // 2 answered under a penalty still needs a 2 (an Ace does not answer), in both modes
  for (const m of ['silence', 'bounce']) { g = game({ a: ['2S', '5C'], b: ['AH', '2D', '4D'], top: '9S', o: { twoAnswer: m } }); mv(g, 0, { t: 'play', c: '2S' }); ok(!mv(g, 1, { t: 'play', c: 'AH', suit: 'S' }).ok && E.options(g, 1).play.join() === '2D', m + ': only a 2 answers a 2'); }
  ok(E.newGame(seed(), { twoAnswer: 'x' }).o.twoAnswer === 'silence' && E.newGame(seed(), { twoAnswer: 'bounce' }).o.twoAnswer === 'bounce', 'a bad twoAnswer falls back to silence');
}
// ---------- the hand size and the rule settings travel with the game ----------
{
  for (const n of [4, 5, 6, 7, 8]) {
    const sd = seed(), g = E.newGame(sd, { handSize: n }), all = [].concat(g.hands[0], g.hands[1], g.stock, g.table);
    ok(g.hands[0].length === n && g.hands[1].length === n && all.length === 52 && new Set(all).size === 52 && g.o.handSize === n, 'handSize ' + n + ': each player is dealt ' + n + ' cards, all 52 cards are still there');
    const want = E.deckFor(sd), h0 = [], h1 = []; for (let i = 0; i < n; i++) { h0.push(want.pop()); h1.push(want.pop()); }
    ok(h0.join() === g.hands[0].join() && h1.join() === g.hands[1].join() && E.view(g, 0).rules.handSize === n, 'handSize ' + n + ': anyone can rebuild both hands from the seed and the stored rules');
  }
  for (const bad of [3, 9, 5.5, 'x', null, -1, NaN]) ok(E.newGame(seed(), { handSize: bad }).hands[0].length === 5, 'a handSize of ' + String(bad) + ' is ignored (5)');
  const d = E.newGame(seed()).o; ok(d.handSize === 5 && d.cutLimit === 25 && d.cutNeedsMatch === false && d.lastCardRule === 'none' && d.aceUnderAsk === 'asked-suit-only' && d.maxVoluntaryPicks === 1 && d.twoAnswer === 'silence', 'the defaults: 5 cards, cut under 25, no match needed, any last card, Ace asked-suit-only under an ask, 1 voluntary pick, silence');
  const opts = { handSize: 7, cutLimit: 30, cutNeedsMatch: true, lastCardRule: 'strict', aceUnderAsk: 'any', maxVoluntaryPicks: 2, twoAnswer: 'bounce' }, gg = E.newGame(seed(), opts);
  opts.handSize = 4; opts.twoAnswer = 'silence';
  ok(JSON.stringify(E.rulesOf(gg)) === JSON.stringify({ handSize: 7, cutLimit: 30, cutNeedsMatch: true, lastCardRule: 'strict', aceUnderAsk: 'any', maxVoluntaryPicks: 2, twoAnswer: 'bounce', freeOpening: true }), 'the game keeps its own copy of the rules (a later change of the settings does not reach it)');
  ok(JSON.stringify(E.view(gg, 0).rules) === JSON.stringify(E.rulesOf(gg)) && JSON.stringify(JSON.parse(JSON.stringify(gg)).o) === JSON.stringify(gg.o), 'the phone view and a stored copy of the game carry the same rules');
  ok(E.newGame(seed(), { cutLimit: 5 }).o.cutLimit === 25 && E.newGame(seed(), { cutLimit: 41 }).o.cutLimit === 25 && E.newGame(seed(), { cutLimit: 10 }).o.cutLimit === 10 && E.newGame(seed(), { maxVoluntaryPicks: 4 }).o.maxVoluntaryPicks === 1 && E.newGame(seed(), { maxVoluntaryPicks: 0 }).o.maxVoluntaryPicks === 0, 'out-of-range numbers fall back to the default, edges are accepted');
  ok(E.newGame(seed(), { cutNeedsMatch: 'yes' }).o.cutNeedsMatch === false, 'cutNeedsMatch is only ever true or false');
  // a running game is not touched by the settings: the rules of the stored game decide
  const g1 = game({ a: ['8S'], b: ['3C'], top: '9S', o: { lastCardRule: 'strict' } }); ok(!mv(g1, 0, { t: 'play', c: '8S' }).ok, 'a game started under strict stays strict');
}

// ---------- 8 and Jack: string ----------
{
  let g = game({ a: ['8S', '5S', 'KD'], b: ['3C'], top: '9S' });
  let r = mv(g, 0, { t: 'play', c: '8S' }); ok(r.ok && g.turn === 0 && g.string, 'an 8 keeps the turn');
  ok(mv(g, 0, { t: 'play', c: '5S' }).ok && g.turn === 1 && !g.string, 'the next card ends it');
  g = game({ a: ['JS', 'JD', '8D', 'KD'], b: ['3C'], top: '9S' }); mv(g, 0, { t: 'play', c: 'JS' }); mv(g, 0, { t: 'play', c: 'JD' }); mv(g, 0, { t: 'play', c: '8D' });
  ok(g.turn === 0 && g.hands[0].join() === 'KD', 'strings can follow one another (J, J, 8 all in one turn)');
  g = game({ a: ['8S', '5H', 'KD'], b: ['3C'], top: '9S', stock: ['4C'] }); mv(g, 0, { t: 'play', c: '8S' });
  ok(E.options(g, 0).draw && mv(g, 0, { t: 'draw' }).ok && g.turn === 1, 'after an 8 with nothing to follow, the player picks and the turn passes');
}
// ---------- the last card ----------
{
  let g = game({ a: ['5S'], b: ['3C'], top: '9S' }); let r = mv(g, 0, { t: 'play', c: '5S' }); ok(r.ok && g.over && g.winner === 0 && g.reason === 'emptied', 'playing the last card wins');
  // default 'none': ANY valid card may finish the game, special or not
  for (const [c, top] of [['8S', '9S'], ['JS', '9S'], ['2S', '9S'], ['AH', '9S'], ['KS', '9S'], ['QS', '9S'], ['5S', '9S']]) {
    g = game({ a: [c], b: ['3C', '4D'], top, stock: ['4C'] }); r = mv(g, 0, { t: 'play', c, suit: E.rankOf(c) === 'A' ? 'H' : undefined });
    ok(r.ok && g.over && g.winner === 0 && g.reason === 'emptied' && g.hands[0].length === 0 && g.pending === 0 && g.ask === null && !g.string, 'last card ' + c + ': the game simply ends and the player wins (no ask, no penalty, no extra turn)');
    ok(!r.ev.some(e => ['ask', 'draw', 'silenced', 'bounce'].includes(e.t)), 'last card ' + c + ': no ask, pick or answer event follows');
  }
  g = game({ a: ['AH'], b: ['3C', '4D'], top: '9S' }); ok(E.options(g, 0).play.join() === 'AH' && mv(g, 0, { t: 'play', c: 'AH' }).ok && g.over, 'an Ace that finishes needs no suit named');
  g = game({ a: ['2S'], b: ['3C', '4D'], top: '9S', stock: ['KC', '5D', '6H'] }); mv(g, 0, { t: 'play', c: '2S' }); ok(g.over && g.hands[1].length === 2, 'a finishing 2 makes nobody pick');
  g = game({ a: ['2S'], b: ['2H', '4D'], top: '9S', pending: 2, turn: 0 }); ok(E.options(g, 0).play.join() === '2S' && mv(g, 0, { t: 'play', c: '2S' }).ok && g.over && g.winner === 0, 'a lone 2 may answer a 2 and win by emptying the hand');
  g = game({ a: ['KS'], b: ['3C'], top: '9S' }); ok(mv(g, 0, { t: 'play', c: 'KS' }).ok && g.over, 'a King finishes too (it was never restricted: only the table match counts)');
  g = game({ a: ['KC'], b: ['3C'], top: '9S' }); ok(!mv(g, 0, { t: 'play', c: 'KC' }).ok && !g.over, 'a card that does not match is still refused, even as the last card');
  g = game({ a: ['8S', '5S'], b: ['3C'], top: '9S' }); mv(g, 0, { t: 'play', c: '8S' }); r = mv(g, 0, { t: 'play', c: '5S' }); ok(g.over && g.winner === 0, 'an 8 then a plain last card wins in one turn');
  g = game({ a: ['5S'], b: ['3C'], top: '9S', turn: 0 }); g.drawn = null; ok(E.options(g, 0).play.join() === '5S', 'a plain last card is offered');
  // 'strict' = the old rule
  for (const c of ['8S', 'JS', '2S', 'AS']) {
    g = game({ a: [c], b: ['3C'], top: '9S', stock: ['4C'], o: { lastCardRule: 'strict' } });
    ok(!mv(g, 0, { t: 'play', c, suit: 'H' }).ok && !g.over && !E.options(g, 0).play.includes(c) && E.options(g, 0).draw, 'strict: ' + c + ' cannot be the last card, the player is told to pick');
  }
  for (const c of ['KS', 'QS', '5S']) { g = game({ a: [c], b: ['3C'], top: '9S', o: { lastCardRule: 'strict' } }); ok(mv(g, 0, { t: 'play', c }).ok && g.over && g.winner === 0, 'strict: ' + c + ' may still finish'); }
  g = game({ a: ['8S'], b: ['3C'], top: '9S', stock: ['4C'], o: { lastCardRule: 'strict' } }); mv(g, 0, { t: 'draw' }); ok(g.turn === 0 && g.hands[0].length === 2 && E.options(g, 0).play.join() === '8S', 'strict: after the pick the 8 is no longer the last card, so it may be played');
  g = game({ a: ['5S'], b: ['3C'], top: '9S', stock: ['8S'], o: { lastCardRule: 'strict' } }); ok(E.options(g, 0).play.join() === '5S', 'strict: a plain last card is offered');
  // the setting is checked and kept in the game
  ok(E.newGame(seed(), { lastCardRule: 'nonsense' }).o.lastCardRule === 'none' && E.newGame(seed(), { lastCardRule: 'strict' }).o.lastCardRule === 'strict', 'a bad lastCardRule falls back to none; strict is kept');
}
// ---------- the cutter: PLAYING the 7 of the cutter suit is the cut ----------
{
  let g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD', '5S'], top: '9S', cut: 'H' });
  ok(E.options(g, 0).cut && E.options(g, 0).play.includes('7H'), 'the 7 of the cutter suit may cut (the rest adds up to 7) and is offered as a playable card');
  let r = mv(g, 0, { t: 'play', c: '7H' }); ok(r.ok && g.over && g.winner === 0 && g.reason === 'cut' && g.cutBy === 0 && g.totals[0] === 7 && g.totals[1] === 30 && E.top(g) === '7H', 'PLAYING the cutter 7 cuts the game: the lower total wins (the 7 does not match the 9 of spades and need not)');
  ok(r.ev.some(e => e.t === 'cut' && e.seat === 0 && e.card === '7H') && r.ev[0].t === 'play' && r.ev[0].cut === true, 'the events are the play (marked as the cut) and the cut');
  g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD', '5S'], top: '9S', cut: 'H' }); r = mv(g, 0, { t: 'cut' }); ok(r.ok && g.over && g.winner === 0 && g.reason === 'cut' && g.totals[0] === 7 && g.totals[1] === 30, 'the old {cut} move is the same thing (an alias)');
  g = game({ a: ['7H', '4C', '3D'], b: ['2C', 'AD'], top: '9S', cut: 'H' }); r = mv(g, 0, { t: 'play', c: '7H' }); ok(g.over && g.winner === 1, 'a cutter whose total is higher loses (7 against 3)');
  g = game({ a: ['7H', '4C', '3D'], b: ['4D', '3S'], top: '9S', cut: 'H' }); r = mv(g, 0, { t: 'play', c: '7H' }); ok(g.over && g.winner === null && g.totals.join() === '7,7', 'equal totals are a draw');
  // a cutter that matches the table also cuts (never a plain card while it can cut)
  g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD'], top: '9H', cut: 'H' }); r = mv(g, 0, { t: 'play', c: '7H' }); ok(g.over && g.reason === 'cut', 'a cutter 7 that also matches the table still cuts when the hand is low');
  // too high: a plain 7
  g = game({ a: ['7H', 'KC', 'KD'], b: ['4D'], top: '9S', cut: 'H' }); ok(!E.options(g, 0).cut && !E.options(g, 0).play.includes('7H') && !mv(g, 0, { t: 'cut' }).ok && !mv(g, 0, { t: 'play', c: '7H' }).ok && g.hands[0].length === 3 && !g.over, '26 or more: no cut, and on a table card it does not match the 7 is refused as a plain 7');
  g = game({ a: ['7H', 'KC', 'KD'], b: ['4D'], top: '9H', cut: 'H' }); ok(!E.options(g, 0).cut && E.options(g, 0).play.join() === '7H', 'a high hand: the 7 of hearts is playable only because it matches the 9 of hearts');
  r = mv(g, 0, { t: 'play', c: '7H' }); ok(r.ok && !g.over && g.turn === 1 && E.top(g) === '7H' && !r.ev.some(e => e.t === 'cut'), 'and it is then an ordinary 7: the game goes on');
  g = game({ a: ['7H', 'KC', 'QD'], b: ['4D'], top: '9S', cut: 'H' }); ok(!E.options(g, 0).cut, 'exactly 25 cannot cut (it must be less than 25)');
  g = game({ a: ['7H', 'KC', 'JD'], b: ['4D'], top: '9S', cut: 'H' }); ok(E.options(g, 0).cut, 'and 24 can');
  g = game({ a: ['7H', 'KC', 'QD'], b: ['4D'], top: '9S', cut: 'H', o: { cutLimit: 26 } }); ok(E.options(g, 0).cut, 'the limit is a setting (25 < 26)');
  g = game({ a: ['7D', '4C'], b: ['4D'], top: '9S', cut: 'H' }); ok(!E.options(g, 0).cut && !mv(g, 0, { t: 'cut' }).ok && !mv(g, 0, { t: 'play', c: '7D' }).ok, 'a 7 of another suit is not the cutter (no match with 9S either)');
  g = game({ a: ['7D', '4C'], b: ['4D', '2S'], top: '9D', cut: 'H' }); r = mv(g, 0, { t: 'play', c: '7D' }); ok(r.ok && !g.over && !r.ev.some(e => e.t === 'cut'), 'a 7 of another suit is a plain 7 even with a tiny hand');
  g = game({ a: ['7H', '4C'], b: ['2S', '5C'], top: '9S', cut: 'H', turn: 1 }); ok(!mv(g, 0, { t: 'cut' }).ok && !mv(g, 0, { t: 'play', c: '7H' }).ok, 'you cannot cut out of turn');
  g = game({ a: ['7H', '4C'], b: ['2S', '5C'], top: '9S', cut: 'H', pending: 2 });
  ok(!mv(g, 0, { t: 'cut' }).ok && !mv(g, 0, { t: 'play', c: '7H' }).ok && !E.options(g, 0).cut && !E.options(g, 0).play.includes('7H') && !g.over, 'you cannot cut (by either way) to escape a 2 penalty');
  g = game({ a: ['7H', '4C'], b: ['2S', '5C'], top: '9S', cut: 'H', pending: 2, turn: 0 }); g.hands[0].push('2D'); ok(mv(g, 0, { t: 'play', c: '2D' }).ok && !g.over, 'under a penalty the way out is a 2');
  // after a pick: the card just picked may cut, and so may one already held
  g = game({ a: ['9C', '4C'], b: ['KC', 'QD'], top: '9S', cut: 'H', stock: ['KC', '7H'] }); mv(g, 0, { t: 'draw' });
  ok(g.turn === 0 && g.hands[0].includes('7H') && E.options(g, 0).cut, 'after a pick the picked cutter 7 may cut');
  r = mv(g, 0, { t: 'play', c: '7H' }); ok(r.ok && g.over && g.reason === 'cut' && g.winner === 0 && g.totals[0] === 13, 'and playing it cuts (the rest is 9 + 4 = 13 against 25)');
  g = game({ a: ['7H', '4C', '9C'], b: ['2S', '5C'], top: '9S', cut: 'H', stock: ['2C'] }); mv(g, 0, { t: 'draw' }); ok(g.turn === 0 && E.options(g, 0).cut && mv(g, 0, { t: 'cut' }).ok && g.reason === 'cut', 'a cutter held before a voluntary pick may still cut after it (the sum includes the picked card: 4 + 9 + 2)');
  g = game({ a: ['7H', '4C', '9C'], b: ['2S', '5C'], top: '9S', cut: 'H', stock: ['KC'] }); mv(g, 0, { t: 'draw' });
  ok(g.hands[0].length === 4 && !E.options(g, 0).cut && !E.options(g, 0).play.includes('7H'), 'but a picked King lifts the rest to 26: no cut any more, the 7 is a plain 7 that does not match');
  // the cutter needs a match only when the owner says so
  g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD'], top: '9S', cut: 'H', o: { cutNeedsMatch: true } }); ok(!E.options(g, 0).cut && !E.options(g, 0).play.includes('7H') && !mv(g, 0, { t: 'play', c: '7H' }).ok && !mv(g, 0, { t: 'cut' }).ok, 'cutNeedsMatch: a cutter that does not match the table cannot cut');
  g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD'], top: '9H', cut: 'H', o: { cutNeedsMatch: true } }); ok(E.options(g, 0).cut && mv(g, 0, { t: 'play', c: '7H' }).ok && g.reason === 'cut', 'cutNeedsMatch: one that matches cuts');
  g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD'], top: '9S', cut: 'H', ask: 'C' }); ok(E.options(g, 0).cut && mv(g, 0, { t: 'play', c: '7H' }).ok && g.reason === 'cut' && g.ask === null, 'an ask does not stop the cut (the match is not needed)');
  g = game({ a: ['7H'], b: ['9C', '5C'], top: '9S', cut: 'H' }); r = mv(g, 0, { t: 'play', c: '7H' }); ok(r.ok && g.winner === 0 && g.totals[0] === 0 && g.reason === 'cut', 'the cutter as the last card cuts with a total of 0');
  // the automatic move for a slow player never cuts when something else can be played
  g = game({ a: ['7H', '5S', '3D'], b: ['KC', 'QD'], top: '9S', cut: 'H' }); const am = E.autoMove(g, 0); ok(am.t === 'play' && am.c === '5S', 'the automatic move prefers an ordinary card to the cut');
  g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD'], top: '9S', cut: 'H', stock: ['KC'] }); ok(E.autoMove(g, 0).t === 'draw', 'and picks a card when the cutter is the only thing it could play');
}
// ---------- the stock runs out ----------
{
  let g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: [] }); g.table = ['4D', '6D', '8D', '9S'];
  const r = mv(g, 0, { t: 'draw' }); ok(r.ok && g.hands[0].length === 3 && E.top(g) === '9S' && g.table.length === 1 && g.stock.length === 2, 'the table (except its top card) is shuffled into a new stock');
  const all = [].concat(g.hands[0], g.hands[1], g.stock, g.table); ok(new Set(all).size === all.length, 'and no card is lost or doubled');
  g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: [] }); g.table = ['9S']; const r2 = mv(g, 0, { t: 'draw' }); ok(r2.ok && g.hands[0].length === 2 && g.turn === 1, 'with nothing left to pick, the turn is simply forfeited');
}
// ---------- the limits and the clocks ----------
{
  let g = game({ a: ['5H', 'KD', '3C'], b: ['3D', '2D'], top: '9S', stock: ['4D', 'QH'], o: { maxTurns: 2 } });
  mv(g, 0, { t: 'draw' }); ok(g.turns === 1 && !g.over && g.turn === 1, 'one turn done (a pick that does not fit forfeits the turn)');
  mv(g, 1, { t: 'draw' }); ok(g.over && g.reason === 'turn limit', 'the game ends at the turn limit');
  ok(g.totals.join() === '33,9' && g.winner === 1, 'and the lower total wins (33 against 9)');
  g = game({ a: ['5H', 'KD'], b: ['3C', '2D'], top: '9S', o: { maxMs: 60000 } }); g.startedAt = 1000; E.tick(g, 30000); ok(!g.over, 'before the time limit nothing happens');
  E.tick(g, 62000); ok(g.over && g.reason === 'time limit' && g.winner === 1, 'at the time limit the lower total wins (5 against 18 here: the player with 2 and 3)');
  g = game({ a: ['9H', 'KD'], b: ['3C', '2D'], top: '9S', o: { maxTimeouts: 3 } });
  let r = E.timeout(g, 0, 5000); ok(r.ok && !g.over && g.timeouts[0] === 1, 'a timeout plays for the player');
  g.turn = 0; r = E.timeout(g, 0, 6000); g.turn = 0; r = E.timeout(g, 0, 7000); ok(g.over && g.reason === 'forfeit' && g.winner === 1, 'three timeouts in a row forfeit the game');
  g = game({ a: ['9H', 'KD'], b: ['3C', '2D'], top: '9S' }); r = E.timeout(g, 0, 5000); ok(g.over && g.reason === 'forfeit' && g.winner === 1, 'by default the first time the turn timer runs out the player loses (owner: too slow = lose)');
  g = game({ a: ['9H', 'KD'], b: ['3C', '2D'], top: '9S', o: { maxTimeouts: 3 } }); E.timeout(g, 0, 5000); g.turn = 0; mv(g, 0, { t: 'draw' }) ; ok(g.timeouts[0] === 0, 'a real move starts the timeout count again');
  g = game({ a: ['2S', '5C'], b: ['2H', '4D'], top: '9S' }); mv(g, 0, { t: 'play', c: '2S' }); const m = E.autoMove(g, 1); ok(m.t === 'play' && m.c === '2H', 'the automatic move answers a 2 with a 2');
}
// ---------- what a phone sees ----------
{
  const g = E.newGame(seed(), { freeOpening: false }), v = E.view(g, 0), s = JSON.stringify(v);
  ok(v.mine.join() === g.hands[0].join() && v.oppCount === 5 && v.stockCount === g.stock.length && v.top === g.table[0], 'a player sees their own hand, the count of the other, the stock size and the top card');
  ok(!g.hands[1].some(c => v.mine.indexOf(c) >= 0), 'the hands never overlap');
  ok(v.seed === null && v.oppHand === null && !g.hands[1].some(c => s.includes('"' + c + '"')), 'the other hand and the seed are not sent during the game');
  g.over = true; g.totals = [1, 2]; g.winner = 0; const v2 = E.view(g, 0); ok(v2.seed === g.seed && v2.oppHand.join() === g.hands[1].join(), 'after the game the seed and the other hand are revealed');
}

// ---------- the OPENING: an empty table, the first player plays ANY card (freeOpening, the default) ----------
{
  const R = (a, b, o) => game(Object.assign({ a, b, top: null, cut: 'H' }, o || {}));
  // both phones see an empty table
  const g0 = E.newGame(seed()), first = g0.first, v1 = E.view(g0, first), v2 = E.view(g0, 1 - first);
  ok(g0.turn === first && (first === 0 || first === 1), 'the server-picked first seat moves first');
  ok(v1.top === null && v1.prev === null && v1.pile.length === 0 && v1.pileBy.length === 0 && v1.pileN === 0 && v1.rules.freeOpening === true && v1.stockCount === 42, 'the first player sees an EMPTY table (top null, pile empty, 42 in the stock)');
  ok(v2.top === null && v2.pile.length === 0 && v2.pileN === 0 && v2.can.play.length === 0 && !v2.can.draw && v2.turn === first, 'the other phone sees the same empty table and cannot do anything yet');
  ok(v1.can.play.slice().sort().join() === v1.mine.slice().sort().join() && v1.can.draw === false && v1.can.pass === false && v1.cutSuit === g0.cutSuit && v1.cutCard === g0.cutCard, 'the first player may play the WHOLE hand, may not pick; the cutter card is still shown');
  // the first seat is random and fair: it comes from the seed and is about 50/50
  const cnt = [0, 0]; for (let i = 0; i < 2000; i++) cnt[E.newGame(seed()).first]++; ok(cnt[0] > 850 && cnt[1] > 850, 'who starts is random (' + cnt.join(' / ') + ' in 2000 games)');
  ok(E.newGame('ab'.repeat(32)).first === E.newGame('ab'.repeat(32), { freeOpening: false }).first, 'the same seed picks the same first seat with either opening');
  // any card, special effects as if played on a card
  let g = R(['9S', '5C', 'KD', '4H'], ['3C', '4D', '5H', '6H']); let r = mv(g, 0, { t: 'play', c: 'KD' });
  ok(r.ok && E.top(g) === 'KD' && g.turn === 1 && g.table.length === 1 && g.by.join() === '0' && g.turns === 1, 'the first player plays a card that matches nothing (there is nothing to match): it is tabled and the turn passes');
  ok(!mv(g, 1, { t: 'play', c: '3C' }).ok && mv(g, 1, { t: 'play', c: '5H' }).ok === false, 'the opponent must match the first card (suit D or number K): 3C and 5H are refused');
  g = R(['9S', '5C', 'KD', '4H'], ['3C', '4D', '5H', '6H']); mv(g, 0, { t: 'play', c: 'KD' }); ok(mv(g, 1, { t: 'play', c: '4D' }).ok && E.top(g) === '4D', '...and a card of the same suit is accepted');
  g = R(['9S', '5C', 'KD', '4H'], ['3C', 'KC', '5H', '6H']); mv(g, 0, { t: 'play', c: 'KD' }); ok(mv(g, 1, { t: 'play', c: 'KC' }).ok, '...and a card of the same number is accepted');
  // a 2: the opponent picks 2 automatically (no 2 in hand) and the turn comes back; with a 2 they may answer
  g = R(['2S', '5C', 'KD', '4H'], ['3C', '4D', '5H', '6H'], { stock: ['9S', 'QC', '9C'] }); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && r.ev.length === 2 && r.ev[1].t === 'draw' && r.ev[1].auto && g.hands[1].length === 6 && g.pending === 0 && g.turn === 0, 'a first 2 works: the opponent picks 2 at once and the turn goes back');
  g = R(['2S', '5C', 'KD', '4H'], ['2C', '4D', '5H', '6H']); r = mv(g, 0, { t: 'play', c: '2S' });
  ok(r.ok && g.pending === 2 && g.turn === 1 && E.options(g, 1).play.join() === '2C' && E.options(g, 1).draw, 'a first 2 against a 2 in hand: the opponent chooses (answer with the 2 or pick)');
  ok(mv(g, 1, { t: 'play', c: '2C' }).ok && g.pending === 0 && g.hands[1].length === 3, 'the answering 2 cancels it, as on a card');
  // 8 and Jack: play again, and the next card must match the 8/J
  for (const c of ['8D', 'JD']) {
    g = R([c, '5C', '5D', '4H'], ['3C', '4D', '5H', '6H']); r = mv(g, 0, { t: 'play', c });
    ok(r.ok && g.turn === 0 && g.string === true && !mv(g, 0, { t: 'play', c: '5C' }).ok && mv(g, 0, { t: 'play', c: '5D' }).ok && g.turn === 1, 'a first ' + c + ' lets the same player go again, the next card must match it');
  }
  // an Ace: needs a suit, the opponent must follow it
  g = R(['AS', '5C', '5D', '4H'], ['3C', '4D', '5H', '6H']); ok(!mv(g, 0, { t: 'play', c: 'AS' }).ok, 'a first Ace without a suit is refused');
  r = mv(g, 0, { t: 'play', c: 'AS', suit: 'H' }); ok(r.ok && g.ask === 'H' && g.turn === 1 && E.options(g, 1).play.join() === '5H,6H' && r.ev.some(e => e.t === 'ask'), 'a first Ace asks for a suit: the opponent must play it');
  // the cutter 7: cuts when the rest is under the limit, else it is a plain 7 (any card may open)
  g = R(['7H', '2C', '3D', '4S'], ['KC', 'KD', 'QS', 'QC']); r = mv(g, 0, { t: 'play', c: '7H' });
  ok(r.ok && g.over && g.reason === 'cut' && g.winner === 0 && g.totals.join() === '9,50' && r.ev.some(e => e.t === 'cut'), 'a first cutter 7 with a low rest (9) cuts at once and wins on the count');
  g = R(['7H', 'KC', 'KD', 'QS'], ['3C', '4D', '5H', '6H']); ok(E.options(g, 0).play.includes('7H') && !E.options(g, 0).cut, 'with a high rest the cutter 7 is still playable as the opening card but does not cut');
  r = mv(g, 0, { t: 'play', c: '7H' }); ok(r.ok && !g.over && g.turn === 1 && E.options(g, 1).play.join() === '5H,6H', 'it is then a plain 7 on the table (the opponent must match its suit or number)');
  g = R(['7H', '2C', '3D', '4S'], ['KC', 'KD', 'QS', 'QC'], { o: { cutLimit: 10 } }); r = mv(g, 0, { t: 'cut' }); ok(r.ok && g.over && g.reason === 'cut', 'the old {cut} move also works on an empty table');
  // the first player cannot pick, cannot pass
  g = R(['9S', '5C', 'KD', '4H'], ['3C', '4D', '5H', '6H'], { o: { maxVoluntaryPicks: 3 } }); const st = g.stock.length;
  r = mv(g, 0, { t: 'draw' }); ok(!r.ok && g.stock.length === st && g.hands[0].length === 4 && g.turn === 0 && g.picks === 0, 'the first player may NOT pick (not even with 3 voluntary picks allowed)');
  ok(!mv(g, 0, { t: 'pass' }).ok && E.view(g, 0).can.draw === false && E.options(g, 0).pass === false, 'and there is no pass');
  ok(!mv(g, 1, { t: 'draw' }).ok && !mv(g, 1, { t: 'play', c: '3C' }).ok, 'the other player cannot move on an empty table (not their turn)');
  // a timed-out first player: a legal card is played (the lowest plain card; never the cutter or a special while a plain one exists)
  g = R(['KS', '2C', '9D', '3H'], ['3C', '4D', '5H', '6H'], { o: { maxTimeouts: 3 } }); r = E.timeout(g, 0, 5000);
  ok(r.ok && E.top(g) === '3H' && g.turn === 1 && g.timeouts[0] === 1 && r.ev[0].t === 'timeout' && g.hands[0].length === 3, 'a timed-out first player gets the lowest plain card played (3H)');
  g = R(['7H', '2C', 'AD', '8S'], ['3C', '4D', '5H', '6H'], { o: { maxTimeouts: 3, cutLimit: 10 } }); const am = E.autoMove(g, 0); ok(am.t === 'play' && am.c === 'AD' && ['S', 'H', 'D', 'C'].includes(am.suit), 'only special cards and the cutter: the lowest special (the Ace, with a suit named) is played, never the cutter (' + am.c + ')');
  g = R(['AD', 'AS', 'AC', 'AH'], ['3C', '4D', '5H', '6H'], { o: { maxTimeouts: 3 } }); r = E.timeout(g, 0, 5000); ok(r.ok && g.ask && E.rankOf(g.table[0]) === 'A', 'a timed-out first player with only Aces plays one and names a suit');
  g = R(['KS', '2C', '9D', '3H'], ['3C', '4D', '5H', '6H']); r = E.timeout(g, 0, 5000); ok(g.over && g.reason === 'forfeit' && g.winner === 1, 'by default the first timeout still loses the game');
  // the rest of the machinery works with 0 / 1 cards on the table
  g = R(['KS', '2C', '9D', '3H'], ['3C', '4D', '5H', '6H'], { stock: [] }); mv(g, 0, { t: 'play', c: '3H' });
  ok(g.table.length === 1 && g.stock.length === 0 && E.options(g, 1).draw === false && E.options(g, 1).play.join() === '3C,5H,6H', 'stock empty and one card on the table: nothing to reshuffle, no pick offered');
  g = R(['KS', '2C', '9D', '3H'], ['3C', '4D', '8S', '6S'], { stock: ['4C'] }); mv(g, 0, { t: 'play', c: '3H' }); r = mv(g, 1, { t: 'draw' });
  ok(r.ok && g.hands[1].includes('4C') && g.stock.length === 0, 'after the first card the stock can be picked from as usual');
  g = R(['3H', '3D', '9D', 'KS'], ['3C', '4C', '6S', '8S'], { stock: [] }); mv(g, 0, { t: 'play', c: '3H' }); mv(g, 1, { t: 'play', c: '3C' }); mv(g, 0, { t: 'play', c: '3D' });   // a pile of 3, the stock is empty
  r = mv(g, 1, { t: 'draw' }); ok(r.ok && g.table.join() === '3D' && g.hands[1].length === 4 && g.stock.length === 1 && [].concat(g.hands[0], g.hands[1], g.stock, g.table).length === 8, 'an empty stock is refilled from the table under the top card (the opening card included)');
  // the move counters and the turn limit count the opening card as a turn
  g = R(['KS', '2C', '9D', '3H'], ['3C', '4D', '5H', '6H'], { o: { maxTurns: 10 } }); mv(g, 0, { t: 'play', c: 'KS' }); ok(g.turns === 1 && E.view(g, 1).turns === 1 && E.view(g, 1).pileN === 1 && E.view(g, 1).pileBy.join() === '0' && E.view(g, 0).pileBy.join() === '1', 'turn counter, pileN and pileBy count the opening card (mine = 1, theirs = 0)');
  // the last-card rule: a first card cannot be the last card (4+ cards dealt), but the rule code copes with the empty table
  g = R(['2C'], ['3C'], { o: { lastCardRule: 'strict' } }); ok(E.options(g, 0).play.length === 0, '(strict + a lone special card as the opening card is not allowed either)');
  g = R(['KS'], ['3C']); r = mv(g, 0, { t: 'play', c: 'KS' }); ok(r.ok && g.over && g.winner === 0, '(a one-card hand finishing on the opening card wins at once)');
}
// ---------- freeOpening false = the OLD opening, exactly (golden deals from the previous engine + a move-by-move comparison with a frozen copy of it) ----------
{
  const V1 = require('./test-helpers/matatu-engine-v1.js');
  const golden = [["00", "QD 4H JS QC 4C", "8D 3S 4D 7H 10D", "10C", "3C", 1], ["11", "9D 6H 4D 4S JH", "3C 5D 8D 2H 8H", "3H", "JC", 0], ["7f", "JS 5H 8H 3D 7D", "10D QH 3H 6D KH", "9C", "2C", 1],
    ["ab", "2S JC KH 5D 9H", "9C 6D 6H AH 10C", "3C", "5C", 1], ["c3", "6S 2D 5D 10D AC", "6H JC 4H JD 9H", "5C", "KH", 0], ["ff", "KD 6S 7H 10H 6H", "JS 8H QS 2H 7S", "3S", "9D", 1]];
  for (const [h, a, b, top, cut, first] of golden) {
    const g = E.newGame(h.repeat(32), { freeOpening: false });
    ok(g.hands[0].join(' ') === a && g.hands[1].join(' ') === b && g.table.join() === top && g.cutCard === cut && g.first === first && g.turn === first && g.by.join() === '-1', 'golden deal ' + h + ': hands, start card, cutter card and first seat are exactly what the previous version dealt');
    const f = E.newGame(h.repeat(32)); ok(f.hands[0].join(' ') === a && f.hands[1].join(' ') === b && f.first === first && f.table.length === 0 && f.stock.length === 42, 'golden deal ' + h + ' with freeOpening: the same hands and the same first seat, and no card taken from the stock');
  }
  // old stored snapshot (no freeOpening key) rebuilds as the old game
  const old = JSON.parse(JSON.stringify(V1.newGame('ab'.repeat(32)).o)); ok(!('freeOpening' in old) && E.replayRules(old).freeOpening === false && E.newGame('ab'.repeat(32), E.replayRules(old)).table.join() === '3C', 'a stored game without the key counts as freeOpening false and replays the old deal');
  ok(E.replayRules({ freeOpening: true }).freeOpening === true && E.replayRules(null).freeOpening === false && E.cleanRules({ freeOpening: 'no' }).freeOpening === true && E.cleanRules({ freeOpening: false }).freeOpening === false, 'cleanRules: only an explicit false turns it off; replayRules: a missing key means false');
  // 300 random games, same seed, same moves: the new engine with freeOpening false and the frozen old one end in the same state after EVERY move
  let bad = 0, moves = 0; const strip = g => { const c = JSON.parse(JSON.stringify(g)); delete c.o.freeOpening; return JSON.stringify(c); };
  for (let i = 0; i < 300; i++) {
    const sd = seed(), o = { handSize: 4 + Math.floor(Math.random() * 5), cutLimit: [10, 25, 40][i % 3], lastCardRule: i % 2 ? 'strict' : 'none', twoAnswer: i % 4 < 2 ? 'bounce' : 'silence', maxTurns: 80 };
    const a = V1.newGame(sd, o), b = E.newGame(sd, Object.assign({ freeOpening: false }, o)); let now = 1000, n = 0;
    if (strip(a) !== strip(b)) { bad++; continue; }
    while (!a.over && n++ < 600) {
      const seat = a.turn, oa = V1.options(a, seat), ob = E.options(b, seat); now += 700;
      if (JSON.stringify(oa) !== JSON.stringify(ob)) { bad++; break; }
      const pool = oa.play, m = oa.cut && Math.random() < .5 ? { t: 'cut' } : pool.length && Math.random() < .8 ? { t: 'play', c: pool[Math.floor(Math.random() * pool.length)], suit: 'S' } : oa.draw ? { t: 'draw' } : { t: 'pass' };
      if (m.t === 'play' && V1.rankOf(m.c) !== 'A') delete m.suit;
      const ra = V1.apply(a, seat, m, now), rb = E.apply(b, seat, m, now); moves++;
      if (JSON.stringify(ra.ev) !== JSON.stringify(rb.ev) || ra.ok !== rb.ok || strip(a) !== strip(b) || JSON.stringify(V1.view(a, seat)) !== JSON.stringify(Object.assign({}, E.view(b, seat), { rules: V1.view(a, seat).rules }))) { bad++; break; }
      if (!ra.ok) break;
    }
  }
  ok(bad === 0 && moves > 3000, '300 games with freeOpening false: the same options, events, states and views as the previous engine after every move (' + moves + ' moves, ' + bad + ' differences)');
  // the moves of the old engine's timer
  const a = V1.newGame('11'.repeat(32), { maxTimeouts: 3 }), b = E.newGame('11'.repeat(32), { maxTimeouts: 3, freeOpening: false }); const ma = V1.autoMove(a, a.turn), mb = E.autoMove(b, b.turn); ok(JSON.stringify(ma) === JSON.stringify(mb), 'the automatic move of an old-style game is unchanged');
}

// ---------- the replay proof: the deck is rebuilt from the revealed seed ----------
{
  const s = seed(), g = E.newGame(s), deck = E.deckFor(s), want = deck.slice(); const h0 = [], h1 = []; for (let i = 0; i < 5; i++) { h0.push(want.pop()); h1.push(want.pop()); }
  ok(h0.join() === g.hands[0].join() && h1.join() === g.hands[1].join(), 'anyone can rebuild both hands from the revealed seed');
}

// ---------- thousands of random games ----------
function play(sd, style) {
  const g = E.newGame(sd, { maxTurns: 60 }); const rnd = Math.random; let now = 1000, steps = 0, seenBad = '';
  while (!g.over && steps++ < 5000) {
    const seat = g.turn, o = E.options(g, seat); now += 1500;
    let m;
    if (o.cut && (style !== 'careful' || rnd() < 0.7)) m = { t: 'cut' };
    else if (o.play.length) { const c = o.play[Math.floor(rnd() * o.play.length)]; m = { t: 'play', c, suit: E.rankOf(c) === 'A' ? E.SUITS[Math.floor(rnd() * 4)] : undefined }; }
    else if (o.pass && rnd() < 0.5) m = { t: 'pass' }; else if (o.draw) m = { t: 'draw' }; else if (o.pass) m = { t: 'pass' };
    else { seenBad = 'no move available for seat ' + seat; break; }
    const r = E.apply(g, seat, m, now); if (!r.ok) { seenBad = 'a move from options() was refused: ' + JSON.stringify(m) + ' ' + r.error; break; }
    const all = [].concat(g.hands[0], g.hands[1], g.stock, g.table); if (all.length !== 52 || new Set(all).size !== 52) { seenBad = 'cards lost or doubled'; break; }
    if (g.pending && g.ask) { seenBad = 'a penalty and an ask at once'; break; }
    if (g.pending && !g.over && !E.options(g, g.turn).play.length && g.stock.length + g.table.length - 1 >= g.pending) { seenBad = 'a penalty is waiting for a player who cannot answer it (it should have been picked automatically)'; break; }
    if (g.pending && g.over === false && E.view(g, g.turn).can.draw && !E.view(g, g.turn).can.play.length && g.stock.length + g.table.length - 1 >= g.pending) { seenBad = 'the view offers a Pick button that cannot happen'; break; }
  }
  return { g, steps, seenBad };
}
{
  const N = 4000, why = {}, bad = []; let maxSteps = 0, draws = 0, ties = 0;
  for (let i = 0; i < N; i++) {
    const { g, steps, seenBad } = play(seed(), i % 2 ? 'careful' : 'rash'); maxSteps = Math.max(maxSteps, steps);
    if (seenBad) { bad.push(seenBad); continue; }
    if (!g.over) { bad.push('a game did not end'); continue; }
    why[g.reason] = (why[g.reason] || 0) + 1; if (g.winner === null) ties++;
    if (g.reason === 'emptied' && g.hands[g.winner].length !== 0) bad.push('winner has cards left');
    if (g.reason === 'cut') { const w = g.winner, cb = g.cutBy; if (w !== null && w !== (g.totals[0] < g.totals[1] ? 0 : 1)) bad.push('cut winner is not the lower total'); if (cb == null) bad.push('cut without a cutter'); }
    if (g.reason === 'turn limit' && g.turns < 60) bad.push('turn limit early');
  }
  ok(bad.length === 0, N + ' random games all play to the end with every rule kept (' + (bad[0] || 'no problems') + ')');
  console.log('  games by ending:', JSON.stringify(why), '| draws:', ties, '| longest:', maxSteps, 'moves');
  ok(why.emptied > 0 && why.cut > 0, 'both ways of winning happen (emptying the hand and cutting)');
}
// ---------- 2,000 random games under random settings ----------
{
  const pick = a => a[Math.floor(Math.random() * a.length)], N = 2000;
  const bad = {}, stat = { cut: 0, emptied: 0, 'turn limit': 0, specialLast: 0, volPicks: 0, bounce: 0, silenced: 0, opens: 0, oldOpens: 0, openSpecial: 0 };
  const note = (m) => { bad[m] = (bad[m] || 0) + 1; };
  for (let i = 0; i < N; i++) {
    const opts = { handSize: 4 + Math.floor(Math.random() * 5), cutLimit: pick([10, 18, 25, 25, 30, 40]), cutNeedsMatch: Math.random() < .3, lastCardRule: pick(['none', 'none', 'strict']), aceUnderAsk: pick(['asked-suit-only', 'asked-suit-only', 'any']),
      maxVoluntaryPicks: pick([0, 1, 1, 2, 3]), twoAnswer: pick(['silence', 'bounce']), maxTurns: pick([40, 60, 100]), freeOpening: Math.random() < .5 };
    const sd = seed(), g = E.newGame(sd, opts), snap = JSON.stringify(g.o), moves = []; let now = 1000, steps = 0, lastPlayed = null, err = '';
    if (g.hands[0].length !== opts.handSize) note('wrong deal');
    if (g.table.length !== (opts.freeOpening ? 0 : 1) || g.by.length !== g.table.length || g.o.freeOpening !== opts.freeOpening) note('wrong opening table'); else if (!opts.freeOpening) stat.oldOpens++;
    while (!g.over && steps++ < 4000) {
      const seat = g.turn, o = E.options(g, seat); now += 1000; let m;
      if (!g.table.length) {                                                  // the opening: only the first seat, any card, no pick, no pass, an empty view
        stat.opens++; const vv = E.view(g, seat);
        if (!opts.freeOpening) note('an empty table without freeOpening'); if (seat !== g.first || steps !== 1) note('the opening is not the first move of the first seat');
        if (o.draw || o.pass || o.play.length !== g.hands[seat].length) note('the opening options are wrong'); if (vv.top !== null || vv.pile.length || vv.pileN !== 0 || vv.can.draw) note('the view of an empty table is wrong');
        if (E.apply(g, seat, { t: 'draw' }, now).ok) { err = 'a pick on an empty table was accepted'; break; }
      }
      const wantPick = o.draw && !g.pending && Math.random() < .25, wantCut = o.cut && Math.random() < .6;
      if (wantCut) { const c = g.hands[seat].find(x => E.cutOk(g, g.hands[seat], x)); m = Math.random() < .5 ? { t: 'cut' } : { t: 'play', c }; }
      else if (wantPick) m = { t: 'draw' };
      else if (o.play.length) { const pool = g.pending ? o.play : o.play.filter(x => !E.cutOk(g, g.hands[seat], x)); const c = pick(pool.length ? pool : o.play); m = { t: 'play', c, suit: E.rankOf(c) === 'A' && g.hands[seat].length > 1 ? pick(E.SUITS) : undefined }; }
      else if (o.draw) m = { t: 'draw' };
      else { err = 'no move available'; break; }
      const before = { hand: g.hands[seat].slice(), pend: g.pending, picks: g.picks }, r = E.apply(g, seat, m, now);
      if (!r.ok) { err = 'a move from options() was refused: ' + JSON.stringify(m) + ' ' + r.error; break; }
      if (m.t === 'play' && g.table.length === 1 && g.turns === 1 && opts.freeOpening && ['2', '8', 'J', 'A'].includes(E.rankOf(m.c))) stat.openSpecial++;
      moves.push([seat, m, now]);
      if (m.t === 'play') lastPlayed = { seat, c: m.c };
      if (m.t === 'draw' && !before.pend) { if (before.hand.length && o.play.length) stat.volPicks++; if (g.picks > Math.max(1, opts.maxVoluntaryPicks)) err = 'too many picks in one turn'; }
      for (const e of r.ev) { if (e.t === 'bounce') stat.bounce++; if (e.t === 'silenced') stat.silenced++; }
      const all = [].concat(g.hands[0], g.hands[1], g.stock, g.table); if (all.length !== 52 || new Set(all).size !== 52) { err = 'cards lost or doubled'; break; }
      if (g.pending && g.ask) { err = 'a penalty and an ask at once'; break; }
      if (g.pending !== 0 && g.pending !== 2) { err = 'a penalty that is not 2: ' + g.pending; break; }
      if (g.pending && !g.over && !E.options(g, g.turn).play.length && g.stock.length + g.table.length - 1 >= g.pending) { err = 'a penalty waits for a player who cannot answer it'; break; }
      if (JSON.stringify(g.o) !== snap) { err = 'the rules of a running game changed'; break; }
      if (!g.over && g.string && g.turn !== seat) { err = 'a string passed the turn'; break; }
      if (g.hands[0].length > 60 || g.hands[1].length > 60) { err = 'a hand grew too large'; break; }
      if (!g.over) { const nx = E.options(g, g.turn); if (!nx.play.length && !nx.draw) { err = 'the player to move has nothing to do'; break; } if (nx.pass) { err = 'a pass button is offered'; break; } }
    }
    if (err) { note(err); continue; }
    if (!g.over) { note('a game did not end'); continue; }
    stat[g.reason] = (stat[g.reason] || 0) + 1;
    if (g.totals.join() !== [E.sumOf(g.hands[0]), E.sumOf(g.hands[1])].join()) note('totals are wrong');
    if (g.reason === 'emptied') {
      if (g.hands[g.winner].length !== 0) note('winner has cards left');
      if (opts.lastCardRule === 'strict' && ['2', '8', 'J', 'A'].includes(E.rankOf(lastPlayed.c))) note('strict: a special card finished the game');
      if (opts.lastCardRule === 'none' && ['2', '8', 'J', 'A'].includes(E.rankOf(lastPlayed.c))) stat.specialLast++;
      if (lastPlayed.seat !== g.winner) note('the winner did not play the last card');
    }
    if (g.reason === 'cut') {
      const cb = g.cutBy, rest = g.totals[cb], other = g.totals[1 - cb], lim = opts.cutLimit;
      if (cb == null || E.rankOf(g.table[g.table.length - 1]) !== '7' || E.suitOf(g.table[g.table.length - 1]) !== g.cutSuit) note('a cut without the cutter on top');
      if (rest >= lim) note('cut with a total of ' + rest + ' (limit ' + lim + ')');
      if (g.winner !== (rest < other ? cb : rest > other ? 1 - cb : null)) note('cut winner is not the lower total');
    }
    if (g.reason === 'turn limit' && g.turns < opts.maxTurns) note('turn limit early');
    // the whole game replays exactly from the seed, the stored rules and the moves
    const stored = JSON.parse(JSON.stringify(g.o)); if (!opts.freeOpening) delete stored.freeOpening;   // a game of the OLD kind is stored without the key: it must still replay as the old opening
    const h = E.newGame(sd, E.replayRules(stored)); for (const [s2, m2, t2] of moves) E.apply(h, s2, m2, t2);
    if (h.o.freeOpening !== opts.freeOpening) note('replay used the wrong opening');
    if (JSON.stringify([h.hands, h.table, h.stock, h.winner, h.reason, h.turns, h.totals]) !== JSON.stringify([g.hands, g.table, g.stock, g.winner, g.reason, g.turns, g.totals])) note('replay differs');
  }
  const keys = Object.keys(bad);
  ok(keys.length === 0, N + ' random games under random settings: 52 cards kept, every game ends, no illegal state, totals and winners right, every replay identical (' + (keys.map(k => k + ' x' + bad[k]).join('; ') || 'no problems') + ')');
  console.log('  settings fuzz:', JSON.stringify(stat));
  ok(stat.cut > 50 && stat.emptied > 50 && stat.specialLast > 5 && stat.volPicks > 200 && stat.bounce > 20 && stat.silenced > 20 && stat.opens > 800 && stat.oldOpens > 800 && stat.openSpecial > 100, 'the random games really exercise cuts, special last cards, voluntary picks, bounces, silences, and both openings (empty table and turned-up card)');
}
// every game can be replayed from its seed and the list of moves
{
  const sd = seed(), g = E.newGame(sd), moves = []; let now = 1000;
  while (!g.over && moves.length < 400) { const seat = g.turn, o = E.options(g, seat); now += 1000; let m = o.cut ? { t: 'cut' } : o.play.length ? { t: 'play', c: o.play[0], suit: E.rankOf(o.play[0]) === 'A' ? 'S' : undefined } : o.draw ? { t: 'draw' } : { t: 'pass' }; moves.push([seat, m, now]); E.apply(g, seat, m, now); }
  const h = E.newGame(sd); for (const [s, m, t] of moves) E.apply(h, s, m, t);
  ok(JSON.stringify([h.hands, h.table, h.stock, h.winner, h.reason]) === JSON.stringify([g.hands, g.table, g.stock, g.winner, g.reason]), 'a game replays exactly from its seed and its moves');
}
{ // many random games (with lots of 2s) replay exactly from the seed and the list of moves, automatic picks included
  let bad = 0, autos = 0;
  for (let i = 0; i < 400; i++) {
    const sd = seed(), g = E.newGame(sd), moves = []; let now = 1000;
    while (!g.over && moves.length < 400) { const seat = g.turn, o = E.options(g, seat); now += 1000; const twos = o.play.filter(c => E.rankOf(c) === '2'); const pool = twos.length && Math.random() < .8 ? twos : o.play;
      const m = o.cut && Math.random() < .5 ? { t: 'cut' } : pool.length ? { t: 'play', c: pool[Math.floor(Math.random() * pool.length)], suit: 'H' } : o.draw ? { t: 'draw' } : { t: 'pass' };
      if (m.t === 'play' && E.rankOf(m.c) !== 'A') delete m.suit; moves.push([seat, m, now]); const r = E.apply(g, seat, m, now); autos += r.ev.filter(e => e.auto).length; }
    const h = E.newGame(sd); for (const [s2, m, t] of moves) E.apply(h, s2, m, t);
    if (JSON.stringify([h.hands, h.table, h.stock, h.winner, h.reason, h.turns, h.turn, h.pending, h.timeouts]) !== JSON.stringify([g.hands, g.table, g.stock, g.winner, g.reason, g.turns, g.turn, g.pending, g.timeouts])) bad++;
  }
  ok(bad === 0 && autos > 100, '400 games full of 2s replay exactly from seed + moves (' + autos + ' automatic picks, ' + bad + ' differences)');
}
{ // the pile's history is public: every table card knows who put it there (the view says "me" 1, "them" 0, the start card -1)
  let g = game({ a: ['9H', 'KD'], b: ['3C', '2D'], top: '9S' }); let v = E.view(g, 0);
  ok(v.pile.join() === '9S' && v.pileBy.join() === '-1' && v.pileN === 1, 'at the start the pile is only the start card');
  const seat = g.turn, other = 1 - seat, c = E.options(g, seat).play[0];
  if (c) { E.apply(g, seat, { t: 'play', c, suit: E.rankOf(c) === 'A' ? 'S' : undefined }, 1000); v = E.view(g, seat); const w = E.view(g, other);
    ok(v.pile.join() === '9S,' + c && v.pileBy.join() === '-1,1' && v.pileN === 2, 'my play shows as mine on my phone', [v.pile, v.pileBy]);
    ok(w.pileBy.join() === '-1,0', 'and as theirs on the other phone', w.pileBy); }
}
{ // the cutter CARD (bottom of the stock, shown face up under it): any card but a 7, over thousands of seeds every other rank shows up, and the suit stays uniform
  const seen = {}, suits = {}; let sevens = 0, bad = 0;
  for (let i = 0; i < 6000; i++) { const g = E.newGame(seed()); const c = g.cutCard; if (E.rankOf(c) === '7') sevens++; if (c !== g.stock[0] || E.suitOf(c) !== g.cutSuit) bad++; seen[E.rankOf(c)] = 1; suits[E.suitOf(c)] = (suits[E.suitOf(c)] || 0) + 1; }
  ok(sevens === 0, 'the cutter card is never a 7 (6000 games)'); ok(bad === 0, 'the cutter card is the bottom of the stock and gives the cutter suit');
  ok(Object.keys(seen).length === 12, 'every other rank is possible as the cutter card', Object.keys(seen).join());
  ok(Object.values(suits).every(n => n > 1300 && n < 1700) && Object.keys(suits).length === 4, 'all four suits come up about equally', suits);
  const gg = E.newGame(seed()); ok(E.view(gg, 0).cutCard === gg.cutCard, 'the view carries the cutter card');
}
console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);

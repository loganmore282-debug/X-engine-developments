'use strict';
// The Matatu rules, one rule at a time, then thousands of random games. Run: node test-matatu-engine.js
const crypto = require('node:crypto');
const E = require('./matatu-engine');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const seed = () => crypto.randomBytes(32).toString('hex');
// a game with the hands, table and stock written by the test (the cutter suit is hearts unless said otherwise)
function game(p) {
  const g = E.newGame(seed(), p.o); g.hands = [p.a.slice(), p.b.slice()]; g.table = [p.top]; g.stock = (p.stock || ['3S', '4S', '5S', '6S', '9S', 'KS', '4H', '6C', '5D', '9C', '10C', 'QC']).slice();
  g.cutSuit = p.cut || 'H'; g.turn = p.turn == null ? 0 : p.turn; g.pending = p.pending || 0; g.ask = p.ask || null; g.startedAt = 1000; return g;
}
const mv = (g, s, m, t) => E.apply(g, s, m, t || 2000);

// ---------- setup ----------
{
  const s = seed(), g = E.newGame(s);
  ok(g.hands[0].length === 5 && g.hands[1].length === 5, 'each player gets 5 cards');
  ok(g.table.length === 1 && !['2', '7', '8', 'J', 'A'].includes(E.rankOf(g.table[0])), 'the first tabled card is a plain one');
  const all = [].concat(g.hands[0], g.hands[1], g.stock, g.table); ok(all.length === 52 && new Set(all).size === 52, 'all 52 cards, none twice');
  ok(E.suitOf(g.stock[0]) === g.cutSuit, 'the cutter suit is the suit of the bottom card of the stock');
  ok(g.commit === E.commitOf(s) && g.commit !== s, 'the commitment is the hash of the seed');
  const g2 = E.newGame(s); ok(JSON.stringify(g2.hands) === JSON.stringify(g.hands) && g2.first === g.first && g2.table[0] === g.table[0], 'the same seed gives the same deal');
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
// ---------- no valid card: pick one ----------
{
  let g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '9H'] });   // the top of the stock is 9H: it matches the 9S
  ok(E.options(g, 0).draw && !E.options(g, 0).play.length, 'with no valid card the player may pick');
  let r = mv(g, 0, { t: 'draw' }); ok(r.ok && g.hands[0].includes('9H') && g.drawn === '9H' && g.turn === 0, 'a picked card that fits may be played');
  ok(E.options(g, 0).pass && E.options(g, 0).play.join() === '9H' && !E.options(g, 0).draw, 'after a pick: play that card or forfeit, no second pick');
  ok(!mv(g, 0, { t: 'draw' }).ok, 'no second pick');
  ok(!mv(g, 0, { t: 'play', c: '5H' }).ok, 'after a pick only the picked card may be played');
  g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: ['4C', '9H'] }); mv(g, 0, { t: 'draw' }); r = mv(g, 0, { t: 'pass' }); ok(r.ok && g.turn === 1 && g.hands[0].includes('9H'), 'forfeiting after a pick keeps the card and passes the turn');
  g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: ['9H', '4C'] }); r = mv(g, 0, { t: 'draw' }); ok(r.ok && g.turn === 1 && g.hands[0].length === 3, 'a picked card that does not fit forfeits the turn at once');
  g = game({ a: ['9H', 'KD'], b: ['3C'], top: '9S' }); ok(!mv(g, 0, { t: 'draw' }).ok, 'you cannot pick while you hold a valid card');
  ok(!mv(g, 0, { t: 'pass' }).ok, 'you cannot forfeit without picking');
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
  g = game({ a: ['AS'], b: ['3C'], top: '9S' }); ok(!mv(g, 0, { t: 'play', c: 'AS', suit: 'H' }).ok, 'an Ace cannot be the last card');
}
// ---------- the 2: pick two, or silence it with a 2 ----------
{
  let g = game({ a: ['2S', '5C', 'KD'], b: ['3C', '4D', 'QH'], top: '9S' });
  ok(mv(g, 0, { t: 'play', c: '2S' }).ok && g.pending === 2 && g.turn === 1, 'a 2 makes the opponent owe two cards');
  ok(!mv(g, 1, { t: 'play', c: '3C' }).ok, 'under a penalty only a 2 may be played');
  ok(E.options(g, 1).draw && !E.options(g, 1).play.length, 'the phone offers to pick the cards');
  const before = g.hands[1].length; let r = mv(g, 1, { t: 'draw' }); ok(r.ok && g.hands[1].length === before + 2 && g.pending === 0 && g.turn === 0, 'picking pays the penalty and ends the turn');
  g = game({ a: ['2S', '5C', 'KD'], b: ['2H', '4D', 'QH'], top: '9S' }); mv(g, 0, { t: 'play', c: '2S' });
  ok(E.options(g, 1).play.join() === '2H', 'a 2 may answer a 2, whatever its suit');
  r = mv(g, 1, { t: 'play', c: '2H' }); ok(r.ok && g.pending === 0 && g.turn === 0 && r.ev.some(e => e.t === 'silenced'), 'the answering 2 silences the penalty');
  ok(E.top(g) === '2H', 'and the play goes on from that 2');
  g = game({ a: ['2S', '5C'], b: ['2H'], top: '9S' }); mv(g, 0, { t: 'play', c: '2S' }); ok(!mv(g, 1, { t: 'play', c: '2H' }).ok, 'a lone 2 cannot be the last card, even to silence');
  g = game({ a: ['2S', '5C'], b: ['2H'], top: '9S' }); mv(g, 0, { t: 'play', c: '2S' }); ok(mv(g, 1, { t: 'draw' }).ok && g.hands[1].length === 3, 'the player with only a 2 pays the penalty');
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
  g = game({ a: ['8S'], b: ['3C'], top: '9S', stock: ['4C'] }); ok(!mv(g, 0, { t: 'play', c: '8S' }).ok, 'a special card cannot be the last card');
  ok(E.options(g, 0).draw && !E.options(g, 0).play.length, 'the player is told to pick instead');
  g = game({ a: ['8S', '5S'], b: ['3C'], top: '9S' }); mv(g, 0, { t: 'play', c: '8S' }); r = mv(g, 0, { t: 'play', c: '5S' }); ok(g.over && g.winner === 0, 'an 8 then a plain last card wins in one turn');
  g = game({ a: ['5S'], b: ['3C'], top: '9S', turn: 0 }); g.drawn = null; ok(E.options(g, 0).play.join() === '5S', 'a plain last card is offered');
}
// ---------- the cutter ----------
{
  let g = game({ a: ['7H', '4C', '3D'], b: ['KC', 'QD', '5S'], top: '9S', cut: 'H' });
  ok(E.options(g, 0).cut, 'the 7 of the cutter suit may cut (the rest adds up to 7)');
  let r = mv(g, 0, { t: 'cut' }); ok(r.ok && g.over && g.winner === 0 && g.reason === 'cut' && g.totals[0] === 7 && g.totals[1] === 30, 'a cut with the lower total wins');
  g = game({ a: ['7H', '4C', '3D'], b: ['2C', '1' === 'x' ? '' : 'AD'], top: '9S', cut: 'H' }); r = mv(g, 0, { t: 'cut' }); ok(g.over && g.winner === 1, 'a cutter whose total is higher loses (7 against 3)');
  g = game({ a: ['7H', '4C', '3D'], b: ['4D', '3S'], top: '9S', cut: 'H' }); r = mv(g, 0, { t: 'cut' }); ok(g.over && g.winner === null && g.totals.join() === '7,7', 'equal totals are a draw');
  g = game({ a: ['7H', 'KC', 'KD'], b: ['4D'], top: '9S', cut: 'H' }); ok(!E.options(g, 0).cut && !mv(g, 0, { t: 'cut' }).ok && g.hands[0].length === 3 && !g.over, '26 or more cannot cut, and the 7 stays in hand');
  g = game({ a: ['7H', 'KC', 'QD'], b: ['4D'], top: '9S', cut: 'H' }); ok(!E.options(g, 0).cut, 'exactly 25 cannot cut (it must be less than 25)');
  g = game({ a: ['7H', 'KC', 'JD'], b: ['4D'], top: '9S', cut: 'H' }); ok(E.options(g, 0).cut, 'and 24 can');
  g = game({ a: ['7D', '4C'], b: ['4D'], top: '9S', cut: 'H' }); ok(!E.options(g, 0).cut && !mv(g, 0, { t: 'cut' }).ok, 'a 7 of another suit is not the cutter');
  g = game({ a: ['7H', '4C'], b: ['2S', '5C'], top: '9S', cut: 'H', turn: 1 }); ok(!mv(g, 0, { t: 'cut' }).ok, 'you cannot cut out of turn');
  g = game({ a: ['7H', '4C'], b: ['2S', '5C'], top: '9S', cut: 'H', pending: 2 }); ok(!mv(g, 0, { t: 'cut' }).ok, 'you cannot cut to escape a penalty');
  g = game({ a: ['7H', '4C', '9C'], b: ['2S', '5C'], top: '9S', cut: 'H', stock: ['KC'] }); g.drawn = '9C'; ok(!mv(g, 0, { t: 'cut' }).ok, 'no cutting after a pick');
  g = game({ a: ['7H'], b: ['9C', '5C'], top: '9S', cut: 'H' }); r = mv(g, 0, { t: 'cut' }); ok(r.ok && g.winner === 0 && g.totals[0] === 0, 'the cutter as the last card cuts with a total of 0');
}
// ---------- the stock runs out ----------
{
  let g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: [] }); g.table = ['4D', '6D', '8D', '9S'];
  const r = mv(g, 0, { t: 'draw' }); ok(r.ok && g.hands[0].length === 3 && E.top(g) === '9S' && g.table.length === 1 && g.stock.length === 2, 'the table (except its top card) is shuffled into a new stock');
  const all = [].concat(g.hands[0], g.hands[1], g.stock, g.table); ok(new Set(all).size === all.length, 'and no card is lost or doubled');
  g = game({ a: ['5H', 'KD'], b: ['3C'], top: '9S', stock: [] }); g.table = ['9S']; const r2 = mv(g, 0, { t: 'draw' }); ok(r2.ok && g.hands[0].length === 2 && g.turn === 1, 'with nothing left to pick, the turn is simply forfeited');
  g = game({ a: ['2S', '5C'], b: ['3C', '4D'], top: '9S', stock: ['KC'] }); mv(g, 0, { t: 'play', c: '2S' }); mv(g, 1, { t: 'draw' }); ok(g.hands[1].length === 4 && g.pending === 0 && g.table.length === 1, 'a penalty larger than the stock takes the last card, then the reshuffled table');
}
// ---------- the limits and the clocks ----------
{
  let g = game({ a: ['5H', 'KD', '3C'], b: ['3D', 'AD'], top: '9S', stock: ['4D', 'QH'], o: { maxTurns: 2 } });
  mv(g, 0, { t: 'draw' }); ok(g.turns === 1 && !g.over && g.turn === 1, 'one turn done (a pick that does not fit forfeits the turn)');
  mv(g, 1, { t: 'draw' }); ok(g.over && g.reason === 'turn limit', 'the game ends at the turn limit');
  ok(g.totals.join() === '33,8' && g.winner === 1, 'and the lower total wins (33 against 8)');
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
  const g = E.newGame(seed()), v = E.view(g, 0), s = JSON.stringify(v);
  ok(v.mine.join() === g.hands[0].join() && v.oppCount === 5 && v.stockCount === g.stock.length && v.top === g.table[0], 'a player sees their own hand, the count of the other, the stock size and the top card');
  ok(!g.hands[1].some(c => v.mine.indexOf(c) >= 0), 'the hands never overlap');
  ok(v.seed === null && v.oppHand === null && !g.hands[1].some(c => s.includes('"' + c + '"')), 'the other hand and the seed are not sent during the game');
  g.over = true; g.totals = [1, 2]; g.winner = 0; const v2 = E.view(g, 0); ok(v2.seed === g.seed && v2.oppHand.join() === g.hands[1].join(), 'after the game the seed and the other hand are revealed');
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
// every game can be replayed from its seed and the list of moves
{
  const sd = seed(), g = E.newGame(sd), moves = []; let now = 1000;
  while (!g.over && moves.length < 400) { const seat = g.turn, o = E.options(g, seat); now += 1000; let m = o.cut ? { t: 'cut' } : o.play.length ? { t: 'play', c: o.play[0], suit: E.rankOf(o.play[0]) === 'A' ? 'S' : undefined } : o.draw ? { t: 'draw' } : { t: 'pass' }; moves.push([seat, m, now]); E.apply(g, seat, m, now); }
  const h = E.newGame(sd); for (const [s, m, t] of moves) E.apply(h, s, m, t);
  ok(JSON.stringify([h.hands, h.table, h.stock, h.winner, h.reason]) === JSON.stringify([g.hands, g.table, g.stock, g.winner, g.reason]), 'a game replays exactly from its seed and its moves');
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

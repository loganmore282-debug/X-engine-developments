'use strict';
// MATATU: the rules of the card game, as plain functions. No money, no network, no clock of its own: the server gives it a state, a move and the time,
// and gets back the new state or the reason the move is not allowed. The phones never decide anything; they only ask ("play 7H", "pick", "forfeit", "cut").
//
// THE RULES (owner's rule book, 2 players, one 52-card deck, no jokers)
//   * Each player is dealt 5 cards. One card goes face up on the table (never a 2, 7, 8, Jack or Ace). The bottom card of the stock is the CUTTER INDICATOR:
//     its suit is the cutter suit for the whole game, shown to both players.
//   * The aim is to be the first to play every card in your hand. A card is valid when it matches the tabled card in SUIT or in NUMBER.
//   * No valid card: pick ONE card from the stock. If it is valid you may play it (or forfeit the turn to keep it); if it is not, the turn is forfeited.
//     You may only pick when you have no valid card (or when you owe a penalty).
//   * ACE: the player names a suit; the opponent must play that suit (any number) or pick. An Ace can be played on its own suit or on an Ace.
//   * 2: the opponent must pick two extra cards, unless they answer with a 2 of their own, which SILENCES it (no penalty, play goes on as normal).
//     AUTOMATIC PICK (owner, Dec 2026): when the opponent has NO 2 that may be played (no 2 at all, or only a lone last 2), nothing is left to decide, so the two cards are
//     picked at once inside the same move (event {t:'draw', seat, n, cards, auto:true} right after the 'play') and the turn comes back to the player who played the 2.
//     A player holding a playable 2 still chooses: answer with it, or pick (a manual 'draw').
//   * 8 and JACK are "strings": after one the same player plays again (another valid card on top of it, or picks one).
//   * The last card may not be a special card (2, 8, Jack, Ace): holding only a special card, you must pick a card instead.
//   * CUTTER: the 7 of the cutter suit. On your turn (when no penalty is waiting) you may play it to cut the game IF the cards left in your hand add up to
//     LESS than 25. Then both hands are counted and the LOWER total wins (equal totals = a draw). A cutter whose total is not the lowest loses.
//     Values: Ace 1, 2 to 10 as written, Jack 11, Queen 12, King 13.
//   * Time limit: a game that reaches `maxTurns` turns or `maxMs` milliseconds ends and the lower total wins (equal = a draw).
//   * A player who lets the turn timer run out loses the game at once (owner, Dec 2026: "if one delays to play when the timer goes out he loses"); the owner may allow more than one miss (`maxTimeouts`, default 1).
//
// FAIR SHUFFLE: the deck comes from a 32-byte secret seed through SHA-256 (counter mode, rejection sampling: no bias). The server publishes sha256(seed) when
// the game starts and reveals the seed afterwards, so anyone can rebuild the deck (and every later reshuffle) and see nothing was changed. A phone is only ever
// sent its own hand, the number of cards in the other hand, the top of the table and the cutter suit; never the stock order.
const crypto = require('node:crypto');

const SUITS = ['S', 'H', 'D', 'C'];                 // spades, hearts, diamonds, clubs
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const HAND = 5, CUT_LIMIT = 25;
const DEFAULTS = { maxTurns: 60, maxMs: 10 * 60 * 1000, turnMs: 20000, maxTimeouts: 1 };
const VALUE = { A: 1, J: 11, Q: 12, K: 13 };

const rankOf = c => c.slice(0, -1), suitOf = c => c.slice(-1);
const valueOf = c => { const r = rankOf(c); return VALUE[r] || Number(r); };
const sumOf = hand => hand.reduce((n, c) => n + valueOf(c), 0);
const isSpecial = c => ['2', '8', 'J', 'A'].includes(rankOf(c));   // cannot be the last card
const fullDeck = () => { const d = []; for (const s of SUITS) for (const r of RANKS) d.push(r + s); return d; };
const isCard = c => typeof c === 'string' && c.length >= 2 && c.length <= 3 && RANKS.includes(rankOf(c)) && SUITS.includes(suitOf(c));

// ---------- the fair, replayable random numbers ----------
const commitOf = seedHex => crypto.createHash('sha256').update(Buffer.from(seedHex, 'hex')).digest('hex');
function makeRng(seedHex, ctr) {
  let counter = ctr || 0, buf = Buffer.alloc(0), at = 0;
  const bytes = n => {
    while (buf.length - at < n) { const h = crypto.createHash('sha256').update(Buffer.from(seedHex, 'hex')).update(String(counter++)).digest(); buf = Buffer.concat([buf.slice(at), h]); at = 0; }
    const out = buf.slice(at, at + n); at += n; return out;
  };
  // an unbiased whole number in [0, n)
  const below = n => { if (n <= 1) return 0; const lim = Math.floor(0x100000000 / n) * n; for (;;) { const x = bytes(4).readUInt32BE(0); if (x < lim) return x % n; } };
  return { below };
}
function shuffled(cards, rng) { const a = cards.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rng.below(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// the starting deck for a seed (what a member can recompute after the game)
const deckFor = seedHex => shuffled(fullDeck(), makeRng(seedHex, 0));

// ---------- a new game ----------
// seedHex: 64 hex characters (the server makes it with crypto.randomBytes(32)); `first` is the seat that plays first (0 or 1).
function newGame(seedHex, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  if (!/^[0-9a-f]{64}$/.test(seedHex || '')) throw new Error('bad seed');
  const rng = makeRng(seedHex, 0), deck = shuffled(fullDeck(), rng);   // deck[0] is the BOTTOM of the stock, the last item the top
  const hands = [[], []];
  for (let i = 0; i < HAND; i++) { hands[0].push(deck.pop()); hands[1].push(deck.pop()); }
  // the first tabled card: the first plain card from the top (a 2, 7, 8, Jack or Ace would start the game with an effect, so it is skipped and goes to the bottom's side)
  let top = null; const skipped = [];
  while (deck.length) { const c = deck.pop(); if (['2', '7', '8', 'J', 'A'].includes(rankOf(c))) skipped.push(c); else { top = c; break; } }
  deck.splice(1, 0, ...skipped);   // skipped cards go back just above the bottom card, so the cutter indicator stays the bottom one
  // the bottom card is the CUTTER CARD (turned face up under the stock; its suit is the cutter suit). Any card can be it EXCEPT a 7 (the 7 is the cutter itself):
  // if the bottom card is a 7 it swaps places with the first card above it that is not a 7 (a fixed rule, so a member can recompute it from the seed)
  if (rankOf(deck[0]) === '7') { for (let i = 1; i < deck.length; i++) if (rankOf(deck[i]) !== '7') { const t = deck[0]; deck[0] = deck[i]; deck[i] = t; break; } }
  const first = rng.below(2);
  return { v: 1, seed: seedHex, commit: commitOf(seedHex), rngCtr: 0, o,
    hands, stock: deck, table: [top], by: [-1], cutSuit: suitOf(deck[0]), cutCard: deck[0],   // `by` = who put each table card there (-1 the start card, else the seat): the pile's history is public
   
    turn: first, first, pending: 0, ask: null, string: false, drawn: null, turns: 0, startedAt: null, lastAt: null,
    timeouts: [0, 0], over: false, winner: null, reason: '', totals: null, log: [] };
}

// ---------- reading a state ----------
const top = g => g.table[g.table.length - 1];
// does this card go on the table right now? (not counting penalties; those are checked by `legal`)
function fits(g, c) {
  if (g.ask) return suitOf(c) === g.ask;
  const t = top(g); return rankOf(c) === rankOf(t) || suitOf(c) === suitOf(t);
}
const isCutter = (g, c) => rankOf(c) === '7' && suitOf(c) === g.cutSuit;
// which cards of `hand` could be played now
function playable(g, seat) {
  const h = g.hands[seat];
  if (g.pending) return h.filter(c => rankOf(c) === '2' && !(h.length === 1));   // a lone 2 cannot be the last card
  const drawnOnly = g.drawn ? h.filter(c => c === g.drawn) : h;   // after a pick only the picked card may be played
  return drawnOnly.filter(c => fits(g, c) && !(h.length === 1 && isSpecial(c)));
}
// what the player may do now: the buttons the phone shows
function options(g, seat) {
  if (g.over || g.turn !== seat) return { play: [], draw: false, pass: false, cut: false };
  const play = playable(g, seat), h = g.hands[seat];
  const cc = h.find(c => isCutter(g, c)), cut = !g.pending && !g.drawn && !!cc && sumOf(h) - valueOf(cc) < (g.o.cutLimit || CUT_LIMIT);
  return { play, cut,
    draw: g.pending ? true : !g.drawn && !playable(g, seat).length,        // pick: a penalty is waiting, or nothing can be played
    pass: !!g.drawn && !g.pending };                                        // forfeit the turn (only after a pick, keeping the picked card)
}

// ---------- the stock ----------
function drawFromStock(g, seat, n) {
  const got = [];
  for (let i = 0; i < n; i++) {
    if (!g.stock.length) {
      if (g.table.length <= 1) break;                                         // nothing left to draw
      const keep = g.table.pop(), keepBy = g.by.pop(), rest = g.table; g.table = [keep]; g.by = [keepBy];            // the table except its top card is shuffled into a new stock
      g.rngCtr += 1;                                                          // each reshuffle has its own replayable numbers: sha256(seed, "reshuffle", n) is the seed of that shuffle
      const sub = crypto.createHash('sha256').update(Buffer.from(g.seed, 'hex')).update('reshuffle' + g.rngCtr).digest('hex');
      g.stock = shuffled(rest, makeRng(sub, 0));
    }
    const c = g.stock.pop(); g.hands[seat].push(c); got.push(c);
  }
  return got;
}

// ---------- ending ----------
function finish(g, winner, reason, now) {
  g.over = true; g.winner = winner; g.reason = reason; g.totals = [sumOf(g.hands[0]), sumOf(g.hands[1])]; g.endedAt = now == null ? g.lastAt : now; g.drawn = null;
}
// the game stops on a count (cut, turn limit, time limit): the lower total wins, equal totals are a draw
function countWinner(g) { const [a, b] = [sumOf(g.hands[0]), sumOf(g.hands[1])]; return a < b ? 0 : b < a ? 1 : null; }
function endTurn(g, now) {
  g.turns++; g.drawn = null; g.string = false; g.turn = 1 - g.turn; g.lastAt = now;
  if (g.turns >= g.o.maxTurns) finish(g, countWinner(g), 'turn limit', now);
}
// a 2 was just played and the turn passed: if the player now to move owes cards and has no 2 to answer with, they are picked at once (the same bookkeeping as a manual pick:
// the penalty is cleared, the turn is over and goes back). The picker did not act, so their timeout streak is NOT reset. If the stock and the table together cannot
// supply every card owed, nothing is done here (the player picks by hand and gets what exists, as before).
function autoPenalty(g, ev, now) {
  const seat = g.turn;
  if (g.over || !g.pending || playable(g, seat).length) return;
  if (g.stock.length + Math.max(0, g.table.length - 1) < g.pending) return;
  const got = drawFromStock(g, seat, g.pending);
  g.pending = 0; ev.push({ t: 'draw', seat, n: got.length, cards: got, auto: true });
  endTurn(g, now);
}

// ---------- one move ----------
// seat: 0 or 1. move: { t:'play', c:'7H', suit:'S' (only for an Ace) } | { t:'draw' } | { t:'pass' } | { t:'cut' }.
// Returns { ok:true, g, ev:[...] } (g is the SAME object, changed) or { ok:false, error }.
function apply(g, seat, move, now) {
  if (g.over) return { ok: false, error: 'The game is over.' };
  if (seat !== 0 && seat !== 1) return { ok: false, error: 'Bad seat.' };
  if (g.turn !== seat) return { ok: false, error: 'It is not your turn.' };
  if (!move || typeof move !== 'object') return { ok: false, error: 'Bad move.' };
  if (g.startedAt == null) g.startedAt = now;
  g.timeouts[seat] = 0;                                                      // the player is here: the timeout streak starts again
  const ev = [], h = g.hands[seat];

  if (move.t === 'draw') {
    if (g.pending) {                                                         // a penalty: pick what is owed, then the turn is over
      const got = drawFromStock(g, seat, g.pending), n = got.length; g.pending = 0; ev.push({ t: 'draw', seat, n, cards: got });
      endTurn(g, now); return { ok: true, g, ev };
    }
    if (g.drawn) return { ok: false, error: 'You have already picked a card.' };
    if (playable(g, seat).length) return { ok: false, error: 'You have a card you can play.' };
    const got = drawFromStock(g, seat, 1); ev.push({ t: 'draw', seat, n: got.length, cards: got });
    if (got.length && fits(g, got[0]) && !(h.length === 1 && isSpecial(got[0]))) { g.drawn = got[0]; return { ok: true, g, ev }; }   // it fits: play it or forfeit
    endTurn(g, now); return { ok: true, g, ev };                              // nothing fits (or nothing left to pick): the turn is forfeited
  }

  if (move.t === 'pass') {
    if (!g.drawn || g.pending) return { ok: false, error: 'You can only forfeit after picking a card.' };
    ev.push({ t: 'pass', seat }); endTurn(g, now); return { ok: true, g, ev };
  }

  if (move.t === 'cut') {
    const idx = h.findIndex(c => isCutter(g, c));
    if (g.pending) return { ok: false, error: 'Answer the 2 first.' };
    if (g.drawn) return { ok: false, error: 'You cannot cut after picking.' };
    if (idx < 0) return { ok: false, error: 'You do not hold the cutter.' };
    const c = h.splice(idx, 1)[0];
    const lim = g.o.cutLimit || CUT_LIMIT;
    if (sumOf(h) >= lim) { h.splice(idx, 0, c); return { ok: false, error: 'Your cards add up to ' + sumOf(h) + '. You need less than ' + lim + ' to cut.' }; }
    g.table.push(c); g.by.push(seat); g.ask = null; g.lastAt = now; ev.push({ t: 'cut', seat, card: c });
    const w = countWinner(g); finish(g, w, 'cut', now); g.cutBy = seat; return { ok: true, g, ev };
  }

  if (move.t === 'play') {
    const c = move.c; if (!isCard(c)) return { ok: false, error: 'Bad card.' };
    const idx = h.indexOf(c); if (idx < 0) return { ok: false, error: 'You do not hold that card.' };
    if (g.pending) { if (rankOf(c) !== '2') return { ok: false, error: 'Play a 2 or pick the cards.' }; }
    else if (!fits(g, c)) return { ok: false, error: 'That card does not match.' };
    if (g.drawn && c !== g.drawn) return { ok: false, error: 'After picking you may only play the card you picked.' };
    if (!g.pending && !g.drawn && playable(g, seat).indexOf(c) < 0) return { ok: false, error: 'You cannot finish with a special card. Pick a card.' };
    if (h.length === 1 && isSpecial(c)) return { ok: false, error: 'You cannot finish with a special card. Pick a card.' };
    const r = rankOf(c);
    if (r === 'A' && !SUITS.includes(move.suit)) return { ok: false, error: 'Name the suit you ask for.' };
    h.splice(idx, 1); g.table.push(c); g.by.push(seat); g.lastAt = now; ev.push({ t: 'play', seat, card: c });
    g.drawn = null;
    if (!h.length) { finish(g, seat, 'emptied', now); return { ok: true, g, ev }; }
    if (g.pending && r === '2') { g.pending = 0; g.ask = null; ev.push({ t: 'silenced', seat }); endTurn(g, now); return { ok: true, g, ev }; }   // a 2 answers a 2: the penalty is gone
    g.ask = null;
    if (r === '2') { g.pending = 2; endTurn(g, now); autoPenalty(g, ev, now); return { ok: true, g, ev }; }
    if (r === 'A') { g.ask = move.suit; ev.push({ t: 'ask', seat, suit: move.suit }); endTurn(g, now); return { ok: true, g, ev }; }
    if (r === '8' || r === 'J') { g.string = true; g.turns++; if (g.turns >= g.o.maxTurns) finish(g, countWinner(g), 'turn limit', now); return { ok: true, g, ev }; }   // plays again
    endTurn(g, now); return { ok: true, g, ev };
  }
  return { ok: false, error: 'Unknown move.' };
}

// ---------- a player leaves, or the game is cancelled (the server decides WHEN; these only record WHAT) ----------
// `seat` gave up ('quit') or lost the connection ('disconnected'): the other player wins the whole game (no card count, same payout as any win).
function concede(g, seat, reason, now) {
  if (g.over) return { ok: false, error: 'The game is over.' };
  if (seat !== 0 && seat !== 1) return { ok: false, error: 'Bad seat.' };
  finish(g, 1 - seat, reason, now); g.conceded = seat; return { ok: true, g, ev: [] };
}
// the game is cancelled with no winner ('abandoned': both phones lost; 'voided': the owner stopped it). The server refunds both entry fees.
function cancel(g, reason, now) {
  if (g.over) return { ok: false, error: 'The game is over.' };
  finish(g, null, reason || 'voided', now); return { ok: true, g, ev: [] };
}

// ---------- the clocks ----------
// The server calls this now and then: ends a game that ran too long, and plays for a player whose turn timer ran out.
function tick(g, now) {
  if (g.over) return { ok: true, g, ev: [] };
  const started = g.startedAt == null ? g.createdAt || null : g.startedAt;
  if (started != null && now - started >= g.o.maxMs) { finish(g, countWinner(g), 'time limit', now); return { ok: true, g, ev: [{ t: 'timeup' }] }; }
  return { ok: true, g, ev: [] };
}
// the move the server plays for a player who did not act in time: the cheapest sensible one
function autoMove(g, seat) {
  const o = options(g, seat);
  if (g.pending) return o.play.length ? { t: 'play', c: o.play[0] } : { t: 'draw' };   // answer with a 2 if there is one: it saves the player the penalty
  if (o.pass) return { t: 'pass' };
  if (o.play.length) { const c = o.play.slice().sort((a, b) => valueOf(b) - valueOf(a))[0]; return { t: 'play', c, suit: rankOf(c) === 'A' ? mostCommonSuit(g, seat) : undefined }; }
  return { t: 'draw' };
}
function mostCommonSuit(g, seat) { const n = {}; for (const c of g.hands[seat]) n[suitOf(c)] = (n[suitOf(c)] || 0) + 1; return SUITS.slice().sort((a, b) => (n[b] || 0) - (n[a] || 0))[0]; }
// the turn timer ran out for `seat`: play the automatic move, count the miss, and after `maxTimeouts` misses in a row the player forfeits
function timeout(g, seat, now) {
  if (g.over || g.turn !== seat) return { ok: false, error: 'Not that player\'s turn.' };
  const misses = g.timeouts[seat] + 1;
  if (misses >= g.o.maxTimeouts) { g.timeouts[seat] = misses; finish(g, 1 - seat, 'forfeit', now); return { ok: true, g, ev: [{ t: 'forfeit', seat }] }; }
  const r = apply(g, seat, autoMove(g, seat), now); g.timeouts[seat] = misses; if (r.ok) r.ev.unshift({ t: 'timeout', seat });
  return r;
}

// ---------- what a phone is allowed to see ----------
function view(g, seat) {
  const opp = 1 - seat, o = options(g, seat);
  return { turn: g.turn, mine: g.hands[seat].slice(), mySum: sumOf(g.hands[seat]), oppCount: g.hands[opp].length, stockCount: g.stock.length, top: top(g), prev: g.table.length > 1 ? g.table[g.table.length - 2] : null, pile: g.table.slice(-24), pileBy: g.by.slice(-24).map(b => b < 0 ? -1 : b === seat ? 1 : 0), pileN: g.table.length,
    cutSuit: g.cutSuit, cutCard: g.cutCard, pending: g.pending, ask: g.ask, string: g.string, drawn: g.turn === seat ? g.drawn : null, turns: g.turns, maxTurns: g.o.maxTurns, can: o,
    over: g.over, winner: g.winner, reason: g.reason, totals: g.over ? g.totals : null, oppHand: g.over ? g.hands[opp].slice() : null, commit: g.commit, seed: g.over ? g.seed : null };
}

module.exports = { newGame, apply, tick, timeout, concede, cancel, autoMove, options, playable, view, deckFor, shuffled, makeRng, commitOf, fullDeck, sumOf, valueOf, rankOf, suitOf, isSpecial, isCutter, fits, top, countWinner,
  SUITS, RANKS, HAND, CUT_LIMIT, DEFAULTS };

'use strict';
// MATATU: the rules of the card game, as plain functions. No money, no network, no clock of its own: the server gives it a state, a move and the time,
// and gets back the new state or the reason the move is not allowed. The phones never decide anything; they only ask ("play 7H", "pick", "forfeit", "cut").
//
// THE RULES (owner's rule book, 2 players, one 52-card deck, no jokers). Every number or choice in [brackets] is an admin setting; its default is shown. A game keeps the
// rules it STARTED with (they are copied into `g.o` when the game is made, and the server stores that copy with the game), so changing a setting never changes a game in progress.
//   * Each player is dealt [handSize 5] cards (4 to 8). The bottom card of the stock is the CUTTER INDICATOR: its suit is the cutter suit for the whole game, shown to both players.
//   * THE OPENING [freeOpening true] (owner, Dec 2026, like the real Ugandan app): the table starts EMPTY. The seat picked at random by the server (from the seed, as always) plays
//     ANY card of its hand: no suit or number has to match, and every special card has its normal effect (2: the opponent picks 2 or answers with a 2; 8 and Jack: play again; Ace: names a
//     suit; the cutter 7 cuts when the rest of the hand is under the limit). That player may NOT pick from the stock (nothing to match) and there is no pass: a card must be played.
//     The opponent then answers that card by suit or number as usual. [freeOpening false] is the OLD opening: one plain card (never a 2, 7, 8, Jack or Ace) is turned up from the
//     stock before play; a game stored without the key counts as false, so old games and their seed proofs replay exactly (use `replayRules` to rebuild one).
//   * The aim is to be the first to play every card in your hand. A card is valid when it matches the tabled card in SUIT or in NUMBER. An ACE is valid on ANY card.
//   * PICKING: one card per pick, taken from the stock. You may pick on your turn even when you hold a valid card ([maxVoluntaryPicks 1] per turn; 0 = only when you have nothing
//     to play). After a pick ANY valid card in your hand may be played (not only the one you picked). When nothing in your hand is valid, the turn passes at once: there is no pass button.
//   * ACE: playable on any card. The player names a suit; the opponent must play that suit (any number) or pick, and the ask stays until a card of that suit is played, by anyone.
//     While an ask is active an Ace must itself be of the asked suit ([aceUnderAsk 'asked-suit-only'], or 'any' to let an Ace answer any ask).
//   * 2: the opponent must pick two extra cards, unless they answer with a 2 of their own. [twoAnswer 'silence'] the answering 2 cancels the penalty (play goes on);
//     [twoAnswer 'bounce'] the answering 2 hands the same two-card penalty back to the player who played the first 2 (never added up: always exactly 2).
//     AUTOMATIC PICK (owner, Dec 2026): when the player owing the cards has NO 2 that may be played, nothing is left to decide, so the two cards are
//     picked at once inside the same move (event {t:'draw', seat, n, cards, auto:true} right after the 'play') and the turn goes to the player who played the last 2.
//     A player holding a playable 2 still chooses: answer with it, or pick (a manual 'draw').
//   * 8 and JACK are "strings": after one the same player plays again (another valid card on top of it, or picks one).
//   * LAST CARD [lastCardRule 'none']: any valid card may finish the game and wins, a 2, 8, Jack, Ace or King included (the game simply ends: no ask, no penalty, no extra turn).
//     'strict' keeps the old rule: the last card may not be a 2, 8, Jack or Ace (you must pick instead).
//   * CUTTER: the 7 of the cutter suit. PLAYING IT is the cut: on your turn, when no penalty is waiting and the cards left in your hand (the 7 not counted) add up to LESS than
//     [cutLimit 25], the game stops at once. It need not match the table ([cutNeedsMatch false]); it also works with the card you have just picked. Then both hands are counted and
//     the LOWER total wins (equal totals = a draw); a cutter whose total is not the lowest loses. When the total is too high the 7 is an ordinary 7 (playable only by suit/number).
//     The old {t:'cut'} move is kept as another way to ask for the same thing. Values: Ace 1, 2 to 10 as written, Jack 11, Queen 12, King 13.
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
// the rules of one game. The server passes the admin's choices; anything missing or out of range falls back to these (cleanRules). The result is kept in `g.o` for the whole game.
const DEFAULTS = { maxTurns: 60, maxMs: 10 * 60 * 1000, turnMs: 20000, maxTimeouts: 1,
  handSize: HAND, cutLimit: CUT_LIMIT, cutNeedsMatch: false, lastCardRule: 'none', aceUnderAsk: 'asked-suit-only', maxVoluntaryPicks: 1, twoAnswer: 'silence', freeOpening: true };
const RULE_CHOICES = { lastCardRule: ['none', 'strict'], aceUnderAsk: ['asked-suit-only', 'any'], twoAnswer: ['silence', 'bounce'] };
const RULE_RANGES = { handSize: [4, 8], cutLimit: [10, 40], maxVoluntaryPicks: [0, 3] };
function cleanRules(opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  for (const k of Object.keys(RULE_RANGES)) { const n = Number(o[k]); o[k] = Number.isInteger(n) && n >= RULE_RANGES[k][0] && n <= RULE_RANGES[k][1] ? n : DEFAULTS[k]; }
  for (const k of Object.keys(RULE_CHOICES)) if (!RULE_CHOICES[k].includes(o[k])) o[k] = DEFAULTS[k];
  o.cutNeedsMatch = o.cutNeedsMatch === true;
  o.freeOpening = o.freeOpening !== false;                                   // the default is an empty table; only an explicit false keeps the old turned-up start card
  return o;
}
// the rules to rebuild a STORED game with: a snapshot written before `freeOpening` existed has no such key and was played with the old opening (a card turned up), so it counts as false
function replayRules(stored) { const s = Object.assign({}, stored || {}); if (!Object.prototype.hasOwnProperty.call(s, 'freeOpening')) s.freeOpening = false; return cleanRules(s); }
const VALUE = { A: 1, J: 11, Q: 12, K: 13 };

const rankOf = c => c.slice(0, -1), suitOf = c => c.slice(-1);
const valueOf = c => { const r = rankOf(c); return VALUE[r] || Number(r); };
const sumOf = hand => hand.reduce((n, c) => n + valueOf(c), 0);
const isSpecial = c => ['2', '8', 'J', 'A'].includes(rankOf(c));   // cannot be the last card when lastCardRule is 'strict'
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
  const o = cleanRules(opts);
  if (!/^[0-9a-f]{64}$/.test(seedHex || '')) throw new Error('bad seed');
  const rng = makeRng(seedHex, 0), deck = shuffled(fullDeck(), rng);   // deck[0] is the BOTTOM of the stock, the last item the top
  const hands = [[], []];
  for (let i = 0; i < o.handSize; i++) { hands[0].push(deck.pop()); hands[1].push(deck.pop()); }
  // the first tabled card (only without freeOpening): the first plain card from the top (a 2, 7, 8, Jack or Ace would start the game with an effect, so it is skipped and goes to the bottom's side).
  // With freeOpening nothing is taken: the table stays empty and the first player plays any card.
  let top = null; const skipped = [];
  while (!o.freeOpening && deck.length) { const c = deck.pop(); if (['2', '7', '8', 'J', 'A'].includes(rankOf(c))) skipped.push(c); else { top = c; break; } }
  deck.splice(1, 0, ...skipped);   // skipped cards go back just above the bottom card, so the cutter indicator stays the bottom one
  // the bottom card is the CUTTER CARD (turned face up under the stock; its suit is the cutter suit). Any card can be it EXCEPT a 7 (the 7 is the cutter itself):
  // if the bottom card is a 7 it swaps places with the first card above it that is not a 7 (a fixed rule, so a member can recompute it from the seed)
  if (rankOf(deck[0]) === '7') { for (let i = 1; i < deck.length; i++) if (rankOf(deck[i]) !== '7') { const t = deck[0]; deck[0] = deck[i]; deck[i] = t; break; } }
  const first = rng.below(2);
  return { v: 1, seed: seedHex, commit: commitOf(seedHex), rngCtr: 0, o,
    hands, stock: deck, table: top == null ? [] : [top], by: top == null ? [] : [-1], cutSuit: suitOf(deck[0]), cutCard: deck[0],   // `by` = who put each table card there (-1 the start card, else the seat): the pile's history is public
   
    turn: first, first, pending: 0, ask: null, string: false, drawn: null, picks: 0, turns: 0, startedAt: null, lastAt: null,
    timeouts: [0, 0], over: false, winner: null, reason: '', totals: null, log: [] };
}

// ---------- reading a state ----------
const top = g => g.table.length ? g.table[g.table.length - 1] : null;   // null while the table is empty (freeOpening, before the first card)
// does this card go on the table right now? (not counting penalties; those are checked by `playable`). An Ace goes on any card; an ask limits everything to the asked suit.
function fits(g, c) {
  if (g.ask) return suitOf(c) === g.ask || (rankOf(c) === 'A' && g.o.aceUnderAsk === 'any');
  if (rankOf(c) === 'A' || !g.table.length) return true;                      // an Ace goes anywhere; on an empty table (the opening) ANY card goes
  const t = top(g); return rankOf(c) === rankOf(t) || suitOf(c) === suitOf(t);
}
const isCutter = (g, c) => rankOf(c) === '7' && suitOf(c) === g.cutSuit;
// would playing this card CUT the game right now? (the 7 of the cutter suit, no penalty waiting, the rest of the hand under the limit, and the table match if the owner wants it)
const cutLimitOf = g => g.o.cutLimit || CUT_LIMIT;
const cutOk = (g, h, c) => isCutter(g, c) && !g.pending && sumOf(h) - valueOf(c) < cutLimitOf(g) && (!g.o.cutNeedsMatch || fits(g, c));
// the last card may not be a special one only under the strict rule
const lastBlocked = (g, h, c) => g.o.lastCardRule === 'strict' && h.length === 1 && isSpecial(c);
// which cards of `hand` could be played now
function playable(g, seat) {
  const h = g.hands[seat];
  if (g.pending) return h.filter(c => rankOf(c) === '2' && !lastBlocked(g, h, c));   // only a 2 answers a penalty (under 'strict' a lone last 2 cannot)
  return h.filter(c => (fits(g, c) || cutOk(g, h, c)) && !lastBlocked(g, h, c));
}
// may the player pick a card now (no penalty)? Always once when nothing can be played; with a valid card in hand only up to `maxVoluntaryPicks` per turn, and only if a card is left to pick.
function canPick(g, seat, play) {
  if (!g.table.length) return false;                                          // the opening: nothing to match, so nothing to pick for; a card must be played
  const cap = play.length ? g.o.maxVoluntaryPicks : 1;
  return (g.picks || 0) < cap && (!play.length || g.stock.length + Math.max(0, g.table.length - 1) > 0);
}
// what the player may do now: the buttons the phone shows
function options(g, seat) {
  if (g.over || g.turn !== seat) return { play: [], draw: false, pass: false, cut: false };
  const play = playable(g, seat), h = g.hands[seat];
  return { play, cut: !g.pending && h.some(c => cutOk(g, h, c)),            // `cut`: the cutter 7 is in `play` and playing it ends the game
    draw: g.pending ? true : canPick(g, seat, play),                        // pick: a penalty is waiting, or a card may be picked (see canPick)
    pass: false };                                                          // there is no pass button any more (the {t:'pass'} move only survives for old callers, after a pick)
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
  g.turns++; g.drawn = null; g.picks = 0; g.string = false; g.turn = 1 - g.turn; g.lastAt = now;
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
// seat: 0 or 1. move: { t:'play', c:'7H', suit:'S' (only for an Ace) } | { t:'draw' } | { t:'cut' } | { t:'pass' } (old callers only).
// Playing the cutter 7 is the cut itself ({t:'cut'} asks for the same thing). Returns { ok:true, g, ev:[...] } (g is the SAME object, changed) or { ok:false, error }.
function doCut(g, seat, idx, now, ev) {
  const h = g.hands[seat], c = h.splice(idx, 1)[0];
  g.table.push(c); g.by.push(seat); g.ask = null; g.lastAt = now; g.drawn = null;
  ev.push({ t: 'play', seat, card: c, cut: true }, { t: 'cut', seat, card: c });
  finish(g, countWinner(g), 'cut', now); g.cutBy = seat;
}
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
    if (!g.table.length) return { ok: false, error: 'The table is empty. Play any card.' };
    const play = playable(g, seat);
    if (!canPick(g, seat, play)) return { ok: false, error: g.picks ? 'You have already picked a card.' : play.length && !g.o.maxVoluntaryPicks ? 'You have a card you can play.' : 'There is no card left to pick.' };
    const got = drawFromStock(g, seat, 1); g.picks = (g.picks || 0) + 1; ev.push({ t: 'draw', seat, n: got.length, cards: got });
    if (got.length) g.drawn = got[0];
    if (!playable(g, seat).length) endTurn(g, now);                          // nothing in the hand is valid now: the turn passes at once (no pass button)
    return { ok: true, g, ev };                                              // otherwise any valid card may be played (the picked one or another)
  }

  if (move.t === 'pass') {                                                   // kept for old callers: give up the rest of the turn after a pick
    if (!g.picks || g.pending) return { ok: false, error: 'You can only forfeit after picking a card.' };
    ev.push({ t: 'pass', seat }); endTurn(g, now); return { ok: true, g, ev };
  }

  if (move.t === 'cut') {
    const idx = h.findIndex(c => isCutter(g, c));
    if (g.pending) return { ok: false, error: 'Answer the 2 first.' };
    if (idx < 0) return { ok: false, error: 'You do not hold the cutter.' };
    const c = h[idx], lim = cutLimitOf(g), rest = sumOf(h) - valueOf(c);
    if (rest >= lim) return { ok: false, error: 'Your cards add up to ' + rest + '. You need less than ' + lim + ' to cut.' };
    if (!cutOk(g, h, c)) return { ok: false, error: 'The cutter does not match the card on the table.' };
    doCut(g, seat, idx, now, ev); return { ok: true, g, ev };
  }

  if (move.t === 'play') {
    const c = move.c; if (!isCard(c)) return { ok: false, error: 'Bad card.' };
    const idx = h.indexOf(c); if (idx < 0) return { ok: false, error: 'You do not hold that card.' };
    if (cutOk(g, h, c)) { doCut(g, seat, idx, now, ev); return { ok: true, g, ev }; }   // the cutter 7 with a low enough hand: playing it IS the cut
    if (g.pending) { if (rankOf(c) !== '2') return { ok: false, error: 'Play a 2 or pick the cards.' }; }
    else if (!fits(g, c)) return { ok: false, error: g.ask ? 'You must play ' + g.ask + ' or pick.' : 'That card does not match.' };
    if (lastBlocked(g, h, c)) return { ok: false, error: 'You cannot finish with a special card. Pick a card.' };
    const r = rankOf(c);
    if (r === 'A' && h.length > 1 && !SUITS.includes(move.suit)) return { ok: false, error: 'Name the suit you ask for.' };   // (an Ace that finishes the game asks for nothing)
    h.splice(idx, 1); g.table.push(c); g.by.push(seat); g.lastAt = now; ev.push({ t: 'play', seat, card: c });
    g.drawn = null;
    if (!h.length) { finish(g, seat, 'emptied', now); return { ok: true, g, ev }; }   // the last card wins at once, whatever it is: no ask, no penalty, no extra turn
    if (g.pending && r === '2') {                                            // a 2 answers a 2
      g.ask = null;
      if (g.o.twoAnswer !== 'bounce') { g.pending = 0; ev.push({ t: 'silenced', seat }); endTurn(g, now); return { ok: true, g, ev }; }   // 'silence': the penalty is gone
      ev.push({ t: 'bounce', seat });                                        // 'bounce': the same two cards go back to the player of the first 2 (never added up), who may bounce again
      g.pending = 2; endTurn(g, now); autoPenalty(g, ev, now); return { ok: true, g, ev };
    }
    g.ask = null;
    if (r === '2') { g.pending = 2; endTurn(g, now); autoPenalty(g, ev, now); return { ok: true, g, ev }; }
    if (r === 'A') { g.ask = move.suit; ev.push({ t: 'ask', seat, suit: move.suit }); endTurn(g, now); return { ok: true, g, ev }; }
    if (r === '8' || r === 'J') { g.string = true; g.picks = 0; g.turns++; if (g.turns >= g.o.maxTurns) finish(g, countWinner(g), 'turn limit', now); return { ok: true, g, ev }; }   // plays again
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
// the move the server plays for a player who did not act in time: the cheapest sensible one. It never cuts by itself when another card can be played.
function autoMove(g, seat) {
  const o = options(g, seat);
  if (!g.table.length) {                                                      // the opening: the cheapest sensible card: the lowest plain card, never the cutter (it would end the game), else the lowest of whatever is left
    const h = g.hands[seat], pick = list => list.slice().sort((a, b) => valueOf(a) - valueOf(b))[0];
    const c = pick(o.play.filter(x => !isSpecial(x) && !isCutter(g, x))) || pick(o.play.filter(x => !isCutter(g, x))) || pick(o.play) || h[0];
    return { t: 'play', c, suit: rankOf(c) === 'A' ? mostCommonSuit(g, seat) : undefined };
  }
  if (g.pending) return o.play.length ? { t: 'play', c: o.play[0] } : { t: 'draw' };   // answer with a 2 if there is one: it saves the player the penalty
  const h = g.hands[seat], plain = o.play.filter(c => !cutOk(g, h, c)), pool = plain.length || o.draw ? plain : o.play;
  if (pool.length) { const c = pool.slice().sort((a, b) => valueOf(b) - valueOf(a))[0]; return { t: 'play', c, suit: rankOf(c) === 'A' ? mostCommonSuit(g, seat) : undefined }; }
  return o.draw ? { t: 'draw' } : { t: 'pass' };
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

// the rules a game was started with (the part a member may be told about); the same numbers are kept with the game on the server for the record
const rulesOf = g => ({ handSize: g.o.handSize, cutLimit: cutLimitOf(g), cutNeedsMatch: g.o.cutNeedsMatch, lastCardRule: g.o.lastCardRule, aceUnderAsk: g.o.aceUnderAsk, maxVoluntaryPicks: g.o.maxVoluntaryPicks, twoAnswer: g.o.twoAnswer, freeOpening: g.o.freeOpening === true });

// ---------- what a phone is allowed to see ----------
function view(g, seat) {
  const opp = 1 - seat, o = options(g, seat);
  return { turn: g.turn, mine: g.hands[seat].slice(), mySum: sumOf(g.hands[seat]), oppCount: g.hands[opp].length, stockCount: g.stock.length, top: top(g), prev: g.table.length > 1 ? g.table[g.table.length - 2] : null, pile: g.table.slice(-24), pileBy: g.by.slice(-24).map(b => b < 0 ? -1 : b === seat ? 1 : 0), pileN: g.table.length,
    cutSuit: g.cutSuit, cutCard: g.cutCard, pending: g.pending, ask: g.ask, string: g.string, drawn: g.turn === seat ? g.drawn : null, picks: g.turn === seat ? g.picks || 0 : 0, rules: rulesOf(g), turns: g.turns, maxTurns: g.o.maxTurns, can: o,
    over: g.over, winner: g.winner, reason: g.reason, totals: g.over ? g.totals : null, oppHand: g.over ? g.hands[opp].slice() : null, commit: g.commit, seed: g.over ? g.seed : null };
}

module.exports = { newGame, apply, tick, timeout, concede, cancel, autoMove, options, playable, view, deckFor, shuffled, makeRng, commitOf, fullDeck, sumOf, valueOf, rankOf, suitOf, isSpecial, isCutter, fits, top, countWinner, cleanRules, replayRules, rulesOf, cutOk,
  SUITS, RANKS, HAND, CUT_LIMIT, DEFAULTS, RULE_RANGES, RULE_CHOICES };

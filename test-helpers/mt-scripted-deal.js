'use strict';
// TEST ONLY (loaded with `node -r`): lets a browser test choose the cards of the next game. Before each new game the engine's newGame is run as usual and then the hands,
// the table card, the top of the stock, the cutter card and who starts are replaced by what the JSON file named in MT_SCRIPT_FILE says, e.g.
//   { "hands": [["7H","4C"],["KD","QD"]], "top": "9S", "stock": ["3C","6D"], "cutCard": "5H", "turn": 0, "rules": { "handSize": 5 } }
// `stock` lists the cards that will be picked FIRST, in the order they are picked; the rest of the deck sits under them, the cutter card at the very bottom.
// Nothing here is loaded by the real server.
const fs = require('fs'), path = require('path');
const E = require(path.join(__dirname, '..', 'matatu-engine.js')), orig = E.newGame;
E.newGame = function (seed, o) {
  const f = process.env.MT_SCRIPT_FILE; let s = null; try { s = f && JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {}
  const g = orig.call(this, seed, Object.assign({}, o, (s && s.rules) || {}));
  if (!s || !s.hands) return g;
  const used = new Set([].concat(s.hands[0], s.hands[1], [s.top], s.stock || [], [s.cutCard]));
  const rest = E.fullDeck().filter(c => !used.has(c));
  g.hands = [s.hands[0].slice(), s.hands[1].slice()]; g.table = [s.top]; g.by = [-1];
  g.stock = [s.cutCard].concat(rest, (s.stock || []).slice().reverse());   // bottom first: the cutter card, the rest, then the cards to be picked first on top (the last item is picked first)
  g.cutCard = s.cutCard; g.cutSuit = E.suitOf(s.cutCard); g.turn = g.first = s.turn || 0;
  return g;
};

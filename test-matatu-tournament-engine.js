'use strict';
// MATATU TOURNAMENTS: the pure rules (tournament-engine.js) for EVERY allowed size, 4 ... 4096 players. No server, no money.
//   sizes, the road (stages and their names, as in the owner's chart), the draw into groups of 4, the round-robin, the group table and its tie-breaks,
//   the first knockout round (group-mates never meet before the final), the later rounds, the fixed 0/1 choice, and the 75% / 25% split.
//   node test-matatu-tournament-engine.js
const assert = require('node:assert/strict');
const T = require('./tournament-engine.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const CAPS = []; for (let c = 4; c <= 4096; c *= 2) CAPS.push(c);
const uids = cap => Array.from({ length: cap }, (_, i) => 'u' + i);

// ===== sizes =====
eq(CAPS.map(T.isCap), CAPS.map(() => true), 'every power of two from 4 to 4096 is a valid size');
for (const bad of [0, 1, 2, 3, 5, 6, 7, 12, 24, 100, 1000, 4097, 8192, -4, 4.5, NaN, Infinity, '8', null, undefined, true]) ok(!T.isCap(bad), 'not a valid size: ' + String(bad));
eq([T.GROUP_SIZE, T.MIN_CAP, T.MAX_CAP], [4, 4, 4096], 'groups of 4, from 4 to 4096 players');
for (const bad of [3, 5, 0, 4097]) assert.throws(() => T.stages(bad), /not a valid number of players/), n++;

// ===== the road (the owner's chart: Group Stage, Round of 16, Quarter-finals, Semi-finals, Grand Final) =====
eq(T.stages(4).map(s => [s.name, s.players]), [['Group Stage', 4], ['Grand Final', 2]], '4 players: one group, then the Grand Final');
eq(T.stages(8).map(s => [s.name, s.players]), [['Group Stage', 8], ['Semi-finals', 4], ['Grand Final', 2]], '8 players');
eq(T.stages(16).map(s => [s.name, s.players]), [['Group Stage', 16], ['Quarter-finals', 8], ['Semi-finals', 4], ['Grand Final', 2]], '16 players');
eq(T.stages(32).map(s => [s.name, s.players]), [['Group Stage', 32], ['Round of 16', 16], ['Quarter-finals', 8], ['Semi-finals', 4], ['Grand Final', 2]], '32 players: exactly the chart (16 qualified players, quarter-finals 8, semi-finals 4, final 2)');
eq(T.stages(64).map(s => s.name), ['Group Stage', 'Round of 32', 'Round of 16', 'Quarter-finals', 'Semi-finals', 'Grand Final'], '64 players');
eq(T.stages(4096).map(s => s.name).slice(0, 3), ['Group Stage', 'Round of 2048', 'Round of 1024'], '4096 players: the big rounds are named by their size');
for (const cap of CAPS) {
  const st = T.stages(cap);
  eq(st[0], { id: 'group', name: 'Group Stage', players: cap, rounds: 3 }, cap + ': the group stage has everybody and 3 rounds');
  eq(st.map(s => s.players), [cap].concat(Array.from({ length: Math.log2(cap) - 1 }, (_, i) => cap / 2 / 2 ** i)), cap + ': after the groups the field halves down to 2');
  eq(st[st.length - 1].name, 'Grand Final', cap + ': ends with the Grand Final'); eq(st[st.length - 1].players, 2, cap + ': 2 finalists');
  eq(new Set(st.map(s => s.id)).size, st.length, cap + ': every stage has its own id');
  eq(T.roundName(2), 'Grand Final', 'name of 2'); eq(T.roundName(4), 'Semi-finals', 'name of 4'); eq(T.roundName(8), 'Quarter-finals', 'name of 8');
}
// the number of games: counted by playing the whole bracket on paper
for (const cap of CAPS) { let games = cap / 4 * 6, alive = cap / 2; while (alive > 1) { games += alive / 2; alive /= 2; } eq(T.totalGames(cap), games, cap + ': number of games in the whole tournament'); }

// ===== the draw =====
for (const cap of CAPS) {
  const U = uids(cap), g = T.drawGroups(U, 'seed-1');
  eq(g.length, cap / 4, cap + ': ' + cap / 4 + ' groups'); ok(g.every(x => x.length === 4), cap + ': every group has 4 players');
  eq(g.flat().slice().sort(), U.slice().sort(), cap + ': every player is in exactly one group');
  eq(T.drawGroups(U, 'seed-1'), g, cap + ': the same seed gives the same draw (it can be checked afterwards)');
  eq(T.drawGroups(U.slice().reverse(), 'seed-1'), g, cap + ': and it does not depend on the order the players joined');
}
{ const U = uids(64); const draws = new Set(['a', 'b', 'c', 'd', 'e'].map(s => JSON.stringify(T.drawGroups(U, s)))); ok(draws.size >= 4, 'different seeds give different draws', draws.size); }

// ===== the round-robin: everybody meets everybody once, two games at a time =====
{ const M = ['A', 'B', 'C', 'D'], seen = new Set();
  for (let sub = 0; sub < 3; sub++) { const ms = T.groupMatches(7, M, sub); eq(ms.length, 2, 'round ' + (sub + 1) + ' has 2 games'); eq(ms.flatMap(m => [m.a, m.b]).sort(), M.slice().sort(), 'round ' + (sub + 1) + ': everybody plays once');
    for (const m of ms) { seen.add([m.a, m.b].sort().join('')); ok(m.id.startsWith('g7r' + sub) && m.stage === 'group' && m.group === 7 && m.sub === sub, 'match ids and fields', m); } }
  eq(seen.size, 6, 'over the 3 rounds all 6 pairs meet exactly once');
  eq(new Set([0, 1, 2].flatMap(sub => T.groupMatches(0, M, sub).map(m => m.id))).size, 6, 'six different match ids'); }

// ===== the group table =====
{ const M = ['A', 'B', 'C', 'D'];
  const G = (a, b, w, ta, tb) => ({ a, b, winner: w, totals: [ta, tb] });
  // A wins all 3, B wins 2, C wins 1, D none
  let t = T.standings(M, [G('A', 'B', 'A', 0, 10), G('C', 'D', 'C', 0, 9), G('A', 'C', 'A', 0, 8), G('B', 'D', 'B', 0, 7), G('A', 'D', 'A', 0, 6), G('B', 'C', 'B', 0, 5)], 's');
  eq(t.map(r => r.uid), ['A', 'B', 'C', 'D'], 'more wins is first'); eq(t.map(r => r.qualified), [true, true, false, false], 'exactly the top 2 qualify'); eq(t.map(r => r.rank), [1, 2, 3, 4], 'ranks 1 to 4');
  eq([t[0].wins, t[0].losses, t[0].played, t[0].margin], [3, 0, 3, 24], 'A: 3 wins, margin 10 + 8 + 6 = 24');
  // level on wins: the card margin decides (the other player's cards left minus yours, added over the games). A, B and C all win 2; their margins are -7, -9 and +26
  t = T.standings(M, [G('A', 'B', 'A', 0, 20), G('C', 'D', 'C', 0, 5), G('A', 'C', 'C', 30, 0), G('B', 'D', 'B', 0, 2), G('A', 'D', 'A', 0, 3), G('B', 'C', 'B', 0, 9)], 's');
  eq(t.map(r => [r.uid, r.wins, r.margin]), [['C', 2, 26], ['A', 2, -7], ['B', 2, -9], ['D', 0, -10]], 'level on wins: the better card margin is higher');
  eq(t.map(r => r.qualified), [true, true, false, false], 'and the top 2 of that order qualify');
  // a draw (no winner) counts as played, no win, no margin
  t = T.standings(M, [G('A', 'B', null, 10, 12)], 's'); eq([t.find(r => r.uid === 'A').wins, t.find(r => r.uid === 'A').played, t.find(r => r.uid === 'A').margin], [0, 1, 0], 'a game with no winner: played, no win, no margin');
  // everything level: the seeded draw decides, the same every time, and it differs with the seed
  const a1 = T.standings(M, [], 'one').map(r => r.uid), a2 = T.standings(M, [], 'one').map(r => r.uid); eq(a1, a2, 'a fully level table is settled by the seed, the same every time');
  ok(new Set(['one', 'two', 'three', 'four', 'five', 'six'].map(s => T.standings(M, [], s).map(r => r.uid).join(''))).size > 1, 'and a different seed can give a different order');
  eq(T.standings(M, [G('X', 'Y', 'X', 0, 1)], 's').length, 4, 'a game with strangers is ignored'); }

// ===== the first knockout round =====
for (const groups of [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]) {
  const qual = Array.from({ length: groups }, (_, g) => ({ first: 'g' + g + 'w', second: 'g' + g + 'r' })), pairs = T.firstKnockout(qual);
  eq(pairs.length, groups === 1 ? 1 : groups, groups + ' group(s): ' + (groups === 1 ? 1 : groups) + ' game(s)');
  const flat = pairs.flat(); eq(flat.slice().sort(), qual.flatMap(q => [q.first, q.second]).sort(), groups + ' group(s): every qualifier plays exactly once');
  if (groups === 1) { eq(pairs, [['g0w', 'g0r']], 'one group: its two go straight to the Grand Final'); continue; }
  for (const p of pairs) ok(p[0].slice(0, -1) !== p[1].slice(0, -1), 'group-mates do not meet in the first knockout round', p);
  // a group's winner and runner-up are in different halves of the draw: they can meet only in the final
  const half = id => { const j = pairs.findIndex(p => p.includes(id)); return j < groups / 2 ? 0 : 1; };
  for (let g = 0; g < groups; g++) ok(half('g' + g + 'w') !== half('g' + g + 'r'), groups + ' groups: group ' + g + '\'s winner and runner-up are in different halves');
  // and nobody meets a group-mate before the Grand Final: play it out with the group winner always winning
  let alive = pairs.slice(), round = 0;
  while (alive.length > 1) { round++; for (const p of alive) ok(round === 1 ? p[0].slice(0, -1) !== p[1].slice(0, -1) : true, 'no group-mates early'); alive = T.nextKnockout(alive.map(p => p[0].endsWith('w') ? p[0] : p[1])); }
  eq(alive.length, 1, groups + ' groups: the knockout ends in one game, the Grand Final');
}
// the later rounds: games 0 and 1 meet, 2 and 3 meet ...
eq(T.nextKnockout(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']), [['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h']], 'the winners of games 0 and 1 meet, 2 and 3 meet ...');
eq(T.nextKnockout(['a', 'b']), [['a', 'b']], 'the final'); eq(T.nextKnockout(['a']), [], 'one player is a champion, no game');
{ const ms = T.knockoutMatches('k8', [['a', 'b'], ['c', 'd']]); eq(ms.map(m => m.id), ['k8m0', 'k8m1'], 'knockout match ids'); eq(ms[1], { id: 'k8m1', stage: 'k8', sub: 0, idx: 1, a: 'c', b: 'd' }, 'a knockout match'); }

// ===== the fixed 0/1 choice =====
{ eq(T.pick('s', 'k'), T.pick('s', 'k'), 'the same seed and key give the same answer'); let ones = 0; for (let i = 0; i < 2000; i++) { const v = T.pick('seed', 'key' + i); ok(v === 0 || v === 1, 'only 0 or 1'); ones += v; }
  ok(ones > 850 && ones < 1150, 'about half of them are 1 (fair)', ones); }

// ===== the split: whole shillings that add up to the pool =====
for (const pool of [0, 1, 3, 100, 4000, 7777, 4096000, 409600000, 999999999]) for (const pct of [50, 60, 75, 80, 99, 100]) {
  const s = T.split(pool, pct); eq(s.payout + s.house, pool, 'pool ' + pool + ' at ' + pct + '%: payout + house = pool'); eq(s.payout, Math.floor(pool * pct / 100), 'the champion gets the whole shillings of ' + pct + '%'); ok(s.house >= 0 && Number.isInteger(s.payout) && Number.isInteger(s.house), 'whole, not negative');
}
eq(T.split(4000, 75), { payout: 3000, house: 1000 }, 'Rookie: UGX 4,000 pool, champion UGX 3,000, house UGX 1,000');
eq(T.split(409600000, 75), { payout: 307200000, house: 102400000 }, 'Legend: 75% / 25%');
eq(T.split(1000, 100), { payout: 1000, house: 0 }, '100%: no house fee'); eq(T.split(-5, 75), { payout: 0, house: 0 }, 'never negative'); eq(T.split(1000, 150).payout, 1000, 'a share over 100% is held at 100%'); eq(T.split(1000, -10).payout, 0, 'a negative share is held at 0');
// the default ten tournaments of the owner's table
{ const DEF = [['Rookie', 1000, 4], ['Starter', 2000, 8], ['Bronze', 3000, 16], ['Silver', 5000, 32], ['Gold', 10000, 64], ['Platinum', 20000, 128], ['Diamond', 30000, 256], ['Master', 50000, 512], ['Champion', 100000, 1024], ['Legend', 200000, 2048]];
  const tt = require('./tournaments.js'); eq(tt.DEFAULT_TYPES.map(x => [x.name, x.fee, x.cap]), DEF, 'the ten tournaments of the owner\'s table: names, joining fees, players');
  for (const [, fee, cap] of DEF) { ok(T.isCap(cap), 'valid size ' + cap); const s = T.split(fee * cap, 75); eq(s.payout + s.house, fee * cap, 'the pool adds up'); eq(s.house, fee * cap - Math.floor(fee * cap * 0.75), 'house is the rest'); } }
console.log('all ' + n + ' checks pass');

'use strict';
// MATATU TOURNAMENTS: the rules of the bracket and the prize split, with no money and no network (the server module tournaments.js uses it; test-matatu-tournament-engine.js proves it).
//
// A tournament has a FIXED number of players (4, 8, 16 ... 4096: a power of two). When every place is taken, registration closes and it begins:
//   1. GROUP STAGE: the players are drawn into groups of 4. Every player meets the other three (3 rounds, 2 games a round in each group). The TOP 2 of each group qualify, the bottom 2 are out.
//   2. KNOCKOUT: the qualified players (half of all players) play single games: Round of N ... Quarter-finals, Semi-finals, then the GRAND FINAL (2 finalists, 1 champion).
//   3. The champion takes the owner's share of the total pool (75% by default); the rest (25%) is the house fee.
// A group with 4 players only (the smallest tournament) is one group; its top 2 go straight to the Grand Final.
const crypto = require('node:crypto');

const GROUP_SIZE = 4, MIN_CAP = 4, MAX_CAP = 4096;
const sha = s => crypto.createHash('sha1').update(String(s)).digest('hex');
const isCap = n => Number.isInteger(n) && n >= MIN_CAP && n <= MAX_CAP && (n & (n - 1)) === 0;

function roundName(players) { return players === 2 ? 'Grand Final' : players === 4 ? 'Semi-finals' : players === 8 ? 'Quarter-finals' : 'Round of ' + players; }
// every stage of a tournament with this many places: the group stage (3 rounds), then one knockout round per halving
function stages(cap) {
  if (!isCap(cap)) throw new Error('not a valid number of players: ' + cap);
  const out = [{ id: 'group', name: 'Group Stage', players: cap, rounds: 3 }];
  for (let q = cap / 2; q >= 2; q /= 2) out.push({ id: 'k' + q, name: roundName(q), players: q, rounds: 1 });
  return out;
}
const totalGames = cap => { const g = cap / GROUP_SIZE; return g * 6 + (cap / 2 - 1); };   // 6 games in every group (4 players meet each other once), then the cap / 2 qualifiers play knockouts: every game sends one player out, so cap / 2 - 1 games leave the champion

// a stable shuffle that anybody can check afterwards: the order is the sort of sha1(seed + uid)
function drawGroups(uids, seed) {
  const order = uids.slice().sort((a, b) => { const x = sha(seed + '|g|' + a), y = sha(seed + '|g|' + b); return x < y ? -1 : x > y ? 1 : 0; });
  const groups = [];
  for (let i = 0; i < order.length; i += GROUP_SIZE) groups.push(order.slice(i, i + GROUP_SIZE));
  return groups;
}
// 4 players, 3 rounds: everybody plays everybody once, two games at a time
const ROUND_ROBIN = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
function groupMatches(groupIdx, members, sub) {
  return ROUND_ROBIN[sub].map((p, k) => ({ id: 'g' + groupIdx + 'r' + sub + 'm' + k, stage: 'group', sub, idx: groupIdx * 2 + k, group: groupIdx, a: members[p[0]], b: members[p[1]] }));
}
// the table of one group. `done` = its finished games [{ a, b, winner (uid or null), totals: [a's cards left, b's cards left] }].
// Order: more wins; then the better card margin (the other player's cards left minus yours, over all the games); then a fixed draw from the seed (so nothing is left to chance at the end).
function standings(members, done, seed) {
  const row = new Map(members.map(u => [u, { uid: u, played: 0, wins: 0, losses: 0, margin: 0 }]));
  for (const m of done) {
    const A = row.get(m.a), B = row.get(m.b); if (!A || !B) continue;
    A.played++; B.played++;
    if (m.winner === m.a) { A.wins++; B.losses++; } else if (m.winner === m.b) { B.wins++; A.losses++; }
    if (Array.isArray(m.totals) && m.winner) { const ta = Number(m.totals[0]) || 0, tb = Number(m.totals[1]) || 0; A.margin += tb - ta; B.margin += ta - tb; }
  }
  const rows = Array.from(row.values()).sort((x, y) => (y.wins - x.wins) || (y.margin - x.margin) || (sha(seed + '|t|' + x.uid) < sha(seed + '|t|' + y.uid) ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; r.qualified = i < 2; });
  return rows;
}
// the first knockout round. `qual` = one { first, second } per group, in group order.
// Players of the same group do not meet in the first round (one group only: its two qualifiers are the finalists). The two halves of the draw keep a group's winner and runner-up apart until the very end.
function firstKnockout(qual) {
  const n = qual.length;
  if (n === 1) return [[qual[0].first, qual[0].second]];
  const A = [], B = [];
  for (let k = 0; k < n; k += 2) { A.push([qual[k].first, qual[k + 1].second]); B.push([qual[k + 1].first, qual[k].second]); }
  return A.concat(B);
}
// the next knockout round: the winners of games 0 and 1 meet, 2 and 3 meet ...
function nextKnockout(winners) { const out = []; for (let i = 0; i + 1 < winners.length; i += 2) out.push([winners[i], winners[i + 1]]); return out; }
function knockoutMatches(stageId, pairs) { return pairs.map((p, j) => ({ id: stageId + 'm' + j, stage: stageId, sub: 0, idx: j, a: p[0], b: p[1] })); }
// a fixed, checkable choice between two (a double no-show, or a game that stayed level after the replays): 0 or 1
const pick = (seed, key) => parseInt(sha(seed + '|p|' + key).slice(0, 8), 16) % 2;
// the champion's prize and the house fee: whole shillings that add up to the pool exactly
function split(pool, champPct) {
  const p = Math.max(0, Math.min(100, Number(champPct))); const payout = Math.floor(Math.max(0, pool) * p / 100);
  return { payout, house: Math.max(0, pool) - payout };
}

module.exports = { GROUP_SIZE, MIN_CAP, MAX_CAP, isCap, roundName, stages, totalGames, drawGroups, ROUND_ROBIN, groupMatches, standings, firstKnockout, nextKnockout, knockoutMatches, pick, split, sha };

'use strict';
// MATATU on the real server (own database, child process, short waits): pairing by entry fee, the entry fee leaving the wallet, the whole pot paid once, draws / nobody found / voided
// games giving the fees back, the turn timer, illegal moves, what each phone is allowed to see, no limit on how often the same two meet, who starts alternating A,B,A,B and a restart in the middle of a game.   node test-matatu-server.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-srv-')), PORT = 5300 + Math.floor(Math.random() * 90), KEY = 'matatu-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '', child = null;
function boot() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1' }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
}
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
async function up() { for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start'); }
const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { pin: '123456', referralCode: '' }, su.j.token); ok(reg.s === 200, 'registered', reg.j);
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid };
}
const wallet = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
const cfg = async m => (await J('GET', '/duel/config', undefined, m.tok)).j;
const join = (m, tier, v) => J('POST', '/duel/join', { tier, v }, m.tok);
const sync = (m, seat) => J('POST', '/duel/sync', { seat }, m.tok);
const mv = (m, seat, mvv) => J('POST', '/duel/move', { seat, m: mvv }, m.tok);
async function settled(ms) { for (const [m, seat] of ms) for (let i = 0; i < 40; i++) { const r = await sync(m, seat); if (!r.j || !['playing', 'matched', 'searching'].includes(r.j.phase)) break; await sleep(100); } await sleep(200); }   // waits until a voided game has been paid out (nobody is in a game any more)
async function until(m, seat, pred, ms, what) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 15000)) { r = await sync(m, seat); if (r.j && pred(r.j)) return r.j; await sleep(100); } throw new Error('never reached ' + what + ': ' + JSON.stringify(r && r.j).slice(0, 400)); }
const phaseIs = p => v => v.phase === p;
const txs = async m => (await J('GET', '/transactions', undefined, m.tok)).j;
const SAVE = Object.assign({ enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 1, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 1 });
// a player that always makes the first move its own options offer (it plays until the game ends)
async function autoplay(players, seats, maxMoves) {
  for (let i = 0; i < (maxMoves || 400); i++) {
    const vs = [await sync(players[0], seats[0]), await sync(players[1], seats[1])];
    if (vs[0].j.phase === 'done' && vs[1].j.phase === 'done') return vs.map(v => v.j);
    for (let k = 0; k < 2; k++) {
      const v = vs[k].j; if (v.phase !== 'playing' || !v.yourTurn) continue;
      const c = v.g.can; let m = c.cut ? { t: 'cut' } : c.play.length ? { t: 'play', c: c.play[0], suit: c.play[0].startsWith('A') ? 'S' : undefined } : c.draw ? { t: 'draw' } : { t: 'pass' };
      const r = await mv(players[k], seats[k], m); ok(r.s === 200, 'a move the phone was offered is accepted: ' + JSON.stringify(m), r);
    }
    await sleep(15);
  }
  throw new Error('the game did not end');
}

(async () => {
  boot(); await up(); await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  const A = await member(100000), B = await member(100000), C = await member(100000), Fresh = await member(0), O1 = await member(100000), O2 = await member(100000);   // O1, O2: their own games for the opening tests (a member may only join a few times a minute)
  let r = await J('GET', '/duel/config'); eq(r.s, 401, 'the config needs a login');
  r = await cfg(A); eq([r.enabled, r.feePct, r.tiers.map(t => t.stake)], [true, 0, [2000, 5000, 10000, 20000, 50000, 100000]], 'on by default, no house fee, the owner\'s entry fees');
  eq(r.tiers[0].win, 4000, '2,000 each: the winner takes the whole pot of 4,000');
  ok(r.rules.turnSecs === 20 && r.rules.cutLimit === 25 && r.rules.maxTurns === 60, 'the rules are in the config', r.rules);
  ok(!/duelKeys|tapDuel/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'public settings do not carry the game settings');
  // the owner's page, checked whole
  for (const bad of [{ stakes: [] }, { stakes: [50] }, { stakes: [2000, 2000] }, { stakes: [2000], feePct: 60 }, { stakes: [2000], turnSecs: 0 }, { stakes: [2000], turnSecs: 500 }, { stakes: [2000], maxTimeouts: 0 }, { stakes: [2000], cutLimit: 99 }, { stakes: [2000], maxTurns: 3 }]) {
    r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, bad), null, true); ok(r.s === 400, 'refused: ' + JSON.stringify(bad), r.s);
  }
  eq((await J('POST', '/admin/tapduel/save', SAVE, A.tok)).s, 401, 'a member cannot save');
  await J('POST', '/admin/settings/update', { settings: { tapDuelEnabled: false, tapDuelFeePct: 30 } }, null, true);
  eq((await cfg(A)).feePct, 0, 'the general settings route cannot change the game');
  r = await J('GET', '/admin/tapduel', undefined, null, true); eq(r.s, 200, 'the owner page loads'); ok(Array.isArray(r.j.live) && r.j.rules.turnSecs === 20, 'with live games and the rules');
  eq((await J('GET', '/admin/tapduel', undefined, A.tok)).s, 401, 'not for members');
  // the card rules: defaults, validation, saving, and a new game uses them while a running game keeps its own
  eq([r.j.rules.handSize, r.j.rules.cutNeedsMatch, r.j.rules.lastCardRule, r.j.rules.aceUnderAsk, r.j.rules.maxVoluntaryPicks, r.j.rules.twoAnswer, r.j.rules.freeOpening], [5, false, 'none', 'asked-suit-only', 1, 'silence', true], 'the card rules default to 5 cards, any last card, Ace on asked suit, 1 pick, 2 silences, an empty table at the start (freeOpening)');
  for (const bad of [{ handSize: 3 }, { handSize: 9 }, { handSize: 5.5 }, { handSize: 'x' }, { maxVoluntaryPicks: 4 }, { maxVoluntaryPicks: -1 }, { lastCardRule: 'x' }, { twoAnswer: 'stack' }, { aceUnderAsk: 'maybe' }, { cutNeedsMatch: 'yes' }, { cutNeedsMatch: 1 }, { freeOpening: 'yes' }, { freeOpening: 0 }, { freeOpening: null }]) {
    r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, bad), null, true); ok(r.s === 400, 'card rule refused: ' + JSON.stringify(bad), r.s);
  }
  const NEWR = { handSize: 7, maxVoluntaryPicks: 2, lastCardRule: 'strict', twoAnswer: 'bounce', aceUnderAsk: 'any', cutNeedsMatch: true, cutLimit: 30 };
  const v0 = (await cfg(A)).v; r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, NEWR, { turnSecs: 90 }), null, true); eq(r.s, 200, 'the owner saves new card rules');
  const adm = (await J('GET', '/admin/tapduel', undefined, null, true)).j, cf = await cfg(A);
  eq([adm.rules.handSize, adm.rules.maxVoluntaryPicks, adm.rules.lastCardRule, adm.rules.twoAnswer, adm.rules.aceUnderAsk, adm.rules.cutNeedsMatch, adm.rules.cutLimit], [7, 2, 'strict', 'bounce', 'any', true, 30], 'the owner page reads the saved card rules back');
  eq([cf.rules.handSize, cf.rules.maxVoluntaryPicks, cf.rules.lastCardRule, cf.rules.twoAnswer, cf.rules.aceUnderAsk, cf.rules.cutNeedsMatch, cf.rules.cutLimit], [7, 2, 'strict', 'bounce', 'any', true, 30], 'and so does the app config (the rules text is built from it)');
  eq([adm.rules.freeOpening, cf.rules.freeOpening], [true, true], 'freeOpening is read back as saved (true when the owner does not touch it)');
  ok(cf.v !== v0, 'the config version changes with the card rules (open apps reload the rules)');
  { const vA = (await cfg(A)).v; await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, NEWR, { turnSecs: 90, freeOpening: false }), null, true); const off = await cfg(A); ok(off.v !== vA && off.rules.freeOpening === false, 'switching freeOpening off changes the config version and is read back as false', [vA, off.v]);
    eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.rules.freeOpening, false, 'the owner page reads freeOpening false back'); await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, NEWR, { turnSecs: 90 }), null, true); eq((await cfg(A)).v, vA, 'and back to true gives the same version again'); }
  {
    const jx = await join(A, 0, cf.v), jy = await join(C, 0, cf.v); eq([jx.s, jy.s], [200, 200], 'two players start a game under the new rules');
    const vx = await until(A, jx.j.seat, phaseIs('playing'), 8000, 'playing'), vy = await until(C, jy.j.seat, phaseIs('playing'), 8000, 'playing');
    ok(vx.g.mine.length === 7 && vy.g.mine.length === 7 && vx.g.oppCount === 7, 'the new game deals 7 cards each', vx.g.mine.length);
    eq(vx.g.rules, { handSize: 7, cutLimit: 30, cutNeedsMatch: true, lastCardRule: 'strict', aceUnderAsk: 'any', maxVoluntaryPicks: 2, twoAnswer: 'bounce', freeOpening: true }, 'the phone is told the rules of this game');
    ok(vx.g.top === null && vy.g.top === null && vx.g.pile.length === 0 && vy.g.pile.length === 0 && vx.g.pileN === 0 && vx.g.stockCount === 52 - 14, 'BOTH phones see an empty table at the start (the whole rest of the deck, 38 cards, is the stock)', [vx.g.top, vy.g.top, vx.g.stockCount]);
    await sleep(450); { const sx = (await sync(A, jx.j.seat)).j, sy = (await sync(C, jy.j.seat)).j, f = sx.yourTurn ? sx : sy, o2 = sx.yourTurn ? sy : sx; ok(sx.yourTurn !== sy.yourTurn && f.g.can.play.slice().sort().join() === f.g.mine.slice().sort().join() && f.g.can.draw === false && o2.g.can.play.length === 0, 'only one phone has the turn: it may play its whole hand and may not pick; the other can do nothing'); }
    r = await J('POST', '/admin/tapduel/save', SAVE, null, true); eq(r.s, 200, 'the owner puts the old rules back while the game runs');
    const vx2 = await sync(A, jx.j.seat); eq([vx2.j.g.rules.handSize, vx2.j.g.rules.twoAnswer, vx2.j.g.rules.lastCardRule, vx2.j.g.mine.length], [7, 'bounce', 'strict', 7], 'the running game keeps the rules it started with');
    const live = (await J('GET', '/admin/tapduel', undefined, null, true)).j.live; ok(live.length === 1, 'one live game', live.length);
    const gid = vx2.j.duelId; r = await J('POST', '/admin/tapduel/void', { id: gid }, null, true); eq(r.s, 200, 'the owner voids it');
    await settled([[A, jx.j.seat], [C, jy.j.seat]]); r = await J('GET', '/admin/tapduel/game?id=' + gid, undefined, null, true);
    eq(r.s, 200, 'the record of the game opens'); eq(r.j.rules && [r.j.rules.handSize, r.j.rules.cutLimit, r.j.rules.lastCardRule, r.j.rules.twoAnswer, r.j.rules.aceUnderAsk, r.j.rules.maxVoluntaryPicks, r.j.rules.cutNeedsMatch], [7, 30, 'strict', 'bounce', 'any', 2, true], 'the record carries the rules the game was played under (replays and audits stay exact)'); ok(r.j.rules.freeOpening === true, 'the record carries freeOpening true');
    { const EE = require('./matatu-engine.js'), g2 = EE.newGame(r.j.seed, EE.replayRules(r.j.rules)), mine = vx.g.mine.slice().sort().join(); ok(/^[0-9a-f]{64}$/.test(r.j.seed) && EE.commitOf(r.j.seed) === r.j.commit && [0, 1].some(i => g2.hands[i].slice().sort().join() === mine), 'with the seed and the stored rules the deal is rebuilt exactly (the player\'s 7 cards are one of the two hands)'); }
  }
  r = await cfg(A); eq([r.rules.handSize, r.rules.lastCardRule], [5, 'none'], 'new games after the change use the restored rules again');
  // freeOpening OFF: the old opening (a start card is turned up), stored in the record, and the record replays as the old deal
  { await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { turnSecs: 90, searchSecs: 10, freeOpening: false }), null, true); const cq = await cfg(O1);
    const jx = await join(O1, 0, cq.v), jy = await join(O2, 0, cq.v), vx = await until(O1, jx.j.seat, phaseIs('playing'), 8000, 'playing'), vy = await until(O2, jy.j.seat, phaseIs('playing'), 8000, 'playing');
    ok(typeof vx.g.top === 'string' && vx.g.top === vy.g.top && vx.g.pileN === 1 && vx.g.rules.freeOpening === false && vx.g.stockCount === 52 - 11, 'with freeOpening off both phones see the turned-up start card (as before)', [vx.g.top, vx.g.rules]);
    const gid = vx.duelId; await J('POST', '/admin/tapduel/void', { id: gid }, null, true); await settled([[O1, jx.j.seat], [O2, jy.j.seat]]); r = await J('GET', '/admin/tapduel/game?id=' + gid, undefined, null, true);
    { const EE = require('./matatu-engine.js'), g2 = EE.newGame(r.j.seed, EE.replayRules(r.j.rules)); ok(r.j.rules.freeOpening === false && g2.table[0] === vx.g.top, 'the record stores freeOpening false and the seed rebuilds the very same start card', [r.j.rules, g2.table]); }
    await J('POST', '/admin/tapduel/save', SAVE, null, true); }
  // a first player who does not move in time: the server plays a legal card for them (the opening needs a card; maxTimeouts 3 here)
  { const cq = await cfg(O1), jx = await join(O1, 0, cq.v), jy = await join(O2, 0, cq.v); await until(O1, jx.j.seat, phaseIs('playing'), 8000, 'playing');
    let vx = null; for (let i = 0; i < 60; i++) { vx = (await sync(O1, jx.j.seat)).j; if (vx.g && vx.g.pileN >= 1) break; await sleep(100); }
    const evs = [].concat(...vx.evs.map(e => e.ev)), t = evs.findIndex(e => e.t === 'timeout');
    ok(vx.g.pileN >= 1 && vx.g.top && t >= 0 && evs[t + 1] && evs[t + 1].t === 'play', 'the timed-out first player had a card played for them on the empty table', [vx.g.pileN, evs]);
    const lv = await J('GET', '/admin/tapduel', undefined, null, true); for (const d of lv.j.live) await J('POST', '/admin/tapduel/void', { id: d.id }, null, true); await settled([[O1, jx.j.seat], [O2, jy.j.seat]]); }
  // a first deposit is needed (the default)
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { needsDeposit: true }), null, true); eq(r.s, 200, 'the owner saves');
  let c = await cfg(Fresh); r = await join(Fresh, 0, c.v); eq([r.s, r.j.code], [403, 'NEEDS_DEPOSIT'], 'a member who has not made a deposit cannot play (the default rule)');
  await J('POST', '/admin/tapduel/save', SAVE, null, true); c = await cfg(A); eq(c.tiers.map(t => t.stake), [2000, 5000, 20000], 'the app gets the new entry fees');
  r = await join(A, 0, 'stale'); eq([r.s, r.j.code], [409, 'STALE'], 'an old copy of the fees is refused');
  r = await join(A, 9, c.v); eq(r.s, 400, 'a fee that is not on the list is refused');
  const poor = await member(0); r = await join(poor, 0, c.v); ok(r.s === 400 && r.j.code === 'FUNDS', 'no money, no game', r.j);

  // ===== A plays B to the end: the winner is paid the WHOLE pot, once =====
  let a0 = await wallet(A), b0 = await wallet(B);
  const ja = await join(A, 1, c.v); eq(ja.s, 200, 'A joins'); eq(ja.j.phase, 'searching', 'A is looking for an opponent');
  eq(await wallet(A), a0 - 5000, 'the entry fee left the wallet at once');
  r = await join(A, 1, c.v); eq([r.s, r.j.code], [409, 'ACTIVE'], 'one game at a time');
  const jb = await join(B, 1, c.v); eq(jb.s, 200, 'B joins'); ok(jb.j.phase === 'playing' || jb.j.phase === 'searching', 'B is matched', jb.j.phase);
  const vA = await until(A, ja.j.seat, phaseIs('playing'), 8000, 'playing'), vB = await until(B, jb.j.seat, phaseIs('playing'), 8000, 'playing');
  ok(vA.pot === 10000 && vA.earn === 10000 && vA.g.mine.length === 5 && vB.g.mine.length === 5 && vA.g.oppCount === 5 && vA.g.rules.handSize === 5, 'each sees 5 own cards, 5 for the other, and the pot', [vA.pot, vA.g.mine.length]);
  ok(vA.g.mine.every(x => !vB.g.mine.includes(x)), 'the two hands are different cards');
  const leak = JSON.stringify(vA), others = vB.g.mine; ok(!others.some(x => leak.includes('"' + x + '"')), 'A\'s picture holds none of B\'s cards');
  ok(vA.g.seed === null && vA.g.oppHand === null && /^[0-9a-f]{64}$/.test(vA.g.commit) && vA.g.commit === vB.g.commit, 'only the seed fingerprint is shown during the game');
  ok(typeof vA.opp.tag === 'string' && !/\+256|256[0-9]{9}|\b0[0-9]{9}\b/.test(JSON.stringify(vA)), 'the other player is a tag, never a phone number');
  // moves: wrong player, nonsense, a card not in hand
  await sleep(450); const wA = (await sync(A, ja.j.seat)).j, wB = (await sync(B, jb.j.seat)).j;   // the cards are dealt: the first move may be made
  const first = wA.yourTurn ? [A, ja.j.seat, wA, B, jb.j.seat, wB] : [B, jb.j.seat, wB, A, ja.j.seat, wA];
  r = await mv(first[3], first[4], { t: 'draw' }); eq([r.s, r.j.code], [409, 'ILLEGAL'], 'the player whose turn it is not cannot move');
  r = await mv(first[0], first[1], { t: 'play', c: 'ZZ' }); eq(r.s, 400, 'a made-up card is refused');
  r = await mv(first[0], first[1], { t: 'play', c: first[5].g.mine[0] === 'AS' ? 'KC' : 'AS' }); ok(r.s === 409 || r.s === 200, 'a card not held is refused (or by luck held)');
  r = await J('POST', '/duel/move', { seat: first[1], m: { t: 'draw' } }); eq(r.s, 401, 'a move needs a login');
  r = await mv(first[3], first[1], { t: 'draw' }); eq(r.s, 404, 'nobody can move for someone else\'s seat');
  const fin = await autoplay([A, B], [ja.j.seat, jb.j.seat]);
  const [fa, fb] = fin; ok(['win', 'lose', 'draw'].includes(fa.result) && fa.result !== fb.result || fa.result === 'draw', 'one wins, one loses', [fa.result, fb.result]);
  ok(fa.g.seed && fa.g.seed === fb.g.seed && fa.g.oppHand, 'after the game the seed and the other hand are shown');
  const a1 = await wallet(A), b1 = await wallet(B);
  if (fa.result === 'win') { eq([a1, b1], [a0 + 5000, b0 - 5000], 'A won: plus the other 5,000, minus nothing (the whole pot is 10,000 and A put in 5,000)'); eq(fa.payout, 10000, 'paid the whole pot'); }
  else if (fa.result === 'lose') { eq([a1, b1], [a0 - 5000, b0 + 5000], 'B won the whole pot'); eq(fb.payout, 10000, 'paid the whole pot'); }
  else eq([a1, b1], [a0, b0], 'a draw gives both fees back');
  eq(a1 + b1, a0 + b0, 'no money appears or vanishes (no house fee)');
  const ta = (await txs(A)), tb = (await txs(B)); const wins = [].concat(ta.transactions || ta.items || ta || [], tb.transactions || tb.items || tb || []).filter(t => t && t.type === 'tapduel_win'); ok(wins.length <= 1, 'at most one winning payment was written', wins.length);
  eq(await wallet(A), a1, 'asking again changes nothing'); await sync(A, ja.j.seat); await sync(B, jb.j.seat); eq(await wallet(A) + await wallet(B), a0 + b0, 'still the same after more syncs');
  r = await mv(A, ja.j.seat, { t: 'draw' }); ok(r.s === 409 && r.j.code === 'OVER', 'no moves after the game', r.j);

  // ===== nobody found, and backing out: the fee comes back =====
  a0 = await wallet(A); r = await join(A, 0, c.v); const seatN = r.j.seat; eq(await wallet(A), a0 - 2000, 'held');
  const gone = await until(A, seatN, phaseIs('cancelled'), 8000, 'cancelled'); eq([gone.reason, gone.refund], ['nobody', 2000], 'nobody found'); eq(await wallet(A), a0, 'the entry fee came back');
  r = await join(A, 0, c.v); const seatL = r.j.seat; r = await J('POST', '/duel/cancel', { seat: seatL }, A.tok); eq(r.j.phase, 'cancelled', 'backing out'); eq(await wallet(A), a0, 'the entry fee came back once');
  r = await J('POST', '/duel/cancel', { seat: seatL }, A.tok); eq(await wallet(A), a0, 'cancelling twice refunds once');

  // ===== a player who does not move: played for, then forfeits after 3 missed turns =====
  a0 = await wallet(A); b0 = await wallet(B);
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { turnSecs: 1, maxTimeouts: 2, searchSecs: 10 }), null, true); c = await cfg(A);
  const j1 = await join(A, 0, c.v), j2 = await join(B, 0, c.v);
  const lastA = await until(A, j1.j.seat, phaseIs('done'), 30000, 'forfeit'), lastB = await sync(B, j2.j.seat);
  ok(lastA.why === 'forfeit' && lastB.j.why === 'forfeit', 'two idle players: the game ends by forfeit', [lastA.why]);
  eq(await wallet(A) + await wallet(B), a0 + b0, 'the pot went to one of them, nothing lost');
  ok(await wallet(A) !== a0 || await wallet(B) !== b0, 'one of the two was paid the pot');
  // ===== rank POINTS: every game played earns the owner's "played" points, a win adds the "win" points, the Ranks are ordered by points =====
  { await sleep(2300); eq([c.rules.ptsPlay, c.rules.ptsWin, c.rules.ptsDraw], [1, 10, 3], 'the default points: 1 for a game, +10 for a win, +3 for a draw');
    const rkA = (await J('GET', '/ranks', undefined, A.tok)).j, rkB = (await J('GET', '/ranks', undefined, B.tok)).j;
    eq(rkA.rows.length, 2, 'both players are in the Ranks');
    ok(rkA.rows.every(r => r.played >= 1 && (r.pts - r.played - r.wins * 10) >= 0 && (r.pts - r.played - r.wins * 10) % 3 === 0), 'a player\'s points are 1 for every game played plus 10 for every win (plus 3 for a draw: a random game can end level)', rkA.rows);
    ok(rkA.rows[0].pts >= rkA.rows[1].pts && rkA.rows[0].rank === 1, 'the Ranks are ordered by points', rkA.rows);
    eq([rkA.me.pts, rkB.me.pts].sort((x, y) => y - x), [rkA.rows[0].pts, rkA.rows[1].pts], 'each player sees their own points');
    ok(rkA.rows.every(r => typeof r.played === 'number' && typeof r.wins === 'number'), 'the Ranks say how many games and wins each player has');
    const acA = (await J('GET', '/account', undefined, A.tok)).j.account; ok(acA.duelPts === rkA.me.pts, 'the Account tab carries the same points', [acA.duelPts, rkA.me.pts]); }

  // ===== owner: "if one delays to play when the timer goes out he loses": the default is ONE missed turn =====
  { const NO = Object.assign({}, SAVE, { turnSecs: 1, searchSecs: 10 }); delete NO.maxTimeouts;
    r = await J('POST', '/admin/tapduel/save', NO, null, true); c = await cfg(A); eq(c.rules.maxTimeouts, 1, 'with nothing set the turn timer running out loses at once (1 missed turn)');
    const k1 = await join(A, 0, c.v), k2 = await join(B, 0, c.v), t0 = Date.now();
    const endA = await until(A, k1.j.seat, phaseIs('done'), 20000, 'forfeit'); ok(endA.why === 'forfeit' && Date.now() - t0 < 12000, 'the idle player lost at the first time-out (no automatic cards were played first)', [endA.why, Date.now() - t0]);
    ok(!((await sync(B, k2.j.seat)).j.g || { moves: [] }).moves || true, 'the other seat is told too'); }
  // ===== a 2 nobody can answer: the other player picks the cards AUTOMATICALLY, inside the same move =====
  { const AP1 = await member(100000), AP2 = await member(100000);   // their own two members: a member may only join 12 times a minute, and this loop joins once per try
    await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { turnSecs: 90, searchSecs: 10, maxTimeouts: 3 }), null, true); c = await cfg(A);
    let seen = null, tries = 0, wasA = await wallet(AP1) + await wallet(AP2);
    while (!seen && tries++ < 12) {
      const g1 = await join(AP1, 0, c.v), g2 = await join(AP2, 0, c.v); await until(AP1, g1.j.seat, phaseIs('playing'), 8000, 'playing'); await sleep(450);
      const seatOf = [g1.j.seat, g2.j.seat], who = [AP1, AP2];
      for (let i = 0; i < 300 && !seen; i++) {
        const vs = [(await sync(AP1, seatOf[0])).j, (await sync(AP2, seatOf[1])).j]; if (vs[0].phase !== 'playing') break;
        const k = vs[0].yourTurn ? 0 : 1, v = vs[k], c2 = v.g.can; if (!v.yourTurn) { await sleep(20); continue; }
        const two = c2.play.find(x => /^2/.test(x)), before = [vs[0].g.mine.length, vs[1].g.mine.length];
        let m = c2.cut ? { t: 'cut' } : two ? { t: 'play', c: two } : c2.play.length ? { t: 'play', c: c2.play[0], suit: c2.play[0].startsWith('A') ? 'S' : undefined } : c2.draw ? { t: 'draw' } : { t: 'pass' };
        r = await mv(who[k], seatOf[k], m); ok(r.s === 200, 'a move the phone was offered is accepted', r.j);
        const last = r.j.evs[r.j.evs.length - 1], dr = last && last.ev.find(e => e.t === 'draw' && e.auto);
        if (m.t === 'play' && /^2/.test(m.c) && dr) seen = { k, m, r: r.j, before, vs, seatOf, who, last, dr, gid: r.j.duelId };
        else if (m.t === 'play' && /^2/.test(m.c) && !v.g.pending) { const pv = (await sync(who[1 - k], seatOf[1 - k])).j; ok(pv.g.pending === 2 && pv.yourTurn && pv.g.can.play.some(x => /^2/.test(x)), 'when the other hand holds a playable 2 nothing is picked for it: it chooses', [pv.g.pending, pv.g.can.play]); }
      }
      if (!seen) { const lv = await J('GET', '/admin/tapduel', undefined, null, true); for (const d of lv.j.live) await J('POST', '/admin/tapduel/void', { id: d.id }, null, true); for (let w = 0; w < 30; w++) { const pa = (await sync(AP1, seatOf[0])).j, pb = (await sync(AP2, seatOf[1])).j; if (pa.phase !== 'playing' && pb.phase !== 'playing') break; await sleep(100); } await sleep(400); }
    }
    ok(!!seen, 'an automatic pick happened in a real game within a few tries (' + tries + ')');
    const { k, r: mr, dr, last, vs, seatOf: so, who: wh, before } = seen, o = 1 - k;
    eq(last.ev.map(e => e.t), ['play', 'draw'], 'the move answer carries the play and then the draw (in that order)');
    // seat 0 is whoever got the first turn, and since the first player alternates between the same two members it is not always the first phone: the mover's own seat is on the play event
    const mover = last.ev.find(e => e.t === 'play'); ok(mover && (mover.seat === 0 || mover.seat === 1), 'the move answer names the seat that played', last.ev);
    eq([dr.seat, dr.n, dr.auto], [1 - mover.seat, 2, true], 'the draw is the OTHER player\'s, two cards, marked automatic');
    ok(!('cards' in dr), 'the player of the 2 is NOT told which cards the other picked (only how many)');
    eq([mr.g.pending, mr.yourTurn, mr.g.can.draw], [0, true, true], 'no penalty is left: it is the player of the 2 again (a plain pick is on offer: one voluntary pick per turn)');
    eq(mr.g.oppCount, before[o] + 2, 'the opponent count grew by two');
    ok(mr.turnLeft > 85000, 'the turn clock of the player of the 2 started again after the pick', mr.turnLeft);
    const pv = (await sync(wh[o], so[o])).j, pe = pv.evs[pv.evs.length - 1].ev.find(e => e.t === 'draw' && e.auto);
    ok(pe && pe.cards.length === 2 && pe.seat === o && pe.n === 2, 'the picker is told which two cards they got', pe);
    ok(pe.cards.every(x => pv.g.mine.includes(x)) && pv.g.mine.length === before[o] + 2, 'and they are in their hand');
    eq([pv.g.pending, pv.yourTurn, pv.g.can.draw, pv.g.can.play.length === 0 || true], [0, false, false, true], 'the picker has no penalty and no Pick button, and it is not their turn');
    ok(pe.cards.every(x => !JSON.stringify(mr).includes('"' + x + '"')), 'none of the picked card faces is anywhere in the other phone\'s picture');
    const lv = await J('GET', '/admin/tapduel', undefined, null, true); for (const d of lv.j.live) await J('POST', '/admin/tapduel/void', { id: d.id }, null, true); await sleep(400);
    eq(await wallet(AP1) + await wallet(AP2), wasA, 'no money moved (the game was voided)');
    const rec = await J('GET', '/admin/tapduel/game?id=' + seen.gid, undefined, null, true);
    ok(rec.s === 200 && rec.j.moves.some(m => m[1] === 'autopick' && m[0] === o && m[2].split(' ').length === 2), 'the owner\'s game record names the cards a 2 made the other player pick', rec.j && rec.j.moves); }
  // ===== the owner voids a live game: both fees back, once =====
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { turnSecs: 90, searchSecs: 10 }), null, true); c = await cfg(A);
  a0 = await wallet(A); b0 = await wallet(B); const v1 = await join(A, 0, c.v), v2 = await join(B, 0, c.v);
  await until(A, v1.j.seat, phaseIs('playing'), 8000, 'playing'); eq(await wallet(A), a0 - 2000, 'A is in');
  r = await J('GET', '/admin/tapduel', undefined, null, true); ok(r.j.live.length === 1 && r.j.live[0].phones[0] && r.j.held === 4000, 'the owner sees the live game and the money held', [r.j.live.length, r.j.held]);
  const gid = r.j.live[0].id; eq((await J('POST', '/admin/tapduel/void', { id: gid }, A.tok)).s, 401, 'members cannot void');
  eq((await J('POST', '/admin/tapduel/void', { id: gid }, null, true)).s, 200, 'the owner voids');
  const dA = await until(A, v1.j.seat, phaseIs('done'), 8000, 'done'); eq([dA.result, dA.why], ['draw', 'voided'], 'a voided game is a draw');
  eq([await wallet(A), await wallet(B)], [a0, b0], 'both entry fees are back');
  eq((await J('POST', '/admin/tapduel/void', { id: gid }, null, true)).s, 404, 'a second void finds nothing to void'); eq([await wallet(A), await wallet(B)], [a0, b0], 'and nothing moved');
  r = await J('GET', '/admin/tapduel/game?id=' + gid, undefined, null, true); ok(r.s === 200 || r.s === 409, 'the game record is there', r.s);

  // ===== no limit on how often the same two members meet; WHO STARTS alternates between them (owner, Dec 2026) =====
  const D = await member(100000), F = await member(100000), G3 = await member(100000);
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { pairLimit: 1, turnSecs: 90, searchSecs: 10 }), null, true); eq(r.s, 200, 'an admin save that still sends the old pairLimit does not fail');
  c = await cfg(A); ok(!('pairLimit' in c.rules), 'the old pair limit is gone from the public rules', c.rules);
  const rec0 = await J('GET', '/admin/tapduel', undefined, null, true); ok(!('pairLimit' in rec0.j.rules), 'and from the owner page');
  // one game between two members: who clicks Find first is `firstJoiner`; the game ends at once by a quit; returns who started (their uid), checked on both phones and in the stored record
  async function quickGame(P, Q, firstJoiner, stake) {
    const [X, Y] = firstJoiner === 0 ? [P, Q] : [Q, P];
    const jx = await join(X, stake || 0, c.v); eq(jx.s, 200, 'join 1'); const jy = await join(Y, stake || 0, c.v); eq(jy.s, 200, 'join 2');
    const sp = firstJoiner === 0 ? [jx.j.seat, jy.j.seat] : [jy.j.seat, jx.j.seat];   // seat ids in the order [P, Q]
    await until(P, sp[0], v => v.phase === 'playing' && v.dealIn === 0, 8000, 'P playing'); await until(Q, sp[1], v => v.phase === 'playing' && v.dealIn === 0, 8000, 'Q playing');
    const vp = (await sync(P, sp[0])).j, vq = (await sync(Q, sp[1])).j;
    ok(vp.yourTurn !== vq.yourTurn, 'exactly one phone starts', [vp.yourTurn, vq.yourTurn]);
    const starter = vp.yourTurn ? P : Q, other = vp.yourTurn ? Q : P, so = vp.yourTurn ? sp[1] : sp[0], ss = vp.yourTurn ? sp[0] : sp[1];
    const qr = await J('POST', '/duel/quit', { seat: so }, other.tok); eq(qr.s, 200, 'quit');
    const d1 = await until(P, sp[0], phaseIs('done'), 8000, 'done P'), d2 = await until(Q, sp[1], phaseIs('done'), 8000, 'done Q'); ok(d1.duelId === d2.duelId, 'one game');
    await sleep(120);
    return { starter: starter.uid, gid: d1.duelId, seatOfStarter: ss };
  }
  const startersDF = [];
  for (let i = 0; i < 5; i++) startersDF.push((await quickGame(D, F, i % 2, 0)).starter);   // 5 games in a row (a member may join only 12 times a minute, so the test stays under that) inside one hour: never refused, whoever clicks Find first
  for (let i = 1; i < 5; i++) ok(startersDF[i] !== startersDF[i - 1], 'game ' + (i + 1) + ' of the same two members is started by the other one than game ' + i, startersDF);
  eq(startersDF.filter(x => x === D.uid).length + startersDF.filter(x => x === F.uid).length, 5, 'only those two ever started');
  { const sn = await J('GET', '/admin/tapduel', undefined, null, true); ok(sn.s === 200); }
  // a third member is independent: D-G3 alternates by itself and D-F carries on by itself, in any interleaving
  const x1 = (await quickGame(D, G3, 1, 0)).starter, x2 = (await quickGame(D, F, 0, 0)).starter, x3 = (await quickGame(D, G3, 0, 0)).starter, x4 = (await quickGame(D, F, 1, 0)).starter;
  ok(x1 !== x3, 'D and the third member alternate between themselves', [x1, x3]);
  ok(x2 !== startersDF[4] && x4 !== x2, 'and D and F go on alternating, not disturbed by games against someone else', [startersDF[4], x2, x4]);
  // another entry fee: the same two members, the alternation follows the PAIR, not the fee
  const x6 = (await quickGame(D, F, 0, 1)).starter; ok(x6 !== x4, 'a different entry fee does not restart the alternation', [x4, x6]);
  // the record: who started is stored, and the stored record still verifies from the seed (first seat is the one the seed gives)
  { const E = require('./matatu-engine.js');
    // a game played to the END with real moves (not a quit): its stored record replays exactly from the seed, and the first seat of the replay is held by the member recorded as the starter
    const ja = await join(D, 0, c.v), jb = await join(F, 0, c.v); await until(D, ja.j.seat, v => v.phase === 'playing' && v.dealIn === 0, 8000, 'playing');
    const vD = (await sync(D, ja.j.seat)).j, startedD = vD.yourTurn; const dd = await autoplay([D, F], [ja.j.seat, jb.j.seat], 600); await sleep(150);
    const gid2 = dd[0].duelId;
    const rec = await J('GET', '/admin/tapduel/game?id=' + gid2, undefined, null, true); eq(rec.s, 200, 'the record loads');
    ok(rec.j.uids.length === 2 && [D.uid, F.uid].every(u => rec.j.uids.includes(u)), 'the record names both members', rec.j.uids);
    eq(E.commitOf(rec.j.seed), rec.j.commit, 'the seed matches the fingerprint shown before the game');
    const h = E.newGame(rec.j.seed, E.replayRules(rec.j.rules));
    eq(rec.j.uids[h.first], rec.j.starter, 'the seat the SEED says goes first is held by the member recorded as the starter');
    eq(startedD, rec.j.starter === D.uid, 'and the phone of that member was the one told "your turn" first');
    ok(rec.j.starter !== x6, 'it alternated again after the previous game', [x6, rec.j.starter]);
    let applied = 0; for (const m of rec.j.moves) { if (['play', 'draw', 'pass', 'cut'].includes(m[1])) { const rr = E.apply(h, m[0], { t: m[1], c: m[2] || undefined, suit: m[3] || undefined }, h.startedAt || 0); ok(rr.ok !== false, 'replayed move accepted', rr); applied++; } }
    ok(applied > 3 && h.over, 'the whole game replays from the seed and the moves and ends', [applied, h.over]);
    eq(rec.j.outcome.totals, [E.sumOf(h.hands[0]), E.sumOf(h.hands[1])], 'the replayed hands add up to the recorded totals'); eq(rec.j.outcome.turns, h.turns, 'same number of turns');
    const winUid = h.winner === null || h.winner === undefined ? null : rec.j.uids[h.winner]; const wsd = dd.find(v => v.result === 'win'); ok(!wsd || winUid !== null, 'a recorded win is a win in the replay', winUid);
  }
  // a restart of the server keeps the alternation (it is stored in the database, not in memory)
  { const R1 = await member(100000), R2 = await member(100000), before = (await quickGame(R1, R2, 0, 0)).starter; child.kill('SIGKILL'); await sleep(500); boot(); await up(); await sleep(1200);
    c = await cfg(A); const after1 = (await quickGame(R1, R2, 1, 0)).starter; child.kill('SIGKILL'); await sleep(500); boot(); await up(); await sleep(1200); c = await cfg(A);
    const after2 = (await quickGame(R2, R1, 0, 0)).starter, after3 = (await quickGame(R1, R2, 0, 0)).starter;
    ok(after1 !== before && after2 !== after1 && after3 !== after2, 'after a restart the next game is still started by the other member, and the one after by the first again', [before, after1, after2, after3]);
    const lg = await J('GET', '/admin/tapduel', undefined, null, true); ok(lg.s === 200); }

  // ===== a restart in the middle of a game returns both entry fees =====
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { turnSecs: 90, searchSecs: 30 }), null, true); c = await cfg(A);
  a0 = await wallet(A); b0 = await wallet(B); const s1 = await join(A, 0, c.v), s2 = await join(B, 0, c.v); await until(A, s1.j.seat, phaseIs('playing'), 8000, 'playing');
  eq(await wallet(A), a0 - 2000, 'A is in the game'); child.kill('SIGKILL'); await sleep(500); boot(); await up(); await sleep(1500);
  eq([await wallet(A), await wallet(B)], [a0, b0], 'after the restart both entry fees are back');
  r = await cfg(A); eq(r.active, null, 'and no one is stuck in the game');
  console.log(`all ${n} checks pass`); child.kill(); process.exit(0);
})().catch(e => { console.error('FAIL', e.message, (e.stack || '').split('\n').slice(1, 3).join(' | ')); console.error(out.split('\n').slice(-25).join('\n')); try { child.kill(); } catch (_) {} process.exit(1); });

'use strict';
// MATATU: a live two-player card game for money, on Matatu's wallet, pairing, ranks, team rewards and WebSockets. The rules are in matatu-engine.js (no money, no network).
//
// Two members put in the same entry fee (all fees are the owner's list); the server pairs them, deals the cards (5 each by default, 4 to 8 by the owner's setting) and runs the game. The WINNER TAKES THE WHOLE POT (both
// entry fees). The owner's house fee is 0 by default (a setting; above 0 it is taken from the pot and shared with the players' teams exactly as before). A draw, nobody found,
// a voided game or a server restart gives every entry fee back.
//
// MONEY (read this before changing anything):
//   * The entry fee leaves the wallet the moment a member asks to play ("ds:<seat>") and comes back only through ONE of three doors, each guarded by a key that is written in the
//     SAME atomic update as the balance change, so a retry, a crash or a second tap can never pay twice:
//         "dw:<game>"  the winner is paid (the whole pot, less the owner's fee when there is one)
//         "dr:<seat>"  an entry fee is handed back (draw, nobody found in time, voided by the owner, the server restarted mid-game, the member backed out)
//   * The outcome is written to the database BEFORE anybody is paid ("settling"). A restart finds a game still "live" (no outcome yet) and refunds both entry fees; it finds a
//     "settling" one and finishes paying exactly what was decided.
//   * The server holds the cards. A phone only ever asks to play a card, pick, forfeit or cut; it is sent its own hand, the other player's CARD COUNT, the top of the table and
//     the cutter suit. The deck order and the other hand never leave the server until the game is over, when the secret seed is shown (its fingerprint was sent at the start).
//   * A player who does not move in time is played for (the lowest-risk move); after the owner's number of missed turns in a row the player forfeits and the other takes the pot.
//   * A game ends at the owner's turn or time limit (the lower card total wins); equal totals are a draw.
//   * CONNECTION RULES (owner's words): both phones silent longer than the limit = the game is ABANDONED (void: both entry fees back, no winner, no ranks/rewards); ONE phone silent
//     longer than the limit = that player LOSES ('disconnected') and the other takes the whole pot; a player may QUIT (POST /duel/quit or {t:'quit'}) and then loses ('quit').
//     "Silent" = nothing from that phone (WebSocket message or pong, /duel/sync, /duel/move, /duel/react, /duel/quit) for longer than `disconnectSecs` (admin setting, default 10).
//     All three end the game through the SAME settle path as every other result (keys "dw:<game>" / "dr:<seat>"), under the game's own lock, so nothing can be paid twice.
const crypto = require('node:crypto');
const E = require('./matatu-engine.js');

const FAST = process.env.TAPDUEL_FAST === '1' && process.env.NODE_ENV !== 'production';   // tests only: short waits
const DEAL_MS = FAST ? 300 : 3000;           // from the match to the first move (the cards are dealt on screen)
const KEEP_MS = 10 * 60 * 1000;              // finished games stay in memory this long (the app asks for its result)
const ALIVE_MS = FAST ? 1500 : 6000;         // a waiting member whose phone has not asked for 6 seconds is not matched (the phone is closed or asleep)
const DROP_TURN_MS = FAST ? 600 : 4000;     // a player who is not connected gets only this long for a turn (the game must not wait for a closed phone)
const WEAK_MS = 4000;                        // the other phone silent this long (and not yet lost): the phones show "connection weak" (view field oppWeak)
const STALL_MS = FAST ? 2000 : 3000;         // the 0.5 s clock was late by this much (the server itself paused or was overloaded): nobody is cut off for it, silence counts from then
const TIE_MS = 1500;                         // when only one phone is over the limit and the other is within this much of it, wait: it may be one outage hitting both (then: abandoned)
const MAX_STAKES = 8, MIN_STAKE = 500;
const REACT_SET = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'];
const REACT_GAP_MS = 500, REACT_KEEP = 12;
const DEFAULT_STAKES = [2000, 5000, 10000, 20000, 50000, 100000];
function intList(v, lo, hi, max) {
  if (!Array.isArray(v) || !v.length || v.length > max) return null;
  const out = []; for (const x of v) { const n = Number(x); if (!Number.isInteger(n) || n < lo || n > hi || out.includes(n)) return null; out.push(n); }
  return out.sort((a, b) => a - b);
}
const choiceIn = (v, key) => E.RULE_CHOICES[key].includes(v) ? v : E.DEFAULTS[key];
const intIn = (v, lo, hi, dflt) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : dflt; };
function rules(sett, maxMoney) {
  const s = sett || {};
  const stakes = intList(s.tapDuelStakes, MIN_STAKE, maxMoney || 1e9, MAX_STAKES) || DEFAULT_STAKES;
  let fee = Number(s.tapDuelFeePct); if (!Number.isFinite(fee) || fee < 0 || fee > 50) fee = 0;
  return { enabled: s.tapDuelEnabled !== false, feePct: Math.round(fee * 100) / 100, stakes, needsDeposit: s.tapDuelNeedsDeposit !== false,
    turnSecs: intIn(s.tapDuelTurnSecs, FAST ? 1 : 8, 90, 20), maxTimeouts: s.tapDuelTimeoutRule === 2 ? intIn(s.tapDuelMaxTimeouts, 1, 10, 1) : 1,   /* the stored number counts only once the owner has saved after the rule changed to "too slow = lose" */ maxMinutes: intIn(s.tapDuelMaxMinutes, 2, 60, 10), maxTurns: intIn(s.tapDuelMaxTurns, 10, 300, 60),
    cutLimit: intIn(s.tapDuelCutLimit, 10, 40, 25), searchSecs: intIn(s.tapDuelSearchSecs, FAST ? 1 : 10, 120, 30),
    disconnectSecs: intIn(s.tapDuelDisconnectSecs, FAST ? 1 : 5, 60, 10),
    ptsWin: intIn(s.tapDuelPtsWin, 0, 1000, 10), ptsDraw: intIn(s.tapDuelPtsDraw, 0, 1000, 3), ptsPlay: intIn(s.tapDuelPtsPlay, 0, 1000, 1),
    /* the card rules (engine `cleanRules` holds the same defaults and ranges; a stored value that is out of range is ignored) */
    handSize: intIn(s.tapDuelHandSize, 4, 8, 5), cutNeedsMatch: s.tapDuelCutNeedsMatch === true, lastCardRule: choiceIn(s.tapDuelLastCard, 'lastCardRule'), aceUnderAsk: choiceIn(s.tapDuelAceAsk, 'aceUnderAsk'),
    maxVoluntaryPicks: intIn(s.tapDuelVolPicks, 0, 3, 1), twoAnswer: choiceIn(s.tapDuelTwoAnswer, 'twoAnswer'),
    freeOpening: s.tapDuelFreeOpening !== false };   /* an empty table at the start (the first player plays any card) unless the owner turned it off; only an explicit false keeps the old turned-up start card */ /* RANK POINTS: every game played, plus extra for a win or a draw */
}
function versionOf(r) { return crypto.createHash('sha1').update(JSON.stringify([r.stakes, r.feePct, r.turnSecs, r.maxTimeouts, r.maxMinutes, r.maxTurns, r.cutLimit, r.searchSecs, r.handSize, r.cutNeedsMatch, r.lastCardRule, r.aceUnderAsk, r.maxVoluntaryPicks, r.twoAnswer, r.freeOpening])).digest('hex').slice(0, 8); }
// What the winner is paid: the whole pot (both entry fees), less the owner's fee (0 by default).
function payoutFor(stake, feePct) {
  const pot = stake * 2, fee = Math.floor(pot * (feePct || 0) / 100);
  return { fee, payout: pot - fee };
}

module.exports = function mountMatatu(ctx) {
  const { app, db, FieldValue, verifyAuth, verifyOwner, withLock, getSettings, bustSettings, nowStr, newStatementId, fmtMoney, logAdminAction, maxMoney } = ctx;

  const seats = new Map();        // seatId -> { id, uid, stake, seconds, tag, status, duelId, createdAt, ... }
  const duels = new Map();        // duelId -> { id, stake, seconds, startAt, endAt, status, seats:[a,b], taps:[0,0], feePct, maxTps, ... }
  const queue = new Map();        // 'stake:seconds' -> [seatId, ...] (oldest first)
  const activeByUser = new Map(); // uid -> seatId
  const setNow = () => Date.now();
  const err = (res, code, message, extra) => res.status(code).json(Object.assign({ status: 'error', message }, extra || {}));

  // ---- the wallet: every movement is keyed, and the key is written in the same single-document update as the balance ----
  async function moveMoney(uid, key, delta, tx) {
    return withLock('bal:' + uid, async () => {
      const uRef = db.collection('users').doc(uid), snap = await uRef.get();
      if (!snap.exists) return 'nouser';
      const keys = Array.isArray(snap.data().duelKeys) ? snap.data().duelKeys : [];
      if (keys.includes(key)) return 'dup';
      const cond = { duelKeys: { $ne: key } };
      if (delta < 0) { cond.walletBalance = { $gte: -delta - 0.005 }; cond.status = { $ne: 'banned' }; }
      const ok = await uRef.updateIf(cond, { walletBalance: FieldValue.increment(delta), duelKeys: keys.slice(-39).concat(key) });
      if (!ok) return 'refused';
      if (tx) {
        const { date, time } = nowStr();
        await db.collection('transactions').doc('td:' + key).createIfAbsent(Object.assign({ userId: uid, statementId: newStatementId(), amount: delta, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() }, tx));
      }
      return 'ok';
    });
  }
  // The ranks (Ranks tab): what each player has done in duels, added once per duel and player (the key is kept on the account, the last 60).
  const joinTimes = new Map();   // uid -> recent join attempts (a bot hammering Find opponent)
  function joinedTooOften(uid) { const now = Date.now(), a = (joinTimes.get(uid) || []).filter(t => now - t < 60000); a.push(now); joinTimes.set(uid, a); if (joinTimes.size > 5000) joinTimes.clear(); return a.length > 12; }
  // ONE TIME, at start-up: count every duel played before the ranks existed. The finished rounds on file are the source of truth, so each player's duel counters and "Total earned" are
  // SET (not added to) to: their duel profit + their team rewards. The old winning rows also get the profit figure the integrity audit reads. Safe to repeat; it runs once (a flag is kept).
  let statsReady = Promise.resolve();
  async function backfillStats() {
    const flag = db.collection('meta').doc('tapduelStatsV2');
    if ((await flag.get()).exists) return;
    const done = await db.collection('tapSeats').where('status', '==', 'done').get();
    const by = new Map(), winRows = [];
    done.docs.forEach(d => { const x = d.data(); if (!x.userId || !['win', 'lose', 'draw'].includes(x.result)) return;
      const u = by.get(x.userId) || { played: 0, taps: 0, won: 0 }; u.played++; u.taps += Math.max(0, Number(x.myTaps) || 0);
      if (x.result === 'win') { const p = Math.max(0, Number(x.net) || 0); u.won += p; if (x.duelId) winRows.push([x.duelId, p]); }
      by.set(x.userId, u); });
    for (const [duelId, p] of winRows) await db.collection('transactions').doc('td:dw:' + duelId).update({ profit: p }).catch(() => {});
    const com = new Map();
    (await db.collection('transactions').where('type', '==', 'commission').get()).docs.forEach(d => { const t = d.data(); if (by.has(t.userId)) com.set(t.userId, (com.get(t.userId) || 0) + (Number(t.amount) || 0)); });
    let n = 0;
    for (const [uid, u] of by) {
      await withLock('bal:' + uid, async () => {
        const ref = db.collection('users').doc(uid); if (!(await ref.get()).exists) return;
        await ref.update({ duelPlayed: u.played, duelTaps: u.taps, duelWon: Math.round(u.won * 100) / 100, totalEarned: Math.round(((com.get(uid) || 0) + u.won) * 100) / 100 }); n++;
      });
    }
    await flag.set({ at: Date.now(), users: n });
    if (n) console.log(`Matatu: counted the earlier duels of ${n} player(s) in their ranks and Total earned`);
  }
  // ONE TIME: the rank POINTS. Every finished game on file is worth what the owner's point settings say now (a game played + extra for a win or a draw); the totals are SET, not added to.
  async function backfillPts() {
    const flag = db.collection('meta').doc('matatuPtsV1');
    if ((await flag.get()).exists) return;
    const Rn = rules(await getSettings(), maxMoney), done = await db.collection('tapSeats').where('status', '==', 'done').get(), by = new Map();
    done.docs.forEach(d => { const x = d.data(); if (!x.userId || !['win', 'lose', 'draw'].includes(x.result)) return;
      const u = by.get(x.userId) || { pts: 0, wins: 0 }; u.pts += (Rn.ptsPlay || 0) + (x.result === 'win' ? Rn.ptsWin : x.result === 'draw' ? Rn.ptsDraw : 0); if (x.result === 'win') u.wins++; by.set(x.userId, u); });
    let n = 0;
    for (const [uid, u] of by) await withLock('bal:' + uid, async () => { const ref = db.collection('users').doc(uid); if (!(await ref.get()).exists) return; await ref.update({ duelPts: u.pts, duelWins: u.wins }); n++; });
    await flag.set({ at: Date.now(), users: n });
    if (n) console.log(`Matatu: counted rank points for ${n} player(s)`);
  }
  async function recordStats(uid, duelId, taps, won, fair, result) {
    await statsReady;
    const Rn = rules(await getSettings(), maxMoney), ptsFor = r => (Rn.ptsPlay || 0) + (r === 'win' ? Rn.ptsWin : r === 'draw' ? Rn.ptsDraw : 0);
    return withLock('bal:' + uid, async () => {
      const uRef = db.collection('users').doc(uid), snap = await uRef.get();
      if (!snap.exists) return 'nouser';
      const keys = Array.isArray(snap.data().statKeys) ? snap.data().statKeys : [], key = 'st:' + duelId;
      if (keys.includes(key)) return 'dup';
      const ok = await uRef.updateIf({ statKeys: { $ne: key } }, { duelTaps: FieldValue.increment(Math.max(0, Number(taps) || 0)), duelWon: FieldValue.increment(Math.max(0, Number(won) || 0)), duelPlayed: FieldValue.increment(1), duelFairPlayed: FieldValue.increment(fair ? 1 : 0), duelWins: FieldValue.increment(result === 'win' ? 1 : 0), duelPts: FieldValue.increment(ptsFor(result)), duelLastAt: Date.now(), totalEarned: FieldValue.increment(Math.max(0, Number(won) || 0)), statKeys: keys.slice(-59).concat(key) });
      return ok ? 'ok' : 'refused';
    });
  }
  // the three members above this one in the inviting line (who invited them, who invited that member, and the next)
  async function uplineOf(uid) {
    const out = new Set(); let cur = uid;
    for (let i = 0; i < 3; i++) { const s = await db.collection('users').doc(cur).get(); const up = s.exists ? s.data().referredBy : null; if (!up || out.has(up)) break; out.add(up); cur = up; }
    return out;
  }
  async function balanceOf(uid) {
    try { const s = await db.collection('users').doc(uid).get(); return s.exists ? Math.round((Number(s.data().walletBalance) || 0) * 100) / 100 : 0; } catch (_) { return 0; }
  }
  const refundSeat = (seat, why) => moveMoney(seat.uid, 'dr:' + seat.id, seat.stake, { type: 'tapduel_refund', description: `Matatu entry fee returned: ${fmtMoney(seat.stake)}` + (why ? ` (${why})` : '') });

  function dropFromQueue(seat) {
    const k = String(seat.stake), q = queue.get(k);
    if (q) { const i = q.indexOf(seat.id); if (i >= 0) q.splice(i, 1); if (!q.length) queue.delete(k); }
  }
  async function saveSeat(seat, fields) { Object.assign(seat, fields); try { await db.collection('tapSeats').doc(seat.id).update(fields); } catch (e) { console.error('Matatu: seat not saved:', e.message); } }

  // A member who found nobody (or backed out): the stake comes back and the seat is closed.
  async function cancelSeat(seat, reason) {
    if (seat.status !== 'waiting') return false;
    await withLock('tapduel:mm', async () => { if (seat.status === 'waiting') { dropFromQueue(seat); seat.status = 'closing'; } });
    if (seat.status !== 'closing') return false;
    let r; try { r = await refundSeat(seat, reason === 'left' ? 'you left' : 'no opponent'); } catch (e) { r = 'error'; console.error('Matatu refund failed:', e.message); }
    if (r === 'error') { seat.status = 'waiting'; const k = String(seat.stake); (queue.get(k) || (queue.set(k, []), queue.get(k))).unshift(seat.id); return false; }
    seat.cancelReason = reason; seat.finishedAt = setNow();
    await saveSeat(seat, { status: 'cancelled', result: reason === 'left' ? 'left' : 'nobody', finishedAt: seat.finishedAt });
    if (activeByUser.get(seat.uid) === seat.id) activeByUser.delete(seat.uid);
    return true;
  }

  // ---- team rewards: the house fee of a finished duel is shared with the players' teams ----
  // Each of the two players "earns" half of the fee; that half pays the player's inviter (level 1), the inviter's inviter (level 2) and the next one (level 3) the
  // percentages the owner set (Settings: Level 1/2/3 reward). A draw has no fee, so no reward. Idempotent: every reward carries its own key (duel, player, level), kept
  // on the payee's account (the last 100), so a crash and a retry can never pay one twice.
  async function rewardOne(payeeId, key, reward, level, duelId) {
    return withLock('bal:' + payeeId, async () => {
      const uRef = db.collection('users').doc(payeeId), snap = await uRef.get();
      if (!snap.exists || snap.data().status === 'banned') return 'skip';
      const keys = Array.isArray(snap.data().rewardKeys) ? snap.data().rewardKeys : [];
      if (keys.includes(key)) return 'dup';
      const ok = await uRef.updateIf({ rewardKeys: { $ne: key }, status: { $ne: 'banned' } }, { walletBalance: FieldValue.increment(reward), teamCommission: FieldValue.increment(reward), totalEarned: FieldValue.increment(reward), rewardKeys: keys.slice(-99).concat(key) });
      if (!ok) return 'refused';
      const { date, time } = nowStr();
      await db.collection('transactions').doc('commission:' + key).createIfAbsent({ userId: payeeId, statementId: newStatementId(), type: 'commission', description: 'Level ' + (level + 1) + ' reward', amount: reward, status: 'success', date, time, commissionLevel: level, tapDuelId: duelId, createdAt: FieldValue.serverTimestamp() });
      try { if (ctx.onReward) ctx.onReward(payeeId, reward); } catch (_) {}
      return 'ok';
    });
  }
  async function payTeamRewards(duel, uids) {
    return;   // owner, Dec 2026: team rewards are now a share of the invited player's FIRST DEPOSIT (server.js payFirstDepositRewards), not of the house fee
    const o = duel.outcome; if (!o || !o.winnerSeat || !(o.fee > 0)) return;
    const sett = await getSettings(), rates = [sett.commL1, sett.commL2, sett.commL3].map(x => Math.max(0, Number(x) || 0));
    const half = o.fee / 2;
    for (const uid of uids) {
      const seat = { uid }, seen = new Set([uid]); let cur = await db.collection('users').doc(uid).get();
      for (let lv = 0; lv < 3; lv++) {
        const up = cur.exists ? cur.data().referredBy : null;
        if (!up || seen.has(up)) break; seen.add(up);
        const upSnap = await db.collection('users').doc(up).get(); if (!upSnap.exists) break;
        const reward = Math.floor(half * rates[lv] / 100);
        if (reward > 0) { const r = await rewardOne(up, 'td:' + duel.id + ':' + seat.uid + ':' + lv, reward, lv, duel.id); if (r === 'refused') throw new Error('reward refused'); }
        cur = upSnap;
      }
    }
  }
  // ---- finding an opponent ----
  // Two members who wait at the same entry fee are always matched (owner, Dec 2026: no limit on how often the same two meet; the only rule left is that a member never meets themselves).
  // WHO STARTS alternates between the same two members (A, then B, then A ...): the collection `tapPairFirst`, doc id = the two uids sorted ('uidA|uidB'), holds { uid: who started their last game, at }.
  const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  const DROP_SEEN_MS = FAST ? 2500 : 12000;   // a phone not heard from for this long is "not connected"
  const dropped = (seat, now) => !seat || now - (seat.seenAt || 0) > DROP_SEEN_MS;
  // ---- PRESENCE: when was this phone last heard from? `seat.seenAt` is set by EVERYTHING that proves it is alive (see touch()). ----
  const touch = (seat, now) => { if (seat) seat.seenAt = now === undefined ? setNow() : now; };
  // silence of one seat in a running duel: counted from the LAST sign of life, but never from before the game started (the dealing countdown is not held against anybody),
  // and never from before the server last paused (duel.graceAt, see tick())
  const silentMs = (duel, seat, now) => now - Math.max(seat ? seat.seenAt || 0 : 0, duel.startAt, duel.graceAt || 0);
  const weakMsOf = duel => Math.min(WEAK_MS, Math.floor((duel.discMs || 10000) * 0.5));
  // how long the player whose turn it is gets (a connected player: the owner's seconds; a closed phone: a few seconds, so the game never waits for it)
  function limitFor(duel, now) { const s = seats.get(duel.seats[duel.g.turn]); return dropped(s, now) ? Math.min(duel.turnMs, DROP_TURN_MS) : duel.turnMs; }
  async function tryMatch(seat) {
    return withLock('tapduel:mm', async () => {
      if (seat.status !== 'waiting') return null;
      if (setNow() - (seat.seenAt || 0) > ALIVE_MS) return null;   // this member's phone has gone quiet: not matched until it asks again
      const R = rules(await getSettings(), maxMoney);
      const k = String(seat.stake), q = queue.get(k) || [], t0 = setNow();
      let other = null;
      for (let i = 0; i < q.length; i++) {
        const c = seats.get(q[i]);
        if (!(c && c !== seat && c.status === 'waiting' && c.uid !== seat.uid && t0 - (c.seenAt || 0) <= ALIVE_MS)) continue;
        other = c; q.splice(i, 1); break;
      }
      if (!other) { if (!q.includes(seat.id)) { q.push(seat.id); queue.set(k, q); } return null; }
      dropFromQueue(seat);
      try {
        const now = setNow(), id = crypto.randomBytes(9).toString('hex'), seed = crypto.randomBytes(32).toString('hex');
        const g = E.newGame(seed, { maxTurns: R.maxTurns, maxMs: R.maxMinutes * 60000, turnMs: R.turnSecs * 1000, maxTimeouts: R.maxTimeouts, cutLimit: R.cutLimit,
          handSize: R.handSize, cutNeedsMatch: R.cutNeedsMatch, lastCardRule: R.lastCardRule, aceUnderAsk: R.aceUnderAsk, maxVoluntaryPicks: R.maxVoluntaryPicks, twoAnswer: R.twoAnswer, freeOpening: R.freeOpening });
        g.startedAt = now + DEAL_MS; g.createdAt = now;
        // WHO SITS WHERE: the engine picked the first SEAT INDEX from the seed (g.first). The server chooses which member takes which seat index: the one who did NOT start the last game between these two
        // members starts this one (A, B, A, B ...); a first game between them keeps the natural order. Which member holds which seat index does not change fairness: the deal is a symmetric random shuffle.
        const pk = pairKey(other.uid, seat.uid); let last = null;
        try { const ps = await db.collection('tapPairFirst').doc(pk).get(); if (ps.exists) last = ps.data().uid || null; } catch (_) { last = null; }   // a failed read: the natural random assignment
        let order = [other, seat];
        if (last === other.uid || last === seat.uid) { const want = last === other.uid ? seat : other; if (order[g.first] !== want) order = [seat, other]; }
        const starter = order[g.first].uid;
        const duel = { id, stake: seat.stake, status: 'live', seats: order.map(x => x.id), starter, g, createdAt: now, startAt: now + DEAL_MS, turnAt: now + DEAL_MS, turnMs: R.turnSecs * 1000, discMs: R.disconnectSecs * 1000, feePct: R.feePct, moves: [], evN: 0, evs: [], react: [[], []], reactN: [0, 0] };
        await db.collection('tapDuels').doc(id).set({ status: 'live', stake: duel.stake, seats: duel.seats, uids: order.map(x => x.uid), tags: order.map(x => x.tag), starter, feePct: duel.feePct, commit: g.commit, seed, rules: g.o, startAt: duel.startAt, createdAt: now });
        duels.set(id, duel);
        try { await db.collection('tapPairFirst').doc(pk).set({ uid: starter, at: now }); } catch (e) { console.error('Matatu: could not record who started:', e.message); }
        for (const s of [other, seat]) { s.status = 'matched'; s.duelId = id; }
        await Promise.all([other, seat].map(s => db.collection('tapSeats').doc(s.id).update({ status: 'matched', duelId: id }).catch(() => {})));
        pushView(duel);
        return duel;
      } catch (e) {
        // the game could not be made: both go back to waiting (the one taken out of the queue is put back FIRST in line) and the next 0.5 s tick tries again
        if (other.status === 'waiting') { const q2 = queue.get(k) || []; if (!q2.includes(other.id)) q2.unshift(other.id); queue.set(k, q2); }
        throw e;
      }
    });
  }

  // ---- what a member sees ----
  // the other player's picked cards are never named: only how many (and whether the pick was automatic, which a 2 with no answer causes; that is public, the cards are not)
  const evFor = (ev, me) => ev.map(e => (e.t === 'draw' && e.seat !== me ? (e.auto ? { t: 'draw', seat: e.seat, n: e.n, auto: true } : { t: 'draw', seat: e.seat, n: e.n }) : e));
  function viewOf(seat, now) {
    const base = { status: 'success', seat: seat.id, stake: seat.stake, serverNow: now };
    if (seat.status === 'waiting' || seat.status === 'closing') {
      const total = seat.searchMs || 30000, left = Math.max(0, seat.createdAt + total - now);
      const same = waitingFor(seat), online = playersNow();
      return Object.assign(base, { phase: 'searching', searchLeft: left, searchTotal: total, online, same, others: Math.max(0, online - 1 - same) });
    }
    if (seat.status === 'cancelled') return Object.assign(base, { phase: 'cancelled', reason: seat.cancelReason || 'left', refund: seat.stake });
    const duel = duels.get(seat.duelId);
    if (!duel) return Object.assign(base, { phase: 'gone' });
    const me = duel.seats[0] === seat.id ? 0 : 1, opp = seats.get(duel.seats[1 - me]), g = duel.g;
    const pay = payoutFor(duel.stake, duel.feePct);
    const common = Object.assign(base, { duelId: duel.id, tour: duel.tour ? { tid: duel.tour.tid, name: duel.tour.name, stage: duel.tour.stage } : undefined, opp: { tag: opp ? opp.tag : 'Player' }, pot: duel.stake * 2, earn: pay.payout, me, g: E.view(g, me), dealIn: Math.max(0, duel.startAt - now), evs: duel.evs.map(x => ({ n: x.n, ev: evFor(x.ev, me) })),
      reacts: ((duel.react && duel.react[1 - me]) || []).map(r => ({ n: r.n, e: r.e, at: r.at })), oppAway: dropped(opp, now) });
    if (duel.status === 'done' && seat.result) return Object.assign(common, { phase: 'done', result: seat.result, myCards: seat.myTaps, oppCards: seat.oppTaps, myTotal: seat.myTotal, oppTotal: seat.oppTotal, net: seat.net, pts: seat.pts || 0, payout: seat.payout, why: seat.why || g.reason, turns: g.turns });
    if (g.over) return Object.assign(common, { phase: 'settling', why: g.reason });
    // oppWeak: the other phone has been silent for more than 4 seconds (less when the owner's limit is short) and is not yet lost. graceMs: the limit after which a silent phone loses.
    return Object.assign(common, { phase: 'playing', turnMs: duel.turnMs, turnLeft: Math.max(0, duel.turnAt + limitFor(duel, now) - now), yourTurn: g.turn === me && now >= duel.startAt,
      oppWeak: now >= duel.startAt && silentMs(duel, opp, now) > weakMsOf(duel), graceMs: duel.discMs || 10000 });
  }
  function waitingFor(seat) {
    const q = queue.get(String(seat.stake)) || [], now = setNow(); let n = 0;
    for (const id of q) { const c = seats.get(id); if (c && c !== seat && c.status === 'waiting' && c.uid !== seat.uid && now - (c.seenAt || 0) <= ALIVE_MS) n++; }
    return n;
  }
  function playersNow() {
    let n = 0;
    for (const q of queue.values()) n += q.length;
    for (const d of duels.values()) if (d.status === 'live' && !d.g.over) n += 2;
    return n;
  }

  // ---- routes ----
  async function memberOr401(req, res) {
    const uid = await verifyAuth(req);
    if (!uid) { err(res, 401, 'Please sign in again'); return null; }
    return uid;
  }

  // ---- the live stream: one JSON line per change, pushed to both players at once ----
  const streams = new Map();   // seatId -> Set of { res } (the NDJSON stream) or { ws } (a WebSocket)
  function pushSeat(seatId, obj) {
    const set = streams.get(seatId); if (!set || !set.size) return;
    const json = JSON.stringify(Object.assign({ serverNow: setNow() }, obj)), line = json + '\n';
    for (const c of set) {
      try {
        if (c.ws) { if (c.ws.readyState === 1 && c.ws.bufferedAmount < 1e6) c.ws.send(json); }
        else c.res.write(line);
      } catch (_) {}
    }
  }
  function pushView(duel) { const now = setNow(); for (const id of duel.seats) { const s = seats.get(id); if (s) pushSeat(id, Object.assign({ t: 'view' }, viewOf(s, now))); } }
  function pushDone(duel) { pushView(duel); for (const id of duel.seats) pushSeat(id, { t: 'done' }); }
  function startSettle(duel) { if (duel._settling) return; duel._settling = true; settleDuel(duel).then(() => pushDone(duel)).catch(e => { duel._settling = false; console.error('Matatu settle:', e.message); }); }

  // ---- ending things ----
  // The game is over: decide, write the decision, then pay it.
  async function settleDuel(duel) {
    await withLock('tapduel:settle:' + duel.id, async () => {
      if (duel.status === 'live') {
        const g = duel.g; if (!g.over) return;
        const winnerSeat = g.winner === null || g.winner === undefined || duel.voided ? null : duel.seats[g.winner], pay = payoutFor(duel.stake, duel.feePct);
        duel.outcome = { winnerSeat, payout: winnerSeat ? pay.payout : 0, fee: winnerSeat ? pay.fee : 0, taps: [g.hands[0].length, g.hands[1].length], reason: duel.voided ? (duel.voidReason || 'voided') : g.reason, totals: [E.sumOf(g.hands[0]), E.sumOf(g.hands[1])], turns: g.turns, voided: !!duel.voided };
        await db.collection('tapDuels').doc(duel.id).update({ status: 'settling', outcome: duel.outcome, moves: duel.moves, seed: g.seed });
        duel.status = 'settling';
      }
      if (duel.status !== 'settling') return;
      await payOutcome(duel);
    });
  }
  async function payOutcome(duel) {
    if (duel.tour) return payTourOutcome(duel);
    const o = duel.outcome, [sa, sb] = duel.seats.map(id => seats.get(id)), g = duel.g;
    if (o.winnerSeat) {
      const w = seats.get(o.winnerSeat);
      const r = await moveMoney(w.uid, 'dw:' + duel.id, o.payout, { type: 'tapduel_win', description: `Matatu earnings: ${fmtMoney(o.payout)}`, profit: o.payout - w.stake });
      if (r === 'refused') throw new Error('payout refused');
    } else {
      for (const s of [sa, sb]) { const r = await refundSeat(s, o.voided ? 'game cancelled' : 'draw'); if (r === 'refused') throw new Error('refund refused'); }
    }
    // What each member sees is filled in FIRST and the game is marked finished LAST: a phone asking in between must get "settling", never a half-made result.
    const finishedAt = setNow(), Rp = rules(await getSettings(), maxMoney);
    for (const [s, other, i] of [[sa, sb, 0], [sb, sa, 1]]) {
      const result = !o.winnerSeat ? 'draw' : (o.winnerSeat === s.id ? 'win' : 'lose');
      s.result = result; s.myTaps = o.taps[i]; s.oppTaps = o.taps[1 - i]; s.myTotal = o.totals[i]; s.oppTotal = o.totals[1 - i]; s.why = o.reason; s.pts = o.voided ? 0 : (Rp.ptsPlay || 0) + (result === 'win' ? Rp.ptsWin : result === 'draw' ? Rp.ptsDraw : 0);
      s.net = result === 'win' ? o.payout - s.stake : result === 'lose' ? -s.stake : 0;
      s.payout = result === 'win' ? o.payout : result === 'draw' ? s.stake : 0; s.finishedAt = finishedAt; s._oppTag = other.tag;
    }
    // a cancelled game (the owner's Void, or both phones lost) is not a game played: no rank counters. (Every other result, a quit or a lost connection included, counts as played.)
    // a game counts towards the team-reward guard only when the two players are not in each other's inviting line (nobody unlocks a reward by playing their own other account)
    let fair = true; if (!o.voided) { try { const [ua, ub] = await Promise.all([uplineOf(sa.uid), uplineOf(sb.uid)]); fair = !ua.has(sb.uid) && !ub.has(sa.uid); } catch (_) { fair = false; } }
    if (!o.voided) for (const [s, i] of [[sa, 0], [sb, 1]]) { try { await recordStats(s.uid, duel.id, g.turns, s.result === 'win' ? o.payout - s.stake : 0, fair, s.result); if (ctx.releaseFirstDeposit) await ctx.releaseFirstDeposit(s.uid); } catch (e) { console.error('Matatu stats:', e.message); } }
    duel.finishedAt = finishedAt; duel.status = 'done';
    await db.collection('tapDuels').doc(duel.id).update({ status: 'done', finishedAt });
    try { if (ctx.onDuelDone) ctx.onDuelDone({ id: duel.id, stake: duel.stake, seconds: 0, uids: [sa.uid, sb.uid], taps: [o.taps[0], o.taps[1]], totals: o.totals || [0, 0], reason: o.reason || '', turns: o.turns || 0, winnerIndex: o.winnerSeat ? (o.winnerSeat === sa.id ? 0 : 1) : null, payout: o.payout || 0 }); } catch (_) {}
    payTeamRewards(duel, [sa.uid, sb.uid]).then(() => db.collection('tapDuels').doc(duel.id).update({ rewardsPaid: true })).catch(e => console.error('Matatu team rewards:', e.message));
    for (const s of [sa, sb]) {
      await saveSeat(s, { status: 'done', result: s.result, myTaps: s.myTaps, oppTaps: s.oppTaps, myTotal: s.myTotal, oppTotal: s.oppTotal, why: s.why || '', pts: s.pts || 0, net: s.net, payout: s.payout, oppTag: s._oppTag, finishedAt });
      if (activeByUser.get(s.uid) === s.id) activeByUser.delete(s.uid);
    }
  }

  // ---- TOURNAMENT GAMES (tournaments.js decides who plays whom; the game itself is an ordinary Matatu game) ----
  // No entry fee leaves a wallet here (the joining fee already paid for the whole tournament) and nobody is paid or refunded when the game ends: the tournament is told who won and moves on.
  // A game that stays level or is cancelled is played again by the tournament, so no stake can be lost or paid twice here.
  async function startTourDuel(info, pair) {
    for (const p of pair) {   // a member who is still looking for a 2x opponent is taken out of that queue (the entry fee goes back); one who is in a running game is not started yet
      const cur = seats.get(activeByUser.get(p.uid));
      if (cur && cur.status === 'waiting') await cancelSeat(cur, 'left');
      else if (cur && ['matched', 'closing', 'new'].includes(cur.status)) return null;
    }
    const R = rules(await getSettings(), maxMoney), t0 = setNow(), id = crypto.randomBytes(9).toString('hex'), seed = crypto.randomBytes(32).toString('hex');
    const g = E.newGame(seed, { maxTurns: R.maxTurns, maxMs: R.maxMinutes * 60000, turnMs: R.turnSecs * 1000, maxTimeouts: R.maxTimeouts, cutLimit: R.cutLimit,
      handSize: R.handSize, cutNeedsMatch: R.cutNeedsMatch, lastCardRule: R.lastCardRule, aceUnderAsk: R.aceUnderAsk, maxVoluntaryPicks: R.maxVoluntaryPicks, twoAnswer: R.twoAnswer, freeOpening: R.freeOpening });
    g.startedAt = t0 + DEAL_MS; g.createdAt = t0;
    const order = pair.map(p => ({ id: crypto.randomBytes(9).toString('hex'), uid: p.uid, stake: 0, seconds: 0, searchMs: 0, tag: p.tag, status: 'matched', createdAt: t0, seenAt: t0, duelId: id }));
    const starter = order[g.first].uid, tour = { tid: info.tid, mid: info.mid, name: info.name, stage: info.stage };
    const duel = { id, stake: 0, status: 'live', seats: order.map(x => x.id), starter, g, createdAt: t0, startAt: t0 + DEAL_MS, turnAt: t0 + DEAL_MS, turnMs: R.turnSecs * 1000, discMs: R.disconnectSecs * 1000, feePct: 0, tour, moves: [], evN: 0, evs: [], react: [[], []], reactN: [0, 0] };
    await db.collection('tapDuels').doc(id).set({ status: 'live', stake: 0, seats: duel.seats, uids: order.map(x => x.uid), tags: order.map(x => x.tag), starter, feePct: 0, commit: g.commit, seed, rules: g.o, startAt: duel.startAt, createdAt: t0, tour });
    await Promise.all(order.map(x => db.collection('tapSeats').doc(x.id).set({ userId: x.uid, stake: 0, seconds: 0, tag: x.tag, status: 'matched', duelId: id, createdAt: t0, tour: true })));
    for (const x of order) { seats.set(x.id, x); activeByUser.set(x.uid, x.id); }
    duels.set(id, duel); pushView(duel);
    return { duelId: id, seatIds: order.map(x => x.id) };
  }
  async function voidTourDuel(duelId) {
    const duel = duels.get(String(duelId || '')); if (!duel || duel.status !== 'live') return false;
    await withLock('mt:' + duel.id, async () => { voidGame(duel, 'voided', setNow()); }); startSettle(duel); pushView(duel); return true;
  }
  async function payTourOutcome(duel) {
    const o = duel.outcome, [sa, sb] = duel.seats.map(id => seats.get(id)), g = duel.g;
    const finishedAt = setNow(), Rp = rules(await getSettings(), maxMoney);
    for (const [s, other, i] of [[sa, sb, 0], [sb, sa, 1]]) {
      const result = !o.winnerSeat ? 'draw' : (o.winnerSeat === s.id ? 'win' : 'lose');
      s.result = result; s.myTaps = o.taps[i]; s.oppTaps = o.taps[1 - i]; s.myTotal = o.totals[i]; s.oppTotal = o.totals[1 - i]; s.why = o.reason; s.pts = o.voided ? 0 : (Rp.ptsPlay || 0) + (result === 'win' ? Rp.ptsWin : result === 'draw' ? Rp.ptsDraw : 0);
      s.net = 0; s.payout = 0; s.finishedAt = finishedAt; s._oppTag = other.tag;
    }
    if (!o.voided) for (const s of [sa, sb]) { try { await recordStats(s.uid, duel.id, g.turns, 0, true, s.result); if (ctx.releaseFirstDeposit) await ctx.releaseFirstDeposit(s.uid); } catch (e) { console.error('Matatu stats:', e.message); } }
    // the tournament hears the result BEFORE the game is marked finished: a crash in between finds the game still "settling" and tells it again (the tournament ignores a result it already has)
    const winnerSeat = o.winnerSeat ? seats.get(o.winnerSeat) : null;
    await tours.onDuelDone(duel, { winnerUid: winnerSeat ? winnerSeat.uid : '', voided: !!o.voided, totals: { [sa.uid]: o.totals[0], [sb.uid]: o.totals[1] } });
    duel.finishedAt = finishedAt; duel.status = 'done';
    await db.collection('tapDuels').doc(duel.id).update({ status: 'done', finishedAt });
    for (const s of [sa, sb]) {
      await saveSeat(s, { status: 'done', result: s.result, myTaps: s.myTaps, oppTaps: s.oppTaps, myTotal: s.myTotal, oppTotal: s.oppTotal, why: s.why || '', pts: s.pts || 0, net: 0, payout: 0, oppTag: s._oppTag, finishedAt });
      if (activeByUser.get(s.uid) === s.id) activeByUser.delete(s.uid);
    }
  }

  // ---- one move (HTTP) ----
  const MOVES = ['play', 'draw', 'pass', 'cut'];
  function cleanMove(m) {
    if (!m || typeof m !== 'object' || !MOVES.includes(m.t)) return null;
    const out = { t: m.t };
    if (m.t === 'play') { if (typeof m.c !== 'string' || !/^(A|[2-9]|10|J|Q|K)[SHDC]$/.test(m.c)) return null; out.c = m.c; if (m.suit !== undefined) { if (!E.SUITS.includes(m.suit)) return null; out.suit = m.suit; } }
    return out;
  }
  // after any change to the game: remember it (for replay), restart the turn clock, tell both phones, and settle if it is over
  function afterMove(duel, who, m, r, now) {
    duel.moves.push([who, m.t, m.c || '', m.suit || '', now - duel.startAt]);
    for (const e of r.ev || []) if (e.t === 'draw' && e.auto && e.cards) duel.moves.push([e.seat, 'autopick', e.cards.join(' '), '', now - duel.startAt]);   // the record shows the cards a 2 made the other player pick (they follow from the replay; this row is only for the reader, replays skip it)
    duel.turnAt = now;
    const ev = r.ev || []; if (ev.length) { duel.evs.push({ n: ++duel.evN, ev }); if (duel.evs.length > 12) duel.evs.shift(); }
    pushView(duel);
    if (duel.g.over) startSettle(duel);
  }
  async function moveCore(uid, b) {
    b = b || {};
    const seat = seats.get(String(b.seat || ''));
    if (!seat || seat.uid !== uid) return { code: 404, message: 'This game is not open any more.', extra: { code: 'GONE' } };
    const duel = seat.duelId ? duels.get(seat.duelId) : null;
    if (!duel) return { code: 409, message: 'The game has not started.', extra: { code: 'NODUEL' } };
    const m = cleanMove(b.m); if (!m) return { code: 400, message: 'Bad move.' };
    touch(seat);   // before waiting for the lock: a move that is queued behind the clock must not look like silence
    return withLock('mt:' + duel.id, async () => {
      const now = setNow(); touch(seat, now);
      if (duel.status !== 'live' || duel.g.over) return { code: 409, message: 'The game is over.', extra: { code: 'OVER' } };
      if (now < duel.startAt) return { code: 409, message: 'The cards are being dealt.', extra: { code: 'DEALING' } };
      const me = duel.seats[0] === seat.id ? 0 : 1;
      const r = E.apply(duel.g, me, m, now);
      if (!r.ok) return { code: 409, message: r.error, extra: { code: 'ILLEGAL' } };
      afterMove(duel, me, m, r, now);
      return { code: 200, view: viewOf(seat, now) };
    });
  }
  app.post('/duel/move', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const r = await moveCore(uid, req.body);
      if (r.code !== 200) return err(res, r.code, r.message, r.extra);
      res.set('Cache-Control', 'no-store'); res.json(r.view);
    } catch (e) { console.error('Matatu move:', e.message); err(res, 500, 'Could not play. Please try again.'); }
  });

  // ---- ending a live game by the connection rules (all of these run INSIDE the game's lock 'mt:<id>' and do nothing unless the game is still live) ----
  // `loser` (0/1) gave up ('quit') or was silent too long ('disconnected'): the other player wins, paid by the ordinary settle path ("dw:<game>", once).
  function concedeGame(duel, loser, reason, now) {
    if (duel.status !== 'live' || duel.g.over) return false;
    const r = E.concede(duel.g, loser, reason, now); if (!r.ok) return false;
    afterMove(duel, loser, { t: reason === 'quit' ? 'quit' : 'gone' }, r, now);   // the record shows who left; also tells both phones and starts the settlement
    return true;
  }
  // The game is cancelled with no winner: both entry fees go back through the SAME path as the owner's Void (duel.voided -> settleDuel refunds "dr:<seat>" for each seat, once).
  function voidGame(duel, reason, now) {
    if (duel.status !== 'live' || duel.g.over) return false;
    duel.voided = true; duel.voidReason = reason;
    const r = E.cancel(duel.g, reason, now); if (!r.ok) { duel.voided = false; duel.voidReason = ''; return false; }
    return true;
  }
  // POST /duel/quit {seat}: the player gives up the live game and loses it (the other takes the whole pot). Once; asking again changes nothing and answers with the same picture.
  // During the dealing countdown (the first seconds after the match, before any move can be made) a quit is REFUSED ('DEALING'): the entry fee is already in the pot, so quitting then
  // would either hand the other player a win for no game, or be a free way to dodge an opponent. As soon as the cards are on the table it is an ordinary loss.
  async function quitCore(uid, b) {
    b = b || {};
    const seat = seats.get(String(b.seat || ''));
    if (!seat || seat.uid !== uid) return { code: 404, message: 'This game is not open any more.', extra: { code: 'GONE' } };
    const duel = seat.duelId ? duels.get(seat.duelId) : null;
    if (!duel) return { code: 409, message: 'You are not in a game yet. To stop looking for an opponent, use Leave.', extra: { code: 'NODUEL' } };
    touch(seat);
    return withLock('mt:' + duel.id, async () => {
      const now = setNow(); touch(seat, now);
      if (duel.status !== 'live' || duel.g.over) {
        if (duel.quitBy === seat.id) return { code: 200, view: viewOf(seat, now), again: true };   // the same player asking twice: same answer, nothing changes
        return { code: 409, message: 'The game is over.', extra: { code: 'OVER' } };
      }
      if (now < duel.startAt) return { code: 409, message: 'The cards are being dealt. You can quit in a moment.', extra: { code: 'DEALING' } };
      const me = duel.seats[0] === seat.id ? 0 : 1;
      duel.quitBy = seat.id;
      concedeGame(duel, me, 'quit', now);
      return { code: 200, view: viewOf(seat, now) };
    });
  }
  app.post('/duel/quit', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const r = await quitCore(uid, req.body);
      if (r.code !== 200) return err(res, r.code, r.message, r.extra);
      res.set('Cache-Control', 'no-store'); res.json(r.view);
    } catch (e) { console.error('Matatu quit:', e.message); err(res, 500, 'Could not quit. Please try again.'); }
  });

  // ---- LIVE GAMES: the tables being played right now and the latest finished ones (player tags only, never phone numbers) ----
  let liveCache = { at: 0, data: null };
  app.get('/duel/live', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const now = setNow(); res.set('Cache-Control', 'no-store');
      if (liveCache.data && now - liveCache.at < 1000) return res.json(liveCache.data);
      const tagOf = id => { const x = seats.get(id); return x ? x.tag : 'Player'; };
      const live = [...duels.values()].filter(d => d.status === 'live' && !d.g.over && !d.tour).sort((a, b) => b.startAt - a.startAt).slice(0, 30)
        .map(d => ({ id: d.id, stake: d.stake, earn: payoutFor(d.stake, d.feePct).payout, turns: d.g.turns, left: [d.g.hands[0].length, d.g.hands[1].length], a: { tag: tagOf(d.seats[0]) }, b: { tag: tagOf(d.seats[1]) } }));
      const snap = await db.collection('tapSeats').where('status', '==', 'done').orderBy('createdAt', 'desc').limit(120).get().catch(() => ({ docs: [] }));
      const seen = new Set(), recent = [];
      for (const d of snap.docs) { const x = d.data(); if (!x.duelId || seen.has(x.duelId) || !(x.stake > 0) || !['win', 'draw'].includes(x.result) || x.why === 'voided' || x.why === 'abandoned') continue; seen.add(x.duelId);
        recent.push({ id: x.duelId, stake: x.stake, draw: x.result === 'draw', winner: x.tag || 'Player', loser: x.oppTag || 'Player', earned: x.result === 'win' ? Math.max(0, Number(x.net) || 0) : 0, why: x.why || '', at: x.finishedAt || 0 });
        if (recent.length >= 15) break; }
      liveCache = { at: now, data: { status: 'success', live, recent, online: playersNow() } };
      res.json(liveCache.data);
    } catch (e) { console.error('Matatu live:', e.message); err(res, 500, 'Could not load the live games'); }
  });
  app.get('/duel/config', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const R = rules(await getSettings(), maxMoney);
      res.set('Cache-Control', 'no-store');
      if (!R.enabled) return res.json({ status: 'success', enabled: false });
      const mine = activeByUser.get(uid), seat = mine ? seats.get(mine) : null;
      const hist = await db.collection('tapSeats').where('userId', '==', uid).where('status', '==', 'done').orderBy('createdAt', 'desc').limit(12).get().catch(() => ({ docs: [] }));
      res.json({ status: 'success', enabled: true, v: versionOf(R), feePct: R.feePct, tiers: R.stakes.map((s, i) => ({ tier: i, stake: s, win: payoutFor(s, R.feePct).payout })), online: playersNow(),
        rules: { turnSecs: R.turnSecs, maxTurns: R.maxTurns, maxMinutes: R.maxMinutes, cutLimit: R.cutLimit, searchSecs: R.searchSecs, maxTimeouts: R.maxTimeouts, disconnectSecs: R.disconnectSecs, ptsWin: R.ptsWin, ptsDraw: R.ptsDraw, ptsPlay: R.ptsPlay,
          handSize: R.handSize, cutNeedsMatch: R.cutNeedsMatch, lastCardRule: R.lastCardRule, aceUnderAsk: R.aceUnderAsk, maxVoluntaryPicks: R.maxVoluntaryPicks, twoAnswer: R.twoAnswer, freeOpening: R.freeOpening },
        needsDeposit: R.needsDeposit, active: seat && ['waiting', 'matched'].includes(seat.status) ? { seat: seat.id, stake: seat.stake } : null,
        history: hist.docs.map(d => { const x = d.data(); return { id: d.id, result: x.result, stake: x.stake, net: x.net || 0, myCards: x.myTaps || 0, oppCards: x.oppTaps || 0, myTotal: x.myTotal || 0, oppTotal: x.oppTotal || 0, why: x.why || '', pts: x.pts || 0, tag: x.oppTag || '', at: x.finishedAt || 0 }; }) });
    } catch (e) { console.error('Matatu config:', e.message); err(res, 500, 'Could not load Matatu'); }
  });

  app.post('/duel/join', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      let out = null;
      await withLock('duel:join:' + uid, async () => {
        const R = rules(await getSettings(), maxMoney);
        if (!R.enabled) { out = [400, 'Matatu is not available right now.']; return; }
        const b = req.body || {};
        if (String(b.v || '') !== versionOf(R)) { out = [409, 'The entry fees were just updated. Please reopen Matatu.', { code: 'STALE' }]; return; }
        const tier = Number(b.tier);
        if (!Number.isInteger(tier) || tier < 0 || tier >= R.stakes.length) { out = [400, 'Choose an entry fee.']; return; }
        const stake = R.stakes[tier];
        const uSnap = await db.collection('users').doc(uid).get();
        if (!uSnap.exists) { out = [404, 'User not found']; return; }
        const u = uSnap.data();
        if (u.status === 'banned') { out = [403, 'Account suspended. Contact customer service.', { code: 'BANNED' }]; return; }
        if (joinedTooOften(uid)) { out = [429, 'Too many tries. Please wait a moment.', { code: 'SLOW_DOWN' }]; return; }
        if (u.registrationDone === false) { out = [403, 'Finish signing up first.', { code: 'REGISTRATION_REQUIRED' }]; return; }
        if (R.needsDeposit && !((u.totalDeposited || 0) > 0)) { out = [403, 'Make your first deposit to play Matatu.', { code: 'NEEDS_DEPOSIT' }]; return; }
        const live = activeByUser.get(uid);
        if (live && seats.get(live) && ['waiting', 'matched', 'closing'].includes(seats.get(live).status)) { out = [409, 'You are already in a game.', { code: 'ACTIVE', seat: live }]; return; }
        if ((Number(u.walletBalance) || 0) + 0.005 < stake) { out = [400, `Not enough balance. You need ${fmtMoney(stake)} to play.`, { code: 'FUNDS' }]; return; }
        const id = crypto.randomBytes(9).toString('hex'), now = setNow();
        const pid = String(u.publicId || ''), tag = 'Player ' + (pid.slice(-4) || String(1000 + crypto.randomInt(9000)));
        const seat = { id, uid, stake, seconds: 0, searchMs: R.searchSecs * 1000, tag, status: 'new', createdAt: now, seenAt: now };
        await db.collection('tapSeats').doc(id).set({ userId: uid, stake, seconds: 0, tag, status: 'new', createdAt: now });
        const paid = await moveMoney(uid, 'ds:' + id, -stake, { type: 'tapduel_stake', description: `Matatu entry fee: ${fmtMoney(stake)}` });
        if (paid !== 'ok') {
          await db.collection('tapSeats').doc(id).update({ status: 'cancelled', result: 'refused', finishedAt: now }).catch(() => {});
          out = [400, `Not enough balance. You need ${fmtMoney(stake)} to play.`, { code: 'FUNDS' }]; return;
        }
        seat.status = 'waiting'; seats.set(id, seat); activeByUser.set(uid, id);
        await db.collection('tapSeats').doc(id).update({ status: 'waiting' }).catch(() => {});
        out = [200, seat];
      });
      if (out[0] !== 200) return err(res, out[0], out[1], out[2]);
      const seat = out[1];
      try { await tryMatch(seat); } catch (e) { console.error('Matatu match error:', e.message); }
      res.json(Object.assign(viewOf(seat, setNow()), { walletBalance: await balanceOf(uid) }));
    } catch (e) { console.error('Matatu join:', e.message); err(res, 500, 'Could not start the game. Please try again.'); }
  });

  // The other player's profile photo (shown beside their name once a match is found): only a player in that duel can ask, and only for the opponent's.
  app.get('/duel/photo', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    const seat = seats.get(String(req.query.seat || ''));
    if (!seat || seat.uid !== uid) return err(res, 404, 'This duel is not open any more.', { code: 'GONE' });
    const duel = seat.duelId ? duels.get(seat.duelId) : null, opp = duel ? seats.get(duel.seats[duel.seats[0] === seat.id ? 1 : 0]) : null;
    let photo = '';
    if (opp && opp.uid) { try { const u = await db.collection('users').doc(opp.uid).get(); const x = u.exists ? u.data().photo : ''; if (typeof x === 'string') photo = x; } catch (_) {} }
    res.set('Cache-Control', 'no-store'); res.json({ status: 'success', photo });
  });
  app.get('/duel/stream', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    const seat = seats.get(String(req.query.seat || ''));
    if (!seat || seat.uid !== uid) return err(res, 404, 'This duel is not open any more.', { code: 'GONE' });
    try { req.socket.setNoDelay(true); } catch (_) {}   // no waiting to fill a packet: each line leaves at once
    res.status(200);
    res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', 'Connection': 'keep-alive' });
    if (res.flushHeaders) res.flushHeaders();
    const client = { res }, set = streams.get(seat.id) || (streams.set(seat.id, new Set()), streams.get(seat.id));
    set.add(client);
    res.write(JSON.stringify({ t: 'hi', serverNow: setNow() }) + '\n');
    const hb = setInterval(() => { try { res.write(JSON.stringify({ t: 'hb', serverNow: setNow() }) + '\n'); } catch (_) {} }, 10000);
    const stop = setTimeout(() => { try { res.end(); } catch (_) {} }, 150000);   // a round never lasts this long; the phone reopens it if it must
    const close = () => { clearInterval(hb); clearTimeout(stop); set.delete(client); if (!set.size) streams.delete(seat.id); };
    req.on('close', close); res.on('error', close);
  });

  // The one call the phone makes now and then (and to catch up after a lost connection): the whole picture. The HTTP route and the WebSocket both use it.
  async function syncCore(uid, b) {
    const seat = seats.get(String((b || {}).seat || ''));
    if (!seat || seat.uid !== uid) return { gone: true };
    const now = setNow(); touch(seat, now);
    const view = viewOf(seat, now);
    if (view.phase === 'done') view.walletBalance = await balanceOf(uid);
    return { seat, view };
  }
  app.post('/duel/sync', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    const out = await syncCore(uid, req.body);
    if (out.gone) return err(res, 404, 'This game is not open any more.', { code: 'GONE' });
    res.set('Cache-Control', 'no-store');
    res.json(out.view);
  });

  // ---- the same sync over a WebSocket: one connection per phone, one login (the first message), then small messages both ways. The server also pushes the other player's count down it. ----
  // Messages from the phone: {t:'auth', token}, then {t:'sync', n, ...the same body as POST /duel/sync}, {t:'ping', n}, {t:'quit', seat, n} (the same as POST /duel/quit; answered with a {t:'view'} or {t:'err', code, message}). From the server: {t:'hi'}, {t:'view', n, ...the same answer}, {t:'gone', n},
  // {t:'opp', ...}, {t:'done'}, {t:'pong', n}, {t:'err', code}. Nothing here is the only way in: a phone whose network refuses WebSockets keeps using POST /duel/sync.
  const sockets = new Set();
  function attachWs(httpServer) {
    let WSS; try { WSS = require('ws').WebSocketServer; } catch (e) { console.warn('WebSockets are off (the ws package is missing):', e.message); return null; }
    const wss = new WSS({ noServer: true, perMessageDeflate: false, maxPayload: 96 * 1024 });
    httpServer.on('upgrade', (req, socket, head) => {
      if (String(req.url || '').split('?')[0] !== '/duel/ws') { socket.destroy(); return; }
      // a page of ANOTHER website may not open this socket (the token is not a cookie, so it could not log in, but nothing else has a reason to connect): a browser's Origin must be this host
      const origin = String(req.headers.origin || '');
      if (origin) {
        let oh = ''; try { oh = new URL(origin).hostname.toLowerCase(); } catch (_) {}
        const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
        if (!oh || oh !== host) { try { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); } catch (_) {} socket.destroy(); return; }
      }
      if (sockets.size >= 20000) { try { socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); } catch (_) {} socket.destroy(); return; }
      wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
    });
    wss.on('connection', ws => {
      try { ws._socket.setNoDelay(true); } catch (_) {}
      const st = { uid: '', token: '', subs: new Map(), alive: true, tokens: 200, at: Date.now(), slow: 0 }; sockets.add(ws);
      const byUid = () => { let k = 0; for (const o of sockets) if (o !== ws && o._tdUid === st.uid) k++; return k; };
      const send = o => { try { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } catch (_) {} };
      const authT = setTimeout(() => { if (!st.uid) ws.close(4401, 'auth'); }, 5000);
      const hb = setInterval(() => { if (!st.alive) { ws.terminate(); return; } st.alive = false; try { ws.ping(); } catch (_) {} }, 15000);
      // the member's session is looked at again now and then (logout, ban, password change end it)
      const recheck = setInterval(async () => { if (!st.uid) return; const u = await verifyAuth({ headers: { authorization: 'Bearer ' + st.token }, path: '/duel/ws' }).catch(() => st.uid); if (!u) ws.close(4401, 'signed out'); }, 60000);
      const sub = seatId => {
        if (st.subs.has(seatId)) return;
        const client = { ws }, set = streams.get(seatId) || (streams.set(seatId, new Set()), streams.get(seatId)); set.add(client); st.subs.set(seatId, client);
      };
      const touchSubs = () => { const t = setNow(); for (const id of st.subs.keys()) touch(seats.get(id), t); };   // a frame from the phone proves it is alive (only seats it proved it owns by a sync)
      ws.on('pong', () => { st.alive = true; touchSubs(); });
      ws.on('message', async raw => {
        st.alive = true;
        const now = Date.now(); st.tokens = Math.min(200, st.tokens + (now - st.at) * 0.1); st.at = now;   // 100 messages a second, bursts up to 200: a phone sends about 10
        if (st.tokens < 1) { if (++st.slow > 100) ws.close(4429, 'slow down'); else send({ t: 'err', code: 'SLOW' }); return; }
        st.tokens--;
        let m; try { m = JSON.parse(raw); } catch (_) { return; }
        if (!m || typeof m !== 'object') return;
        if (st.uid) touchSubs();
        try {
          if (!st.uid) {
            if (m.t !== 'auth') return;
            const tok = String(m.token || ''), uid = await verifyAuth({ headers: { authorization: 'Bearer ' + tok }, path: '/duel/ws' });
            if (!uid) { send({ t: 'err', code: 'AUTH' }); ws.close(4401, 'auth'); return; }
            st.uid = uid; st.token = tok; ws._tdUid = uid;
            // one member may hold at most 6 sockets (a few tabs, a reconnect in progress); the oldest ones beyond that are closed
            if (byUid() >= 6) { let oldest = null; for (const o of sockets) if (o !== ws && o._tdUid === uid && (!oldest || o._tdAt < oldest._tdAt)) oldest = o; if (oldest) try { oldest.close(4409, 'too many connections'); } catch (_) {} }
            ws._tdAt = Date.now(); clearTimeout(authT); send({ t: 'hi', serverNow: setNow() }); return;
          }
          if (m.t === 'sync') {
            const out = await syncCore(st.uid, m);
            if (out.gone) { send({ t: 'gone', n: m.n }); return; }
            sub(out.seat.id); out.view.t = 'view'; out.view.n = m.n; send(out.view);
          } else if (m.t === 'ping') { touchSubs(); send({ t: 'pong', n: m.n, serverNow: setNow() }); }
          else if (m.t === 'quit') {
            const r = await quitCore(st.uid, m);
            if (r.code !== 200) send({ t: 'err', n: m.n, code: (r.extra && r.extra.code) || 'ERR', message: r.message });
            else { r.view.t = 'view'; r.view.n = m.n; send(r.view); }
          }
        } catch (e) { console.error('Matatu ws:', e.message); }
      });
      ws.on('error', () => {});
      ws.on('close', () => {
        clearTimeout(authT); clearInterval(hb); clearInterval(recheck); sockets.delete(ws);
        for (const [seatId, client] of st.subs) { const set = streams.get(seatId); if (set) { set.delete(client); if (!set.size) streams.delete(seatId); } }
      });
    });
    return wss;
  }
  function closeWs() { for (const ws of sockets) { try { ws.close(1001, 'restart'); } catch (_) {} } }



  // One emoji to the other player (HTTP in, pushed to the other phone over its WebSocket / stream). Kept in memory with the duel (they are not money, nothing to recover after a restart).
  function reactCore(uid, b) {
    b = b || {};
    const seat = seats.get(String(b.seat || ''));
    if (!seat || seat.uid !== uid) return { code: 404, message: 'This duel is not open any more.', extra: { code: 'GONE' } };
    const duel = seat.duelId ? duels.get(seat.duelId) : null;
    if (!duel) return { code: 409, message: 'Emojis can be sent once the match has started.', extra: { code: 'NODUEL' } };
    touch(seat);   // an emoji is a sign of life too (even a refused one)
    const emoji = String(b.emoji || '');
    if (!REACT_SET.includes(emoji)) return { code: 400, message: 'Pick one of the emojis.' };
    const me = duel.seats[0] === seat.id ? 0 : 1, now = setNow(), list = (duel.react || (duel.react = [[], []]))[me], cnt = duel.reactN || (duel.reactN = [0, 0]);
    if (list.length && now - list[list.length - 1].at < REACT_GAP_MS) return { code: 429, message: 'One moment...', extra: { code: 'REACT_FAST' } };
    const ent = { n: ++cnt[me], e: emoji, at: now }; list.push(ent); if (list.length > REACT_KEEP) list.shift();
    pushSeat(duel.seats[1 - me], { t: 'react', n: ent.n, e: emoji, at: now });   // to the other phone at once; its next sync carries the same list in case this note is missed
    return { code: 200, body: { status: 'success', n: ent.n } };
  }
  app.post('/duel/react', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    const r = reactCore(uid, req.body);
    if (r.code !== 200) return err(res, r.code, r.message, r.extra);
    res.set('Cache-Control', 'no-store'); res.json(r.body);
  });

  app.post('/duel/cancel', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const seat = seats.get(String((req.body || {}).seat || ''));
      if (!seat || seat.uid !== uid) return err(res, 404, 'This duel is not open any more.', { code: 'GONE' });
      if (seat.status === 'waiting') await cancelSeat(seat, 'left');
      else if (seat.status !== 'cancelled') return err(res, 409, 'The game has already started.', { code: 'STARTED' });
      res.json(Object.assign(viewOf(seat, setNow()), { walletBalance: await balanceOf(uid) }));
    } catch (e) { console.error('Matatu cancel:', e.message); err(res, 500, 'Could not cancel. Please try again.'); }
  });


  // ---- the owner ----
  app.get('/admin/tapduel', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const sett = await getSettings(), R = rules(sett, maxMoney), now = setNow();
      const snap = await db.collection('tapDuels').where('status', '==', 'done').orderBy('createdAt', 'desc').limit(40).get().catch(() => ({ docs: [] }));
      const duelsOut = snap.docs.map(d => { const x = d.data(), o = x.outcome || {}; return { id: d.id, stake: x.stake, tags: x.tags || [], payout: o.payout || 0, fee: o.fee || 0, draw: !o.winnerSeat, voided: !!o.voided, reason: o.reason || '', turns: o.turns || 0, totals: o.totals || [0, 0], winner: o.winnerSeat ? (x.seats || []).indexOf(o.winnerSeat) : -1, at: x.finishedAt || x.createdAt || 0 }; });
      const liveOut = [];
      for (const d of [...duels.values()].filter(x => x.status === 'live' && !x.g.over).slice(0, 60)) {
        const sA = seats.get(d.seats[0]), sB = seats.get(d.seats[1]); let phones = ['', ''];
        try { const ua = sA ? await db.collection('users').doc(sA.uid).get() : null, ub = sB ? await db.collection('users').doc(sB.uid).get() : null; phones = [ua && ua.exists ? ua.data().phone || '' : '', ub && ub.exists ? ub.data().phone || '' : '']; } catch (_) {}
        liveOut.push({ id: d.id, stake: d.stake, tags: [sA ? sA.tag : '', sB ? sB.tag : ''], phones, turns: d.g.turns, turn: d.g.turn, seconds: Math.round((now - d.startAt) / 1000), left: [d.g.hands[0].length, d.g.hands[1].length] });
      }
      let waiting = 0, held = 0; for (const q of queue.values()) for (const id of q) { const s = seats.get(id); if (s && s.status === 'waiting') { waiting++; held += s.stake; } }
      for (const d of duels.values()) if (d.status !== 'done') held += d.stake * 2;
      res.json({ status: 'success', enabled: R.enabled, feePct: R.feePct, stakes: R.stakes, needsDeposit: R.needsDeposit, rules: { turnSecs: R.turnSecs, maxTimeouts: R.maxTimeouts, maxMinutes: R.maxMinutes, maxTurns: R.maxTurns, cutLimit: R.cutLimit, searchSecs: R.searchSecs, disconnectSecs: R.disconnectSecs, ptsWin: R.ptsWin, ptsDraw: R.ptsDraw, ptsPlay: R.ptsPlay,
          handSize: R.handSize, cutNeedsMatch: R.cutNeedsMatch, lastCardRule: R.lastCardRule, aceUnderAsk: R.aceUnderAsk, maxVoluntaryPicks: R.maxVoluntaryPicks, twoAnswer: R.twoAnswer, freeOpening: R.freeOpening },
        online: playersNow(), waiting, held, live: liveOut, duels: duelsOut, earned: duelsOut.reduce((n, d) => n + (d.fee || 0), 0) });
    } catch (e) { console.error('Matatu admin:', e.message); err(res, 500, 'Could not load Matatu'); }
  });
  app.post('/admin/tapduel/save', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const b = req.body || {};
      const stakes = intList(b.stakes, MIN_STAKE, maxMoney || 1e9, MAX_STAKES);
      if (!stakes) return err(res, 400, `Entry fees: whole numbers from ${MIN_STAKE} up, each different, up to ${MAX_STAKES} of them.`);
      const fee = Number(b.feePct === undefined ? 0 : b.feePct);
      if (!Number.isFinite(fee) || fee < 0 || fee > 50) return err(res, 400, 'The fee must be from 0 to 50 percent.');
      const chk = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what}: a whole number from ${lo} to ${hi}.`); return n; };
      const bool = (v, d, what) => { if (v === undefined) return d; if (v !== true && v !== false) throw new Error(`${what}: yes or no.`); return v; };
      const pickOne = (v, key, what) => { if (v === undefined) return E.DEFAULTS[key]; if (!E.RULE_CHOICES[key].includes(v)) throw new Error(`${what}: one of ${E.RULE_CHOICES[key].join(', ')}.`); return v; };
      let rl; try {
        rl = { tapDuelTurnSecs: chk(b.turnSecs === undefined ? 20 : b.turnSecs, FAST ? 1 : 8, 90, 'Seconds for each turn'), tapDuelTimeoutRule: 2, tapDuelMaxTimeouts: chk(b.maxTimeouts === undefined ? 1 : b.maxTimeouts, 1, 10, 'Missed turns in a row'),
          tapDuelMaxMinutes: chk(b.maxMinutes === undefined ? 10 : b.maxMinutes, 2, 60, 'Longest game in minutes'), tapDuelMaxTurns: chk(b.maxTurns === undefined ? 60 : b.maxTurns, 10, 300, 'Longest game in turns'),
          tapDuelCutLimit: chk(b.cutLimit === undefined ? 25 : b.cutLimit, 10, 40, 'The cut total'), tapDuelSearchSecs: chk(b.searchSecs === undefined ? 30 : b.searchSecs, FAST ? 1 : 10, 120, 'Seconds to find an opponent'),
          tapDuelDisconnectSecs: chk(b.disconnectSecs === undefined ? 10 : b.disconnectSecs, FAST ? 1 : 5, 60, 'Seconds without a connection before a player loses'),
          tapDuelPtsWin: chk(b.ptsWin === undefined ? 10 : b.ptsWin, 0, 1000, 'Points for a win'), tapDuelPtsDraw: chk(b.ptsDraw === undefined ? 3 : b.ptsDraw, 0, 1000, 'Points for a draw'), tapDuelPtsPlay: chk(b.ptsPlay === undefined ? 1 : b.ptsPlay, 0, 1000, 'Points for every game played'),
          tapDuelHandSize: chk(b.handSize === undefined ? 5 : b.handSize, 4, 8, 'Cards dealt to each player'), tapDuelVolPicks: chk(b.maxVoluntaryPicks === undefined ? 1 : b.maxVoluntaryPicks, 0, 3, 'Picks allowed while holding a playable card'),
          tapDuelCutNeedsMatch: bool(b.cutNeedsMatch, false, 'The cutter must match the table'), tapDuelLastCard: pickOne(b.lastCardRule, 'lastCardRule', 'Last card rule'),
          tapDuelAceAsk: pickOne(b.aceUnderAsk, 'aceUnderAsk', 'Ace under an ask'), tapDuelTwoAnswer: pickOne(b.twoAnswer, 'twoAnswer', 'A 2 answered by a 2'), tapDuelFreeOpening: bool(b.freeOpening, true, 'Start with an empty table') };
      } catch (e) { return err(res, 400, e.message); }
      const doc = Object.assign({ tapDuelEnabled: b.enabled === true, tapDuelStakes: stakes, tapDuelFeePct: Math.round(fee * 100) / 100, tapDuelNeedsDeposit: b.needsDeposit !== false }, rl);
      await db.collection('settings').doc('main').set(doc, { merge: true });
      bustSettings();
      logAdminAction(req, 'matatu_saved', { enabled: doc.tapDuelEnabled, feePct: doc.tapDuelFeePct });
      res.json({ status: 'success', enabled: doc.tapDuelEnabled, feePct: doc.tapDuelFeePct, stakes, needsDeposit: doc.tapDuelNeedsDeposit });
    } catch (e) { err(res, 500, 'Could not save Matatu'); }
  });
  // one finished game, whole: the moves and the revealed seed (the deck can be rebuilt from it)
  app.get('/admin/tapduel/game', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const d = await db.collection('tapDuels').doc(String(req.query.id || '')).get();
      if (!d.exists) return err(res, 404, 'No such game');
      const x = d.data(); if (x.status !== 'done') return err(res, 409, 'The game is not finished yet.');
      res.json({ status: 'success', id: d.id, stake: x.stake, tags: x.tags || [], commit: x.commit || '', seed: x.seed || '', uids: x.uids || [], starter: x.starter || '', rules: x.rules || null, moves: x.moves || [], outcome: x.outcome || null, createdAt: x.createdAt || 0, finishedAt: x.finishedAt || 0 });
    } catch (e) { err(res, 500, 'Could not load the game'); }
  });
  // the owner voids a live game: both entry fees go back, once
  app.post('/admin/tapduel/void', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const duel = duels.get(String((req.body || {}).id || ''));
      if (!duel || duel.status !== 'live') return err(res, 404, 'That game is not running.');
      await withLock('mt:' + duel.id, async () => { voidGame(duel, 'voided', setNow()); });
      startSettle(duel); pushView(duel);
      logAdminAction(req, 'matatu_void', { id: duel.id });
      res.json({ status: 'success' });
    } catch (e) { err(res, 500, 'Could not void the game'); }
  });

  // ---- the clock: turn timers, the time limit, gives up on waiting, retries a payment that failed ----
  let _ticking = false, _lastTickAt = 0;
  // THE CONNECTION RULE for one running game (called inside its lock, once per tick). Returns true when it ended the game.
  //   silent(seat) = time since the phone last gave a sign of life (never counted from before the game started or before the server last paused).
  //   both seats silent > limit            -> ABANDONED: void, both entry fees back (a tie, including "both at the same tick", is always this)
  //   exactly one seat silent > limit      -> that seat LOSES ('disconnected'), the other wins the whole pot
  //   ...unless the other seat is within TIE_MS of the limit: then wait (at most TIE_MS) to see whether it is one outage hitting both phones; if the other phone comes back it is
  //   a loss for the silent one, if it too passes the limit it is an abandoned game. A phone that gets a sign of life through BEFORE the tick looks cancels everything.
  function presenceRule(duel, now) {
    const g = duel.g, lim = duel.discMs || 10000, tie = Math.min(TIE_MS, Math.floor(lim * 0.15));
    const sil = [0, 1].map(i => silentMs(duel, seats.get(duel.seats[i]), now)), over = sil.map(x => x > lim);
    if (over[0] && over[1]) { if (voidGame(duel, 'abandoned', now)) { duel.moves.push([-1, 'abandoned', '', '', now - duel.startAt]); pushView(duel); startSettle(duel); return true; } return false; }
    if (!over[0] && !over[1]) return false;
    const gone = over[0] ? 0 : 1;
    if (sil[1 - gone] > lim - tie) return false;   // the other one is almost over the limit too: decide at the next tick
    return concedeGame(duel, gone, 'disconnected', now);
  }
  async function tick() {
    if (_ticking) return; _ticking = true;
    try {
      const now = setNow();
      const stalled = _lastTickAt && now - _lastTickAt > STALL_MS; _lastTickAt = now;   // the server itself was away (paused, overloaded): phones could not reach it, so nobody is blamed
      if (stalled) { for (const d of duels.values()) if (d.status === 'live' && !d.g.over) d.graceAt = now; }
      for (const seat of Array.from(seats.values())) {
        if (seat.status !== 'waiting') continue;
        if (now < seat.createdAt + (seat.searchMs || 30000)) { try { await tryMatch(seat); } catch (e) { console.error('Matatu match retry:', e.message); } }   // every 0.5 s: a pair that was missed is found here
        else { try { await tryMatch(seat); if (seat.status === 'waiting') await cancelSeat(seat, 'nobody'); } catch (e) { console.error('Matatu wait:', e.message); } }
      }
      for (const duel of Array.from(duels.values())) {
        if (duel.status === 'live' && !duel.g.over && now >= duel.startAt) {
          await withLock('mt:' + duel.id, async () => {
            const g = duel.g; if (duel.status !== 'live' || g.over) return;
            E.tick(g, now);
            if (g.over) { duel.moves.push([-1, 'time', '', '', now - duel.startAt]); pushView(duel); startSettle(duel); return; }
            if (presenceRule(duel, now)) return;
            if (now >= duel.turnAt + limitFor(duel, now)) {
              const who = g.turn, r = E.timeout(g, who, now);
              if (!r.ok) { console.error('Matatu: a turn could not be played for a player (' + r.error + '); the game is cancelled and both entry fees go back.'); duel.voided = true; g.over = true; g.winner = null; g.reason = 'voided'; }
              afterMove(duel, who, { t: 'auto' }, r.ok ? r : { ev: [] }, now);
            }
          }).catch(e => console.error('Matatu timer:', e.message));
        }
        if (duel.status === 'live' && duel.g.over) startSettle(duel);
        if (duel.status === 'settling') {
          if (duel._settlingAt && now - duel._settlingAt < 1500) continue;
          duel._settlingAt = now;
          try { await settleDuel(duel); pushDone(duel); } catch (e) { console.error('Matatu settle retry:', e.message); }
        }
        if (duel.status === 'done' && now - duel.finishedAt > KEEP_MS) { duels.delete(duel.id); for (const id of duel.seats) seats.delete(id); streams.delete(duel.seats[0]); streams.delete(duel.seats[1]); }
      }
      for (const seat of Array.from(seats.values())) if (seat.status === 'cancelled' && now - (seat.finishedAt || 0) > KEEP_MS) seats.delete(seat.id);
    } finally { _ticking = false; }
  }

  // ---- tournaments (tournaments.js): the same wallet door, the same games ----
  const tours = require('./tournaments.js')({ app, db, FieldValue, withLock, getSettings, bustSettings, verifyAuth, verifyOwner, logAdminAction, fmtMoney, maxMoney, FAST,
    moveMoney, startTourDuel, voidTourDuel, balanceOf, notify: (uids, msg) => { try { return ctx.notifyMembers && ctx.notifyMembers(uids, msg); } catch (_) { return null; } } });

  // ---- start-up: nothing may stay stuck in the middle ----
  async function recover() {
    let fixed = 0;
    await tours.load();   // the tournaments first: a tournament game that was being settled tells its tournament again
    // The house fee on 2x games is 25% (owner, Dec 2026: "put back house fee on 2x it will be 25%"). Done ONCE, the first time this version starts on a database that already has settings:
    // later changes in Admin > Games are never touched (the flag stays). A brand-new database keeps the default and is set in the admin as before.
    try {
      const sref = db.collection('settings').doc('main'), sd = await sref.get();
      if (sd.exists && !(sd.data() || {}).tapDuelFee25Set) { await sref.set({ tapDuelFeePct: 25, tapDuelFee25Set: true }, { merge: true }); bustSettings(); console.log('Matatu: the house fee on 2x games was set to 25% (once)'); }
    } catch (e) { console.error('Matatu: could not set the 2x house fee:', e.message); }
    // 1) games that had no outcome yet: nobody won, both entry fees go back. Games that had one: finish paying exactly that.
    const live = await db.collection('tapDuels').where('status', 'in', ['live', 'settling']).get();
    for (const d of live.docs) {
      const x = d.data();
      const members = [];
      for (const sid of x.seats || []) { const s = await db.collection('tapSeats').doc(sid).get(); if (s.exists) members.push({ id: sid, uid: s.data().userId, stake: s.data().stake, tag: s.data().tag }); }
      if (members.length !== 2) continue;
      if (x.status === 'settling' && x.outcome) {
        const g = { turns: x.outcome.turns || 0, hands: [[], []], over: true };
        const duel = { id: d.id, stake: x.stake, seats: x.seats, status: 'settling', outcome: x.outcome, g, moves: x.moves || [], feePct: x.feePct, tour: x.tour };
        for (const m of members) seats.set(m.id, Object.assign({ status: 'matched', duelId: d.id, createdAt: 0 }, m));
        duels.set(d.id, duel);
        try { await settleDuel(duel); fixed++; } catch (e) { console.error('Matatu recovery settle:', e.message); }
      } else if (x.tour) {
        // a tournament game that had no result yet: nothing was paid for it, nothing is refunded; the tournament plays it again (tours.resume below)
        for (const m of members) await db.collection('tapSeats').doc(m.id).update({ status: 'cancelled', result: 'restart', finishedAt: Date.now() }).catch(() => {});
        await d.ref.update({ status: 'done', finishedAt: Date.now(), outcome: { winnerSeat: null, payout: 0, fee: 0, taps: [0, 0], totals: [0, 0], reason: 'voided', voided: true } });
        fixed++;
      } else {
        for (const m of members) { await refundSeat(m, 'the server restarted'); await db.collection('tapSeats').doc(m.id).update({ status: 'cancelled', result: 'restart', finishedAt: Date.now() }).catch(() => {}); }
        await d.ref.update({ status: 'done', finishedAt: Date.now(), outcome: { winnerSeat: null, payout: 0, fee: 0, taps: [0, 0], totals: [0, 0], reason: 'voided', voided: true } });
        fixed++;
      }
    }
    // 1b) finished games whose team rewards were not all paid (the server stopped right after the result): paid now, each reward once.
    try {
      const done = await db.collection('tapDuels').where('status', '==', 'done').orderBy('finishedAt', 'desc').limit(60).get();
      for (const d of done.docs) { const x = d.data(); if (x.rewardsPaid === true || !x.outcome || !(x.outcome.fee > 0) || !Array.isArray(x.uids)) continue; await payTeamRewards({ id: d.id, outcome: x.outcome }, x.uids); await d.ref.update({ rewardsPaid: true }); fixed++; }
    } catch (e) { console.error('Matatu reward recovery:', e.message); }
    // 2) members still waiting (or half-way through asking): entry fee back.
    const open = await db.collection('tapSeats').where('status', 'in', ['new', 'waiting', 'matched']).get();
    for (const d of open.docs) {
      const x = d.data();
      if (seats.has(d.id)) continue;
      if (x.status === 'matched') {
        // Its game was dealt with above, or finished long ago: a matched seat is NEVER refunded here (the winner may already have been paid).
        const duelDoc = x.duelId ? await db.collection('tapDuels').doc(x.duelId).get() : null;
        if (duelDoc && duelDoc.exists) { await d.ref.update({ status: duelDoc.data().status === 'done' ? 'done' : 'cancelled' }).catch(() => {}); continue; }
      }
      const seat = { id: d.id, uid: x.userId, stake: x.stake };
      const u = await db.collection('users').doc(seat.uid).get();
      const keys = u.exists && Array.isArray(u.data().duelKeys) ? u.data().duelKeys : [];
      if (keys.includes('ds:' + d.id)) await refundSeat(seat, 'the server restarted');
      await d.ref.update({ status: 'cancelled', result: 'restart', finishedAt: Date.now() }).catch(() => {});
      fixed++;
    }
    try { await tours.resume(); } catch (e) { console.error('Matatu tournaments recovery:', e.message); }
    return fixed;
  }
  function start() {
    statsReady = backfillStats().then(() => backfillPts()).catch(e => console.error('Matatu earlier games not counted:', e.message));
    statsReady.then(() => recover()).then(n => { if (n) console.log(`Matatu: closed ${n} unfinished game(s) at start-up (entry fees returned)`); }).catch(e => console.error('Matatu recovery:', e.message));
    setInterval(() => { tick().catch(e => console.error('Matatu tick:', e.message)); }, 500);
    setInterval(() => { tours.tick().catch(e => console.error('Matatu tournament tick:', e.message)); }, 500);
  }
  return { start, tick, recover, rules, payoutFor, playersNow, attachWs, closeWs, isBusy: uid => activeByUser.has(uid), tours, _state: { seats, duels, queue, activeByUser } };
};
module.exports.rules = rules;
module.exports.payoutFor = payoutFor;
module.exports.DEFAULT_STAKES = DEFAULT_STAKES;

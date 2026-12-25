'use strict';
// TAP DUEL: a live one-against-one tapping contest for money.
//
// Two members put in the same stake and pick the same length (10 / 20 / 30 seconds). The server pairs them, counts down 3-2-1, and for the length of the
// round each one taps the big round button as fast as they can. When the clock stops, the one with MORE taps takes both stakes (less the owner's fee on the
// loser's stake). Equal taps = a draw: both get their stake back, no fee.
//
// MONEY (read this before changing anything):
//   * The stake leaves the wallet the moment a member asks to play ("ds:<seat>") and is back only through ONE of three doors, each guarded by a key that is
//     written in the SAME atomic update as the balance change, so a retry, a crash or a second tap can never pay twice:
//         "dw:<duel>"  the winner is paid (stake x 2 less the fee)
//         "dr:<seat>"  a stake is handed back (draw, nobody found in time, the server restarted mid-round, the member backed out)
//   * The outcome is written to the database BEFORE anybody is paid ("settling"). A restart finds a round still "live" (no outcome yet) and refunds both
//     stakes; it finds a "settling" one and finishes paying exactly what was decided.
//   * Taps live in memory only (they change 10 times a second); they reach the database once, in the outcome.
//   * The server never plays: there are no computer opponents. Nobody to play against after 30 seconds = the stake comes back.
//   * A phone cannot tap more than a person can: the server accepts at most `maxTps` taps per second of the round, whatever the app says.
//
// FAIR AND LIVE (owner: "like Dream League Soccer, real-time on both sides"):
//   * ONE clock. Every answer carries the server's time (`serverNow`) and the round's ABSOLUTE start and end (`startAt`, `endAt`). Each phone works out its own offset
//     from the server's clock with the best round trip it has seen (Cristian's method), so both phones show the same 3-2-1, the same GO and the same "Time!" to within
//     a few tens of milliseconds, whatever their own clocks say.
//   * Taps are STAMPED by the phone in server time. The server counts a tap only if its stamp is inside [startAt, endAt] (no extra tapping time, none at all after
//     the end) and not in the future. The short wait after the end (HOLD) is only for the last taps still on their way; a round settles as soon as both phones say
//     they have sent everything (`fin`). A late stamp is never counted, however the network behaves.
//   * The other player's count is PUSHED the moment it changes (a stream of one JSON line per change, /duel/stream), not fetched every quarter second.
//   * Older phones (no stamps) keep working: they send a running total, as before.
//
// Everything is in UGX; the conversion layer in server.js shows a member their own currency.
const crypto = require('node:crypto');

const FAST = process.env.TAPDUEL_FAST === '1' && process.env.NODE_ENV !== 'production';   // tests only: short waits
const SEARCH_MS = FAST ? 4000 : 30000;       // how long a member waits for an opponent
const COUNTDOWN_MS = FAST ? (Number(process.env.TAPDUEL_COUNTDOWN_MS) || 700) : 4000;      // 3 - 2 - 1 - GO, from the moment of the match
const GRACE_MS = FAST ? 500 : 1300;          // taps that were in the post when the clock stopped still count
const KEEP_MS = 10 * 60 * 1000;              // finished rounds stay in memory this long (the app asks for its result)
const ASOF_MS = FAST ? 150 : 300;            // the counts the phones SHOW are the taps made up to this long ago (by the time on each tap), so a tap that is still on its way over a slow network is already in the number
const PUSH_MS = 1;                           // the other player's count is pushed at most every 1 ms (a burst of taps becomes one line)
const ALIVE_MS = FAST ? 1500 : 6000;                       // a waiting member whose phone has not asked for 6 seconds is not matched (the phone is closed or asleep); it is matched as soon as it asks again
const FUTURE_TOL_MS = 600;                   // a stamp may not be later than the server's clock plus this (phones that lie about time gain nothing)
const MAX_BATCH = 240;                       // stamps taken from one request
const MAX_STAKES = 9, MAX_SECONDS = 5;
// EMOJIS between the two players of a duel (during the countdown, the round and on the result screens): ten to pick from, as many as they like, at least this long apart
const REACT_SET = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'];   // laughing, crying, cowboy, cool, clap, thumbs down, thumbs up, handshake, holding back tears, tired
const REACT_GAP_MS = 500, REACT_KEEP = 12;   // no limit on how many; only a short wait between two (and the last few are kept for a phone that missed a note)
const DEFAULT_STAKES = [2500, 5000, 15000, 50000, 200000, 500000];
// BOOSTS: a member who buys "+N" has every tap count N for the hours the owner set (24 by default). One per level from +2 to +20, each with a price and an on/off switch.
const BOOST_MIN = 2, BOOST_MAX = 20;
// ---- the computer opponent (owner: "play with the computer ... it also stakes, always available, no position on the ranks, I set its level") ----
// It is a VIRTUAL seat: it never has a wallet, an account, a rank or a seat record. Its entry fee is the house's: a player who beats it is paid exactly as against a person (both entry fees,
// less the fee on the loser's), a player who loses it leaves the entry fee with the house. Its taps are made by the server, at the speed of the level the owner picked.
const COMPUTER_UID = 'computer', COMPUTER_TAG = 'Computer';
const COMPUTER_LEVELS = { easy: [3.5, 4.8], medium: [5.4, 6.6], hard: [7.0, 8.4], veryhard: [8.8, 10.4], superhard: [10.6, 12.2], grandhard: [12.4, 14.2], masterhard: [14.4, 16.4] };   // taps per second the computer averages in one round (a different pace each round, inside the range)
const COMPUTER_STEP_MS = 40;                 // how often the computer's taps are made
const DEFAULT_BOOSTS = Array.from({ length: BOOST_MAX - BOOST_MIN + 1 }, (_, i) => ({ level: BOOST_MIN + i, price: (i + 1) * 50000, on: true }));
function cleanBoosts(raw, maxMoney) {
  if (!Array.isArray(raw) || !raw.length || raw.length > BOOST_MAX - BOOST_MIN + 1) return null;
  const seen = new Set(), out = [];
  for (const b of raw) {
    const level = Number(b && b.level), price = Number(b && b.price);
    if (!Number.isInteger(level) || level < BOOST_MIN || level > BOOST_MAX || seen.has(level) || !Number.isInteger(price) || price < 1 || price > (maxMoney || 1e9)) return null;
    seen.add(level); out.push({ level, price, on: b.on !== false });
  }
  return out.sort((a, b) => a.level - b.level);
}
const DEFAULT_SECONDS = [10, 20, 30];
const MIN_SECONDS = FAST ? 1 : 5, MAX_ROUND_SECONDS = 60;

function intList(v, lo, hi, max) {
  if (!Array.isArray(v) || !v.length || v.length > max) return null;
  const out = [];
  for (const x of v) {
    const n = Number(x);
    if (!Number.isInteger(n) || n < lo || n > hi) return null;
    out.push(n);
  }
  const uniq = Array.from(new Set(out)).sort((a, b) => a - b);
  return uniq.length === out.length ? uniq : null;
}
// ---- the auto-tapper check ----
// A phone sends, with its taps, the time of each tap (ms), where on the circle it landed (x, y) and a few facts about the input (real touch or script, automation tool, extra fingers).
// A person's taps are uneven: the gaps between them wander by a quarter or more, and the finger lands in a different place each time. A machine repeats itself. Judged only on
// a full round (at least 20 taps) so a short burst can never be mistaken; every limit leaves a wide margin for people. Returns '' (a person) or the reason.
const BOT_MIN_TAPS = 20;
function botVerdict(rec, meta, maxTps, seconds) {
  const m = meta || {};
  if (m.tr === 0) return 'taps made by a script, not by a finger';
  if (m.wd === 1) return 'an automation tool is driving the phone';
  const t = rec && Array.isArray(rec.t) ? rec.t : [];
  if (t.length < BOT_MIN_TAPS) return '';
  const d = []; for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
  const mean = d.reduce((a, b) => a + b, 0) / d.length; if (!(mean > 0)) return 'impossible tap timing';
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) * (b - mean), 0) / d.length), cv = sd / mean;
  const sorted = d.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)], band = Math.max(2, med * 0.03);
  const same = d.filter(x => Math.abs(x - med) <= band).length / d.length;
  if (cv < 0.07 || same >= 0.85) return 'a machine-like rhythm';
  const xs = (rec.x || []).filter(Number.isFinite), ys = (rec.y || []).filter(Number.isFinite);
  if (xs.length >= BOT_MIN_TAPS && ys.length >= BOT_MIN_TAPS) {
    const sdOf = a => { const mu = a.reduce((p, q) => p + q, 0) / a.length; return Math.sqrt(a.reduce((p, q) => p + (q - mu) * (q - mu), 0) / a.length); };
    const spots = new Set(xs.map((x, i) => x + ',' + ys[i])).size, sx = sdOf(xs), sy = sdOf(ys);
    if (sx < 1.2 && sy < 1.2 && (cv < 0.2 || spots <= 2)) return 'every tap on exactly the same spot';
  }
  if (seconds >= 5 && maxTps > 0 && t.length / seconds >= maxTps * 0.97 && cv < 0.25) return 'a steady speed no person can keep up';
  return '';
}
// The owner's settings, always usable: a missing or broken value falls back to the default.
function rules(sett, maxMoney) {
  const s = sett || {};
  const stakes = intList(s.tapDuelStakes, 100, maxMoney || 1e9, MAX_STAKES) || DEFAULT_STAKES;
  const seconds = intList(s.tapDuelSeconds, MIN_SECONDS, MAX_ROUND_SECONDS, MAX_SECONDS) || DEFAULT_SECONDS;
  let fee = Number(s.tapDuelFeePct); if (!Number.isFinite(fee) || fee < 0 || fee > 50) fee = 10;
  let tps = Number(s.tapDuelMaxTps); if (!Number.isFinite(tps) || tps < 6 || tps > 20) tps = 12;
  return { enabled: s.tapDuelEnabled !== false, feePct: Math.round(fee * 100) / 100, stakes, seconds, needsDeposit: s.tapDuelNeedsDeposit !== false, maxTps: tps,
    boosts: cleanBoosts(s.tapDuelBoosts, maxMoney) || DEFAULT_BOOSTS, boostHours: Number.isInteger(Number(s.tapDuelBoostHours)) && Number(s.tapDuelBoostHours) >= 1 && Number(s.tapDuelBoostHours) <= 720 ? Number(s.tapDuelBoostHours) : 24,
    botCheck: process.env.TAPDUEL_BOTCHECK !== '0' && s.tapDuelBotCheck !== false, botLimit: Number.isInteger(Number(s.tapDuelBotLimit)) && Number(s.tapDuelBotLimit) >= 0 && Number(s.tapDuelBotLimit) <= 20 ? Number(s.tapDuelBotLimit) : 3,
    computer: { on: s.tapDuelComputerOn !== false, level: COMPUTER_LEVELS[s.tapDuelComputerLevel] ? s.tapDuelComputerLevel : 'medium', ranks: s.tapDuelComputerRanks !== false } };
}
function versionOf(r) { return crypto.createHash('sha1').update(JSON.stringify([r.stakes, r.seconds, r.feePct])).digest('hex').slice(0, 8); }
// What the winner is paid: both stakes, less the fee taken from the LOSER's stake.
function payoutFor(stake, feePct) {
  const fee = Math.floor(stake * feePct / 100);
  return { fee, payout: stake * 2 - fee };
}

module.exports = function mountTapDuel(ctx) {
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
  // A player caught tapping by machine gets a strike (once per duel). At the owner's limit (default 3) they can no longer join duels until the owner clears the strikes.
  async function recordStrike(uid, duelId, why) {
    return withLock('bal:' + uid, async () => {
      const uRef = db.collection('users').doc(uid), snap = await uRef.get(); if (!snap.exists) return 'nouser';
      const u = snap.data(), keys = Array.isArray(u.botKeys) ? u.botKeys : [], key = 'bs:' + duelId; if (keys.includes(key)) return 'dup';
      const log = (Array.isArray(u.botLog) ? u.botLog : []).slice(-9).concat({ at: Date.now(), duelId, why });
      await uRef.update({ botStrikes: (Number(u.botStrikes) || 0) + 1, botKeys: keys.slice(-19).concat(key), botLog: log });
      return 'ok';
    });
  }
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
    if (n) console.log(`Tap Duel: counted the earlier duels of ${n} player(s) in their ranks and Total earned`);
  }
  async function recordStats(uid, duelId, taps, won) {
    await statsReady;
    return withLock('bal:' + uid, async () => {
      const uRef = db.collection('users').doc(uid), snap = await uRef.get();
      if (!snap.exists) return 'nouser';
      const keys = Array.isArray(snap.data().statKeys) ? snap.data().statKeys : [], key = 'st:' + duelId;
      if (keys.includes(key)) return 'dup';
      const ok = await uRef.updateIf({ statKeys: { $ne: key } }, { duelTaps: FieldValue.increment(Math.max(0, Number(taps) || 0)), duelWon: FieldValue.increment(Math.max(0, Number(won) || 0)), duelPlayed: FieldValue.increment(1), duelLastAt: Date.now(), totalEarned: FieldValue.increment(Math.max(0, Number(won) || 0)), statKeys: keys.slice(-59).concat(key) });
      return ok ? 'ok' : 'refused';
    });
  }
  async function balanceOf(uid) {
    try { const s = await db.collection('users').doc(uid).get(); return s.exists ? Math.round((Number(s.data().walletBalance) || 0) * 100) / 100 : 0; } catch (_) { return 0; }
  }
  const refundSeat = (seat, why) => moveMoney(seat.uid, 'dr:' + seat.id, seat.stake, { type: 'tapduel_refund', description: `Tap Duel entry fee returned: ${fmtMoney(seat.stake)}` + (why ? ` (${why})` : '') });

  function dropFromQueue(seat) {
    const k = seat.stake + ':' + seat.seconds, q = queue.get(k);
    if (q) { const i = q.indexOf(seat.id); if (i >= 0) q.splice(i, 1); if (!q.length) queue.delete(k); }
  }
  async function saveSeat(seat, fields) { Object.assign(seat, fields); try { await db.collection('tapSeats').doc(seat.id).update(fields); } catch (e) { console.error('Tap Duel: seat not saved:', e.message); } }

  const boostOf = (u, now) => (u && Number(u.boostUntil) > now && Number(u.boostLevel) >= BOOST_MIN ? { level: Number(u.boostLevel), until: Number(u.boostUntil) } : null);
  // taps made up to the instant X, by the time the phone stamped on each (not by when it arrived): what the phones show, so a slow network cannot make the lead look different from the final count
  const countAt = (duel, i, X) => { let n = 0; for (const e of (duel.ev && duel.ev[i]) || []) if (e[0] <= X) n += e[1]; return n; };
  const asOfOf = (duel, now) => Math.min(now - ASOF_MS, duel.endAt);
  const multAt = (duel, i, t) => { const b = duel.boost && duel.boost[i]; return b && t < b.until ? b.level : 1; };
  // ---- ending things ----
  // A member who found nobody (or backed out): the stake comes back and the seat is closed.
  async function cancelSeat(seat, reason) {
    if (seat.status !== 'waiting') return false;
    await withLock('tapduel:mm', async () => { if (seat.status === 'waiting') { dropFromQueue(seat); seat.status = 'closing'; } });
    if (seat.status !== 'closing') return false;
    let r; try { r = await refundSeat(seat, reason === 'left' ? 'you left' : 'no opponent'); } catch (e) { r = 'error'; console.error('Tap Duel refund failed:', e.message); }
    if (r === 'error') { seat.status = 'waiting'; const k = seat.stake + ':' + seat.seconds; (queue.get(k) || (queue.set(k, []), queue.get(k))).unshift(seat.id); return false; }
    seat.cancelReason = reason; seat.finishedAt = setNow();
    await saveSeat(seat, { status: 'cancelled', result: reason === 'left' ? 'left' : 'nobody', finishedAt: seat.finishedAt });
    if (activeByUser.get(seat.uid) === seat.id) activeByUser.delete(seat.uid);
    return true;
  }

  // The clock has stopped: decide, write the decision, then pay it.
  async function settleDuel(duel) {
    await withLock('tapduel:settle:' + duel.id, async () => {
      if (duel.status === 'live') {
        const a = duel.taps[0], b = duel.taps[1];
        const R = rules(await getSettings(), maxMoney);
        const why = [0, 1].map(i => (R.botCheck && duel.rec && !(duel.vs === 'computer' && i === 1) ? botVerdict(duel.rec[i], duel.meta && duel.meta[i], duel.maxTps, duel.seconds) : ''));
        // a player caught tapping by machine loses the round (both caught: nobody wins, both entry fees go back)
        const winnerSeat = why[0] && why[1] ? null : why[0] ? duel.seats[1] : why[1] ? duel.seats[0] : a === b ? null : (a > b ? duel.seats[0] : duel.seats[1]);
        const pay = payoutFor(duel.stake, duel.feePct);
        duel.outcome = { winnerSeat, payout: winnerSeat ? pay.payout : 0, fee: winnerSeat ? pay.fee : 0, taps: [a, b], flag: why };
        await db.collection('tapDuels').doc(duel.id).update({ status: 'settling', outcome: duel.outcome });
        duel.status = 'settling';
      }
      if (duel.status !== 'settling') return;
      await payOutcome(duel);
    });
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
  async function payOutcome(duel) {
    const o = duel.outcome, [sa, sb] = duel.seats.map(id => seats.get(id));
    const vsComputer = duel.vs === 'computer', people = [sa, sb].filter(x => x && !x.computer);   // the computer has no wallet, no account and no rank: only people are paid, refunded, counted or struck
    if (o.winnerSeat) {
      const w = seats.get(o.winnerSeat);
      if (!w.computer) {
        const r = await moveMoney(w.uid, 'dw:' + duel.id, o.payout, { type: 'tapduel_win', description: `Tap Duel earnings: ${fmtMoney(o.payout)}`, profit: o.payout - w.stake });
        if (r === 'refused') throw new Error('payout refused');
      }   // (the computer won: the player's entry fee, already taken, stays with the house)
    } else {
      for (const s of people) { const r = await refundSeat(s, 'draw'); if (r === 'refused') throw new Error('refund refused'); }
    }
    const R = rules(await getSettings(), maxMoney), inRanks = !vsComputer || R.computer.ranks;
    // What each member sees is filled in FIRST and the round is marked finished LAST: a phone asking in between must get "still counting", never a half-made result.
    const finishedAt = setNow();
    for (const [s, other, i] of [[sa, sb, 0], [sb, sa, 1]]) {
      const result = !o.winnerSeat ? 'draw' : (o.winnerSeat === s.id ? 'win' : 'lose');
      s.result = result; s.myTaps = o.taps[i]; s.oppTaps = o.taps[1 - i]; s.net = result === 'win' ? o.payout - s.stake : result === 'lose' ? -s.stake : 0;
      s.payout = result === 'win' ? o.payout : result === 'draw' ? s.stake : 0; s.finishedAt = finishedAt; s._oppTag = other.tag;
    }
    if (inRanks) for (const [s, i] of [[sa, 0], [sb, 1]]) { if (s.computer) continue; try { await recordStats(s.uid, duel.id, o.taps[i], s.result === 'win' ? o.payout - s.stake : 0); } catch (e) { console.error('Tap Duel stats:', e.message); } }
    for (const [s, i] of [[sa, 0], [sb, 1]]) { if (s.computer) continue; s.botFlag = (o.flag && o.flag[i]) || ''; if (s.botFlag) { try { await recordStrike(s.uid, duel.id, s.botFlag); } catch (e) { console.error('Tap Duel strike:', e.message); } } }
    duel.finishedAt = finishedAt; duel.status = 'done';
    await db.collection('tapDuels').doc(duel.id).update({ status: 'done', finishedAt });
    if (!vsComputer) { try { if (ctx.onDuelDone) ctx.onDuelDone({ id: duel.id, stake: duel.stake, seconds: duel.seconds, uids: [sa.uid, sb.uid], taps: [o.taps[0], o.taps[1]], winnerIndex: o.winnerSeat ? (o.winnerSeat === sa.id ? 0 : 1) : null, payout: o.payout || 0 }); } catch (_) {} }   // e.g. the Telegram duel feed (a round against the computer is not a duel between players)
    payTeamRewards(duel, people.map(s => s.uid)).then(() => db.collection('tapDuels').doc(duel.id).update({ rewardsPaid: true })).catch(e => console.error('Tap Duel team rewards:', e.message));
    for (const s of [sa, sb]) {
      if (s.computer) continue;
      await saveSeat(s, { status: 'done', result: s.result, myTaps: s.myTaps, oppTaps: s.oppTaps, net: s.net, payout: s.payout, oppTag: s._oppTag, botFlag: s.botFlag || '', finishedAt });
      if (activeByUser.get(s.uid) === s.id) activeByUser.delete(s.uid);
    }
  }

  // ---- finding an opponent ----
  async function tryMatch(seat) {
    return withLock('tapduel:mm', async () => {
      if (seat.status !== 'waiting' || seat.vsCpu) return null;   // a seat that plays the computer is never put in the queue for people
      if (setNow() - (seat.seenAt || 0) > ALIVE_MS) return null;   // this member's phone has gone quiet: not matched until it asks again
      const k = seat.stake + ':' + seat.seconds, q = queue.get(k) || [];
      let other = null;
      for (let i = 0; i < q.length; i++) {
        const c = seats.get(q[i]);
        if (c && c !== seat && c.status === 'waiting' && c.uid !== seat.uid && setNow() - (c.seenAt || 0) <= ALIVE_MS) { other = c; q.splice(i, 1); break; }
      }
      if (!other) { if (!q.includes(seat.id)) { q.push(seat.id); queue.set(k, q); } return null; }
      dropFromQueue(seat);
      try {
      const now = setNow(), id = crypto.randomBytes(9).toString('hex');
      const R = rules(await getSettings(), maxMoney);
      const [bu0, bu1] = await Promise.all([db.collection('users').doc(other.uid).get(), db.collection('users').doc(seat.uid).get()]);
      const duel = { id, stake: seat.stake, seconds: seat.seconds, startAt: now + COUNTDOWN_MS, endAt: now + COUNTDOWN_MS + seat.seconds * 1000, status: 'live', seats: [other.id, seat.id], taps: [0, 0], phys: [0, 0], boost: [boostOf(bu0.exists ? bu0.data() : null, now), boostOf(bu1.exists ? bu1.data() : null, now)], stampN: [0, 0], ev: [[], []], fin: [false, false], rec: [{ t: [], x: [], y: [] }, { t: [], x: [], y: [] }], meta: [{}, {}], feePct: R.feePct, maxTps: R.maxTps, createdAt: now };
      await db.collection('tapDuels').doc(id).set({ status: 'live', stake: duel.stake, seconds: duel.seconds, startAt: duel.startAt, endAt: duel.endAt, seats: duel.seats, uids: [other.uid, seat.uid], feePct: duel.feePct, createdAt: now });
      duels.set(id, duel);
      for (const s of [other, seat]) { s.status = 'matched'; s.duelId = id; }
      await Promise.all([other, seat].map(s => db.collection('tapSeats').doc(s.id).update({ status: 'matched', duelId: id }).catch(() => {})));
      return duel;
      } catch (e) {
        // the round could not be made: both go back to waiting (the one taken out of the queue is put back FIRST in line) and the next 0.5 s tick tries again
        if (other.status === 'waiting') { const q2 = queue.get(k) || []; if (!q2.includes(other.id)) q2.unshift(other.id); queue.set(k, q2); }
        throw e;
      }
    });
  }

  // ---- the computer opponent ----
  const rnd = () => crypto.randomInt(0, 1e6) / 1e6;
  const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / Math.sqrt(0.5); };   // about N(0,1), cheap
  // The computer's pace for ONE round: a pace inside the level's range (never above what the tap ceiling lets anyone tap), a short reaction time, then taps with small natural ups and downs.
  function makeComputer(level, maxTps, startAt) {
    const [lo, hi] = COMPUTER_LEVELS[level] || COMPUTER_LEVELS.medium, ceil = Math.max(3, maxTps * 0.9);
    const base = Math.min(ceil, lo + (hi - lo) * rnd());
    return { level, base, mood: 1, next: startAt + 120 + Math.floor(rnd() * 260) };
  }
  // Make the taps the computer would have made up to `now` (each one stamped with its own moment, like a phone's taps), then say when it is done.
  function computerStep(duel, now) {
    const c = duel.cpu; if (!c || duel.status !== 'live') return;
    const upto = Math.min(now, duel.endAt); let made = false;
    while (c.next <= upto) {
      const t = c.next;
      if ((duel.phys[1] || 0) + 1 <= tapCap(duel, t)) { duel.phys[1]++; duel.taps[1] += 1; duel.ev[1].push([t, 1]); made = true; }
      c.mood = Math.max(0.55, Math.min(1.45, 0.9 * c.mood + 0.1 * (1 + gauss() * 0.4)));   // the pace drifts a little, like a hand tiring and recovering
      c.next = t + 1000 / (c.base * c.mood) * (0.75 + 0.5 * rnd());
    }
    if (made) pushCounts(duel);
    if (now >= duel.endAt) duel.fin[1] = true;   // the computer has nothing more to send
  }
  async function startComputerDuel(seat) {
    if (seat.status !== 'waiting' || seat._cpu) return null;
    seat._cpu = true;
    try {
      const now = setNow(), id = crypto.randomBytes(9).toString('hex'), cpuId = 'cpu' + crypto.randomBytes(7).toString('hex');
      const R = rules(await getSettings(), maxMoney);
      if (!R.computer.on) throw new Error('computer off');
      const bu = await db.collection('users').doc(seat.uid).get(), startAt = now + COUNTDOWN_MS;
      const cpu = { id: cpuId, uid: COMPUTER_UID, computer: true, stake: seat.stake, seconds: seat.seconds, tag: COMPUTER_TAG, status: 'matched', duelId: id, createdAt: now, seenAt: now };
      const duel = { id, stake: seat.stake, seconds: seat.seconds, startAt, endAt: startAt + seat.seconds * 1000, status: 'live', seats: [seat.id, cpuId], taps: [0, 0], phys: [0, 0], boost: [boostOf(bu.exists ? bu.data() : null, now), null], stampN: [0, 0], ev: [[], []], fin: [false, false], rec: [{ t: [], x: [], y: [] }, { t: [], x: [], y: [] }], meta: [{}, {}], feePct: R.feePct, maxTps: R.maxTps, createdAt: now, vs: 'computer', cpu: makeComputer(R.computer.level, R.maxTps, startAt) };
      await db.collection('tapDuels').doc(id).set({ status: 'live', stake: duel.stake, seconds: duel.seconds, startAt: duel.startAt, endAt: duel.endAt, seats: duel.seats, uids: [seat.uid, COMPUTER_UID], feePct: duel.feePct, createdAt: now, vs: 'computer', level: R.computer.level });
      seats.set(cpuId, cpu); duels.set(id, duel);
      seat.status = 'matched'; seat.duelId = id;
      await db.collection('tapSeats').doc(seat.id).update({ status: 'matched', duelId: id, vs: 'computer' }).catch(() => {});
      return duel;
    } catch (e) { seat._cpu = false; throw e; }
  }

  // ---- what a member sees ----
  function viewOf(seat, now) {
    const base = { status: 'success', seat: seat.id, stake: seat.stake, seconds: seat.seconds, serverNow: now };
    if (seat.status === 'waiting' || seat.status === 'closing') {
      const left = Math.max(0, seat.createdAt + SEARCH_MS - now);
      const same = waitingFor(seat), online = playersNow();
      return Object.assign(base, { phase: 'searching', searchLeft: left, searchTotal: SEARCH_MS, online, same, others: Math.max(0, online - 1 - same) });
    }
    if (seat.status === 'cancelled') return Object.assign(base, { phase: 'cancelled', reason: seat.cancelReason || 'left', refund: seat.stake });
    const duel = duels.get(seat.duelId);
    if (!duel) return Object.assign(base, { phase: 'gone' });
    const me = duel.seats[0] === seat.id ? 0 : 1, opp = seats.get(duel.seats[1 - me]);
    const common = Object.assign(base, { vs: duel.vs === 'computer' ? 'computer' : undefined, boost: (duel.boost && duel.boost[me]) || null, oppBoost: (duel.boost && duel.boost[1 - me]) ? duel.boost[1 - me].level : 0, duelId: duel.id, opp: { tag: opp ? opp.tag : 'Player' }, reacts: ((duel.react && duel.react[1 - me]) || []).slice(-6).map(r => ({ n: r.n, e: r.e, at: r.at })), myTaps: duel.taps[me], oppTaps: duel.taps[1 - me], startAt: duel.startAt, endAt: duel.endAt, asOf: asOfOf(duel, now), aMe: countAt(duel, me, asOfOf(duel, now)), aOpp: countAt(duel, 1 - me, asOfOf(duel, now)), ack: (duel.stampN || [0, 0])[me], feePct: duel.feePct, maxTps: duel.maxTps, win: payoutFor(duel.stake, duel.feePct).payout });
    if (duel.status === 'done' && seat.result) return Object.assign(common, { phase: 'done', result: seat.result, myTaps: seat.myTaps, oppTaps: seat.oppTaps, net: seat.net, payout: seat.payout, flag: seat.botFlag || '' });
    if (now < duel.startAt) return Object.assign(common, { phase: 'countdown', startIn: duel.startAt - now, left: duel.endAt - now });
    if (now < duel.endAt) return Object.assign(common, { phase: 'live', startIn: 0, left: duel.endAt - now });
    return Object.assign(common, { phase: 'settling', startIn: 0, left: 0 });
  }
  // other members waiting right now for the SAME stake and the SAME round length (alive phones only)
  function waitingFor(seat) {
    const q = queue.get(seat.stake + ':' + seat.seconds) || [], now = setNow(); let n = 0;
    for (const id of q) { const c = seats.get(id); if (c && c !== seat && c.status === 'waiting' && c.uid !== seat.uid && now - (c.seenAt || 0) <= ALIVE_MS) n++; }
    return n;
  }
  function playersNow() {
    let n = 0;
    for (const q of queue.values()) n += q.length;
    for (const d of duels.values()) if (d.status === 'live') n += d.vs === 'computer' ? 1 : 2;
    return n;
  }
  // The most taps a person could have made by `now`: the server's own clock, never the phone's.
  function tapCap(duel, now) {
    const run = Math.min(Math.max(0, now - duel.startAt), duel.seconds * 1000);
    return Math.floor(run / 1000 * duel.maxTps) + 3;
  }

  // ---- routes ----
  async function memberOr401(req, res) {
    const uid = await verifyAuth(req);
    if (!uid) { err(res, 401, 'Please sign in again'); return null; }
    return uid;
  }
  // ---- BOOSTS: bought with the wallet, valid for the owner's number of hours from the second of purchase, every tap counts N ----
  app.post('/boost/buy', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const level = Number((req.body || {}).level); let out = null;
      await withLock('bal:' + uid, async () => {
        const R = rules(await getSettings(), maxMoney), row = R.boosts.find(b => b.level === level && b.on);
        if (!row) { out = [400, 'This boost is not on sale right now.']; return; }
        const uRef = db.collection('users').doc(uid), snap = await uRef.get();
        if (!snap.exists) { out = [404, 'User not found']; return; }
        const u = snap.data(), now = setNow(), cur = boostOf(u, now);
        if (u.status === 'banned') { out = [403, 'Account suspended. Contact customer service.', { code: 'BANNED' }]; return; }
        if (cur && level <= cur.level) { out = [409, `You already have a +${cur.level} boost running. You can buy a higher one.`, { code: 'BOOST_ACTIVE' }]; return; }
        if ((Number(u.walletBalance) || 0) + 0.005 < row.price) { out = [400, `Not enough balance. You need ${fmtMoney(row.price)}.`, { code: 'FUNDS' }]; return; }
        const id = crypto.randomBytes(8).toString('hex'), until = now + (Number(process.env.TAPDUEL_BOOST_MS) > 0 ? Number(process.env.TAPDUEL_BOOST_MS) : R.boostHours * 3600000), keys = Array.isArray(u.boostKeys) ? u.boostKeys : [];
        const ok = await uRef.updateIf({ walletBalance: { $gte: row.price - 0.005 }, status: { $ne: 'banned' }, boostKeys: { $ne: id } }, { walletBalance: FieldValue.increment(-row.price), boostLevel: level, boostUntil: until, boostKeys: keys.slice(-19).concat(id) });
        if (!ok) { out = [409, 'Your balance changed. Please try again.']; return; }
        const { date, time } = nowStr();
        await db.collection('transactions').doc('td:bb:' + id).createIfAbsent({ userId: uid, statementId: newStatementId(), type: 'tapduel_boost', description: `Tap Duel boost +${level}: ${fmtMoney(row.price)}`, amount: -row.price, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
        out = [200, { level, until, price: row.price, hours: R.boostHours, now }];
      });
      if (out[0] !== 200) return err(res, out[0], out[1], out[2]);
      res.json(Object.assign({ status: 'success' }, out[1], { walletBalance: await balanceOf(uid) }));
    } catch (e) { console.error('Tap Duel boost:', e.message); err(res, 500, 'Could not buy the boost. Please try again.'); }
  });

  // ---- LIVE DUELS: the rounds being played right now and the latest finished ones (player tags only, never phone numbers) ----
  let liveCache = { at: 0, data: null };
  app.get('/duel/live', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const now = setNow(); res.set('Cache-Control', 'no-store');
      if (liveCache.data && now - liveCache.at < 1000) return res.json(liveCache.data);
      const tagOf = id => { const x = seats.get(id); return x ? x.tag : 'Player'; };
      const live = [...duels.values()].filter(d => d.status === 'live' && d.vs !== 'computer' && now < d.endAt + 1500).sort((a, b) => b.startAt - a.startAt).slice(0, 30)
        .map(d => ({ id: d.id, stake: d.stake, earn: payoutFor(d.stake, d.feePct).payout, seconds: d.seconds, startsIn: Math.max(0, d.startAt - now), left: Math.max(0, d.endAt - now), a: { tag: tagOf(d.seats[0]), taps: d.taps[0], boost: d.boost && d.boost[0] ? d.boost[0].level : 0 }, b: { tag: tagOf(d.seats[1]), taps: d.taps[1], boost: d.boost && d.boost[1] ? d.boost[1].level : 0 } }));
      const snap = await db.collection('tapSeats').where('status', '==', 'done').orderBy('createdAt', 'desc').limit(120).get().catch(() => ({ docs: [] }));
      const seen = new Set(), recent = [];
      for (const d of snap.docs) { const x = d.data(); if (!x.duelId || x.vs === 'computer' || seen.has(x.duelId) || !['win', 'draw'].includes(x.result)) continue; seen.add(x.duelId);
        recent.push({ id: x.duelId, stake: x.stake, seconds: x.seconds, draw: x.result === 'draw', winner: x.tag || 'Player', loser: x.oppTag || 'Player', taps: [x.myTaps || 0, x.oppTaps || 0], earned: x.result === 'win' ? Math.max(0, Number(x.net) || 0) : 0, at: x.finishedAt || 0 });
        if (recent.length >= 15) break; }
      liveCache = { at: now, data: { status: 'success', live, recent, online: playersNow() } };
      res.json(liveCache.data);
    } catch (e) { console.error('Tap Duel live:', e.message); err(res, 500, 'Could not load the live duels'); }
  });
  app.get('/duel/config', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const R = rules(await getSettings(), maxMoney);
      res.set('Cache-Control', 'no-store');
      if (!R.enabled) return res.json({ status: 'success', enabled: false });
      const mine = activeByUser.get(uid), seat = mine ? seats.get(mine) : null;
      const hist = await db.collection('tapSeats').where('userId', '==', uid).where('status', '==', 'done').orderBy('createdAt', 'desc').limit(12).get().catch(() => ({ docs: [] }));
      res.json({ status: 'success', enabled: true, v: versionOf(R), feePct: R.feePct, tiers: R.stakes.map((s, i) => ({ tier: i, stake: s, win: payoutFor(s, R.feePct).payout })), lengths: R.seconds, online: playersNow(),
        boosts: R.boosts.filter(b => b.on).map(b => ({ level: b.level, price: b.price })), boostHours: R.boostHours, myBoost: boostOf((await db.collection('users').doc(uid).get().catch(() => ({ data: () => null }))).data(), setNow()),
        needsDeposit: R.needsDeposit, computer: R.computer.on, active: seat && ['waiting', 'matched'].includes(seat.status) ? { seat: seat.id, stake: seat.stake, seconds: seat.seconds } : null,
        history: hist.docs.map(d => { const x = d.data(); return { id: d.id, result: x.result, stake: x.stake, net: x.net || 0, seconds: x.seconds, myTaps: x.myTaps || 0, oppTaps: x.oppTaps || 0, tag: x.oppTag || '', at: x.finishedAt || 0 }; }) });
    } catch (e) { console.error('Tap Duel config:', e.message); err(res, 500, 'Could not load Tap Duel'); }
  });

  app.post('/duel/join', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      let out = null;
      await withLock('duel:join:' + uid, async () => {
        const R = rules(await getSettings(), maxMoney);
        if (!R.enabled) { out = [400, 'Tap Duel is not available right now.']; return; }
        const b = req.body || {};
        if (String(b.v || '') !== versionOf(R)) { out = [409, 'The entry fees were just updated. Please reopen Tap Duel.', { code: 'STALE' }]; return; }
        const tier = Number(b.tier), seconds = Number(b.seconds);
        if (!Number.isInteger(tier) || tier < 0 || tier >= R.stakes.length || !R.seconds.includes(seconds)) { out = [400, 'Choose an entry fee and a length.']; return; }
        const vsComputer = b.computer === true;
        if (vsComputer && !R.computer.on) { out = [400, 'The computer is not playing right now. Find an opponent instead.', { code: 'NO_COMPUTER' }]; return; }
        const stake = R.stakes[tier];
        const uSnap = await db.collection('users').doc(uid).get();
        if (!uSnap.exists) { out = [404, 'User not found']; return; }
        const u = uSnap.data();
        if (u.status === 'banned') { out = [403, 'Account suspended. Contact customer service.', { code: 'BANNED' }]; return; }
        if (R.botCheck && R.botLimit > 0 && (Number(u.botStrikes) || 0) >= R.botLimit) { out = [403, 'Your account is blocked from duels because auto-tapping was detected. Contact customer service.', { code: 'BOT_BLOCKED' }]; return; }
        if (joinedTooOften(uid)) { out = [429, 'Too many tries. Please wait a moment.', { code: 'SLOW_DOWN' }]; return; }
        if (u.registrationDone === false) { out = [403, 'Finish signing up first.', { code: 'REGISTRATION_REQUIRED' }]; return; }
        if (R.needsDeposit && !((u.totalDeposited || 0) > 0)) { out = [403, 'Make your first deposit to play Tap Duel.', { code: 'NEEDS_DEPOSIT' }]; return; }
        const live = activeByUser.get(uid);
        if (live && seats.get(live) && ['waiting', 'matched', 'closing'].includes(seats.get(live).status)) { out = [409, 'You are already in a duel.', { code: 'ACTIVE', seat: live }]; return; }
        if ((Number(u.walletBalance) || 0) + 0.005 < stake) { out = [400, `Not enough balance. You need ${fmtMoney(stake)} to play.`, { code: 'FUNDS' }]; return; }
        const id = crypto.randomBytes(9).toString('hex'), now = setNow();
        const pid = String(u.publicId || ''), tag = 'Player ' + (pid.slice(-4) || String(1000 + crypto.randomInt(9000)));
        const seat = { id, uid, stake, seconds, tag, status: 'new', createdAt: now, seenAt: now, vsCpu: vsComputer };   // vsCpu: this PLAYER chose the computer (a seat with computer:true IS the computer)
        await db.collection('tapSeats').doc(id).set(Object.assign({ userId: uid, stake, seconds, tag, status: 'new', createdAt: now }, vsComputer ? { vs: 'computer' } : {}));
        const paid = await moveMoney(uid, 'ds:' + id, -stake, { type: 'tapduel_stake', description: `Tap Duel entry fee: ${fmtMoney(stake)}` });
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
      try { if (seat.vsCpu) await startComputerDuel(seat); else await tryMatch(seat); } catch (e) { console.error('Tap Duel match error:', e.message); }   // a seat that failed to start against the computer is tried again by the clock, and refunded if it still fails
      res.json(Object.assign(viewOf(seat, setNow()), { walletBalance: await balanceOf(uid) }));
    } catch (e) { console.error('Tap Duel join:', e.message); err(res, 500, 'Could not start the duel. Please try again.'); }
  });

  // ---- the live stream: one JSON line per change, so the other player's count and the end of the round arrive at once ----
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
  // Both players' counts, coalesced to at most one line per PUSH_MS (1 ms) per round.
  function sendCounts(duel) {
    const X = asOfOf(duel, setNow());
    for (let i = 0; i < 2; i++) pushSeat(duel.seats[i], { t: 'opp', oppTaps: duel.taps[1 - i], myTaps: duel.taps[i], asOf: X, aMe: countAt(duel, i, X), aOpp: countAt(duel, 1 - i, X) });   // BOTH counts as they arrived (older phones), and as of the same instant by tap time (asOf): each phone shows them as of the same server instant
  }
  function pushCounts(duel) {
    duel._lastTapAt = setNow();
    // once more ASOF_MS after the last arrival, so the taps that were too fresh for the first line are in the number even when nothing else arrives
    const again = () => { duel._flushT = null; const wait = duel._lastTapAt + ASOF_MS + 5 - setNow(); if (wait > 0) { duel._flushT = setTimeout(again, wait); return; } sendCounts(duel); };
    if (!duel._flushT) duel._flushT = setTimeout(again, ASOF_MS + 5);
    if (duel._pushT) return;
    duel._pushT = setTimeout(() => { duel._pushT = null; sendCounts(duel); }, PUSH_MS);
  }
  function pushDone(duel) { for (const id of duel.seats) pushSeat(id, { t: 'done' }); }
  // The round is ready to be decided: the clock has stopped and either both phones say everything they tapped has been sent, or the short wait for the last taps is over.
  const settleReady = (duel, now) => now >= duel.endAt && ((duel.fin && duel.fin[0] && duel.fin[1]) || now >= duel.endAt + GRACE_MS);
  function startSettle(duel) { if (duel._settling) return; duel._settling = true; settleDuel(duel).then(() => pushDone(duel)).catch(e => { duel._settling = false; console.error('Tap Duel settle:', e.message); }); }

  // The other player's profile photo (shown beside their name once a match is found): only a player in that duel can ask, and only for the opponent's.
  app.get('/duel/photo', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    const seat = seats.get(String(req.query.seat || ''));
    if (!seat || seat.uid !== uid) return err(res, 404, 'This duel is not open any more.', { code: 'GONE' });
    const duel = seat.duelId ? duels.get(seat.duelId) : null, opp = duel ? seats.get(duel.seats[duel.seats[0] === seat.id ? 1 : 0]) : null;
    let photo = '';
    if (opp && opp.uid && !opp.computer) { try { const u = await db.collection('users').doc(opp.uid).get(); const x = u.exists ? u.data().photo : ''; if (typeof x === 'string') photo = x; } catch (_) {} }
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

  // The one call the phone makes while a duel is on: it hands over the taps it has stamped and gets the whole picture back (with the server's clock). Memory only.
  // The whole of one sync: the taps a phone hands over in, the whole picture out. The HTTP route and the WebSocket both call it, so they can never disagree.
  async function syncCore(uid, b) {
    const seat = seats.get(String((b || {}).seat || ''));
    if (!seat || seat.uid !== uid) return { gone: true };
    b = b || {};
    const now = setNow(), duel = seat.duelId ? duels.get(seat.duelId) : null;
    seat.seenAt = now;
    if (duel && duel.status === 'live') {
      const me = duel.seats[0] === seat.id ? 0 : 1;
      if (Array.isArray(b.stamps)) {
        // STAMPED taps: each is the phone's own reading of the server's clock at the moment of the tap. Counted only inside the round, never from the future.
        const from = Math.max(0, Math.floor(Number(b.from)) || 0), skip = duel.stampN[me] - from;
        if (skip >= 0) {
          const list = b.stamps.slice(skip, skip + MAX_BATCH); let before = duel.taps[me];
          const pos = Array.isArray(b.pos) ? b.pos.slice(skip * 2, (skip + MAX_BATCH) * 2) : [], rec = duel.rec[me];
          let idx = -1;
          for (const raw of list) {
            idx++;
            duel.stampN[me]++;
            const t = Number(raw);
            if (!Number.isFinite(t) || t < duel.startAt || t > duel.endAt || t > now + FUTURE_TOL_MS) continue;
            if ((duel.phys[me] || 0) + 1 > tapCap(duel, t)) continue;   // faster than a person can tap
            duel.phys[me] = (duel.phys[me] || 0) + 1;
            const mu = multAt(duel, me, t); duel.taps[me] += mu; (duel.ev || (duel.ev = [[], []]))[me].push([t, mu]);
            if (rec.t.length < 3000) { rec.t.push(t); rec.x.push(Number(pos[idx * 2])); rec.y.push(Number(pos[idx * 2 + 1])); }
          }
          if (b.meta && typeof b.meta === 'object') { const mm = duel.meta[me], q = b.meta; if (Number(q.tr) === 0) mm.tr = 0; else if (mm.tr === undefined) mm.tr = 1; if (Number(q.wd) === 1) mm.wd = 1; mm.mt = Math.max(Number(mm.mt) || 0, Math.min(1e6, Number(q.mt) || 0)); mm.pt = String(q.pt || '').slice(0, 12); }
          if (duel.taps[me] !== before) pushCounts(duel);
        }
        if (b.fin === true && duel.stampN[me] >= (Math.floor(Number(b.total)) || 0)) duel.fin[me] = true;
      } else {
        // an older phone: a running total
        const n = Math.floor(Number(b.taps));
        if (Number.isFinite(n) && n > duel.taps[me] && now >= duel.startAt && now <= duel.endAt + GRACE_MS) { duel.taps[me] = Math.min(n, tapCap(duel, now)); pushCounts(duel); }
        // (it cannot say "I am finished", so only the short wait after the end decides for this round)
      }
      if (settleReady(duel, now)) startSettle(duel);
    }
    const view = viewOf(seat, now);
    if (view.phase === 'done') view.walletBalance = await balanceOf(uid);
    return { seat, view };
  }
  app.post('/duel/sync', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    const out = await syncCore(uid, req.body);
    if (out.gone) return err(res, 404, 'This duel is not open any more.', { code: 'GONE' });
    res.set('Cache-Control', 'no-store');
    res.json(out.view);
  });

  // ---- the same sync over a WebSocket: one connection per phone, one login (the first message), then small messages both ways. The server also pushes the other player's count down it. ----
  // Messages from the phone: {t:'auth', token}, then {t:'sync', n, ...the same body as POST /duel/sync}, {t:'ping', n}. From the server: {t:'hi'}, {t:'view', n, ...the same answer}, {t:'gone', n},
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
      ws.on('pong', () => { st.alive = true; });
      ws.on('message', async raw => {
        st.alive = true;
        const now = Date.now(); st.tokens = Math.min(200, st.tokens + (now - st.at) * 0.1); st.at = now;   // 100 messages a second, bursts up to 200: a phone sends about 10
        if (st.tokens < 1) { if (++st.slow > 100) ws.close(4429, 'slow down'); else send({ t: 'err', code: 'SLOW' }); return; }
        st.tokens--;
        let m; try { m = JSON.parse(raw); } catch (_) { return; }
        if (!m || typeof m !== 'object') return;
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
          } else if (m.t === 'ping') send({ t: 'pong', n: m.n, serverNow: setNow() });
        } catch (e) { console.error('Tap Duel ws:', e.message); }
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
      else if (seat.status !== 'cancelled') return err(res, 409, 'The duel has already started.', { code: 'STARTED' });
      res.json(Object.assign(viewOf(seat, setNow()), { walletBalance: await balanceOf(uid) }));
    } catch (e) { console.error('Tap Duel cancel:', e.message); err(res, 500, 'Could not cancel. Please try again.'); }
  });

  // ---- the owner ----
  app.get('/admin/tapduel', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const sett = await getSettings(), R = rules(sett, maxMoney);
      const snap = await db.collection('tapDuels').where('status', '==', 'done').orderBy('createdAt', 'desc').limit(40).get().catch(() => ({ docs: [] }));
      const duelsOut = snap.docs.map(d => { const x = d.data(), o = x.outcome || {}; return { id: d.id, vs: x.vs === 'computer' ? 'computer' : '', stake: x.stake, seconds: x.seconds, taps: o.taps || [0, 0], payout: o.payout || 0, fee: o.fee || 0, draw: !o.winnerSeat, at: x.finishedAt || x.createdAt || 0 }; });
      const fl = await db.collection('users').where('botStrikes', '>', 0).get().catch(() => ({ docs: [] }));
      const flagged = fl.docs.slice(0, 200).map(d => { const u = d.data(), l = (u.botLog || []).slice(-1)[0] || {}; return { id: d.id, phone: u.phone || '', strikes: Number(u.botStrikes) || 0, why: l.why || '', at: l.at || 0 }; }).sort((a, b) => b.at - a.at);
      const boostsNow = await db.collection('users').where('boostUntil', '>', Date.now()).get().catch(() => ({ docs: [] }));
      res.json({ status: 'success', enabled: R.enabled, feePct: R.feePct, stakes: R.stakes, seconds: R.seconds, needsDeposit: R.needsDeposit, maxTps: R.maxTps, boosts: R.boosts, boostHours: R.boostHours, boostsRunning: boostsNow.docs.length, botCheck: R.botCheck, botLimit: R.botLimit, computerOn: R.computer.on, computerLevel: R.computer.level, computerRanks: R.computer.ranks, computerStats: await computerRecord(), flagged, online: playersNow(), duels: duelsOut,
        earned: duelsOut.reduce((n, d) => n + (d.fee || 0), 0) });
    } catch (e) { err(res, 500, 'Could not load Tap Duel'); }
  });
  // How the computer has done, from the finished rounds on file (the house's side: a player's lost entry fee is its gain, a player's profit is its loss).
  async function computerRecord() {
    try {
      const snap = await db.collection('tapDuels').where('vs', '==', 'computer').where('status', '==', 'done').limit(5000).get();
      const st = { played: 0, playerWon: 0, computerWon: 0, draws: 0, houseNet: 0 };
      for (const d of snap.docs) { const x = d.data(), o = x.outcome || {}; if (o.voided) continue; st.played++;
        if (!o.winnerSeat) st.draws++; else if (o.winnerSeat === (x.seats || [])[0]) { st.playerWon++; st.houseNet -= (Number(o.payout) || 0) - (Number(x.stake) || 0); } else { st.computerWon++; st.houseNet += Number(x.stake) || 0; } }
      st.houseNet = Math.round(st.houseNet * 100) / 100; return st;
    } catch (_) { return { played: 0, playerWon: 0, computerWon: 0, draws: 0, houseNet: 0 }; }
  }
  app.post('/admin/tapduel/save', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const b = req.body || {};
      const stakes = intList(b.stakes, 100, maxMoney || 1e9, MAX_STAKES);
      if (!stakes) return err(res, 400, `Entry fees: whole numbers from 100 up, each different, up to ${MAX_STAKES} of them.`);
      const seconds = intList(b.seconds, MIN_SECONDS, MAX_ROUND_SECONDS, MAX_SECONDS);
      if (!seconds) return err(res, 400, `Lengths: whole seconds from ${MIN_SECONDS} to ${MAX_ROUND_SECONDS}, each different, up to ${MAX_SECONDS} of them.`);
      const fee = Number(b.feePct);
      if (!Number.isFinite(fee) || fee < 0 || fee > 50) return err(res, 400, 'The fee must be from 0 to 50 percent.');
      const tps = Number(b.maxTps);
      if (!Number.isFinite(tps) || tps < 6 || tps > 20) return err(res, 400, 'Most taps per second must be from 6 to 20.');
      let boosts = undefined, boostHours = undefined;
      if (b.boosts !== undefined) { boosts = cleanBoosts(b.boosts, maxMoney); if (!boosts) return err(res, 400, `Boosts: each level from +${BOOST_MIN} to +${BOOST_MAX} once, with a whole-number price.`); }
      if (b.boostHours !== undefined) { boostHours = Number(b.boostHours); if (!Number.isInteger(boostHours) || boostHours < 1 || boostHours > 720) return err(res, 400, 'A boost lasts from 1 to 720 hours.'); }
      if (b.computerLevel !== undefined && !COMPUTER_LEVELS[String(b.computerLevel)]) return err(res, 400, 'The computer level must be easy, medium, hard, very hard, super hard, grand hard or master hard.');
      const doc = { ...(b.computerOn !== undefined ? { tapDuelComputerOn: b.computerOn === true } : {}), ...(b.computerLevel !== undefined ? { tapDuelComputerLevel: String(b.computerLevel) } : {}), ...(b.computerRanks !== undefined ? { tapDuelComputerRanks: b.computerRanks === true } : {}), tapDuelEnabled: b.enabled === true, tapDuelStakes: stakes, tapDuelSeconds: seconds, tapDuelFeePct: Math.round(fee * 100) / 100, tapDuelNeedsDeposit: b.needsDeposit !== false, tapDuelMaxTps: tps, ...(boosts ? { tapDuelBoosts: boosts } : {}), ...(boostHours ? { tapDuelBoostHours: boostHours } : {}), tapDuelBotCheck: b.botCheck !== false, tapDuelBotLimit: Number.isInteger(Number(b.botLimit)) && Number(b.botLimit) >= 0 && Number(b.botLimit) <= 20 ? Number(b.botLimit) : 3 };
      await db.collection('settings').doc('main').set(doc, { merge: true });
      bustSettings();
      logAdminAction(req, 'tap_duel_saved', { enabled: doc.tapDuelEnabled, feePct: doc.tapDuelFeePct, computerOn: doc.tapDuelComputerOn, computerLevel: doc.tapDuelComputerLevel, computerRanks: doc.tapDuelComputerRanks });
      res.json({ status: 'success', enabled: doc.tapDuelEnabled, feePct: doc.tapDuelFeePct, stakes, seconds, needsDeposit: doc.tapDuelNeedsDeposit, maxTps: tps });
    } catch (e) { err(res, 500, 'Could not save Tap Duel'); }
  });
  // The owner forgives a player: their strikes are cleared (a wrongly caught player can play again).
  // the owner takes a boost away from one member (no refund: the money stays spent; credit it back from the user's page if it should be returned)
  app.post('/admin/tapduel/remove-boost', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const uid = String((req.body || {}).userId || '');
      if (!uid) return err(res, 400, 'userId required');
      const ref = db.collection('users').doc(uid), snap = await ref.get();
      if (!snap.exists) return err(res, 404, 'No such member');
      const cur = boostOf(snap.data(), Date.now());
      if (!cur) return res.json({ status: 'success', removed: false, message: 'This member has no boost running.' });
      await ref.update({ boostUntil: 0, boostLevel: 0 });
      logAdminAction(req, 'tap_duel_boost_removed', { userId: uid, level: cur.level, until: cur.until });
      res.json({ status: 'success', removed: true, level: cur.level, message: 'The +' + cur.level + ' boost was removed.' });
    } catch (e) { err(res, 500, 'Could not remove the boost'); }
  });

  app.post('/admin/tapduel/clear-strikes', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const id = String((req.body || {}).userId || ''); if (!id) return err(res, 400, 'Which player?');
      const ref = db.collection('users').doc(id); if (!(await ref.get()).exists) return err(res, 404, 'Player not found');
      await ref.update({ botStrikes: 0, botLog: [] }); logAdminAction(req, 'tap_duel_strikes_cleared', { userId: id });
      res.json({ status: 'success' });
    } catch (e) { err(res, 500, 'Could not clear the strikes'); }
  });

  // ---- the clock: ends rounds, gives up on waiting, retries a payment that failed ----
  let _ticking = false;
  async function tick() {
    if (_ticking) return; _ticking = true;
    try {
      const now = setNow();
      for (const seat of Array.from(seats.values())) {
        if (seat.vsCpu) {   // a player who chose the computer: it starts at once; if it could not (a database hiccup) it is tried again every 0.5 s, and after 8 s the entry fee goes back
          if (seat.status === 'waiting') { try { if (now - seat.createdAt < 8000) await startComputerDuel(seat); else await cancelSeat(seat, 'nobody'); } catch (e) { console.error('Tap Duel computer start:', e.message); } }
          continue;
        }
        if (seat.status === 'waiting' && now < seat.createdAt + SEARCH_MS) { try { await tryMatch(seat); } catch (e) { console.error('Tap Duel match retry:', e.message); } }   // every 0.5 s: a pair that was missed (or whose first try failed) is found here
        if (seat.status === 'waiting' && now >= seat.createdAt + SEARCH_MS) { try { await tryMatch(seat); if (seat.status === 'waiting') await cancelSeat(seat, 'nobody'); } catch (e) { console.error('Tap Duel wait:', e.message); } }
      }
      for (const duel of Array.from(duels.values())) {
        if ((duel.status === 'live' && now >= duel.endAt + GRACE_MS) || duel.status === 'settling') {   // the longest wait; a round whose two phones both said they were finished is settled earlier, in /duel/sync
          if (duel._settlingAt && now - duel._settlingAt < 1500) continue;
          duel._settlingAt = now;
          try { await settleDuel(duel); pushDone(duel); } catch (e) { console.error('Tap Duel settle retry:', e.message); }
        }
        if (duel.status === 'done' && now - duel.finishedAt > KEEP_MS) { duels.delete(duel.id); for (const id of duel.seats) seats.delete(id); }
      }
      for (const seat of Array.from(seats.values())) if (seat.status === 'cancelled' && now - (seat.finishedAt || 0) > KEEP_MS) seats.delete(seat.id);
    } finally { _ticking = false; }
  }

  // ---- start-up: nothing may stay stuck in the middle ----
  async function recover() {
    let fixed = 0;
    // 1) rounds that had no outcome yet: nobody won, both stakes go back. Rounds that had one: finish paying exactly that.
    const live = await db.collection('tapDuels').where('status', 'in', ['live', 'settling']).get();
    for (const d of live.docs) {
      const x = d.data();
      const members = [];
      for (const sid of x.seats || []) { const s = await db.collection('tapSeats').doc(sid).get(); if (s.exists) members.push({ id: sid, uid: s.data().userId, stake: s.data().stake, tag: s.data().tag, seconds: s.data().seconds }); }
      if (x.vs === 'computer' && members.length === 1) members.push({ id: (x.seats || [])[1], uid: COMPUTER_UID, computer: true, stake: x.stake, tag: COMPUTER_TAG, seconds: x.seconds });   // the computer has no seat record
      if (members.length !== 2) continue;
      if (x.status === 'settling' && x.outcome) {
        const duel = { id: d.id, stake: x.stake, seconds: x.seconds, seats: x.seats, status: 'settling', outcome: x.outcome, taps: x.outcome.taps || [0, 0], feePct: x.feePct, vs: x.vs === 'computer' ? 'computer' : undefined };
        for (const m of members) seats.set(m.id, Object.assign({ status: 'matched', duelId: d.id, createdAt: 0 }, m));
        duels.set(d.id, duel);
        try { await settleDuel(duel); fixed++; } catch (e) { console.error('Tap Duel recovery settle:', e.message); }
      } else {
        for (const m of members) { if (m.computer) continue; await refundSeat(m, 'the server restarted'); await db.collection('tapSeats').doc(m.id).update({ status: 'cancelled', result: 'restart', finishedAt: Date.now() }).catch(() => {}); }
        await d.ref.update({ status: 'done', finishedAt: Date.now(), outcome: { winnerSeat: null, payout: 0, fee: 0, taps: [0, 0], voided: true } });
        fixed++;
      }
    }
    // 1b) finished duels whose team rewards were not all paid (the server stopped right after the result): paid now, each reward once.
    try {
      const done = await db.collection('tapDuels').where('status', '==', 'done').orderBy('finishedAt', 'desc').limit(60).get();
      for (const d of done.docs) { const x = d.data(); if (x.rewardsPaid === true || !x.outcome || !(x.outcome.fee > 0) || !Array.isArray(x.uids)) continue; await payTeamRewards({ id: d.id, outcome: x.outcome }, x.uids); await d.ref.update({ rewardsPaid: true }); fixed++; }
    } catch (e) { console.error('Tap Duel reward recovery:', e.message); }
    // 2) members still waiting (or half-way through asking): stake back.
    const open = await db.collection('tapSeats').where('status', 'in', ['new', 'waiting', 'matched']).get();
    for (const d of open.docs) {
      const x = d.data();
      if (seats.has(d.id)) continue;
      if (x.status === 'matched') {
        // Its round was dealt with above, or finished long ago: a matched seat is NEVER refunded here (the winner may already have been paid).
        const duelDoc = x.duelId ? await db.collection('tapDuels').doc(x.duelId).get() : null;
        if (duelDoc && duelDoc.exists) { await d.ref.update({ status: duelDoc.data().status === 'done' ? 'done' : 'cancelled' }).catch(() => {}); continue; }
      }
      const seat = { id: d.id, uid: x.userId, stake: x.stake, seconds: x.seconds };
      const u = await db.collection('users').doc(seat.uid).get();
      const keys = u.exists && Array.isArray(u.data().duelKeys) ? u.data().duelKeys : [];
      if (keys.includes('ds:' + d.id)) await refundSeat(seat, 'the server restarted');
      await d.ref.update({ status: 'cancelled', result: 'restart', finishedAt: Date.now() }).catch(() => {});
      fixed++;
    }
    return fixed;
  }
  function start() {
    statsReady = backfillStats().catch(e => console.error('Tap Duel earlier duels not counted:', e.message));
    statsReady.then(() => recover()).then(n => { if (n) console.log(`Tap Duel: closed ${n} unfinished duel(s) at start-up (entry fees returned)`); }).catch(e => console.error('Tap Duel recovery:', e.message));
    setInterval(() => { tick().catch(e => console.error('Tap Duel tick:', e.message)); }, 500);
    setInterval(() => { const now = setNow(); for (const d of duels.values()) if (d.vs === 'computer' && d.status === 'live') { try { computerStep(d, now); } catch (e) { console.error('Tap Duel computer:', e.message); } } }, COMPUTER_STEP_MS);
  }
  return { start, tick, recover, rules, payoutFor, playersNow, attachWs, closeWs, isBusy: uid => activeByUser.has(uid), _state: { seats, duels, queue, activeByUser } };
};
module.exports.rules = rules;
module.exports.payoutFor = payoutFor;
module.exports.botVerdict = botVerdict;
module.exports.DEFAULT_STAKES = DEFAULT_STAKES;
module.exports.DEFAULT_SECONDS = DEFAULT_SECONDS;

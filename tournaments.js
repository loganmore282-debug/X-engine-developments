'use strict';
// MATATU TOURNAMENTS (the server side): tournaments with a fixed number of players, a joining fee, groups, knockout rounds and one champion who takes the prize pool.
// The bracket maths is in tournament-engine.js (pure); the games themselves are the ordinary Matatu games (matatu.js starts them, with NO entry fee: the joining fee already paid for them).
//
// THE OWNER'S RULES: a player picks a tournament, pays the joining fee, is put in a group; the groups play; the top players go through the knockout rounds; the champion receives 75% of the
// total pool, the house keeps 25% (both are settings). When every place is taken, registration closes and the tournament begins. The owner edits the tournaments (name, joining fee, number of
// players, on/off) in the admin panel; each tournament type always has ONE open tournament that players can join (the next opens as soon as one is full).
//
// MONEY (read this before changing anything). A member's wallet moves through ONE function (moveMoney in matatu.js): each movement carries a KEY that is written in the SAME atomic update as the
// balance, so a retry, a crash or a second tap can never move money twice. The doors:
//     "tj:<tournament>:<member>:<n>"   the joining fee leaves the wallet (n = how many times this member joined this tournament, so leaving and joining again is a new payment)
//     "tl:<tournament>:<member>:<n>"   the joining fee comes back: the member LEFT before the tournament filled
//     "tc:<tournament>:<member>:<n>"   the joining fee comes back: the owner CANCELLED the tournament
//   (the member is in every key because the key also names the ledger row: without it the second player's row would collide with the first's)
//     "tw:<tournament>"       the champion is paid (the prize is written into the tournament BEFORE anybody is paid: status "paying")
//   * A joining entry is written first ("new"), then paid, then marked "in". A crash in between is found at start-up: a paid "new" entry is refunded.
//   * Nobody is ever refunded after the tournament has begun except by the owner's cancel (everybody, in full).
//   * A game that stays level (or is cancelled because both phones were lost) is played again; after the replays the server decides with a checkable draw.
//   * A player who does not press Play in time loses by walkover (both absent: a checkable draw in the knockout, no winner in a group game).
const crypto = require('node:crypto');
const T = require('./tournament-engine.js');

const DEFAULT_TYPES = [
  { id: 'rookie', name: 'Rookie', fee: 1000, cap: 4, on: true }, { id: 'starter', name: 'Starter', fee: 2000, cap: 8, on: true }, { id: 'bronze', name: 'Bronze', fee: 3000, cap: 16, on: true },
  { id: 'silver', name: 'Silver', fee: 5000, cap: 32, on: true }, { id: 'gold', name: 'Gold', fee: 10000, cap: 64, on: true }, { id: 'platinum', name: 'Platinum', fee: 20000, cap: 128, on: true },
  { id: 'diamond', name: 'Diamond', fee: 30000, cap: 256, on: true }, { id: 'master', name: 'Master', fee: 50000, cap: 512, on: true }, { id: 'champion', name: 'Champion', fee: 100000, cap: 1024, on: true },
  { id: 'legend', name: 'Legend', fee: 200000, cap: 2048, on: true }];
const MAX_TYPES = 20, MIN_FEE = 500, REPLAYS = 2;

const intIn = (v, lo, hi, d) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };

module.exports = function mountTournaments(ctx) {
  const { app, db, FieldValue, withLock, getSettings, bustSettings, verifyAuth, verifyOwner, logAdminAction, fmtMoney, maxMoney, FAST,
    moveMoney, startTourDuel, voidTourDuel, balanceOf, notify } = ctx;
  const now = () => Date.now();
  const err = (res, code, message, extra) => res.status(code).json(Object.assign({ status: 'error', message }, extra || {}));

  // ---- the owner's settings ----
  function cleanTypes(list, maxFee) {
    if (!Array.isArray(list)) return null;
    const out = [], ids = new Set();
    for (const t of list) {
      if (!t || typeof t !== 'object') return null;
      const id = String(t.id || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24), name = String(t.name || '').trim().replace(/\s+/g, ' ');
      const fee = Number(t.fee), cap = Number(t.cap);
      if (!id || ids.has(id) || name.length < 2 || name.length > 24 || !Number.isInteger(fee) || fee < MIN_FEE || fee > (maxFee || 1e9) || !T.isCap(cap)) return null;
      ids.add(id); out.push({ id, name, fee, cap, on: t.on !== false });
    }
    return out.length && out.length <= MAX_TYPES ? out : null;
  }
  function rules(s) {
    s = s || {};
    return { enabled: s.tourEnabled !== false, types: cleanTypes(s.tourTypes, maxMoney) || DEFAULT_TYPES.map(x => Object.assign({}, x)), champPct: intIn(s.tourChampPct, 50, 100, 75),
      startDelaySecs: intIn(s.tourStartDelaySecs, FAST ? 0 : 10, 3600, 180), playSecs: intIn(s.tourPlaySecs, FAST ? 2 : 60, 3600, 600), breakSecs: intIn(s.tourBreakSecs, FAST ? 0 : 5, 600, 45),
      needsDeposit: s.tapDuelNeedsDeposit !== false };
  }

  // ---- what is in memory ----
  const tours = new Map();            // id -> the tournament (see newRuntime)
  const col = n => db.collection(n);
  const tagOf = u => { const pid = String(u.publicId || ''); return 'Player ' + (pid.slice(-4) || String(1000 + crypto.randomInt(9000))); };
  const prizeOf = (t, pct) => T.split(t.fee * t.cap, pct).payout;
  function newRuntime(id, d) {
    return { id, typeId: d.typeId, name: d.name, fee: d.fee, cap: d.cap, champPct: d.champPct || 75, status: d.status || 'open', createdAt: d.createdAt || now(), seed: d.seed || '', startAt: d.startAt || 0, startedAt: d.startedAt || 0,
      finishedAt: d.finishedAt || 0, groups: d.groups || [], cur: d.cur || null, nextAt: d.nextAt || 0, champion: d.champion || '', championTag: d.championTag || '', payout: d.payout || 0, house: d.house || 0, pool: d.pool || 0,
      startDelayMs: d.startDelayMs || 0, playMs: d.playMs || 0, breakMs: d.breakMs || 0, cancelReason: d.cancelReason || '', joined: d.joined || 0, players: new Map(), matches: new Map() };
  }
  const saveTour = (t, f) => { Object.assign(t, f); return col('tournaments').doc(t.id).update(f).catch(e => console.error('Matatu tournament not saved:', e.message)); };
  const saveMatch = (t, m) => col('tourMatches').doc(t.id + ':' + m.id).set(matchDoc(t, m)).catch(e => console.error('Matatu tournament game not saved:', e.message));
  const matchDoc = (t, m) => ({ tid: t.id, mid: m.id, stage: m.stage, sub: m.sub, idx: m.idx, group: m.group === undefined ? -1 : m.group, a: m.a, b: m.b, status: m.status, ready: m.ready || {}, openAt: m.openAt || 0, joinBy: m.joinBy || 0,
    duelId: m.duelId || '', winner: m.winner || '', reason: m.reason || '', totals: m.totals || null, replays: m.replays || 0 });
  const stageDef = (t, id) => T.stages(t.cap).find(s => s.id === id);

  // ---- making a tournament ----
  async function createTour(type, R) {
    const id = crypto.randomBytes(8).toString('hex');
    const d = { typeId: type.id, name: type.name, fee: type.fee, cap: type.cap, champPct: R.champPct, status: 'open', createdAt: now(), seed: crypto.randomBytes(16).toString('hex'), joined: 0,
      startDelayMs: R.startDelaySecs * 1000, playMs: R.playSecs * 1000, breakMs: R.breakSecs * 1000 };
    await col('tournaments').doc(id).set(d);
    const t = newRuntime(id, d); tours.set(id, t); return t;
  }
  let _ensuring = false;
  // every enabled type has exactly one OPEN tournament. An empty open one that no longer matches the owner's list (name, fee or places changed) is replaced.
  async function ensureOpen() {
    if (_ensuring) return; _ensuring = true;
    try {
      const R = rules(await getSettings());
      const byType = new Map(R.types.map(x => [x.id, x]));
      for (const t of Array.from(tours.values())) {
        if (t.status !== 'open' || t.players.size > 0) continue;
        const ty = byType.get(t.typeId);
        if (!R.enabled || !ty || !ty.on || ty.fee !== t.fee || ty.cap !== t.cap || ty.name !== t.name || t.champPct !== R.champPct || t.startDelayMs !== R.startDelaySecs * 1000 || t.playMs !== R.playSecs * 1000 || t.breakMs !== R.breakSecs * 1000) {
          await withLock('tour:' + t.id, async () => { if (t.status === 'open' && t.players.size === 0) { await saveTour(t, { status: 'cancelled', finishedAt: now(), cancelReason: 'replaced' }); tours.delete(t.id); } });
        }
      }
      if (!R.enabled) return;
      for (const ty of R.types) {
        if (!ty.on) continue;
        if (Array.from(tours.values()).some(t => t.typeId === ty.id && t.status === 'open')) continue;
        await createTour(ty, R);
      }
    } catch (e) { console.error('Matatu tournaments (open ones):', e.message); } finally { _ensuring = false; }
  }

  // ---- joining and leaving ----
  const joinTimes = new Map();
  const tooOften = uid => { const t0 = now(), a = (joinTimes.get(uid) || []).filter(x => t0 - x < 60000); a.push(t0); joinTimes.set(uid, a); if (joinTimes.size > 5000) joinTimes.clear(); return a.length > 20; };
  const entryId = (tid, uid) => tid + ':' + uid;
  async function joinCore(uid, body) {
    const tid = String(body.id || '');
    return withLock('tour:' + tid, async () => {
      const t = tours.get(tid);
      if (!t) return [404, 'That tournament is not available.'];
      const R = rules(await getSettings());
      if (!R.enabled) return [400, 'Tournaments are not available right now.'];
      if (t.status !== 'open') return [409, t.status === 'full' || t.status === 'running' ? 'This tournament is full. Registration is closed.' : 'That tournament is closed.', { code: 'CLOSED' }];
      if (t.players.has(uid)) return [409, 'You have already joined this tournament.', { code: 'JOINED' }];
      if (t.players.size >= t.cap) return [409, 'This tournament is full. Registration is closed.', { code: 'CLOSED' }];
      const uSnap = await db.collection('users').doc(uid).get();
      if (!uSnap.exists) return [404, 'User not found'];
      const u = uSnap.data();
      if (u.status === 'banned') return [403, 'Account suspended. Contact customer service.', { code: 'BANNED' }];
      if (u.registrationDone === false) return [403, 'Finish signing up first.', { code: 'REGISTRATION_REQUIRED' }];
      if (R.needsDeposit && !((u.totalDeposited || 0) > 0)) return [403, 'Make your first deposit to play Matatu.', { code: 'NEEDS_DEPOSIT' }];
      if (tooOften(uid)) return [429, 'Too many tries. Please wait a moment.', { code: 'SLOW_DOWN' }];
      if ((Number(u.walletBalance) || 0) + 0.005 < t.fee) return [400, `Not enough balance. You need ${fmtMoney(t.fee)} to join.`, { code: 'FUNDS' }];
      const eRef = col('tourEntries').doc(entryId(tid, uid)), prev = await eRef.get(), n = prev.exists ? (Number(prev.data().n) || 0) + 1 : 1, tag = tagOf(u);
      await eRef.set({ tid, uid, n, tag, status: 'new', fee: t.fee, at: now() });
      const paid = await moveMoney(uid, 'tj:' + tid + ':' + uid + ':' + n, -t.fee, { type: 'tournament_fee', description: `${t.name} tournament joining fee: ${fmtMoney(t.fee)}` });
      if (paid !== 'ok') { await eRef.update({ status: 'refused' }).catch(() => {}); return [400, `Not enough balance. You need ${fmtMoney(t.fee)} to join.`, { code: 'FUNDS' }]; }
      t.players.set(uid, { uid, tag, n, out: '' });
      await eRef.update({ status: 'in' }).catch(() => {});
      const patch = { joined: t.players.size };
      if (t.players.size >= t.cap) { patch.status = 'full'; patch.startAt = now() + t.startDelayMs; patch.pool = t.fee * t.cap; }
      await saveTour(t, patch);
      if (patch.status === 'full') { ensureOpen().catch(() => {}); }
      return [200, t];
    });
  }
  async function leaveCore(uid, body) {
    const tid = String(body.id || '');
    return withLock('tour:' + tid, async () => {
      const t = tours.get(tid), p = t && t.players.get(uid);
      if (!t || !p) return [404, 'You are not in that tournament.'];
      if (t.status !== 'open') return [409, 'Registration is closed. You can no longer leave this tournament.', { code: 'CLOSED' }];
      const r = await moveMoney(uid, 'tl:' + tid + ':' + uid + ':' + p.n, t.fee, { type: 'tournament_refund', description: `${t.name} tournament joining fee returned: ${fmtMoney(t.fee)}` });
      if (r === 'refused') return [500, 'Could not return the joining fee. Please try again.'];
      t.players.delete(uid);
      await col('tourEntries').doc(entryId(tid, uid)).update({ status: 'left', leftAt: now() }).catch(() => {});
      await saveTour(t, { joined: t.players.size });
      return [200, t];
    });
  }

  // ---- the games of a running tournament ----
  const matchesOf = (t, ids) => (ids || []).map(id => t.matches.get(id)).filter(Boolean);
  const curMatches = t => (t.cur ? matchesOf(t, t.cur.mids) : []);
  const tagFor = (t, uid) => (t.players.get(uid) || {}).tag || 'Player';
  async function addMatches(t, list, status) {
    const t0 = now();
    for (const x of list) {
      const m = { id: x.id, stage: x.stage, sub: x.sub, idx: x.idx, group: x.group, a: x.a, b: x.b, status: status || 'ready', ready: {}, openAt: t0, joinBy: t0 + t.playMs, duelId: '', winner: '', reason: '', totals: null, replays: 0 };
      t.matches.set(m.id, m);
    }
    for (let i = 0; i < list.length; i += 150) await Promise.all(list.slice(i, i + 150).map(x => saveMatch(t, t.matches.get(x.id))));
  }
  // (in the test mode the alerts that were handed to the push sender are kept in memory and shown on the owner page, so a test can see who was asked to play)
  const alertLog = [];
  function alertMembers(uids, msg) { try { if (FAST) { alertLog.push({ uids: Array.from(new Set(uids)), type: msg.type, url: msg.url, title: msg.title, body: msg.body }); if (alertLog.length > 200) alertLog.shift(); } if (notify) notify(uids, msg); } catch (_) {} }
  function notifyRound(t, list) {   // every member who has a game in this round is told to open the app and tap Play
    try { const uids = []; for (const m of list) { uids.push(m.a, m.b); } const st = stageDef(t, list[0] && list[0].stage);
      alertMembers(uids, { type: 'tour', tag: 'td-tour-' + t.id, url: '/?tour=' + t.typeId, title: t.name + ' tournament', body: (st ? st.name : 'Your game') + ' is ready. Open Matatu and tap Play.' }); } catch (_) {}
  }
  async function beginTour(t) {
    const uids = Array.from(t.players.keys()), groups = T.drawGroups(uids, t.seed);
    await saveTour(t, { status: 'running', startedAt: now(), groups, cur: null });
    await openGroupRound(t, 0);
  }
  async function openGroupRound(t, sub) {
    const list = []; t.groups.forEach((g, gi) => list.push(...T.groupMatches(gi, g, sub)));
    await addMatches(t, list);
    await saveTour(t, { cur: { stage: 'group', sub, mids: list.map(m => m.id) }, nextAt: 0 });
    notifyRound(t, list);
  }
  async function openKnockout(t, stageId, pairs) {
    const list = T.knockoutMatches(stageId, pairs);
    await addMatches(t, list);
    await saveTour(t, { cur: { stage: stageId, sub: 0, mids: list.map(m => m.id) }, nextAt: 0 });
    notifyRound(t, list);
  }
  // the group stage is over: the table of every group, who goes through, who is out; then the first knockout round
  function groupTables(t) {
    return t.groups.map((g, gi) => {
      const done = []; for (const m of t.matches.values()) if (m.stage === 'group' && m.group === gi && m.status === 'done') done.push({ a: m.a, b: m.b, winner: m.winner, totals: m.totals });
      return T.standings(g, done, t.seed);
    });
  }
  async function endGroupStage(t) {
    const tables = groupTables(t), qual = tables.map(rows => ({ first: rows[0].uid, second: rows[1].uid }));
    for (const rows of tables) for (const r of rows) if (!r.qualified) { const p = t.players.get(r.uid); if (p) p.out = 'Group Stage'; }
    const pairs = T.firstKnockout(qual);
    const stages = T.stages(t.cap); await openKnockout(t, stages[1].id, pairs);
  }
  async function endKnockoutRound(t) {
    const ms = curMatches(t).sort((x, y) => x.idx - y.idx), winners = ms.map(m => m.winner), st = stageDef(t, t.cur.stage);
    for (const m of ms) { const loser = m.winner === m.a ? m.b : m.a, p = t.players.get(loser); if (p) p.out = st.name; }
    if (st.players === 2) return finishTour(t, ms[0].winner);
    const stages = T.stages(t.cap), next = stages[stages.findIndex(s => s.id === st.id) + 1];
    await openKnockout(t, next.id, T.nextKnockout(winners));
  }
  async function finishTour(t, champ) {
    const pool = t.fee * t.joined, s = T.split(pool, t.champPct), p = t.players.get(champ);
    await saveTour(t, { status: 'paying', champion: champ, championTag: p ? p.tag : 'Player', pool, payout: s.payout, house: s.house, cur: null, nextAt: 0 });
    await payChampion(t);
  }
  async function payChampion(t) {
    if (t.status !== 'paying') return;
    const r = await moveMoney(t.champion, 'tw:' + t.id, t.payout, { type: 'tournament_win', description: `${t.name} tournament champion: ${fmtMoney(t.payout)}`, profit: t.payout - t.fee });
    if (r === 'refused') throw new Error('the champion could not be paid');
    await saveTour(t, { status: 'done', finishedAt: now() });
    try { alertMembers([t.champion], { type: 'tour', tag: 'td-tour-win-' + t.id, url: '/?tour=' + t.typeId, title: 'You are the champion!', body: `You won the ${t.name} tournament: ${fmtMoney(t.payout)}.` }); } catch (_) {}
    for (const p of t.players.values()) p.out = p.uid === t.champion ? '' : p.out;
    const h = setTimeout(() => { tours.delete(t.id); }, FAST ? 60000 : 30 * 60000); if (h.unref) h.unref();   // kept in memory a while: the players are shown the result
  }
  async function finishMatch(t, m, winner, reason, totals) {
    m.status = 'done'; m.winner = winner || ''; m.reason = reason || ''; m.totals = totals || m.totals; m.duelId = m.duelId || '';
    await saveMatch(t, m);
    for (const u of [m.a, m.b]) { const p = t.players.get(u); if (p) p.last = { mid: m.id, stage: m.stage, won: !!winner && winner === u, reason: m.reason, draw: !winner }; }
  }
  // a game that could not be decided (level, or both phones lost): played again; after the replays the server decides with the checkable draw
  async function undecided(t, m, why) {
    m.replays = (m.replays || 0) + 1;
    if (m.replays > REPLAYS) { const w = T.pick(t.seed, m.id) === 0 ? m.a : m.b; await finishMatch(t, m, w, 'tiebreak'); return; }
    m.status = 'ready'; m.ready = {}; m.duelId = ''; m.openAt = now(); m.joinBy = now() + t.playMs; m.note = why; await saveMatch(t, m);
  }
  // the result of a game that was played (called by matatu.js when the game is settled)
  async function onDuelDone(duel, res) {
    const info = duel.tour; if (!info) return;
    const t = tours.get(info.tid); if (!t) return;
    await withLock('tour:' + t.id, async () => {
      const m = t.matches.get(info.mid);
      if (!m || m.status !== 'live' || m.duelId !== duel.id) return;
      if (t.status !== 'running') return;
      const tot = res.totals ? [Number(res.totals[m.a]) || 0, Number(res.totals[m.b]) || 0] : null;
      if (res.winnerUid && (res.winnerUid === m.a || res.winnerUid === m.b)) await finishMatch(t, m, res.winnerUid, 'played', tot);
      else await undecided(t, m, res.voided ? 'voided' : 'level');
    });
  }
  async function resolveReady(t, m, t0) {
    const both = m.ready[m.a] && m.ready[m.b];
    if (both) {
      let r; try { r = await startTourDuel({ tid: t.id, mid: m.id, name: t.name, stage: (stageDef(t, m.stage) || {}).name || '' }, [{ uid: m.a, tag: tagFor(t, m.a) }, { uid: m.b, tag: tagFor(t, m.b) }]); }
      catch (e) { console.error('Matatu tournament game not started:', e.message); return; }
      if (!r) return;   // one of the two is still in another game: tried again at the next tick (the time to tap Play keeps running)
      m.status = 'live'; m.duelId = r.duelId; m.seats = { [m.a]: r.seatIds[0], [m.b]: r.seatIds[1] }; await saveMatch(t, m); return;
    }
    if (t0 < m.joinBy) return;
    const A = !!m.ready[m.a], B = !!m.ready[m.b];
    if (A !== B) return finishMatch(t, m, A ? m.a : m.b, 'walkover');
    if (m.stage === 'group') return finishMatch(t, m, '', 'both-absent');
    return finishMatch(t, m, T.pick(t.seed, m.id) === 0 ? m.a : m.b, 'both-absent');
  }
  async function tickTour(t) {
    const t0 = now();
    if (t.status === 'full') { if (t0 >= t.startAt) await beginTour(t); return; }
    if (t.status === 'paying') { await payChampion(t); return; }
    if (t.status === 'cancelling') { await refundAll(t, 'tc'); return; }
    if (t.status !== 'running' || !t.cur) return;
    if (t.nextAt) { if (t0 >= t.nextAt) { t.nextAt = 0; const c = t.cur; if (c.stage === 'group') { if (c.sub < 2) await openGroupRound(t, c.sub + 1); else await endGroupStage(t); } else await endKnockoutRound(t); } return; }
    const ms = curMatches(t);
    for (const m of ms) if (m.status === 'ready') await resolveReady(t, m, t0);
    if (curMatches(t).every(m => m.status === 'done')) await saveTour(t, { nextAt: t0 + (t.cur.stage === 'k2' ? 0 : t.breakMs) });   // no break before the prize is paid
  }
  let _ensureAt = 0;
  async function tick() {
    if (now() - _ensureAt > 3000) { _ensureAt = now(); ensureOpen().catch(() => {}); }
    const list = Array.from(tours.values()).filter(t => ['full', 'running', 'paying', 'cancelling'].includes(t.status));
    for (const t of list) { try { await withLock('tour:' + t.id, () => tickTour(t)); } catch (e) { console.error('Matatu tournament:', e.message); } }
  }

  // ---- the owner cancels: every joining fee goes back, in full, once ----
  async function refundAll(t, kind) {
    let failed = 0;
    for (const p of Array.from(t.players.values())) {
      if (p.refunded) continue;
      const r = await moveMoney(p.uid, kind + ':' + t.id + ':' + p.uid + ':' + p.n, t.fee, { type: 'tournament_refund', description: `${t.name} tournament joining fee returned: ${fmtMoney(t.fee)}` });
      if (r === 'refused') { failed++; continue; }
      p.refunded = true; await col('tourEntries').doc(entryId(t.id, p.uid)).update({ status: 'refunded' }).catch(() => {});
    }
    if (failed) return false;
    await saveTour(t, { status: 'cancelled', finishedAt: now() }); tours.delete(t.id); return true;
  }
  async function cancelCore(id, reason) {
    const t = tours.get(String(id || ''));
    if (!t || ['done', 'cancelled', 'paying'].includes(t.status)) return null;
    return withLock('tour:' + t.id, async () => {
      if (['done', 'cancelled', 'paying'].includes(t.status)) return null;
      await saveTour(t, { status: 'cancelling', cancelReason: reason || 'cancelled by the owner', cur: t.cur });
      for (const m of t.matches.values()) if (m.status === 'live' && m.duelId && voidTourDuel) { try { await voidTourDuel(m.duelId); } catch (_) {} }
      const ok = await refundAll(t, 'tc');
      ensureOpen().catch(() => {});
      return { refunded: ok, players: t.joined };
    });
  }

  // ---- start-up: nothing may stay stuck ----
  async function load() {
    // joining entries left half-way (the server stopped between taking the fee and writing "in"): a paid one is refunded
    const nw = await col('tourEntries').where('status', '==', 'new').get().catch(() => ({ docs: [] }));
    for (const d of nw.docs) {
      const x = d.data(), u = await db.collection('users').doc(x.uid).get();
      const keys = u.exists && Array.isArray(u.data().duelKeys) ? u.data().duelKeys : [];
      if (keys.includes('tj:' + x.tid + ':' + x.uid + ':' + x.n)) await moveMoney(x.uid, 'tl:' + x.tid + ':' + x.uid + ':' + x.n, x.fee, { type: 'tournament_refund', description: `Tournament joining fee returned: ${fmtMoney(x.fee)}` });
      await d.ref.update({ status: 'refused' }).catch(() => {});
    }
    const snap = await col('tournaments').where('status', 'in', ['open', 'full', 'running', 'paying', 'cancelling']).get();
    for (const d of snap.docs) {
      const t = newRuntime(d.id, d.data()); tours.set(t.id, t);
      const es = await col('tourEntries').where('tid', '==', t.id).where('status', '==', 'in').get();
      for (const e of es.docs) { const x = e.data(); t.players.set(x.uid, { uid: x.uid, tag: x.tag, n: x.n, out: '' }); }
      t.joined = Math.max(t.joined, t.players.size);
      const ms = await col('tourMatches').where('tid', '==', t.id).get();
      for (const e of ms.docs) { const x = e.data(); t.matches.set(x.mid, { id: x.mid, stage: x.stage, sub: x.sub, idx: x.idx, group: x.group, a: x.a, b: x.b, status: x.status, ready: x.ready || {}, openAt: x.openAt, joinBy: x.joinBy, duelId: x.duelId || '', winner: x.winner || '', reason: x.reason || '', totals: x.totals || null, replays: x.replays || 0 }); }
      if (t.status === 'running') rebuildOut(t);
    }
  }
  // who is already out, worked out again from the finished games
  function rebuildOut(t) {
    const stages = T.stages(t.cap);
    const groupsDone = t.groups.length && t.cur && t.cur.stage !== 'group';
    if (groupsDone) for (const rows of groupTables(t)) for (const r of rows) if (!r.qualified) { const p = t.players.get(r.uid); if (p) p.out = 'Group Stage'; }
    for (const s of stages.slice(1)) for (const m of t.matches.values()) if (m.stage === s.id && m.status === 'done' && m.winner) { const p = t.players.get(m.winner === m.a ? m.b : m.a); if (p) p.out = s.name; }
  }
  // after the games' own recovery: a game that was live when the server stopped was cancelled; it is played again
  async function resume() {
    for (const t of tours.values()) {
      if (t.status !== 'running') continue;
      for (const m of t.matches.values()) if (m.status === 'live') { m.status = 'ready'; m.ready = {}; m.duelId = ''; m.openAt = now(); m.joinBy = now() + t.playMs; await saveMatch(t, m); }
    }
    await ensureOpen();
  }

  // ---- what a member sees ----
  const money = n => Math.max(0, Math.round(Number(n) || 0));
  function summary(t, uid) {
    const p = uid ? t.players.get(uid) : null, pool = t.fee * (t.status === 'open' ? t.cap : (t.joined || t.cap));
    return { id: t.id, typeId: t.typeId, name: t.name, fee: t.fee, cap: t.cap, joined: t.players.size || t.joined || 0, prize: T.split(t.fee * t.cap, t.champPct).payout, house: T.split(t.fee * t.cap, t.champPct).house, champPct: t.champPct,
      status: t.status, startAt: t.startAt || 0, mine: !!p, out: p ? p.out || '' : '', pool: money(pool) };
  }
  function matchView(t, m, uid) {
    const opp = m.a === uid ? m.b : m.a, st = stageDef(t, m.stage);
    return { id: m.id, stage: st ? st.name : '', status: m.status, opp: { tag: tagFor(t, opp) }, joinBy: m.joinBy, openAt: m.openAt, iReady: !!m.ready[uid], oppReady: !!m.ready[opp], seat: (m.seats && m.seats[uid]) || null, sub: m.sub, note: m.note || '' };
  }
  function detail(t, uid) {
    const s = summary(t, uid), p = uid ? t.players.get(uid) : null, st = T.stages(t.cap).map(x => ({ id: x.id, name: x.name, players: x.players, rounds: x.rounds }));
    const out = Object.assign(s, { state: t.status, serverNow: now(), stages: st, totalGames: T.totalGames(t.cap), champion: t.championTag || '', payout: t.payout || 0, finishedAt: t.finishedAt || 0 });
    out.stage = t.cur ? (stageDef(t, t.cur.stage) || {}).name || '' : ''; out.round = t.cur && t.cur.stage === 'group' ? (t.cur.sub || 0) + 1 : 0;
    if (t.status === 'running' && t.cur) { const ms = curMatches(t); out.roundTotal = ms.length; out.roundDone = ms.filter(m => m.status === 'done').length; out.nextAt = t.nextAt || 0; }
    if (p) {
      out.me = { out: p.out || '', last: p.last || null, champion: t.champion === uid, refunded: !!p.refunded };
      if (t.status === 'running' && t.cur) {
        const my = curMatches(t).find(m => m.a === uid || m.b === uid);
        if (my) out.match = matchView(t, my, uid);
        const gi = t.groups.findIndex(g => g.includes(uid));
        if (gi >= 0) { const rows = groupTables(t)[gi]; out.group = { name: 'Group ' + (gi + 1), rows: rows.map(r => ({ tag: tagFor(t, r.uid), wins: r.wins, losses: r.losses, played: r.played, margin: r.margin, rank: r.rank, you: r.uid === uid, qualified: r.qualified })) }; }
      }
    }
    out.status = 'success';   // `state` above is the tournament's own state (open, full, running, paying, done, cancelled): `status` is the member API's answer
    return out;
  }

  // ---- the routes ----
  async function memberOr401(req, res) { const uid = await verifyAuth(req); if (!uid) { err(res, 401, 'Please sign in again'); return null; } return uid; }
  app.get('/tour/list', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      res.set('Cache-Control', 'no-store');
      const R = rules(await getSettings());
      if (!R.enabled) return res.json({ status: 'success', enabled: false });
      const order = new Map(R.types.map((x, i) => [x.id, i]));
      const open = Array.from(tours.values()).filter(t => t.status === 'open').sort((a, b) => (order.has(a.typeId) ? order.get(a.typeId) : 999) - (order.has(b.typeId) ? order.get(b.typeId) : 999) || a.fee - b.fee || a.cap - b.cap).map(t => summary(t, uid));   // the owner's order
      const mine = Array.from(tours.values()).filter(t => t.players.has(uid) && t.status !== 'open').map(t => summary(t, uid));
      const done = await col('tournaments').where('status', '==', 'done').orderBy('finishedAt', 'desc').limit(8).get().catch(() => ({ docs: [] }));
      const recent = done.docs.map(d => { const x = d.data(); return { id: d.id, name: x.name, cap: x.cap, champion: x.championTag || 'Player', payout: x.payout || 0, at: x.finishedAt || 0 }; });
      res.json({ status: 'success', enabled: true, serverNow: now(), tournaments: open, mine, recent, champPct: R.champPct, walletBalance: await balanceOf(uid) });
    } catch (e) { console.error('Matatu tournaments:', e.message); err(res, 500, 'Could not load the tournaments'); }
  });
  app.get('/tour/info', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      res.set('Cache-Control', 'no-store');
      const q = String(req.query.id || ''), tk = String(req.query.type || '');
      let t = q ? tours.get(q) : null;
      if (!t && tk) { t = Array.from(tours.values()).find(x => x.typeId === tk && x.status === 'open') || Array.from(tours.values()).find(x => x.typeId === tk && x.players.has(uid)); }
      if (!t && q) { const d = await col('tournaments').doc(q).get(); if (d.exists) { const x = d.data(); t = newRuntime(q, x); t.joined = x.joined || 0; } }
      if (!t) return err(res, 404, 'That tournament is not available.');
      res.json(Object.assign({ status: 'success', walletBalance: await balanceOf(uid) }, detail(t, uid)));
    } catch (e) { console.error('Matatu tournament info:', e.message); err(res, 500, 'Could not load the tournament'); }
  });
  app.post('/tour/join', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try { const o = await joinCore(uid, req.body || {}); if (o[0] !== 200) return err(res, o[0], o[1], o[2]); res.json(Object.assign({ status: 'success', walletBalance: await balanceOf(uid) }, detail(o[1], uid))); }
    catch (e) { console.error('Matatu tournament join:', e.message); err(res, 500, 'Could not join. Please try again.'); }
  });
  app.post('/tour/leave', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try { const o = await leaveCore(uid, req.body || {}); if (o[0] !== 200) return err(res, o[0], o[1], o[2]); res.json(Object.assign({ status: 'success', walletBalance: await balanceOf(uid) }, detail(o[1], uid))); }
    catch (e) { console.error('Matatu tournament leave:', e.message); err(res, 500, 'Could not leave. Please try again.'); }
  });
  // the player taps Play for the game of the current round; the game starts when both have
  app.post('/tour/play', async (req, res) => {
    const uid = await memberOr401(req, res); if (!uid) return;
    try {
      const t = tours.get(String((req.body || {}).id || ''));
      if (!t || !t.players.has(uid)) return err(res, 404, 'You are not in that tournament.');
      const out = await withLock('tour:' + t.id, async () => {
        if (t.status !== 'running' || !t.cur) return [409, 'The tournament is not running.'];
        const m = curMatches(t).find(x => x.a === uid || x.b === uid);
        if (!m) return [409, 'You have no game in this round.'];
        if (m.status === 'done') return [409, 'Your game for this round is finished.'];
        if (m.status === 'ready') { m.ready[uid] = true; await saveMatch(t, m); }
        return [200, t];
      });
      if (out[0] !== 200) return err(res, out[0], out[1]);
      res.json(Object.assign({ status: 'success' }, detail(t, uid)));
    } catch (e) { console.error('Matatu tournament play:', e.message); err(res, 500, 'Could not start the game. Please try again.'); }
  });

  // ---- the owner's page ----
  app.get('/admin/tournaments', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const R = rules(await getSettings());
      const live = Array.from(tours.values()).map(t => Object.assign(summary(t), { stage: t.cur ? (stageDef(t, t.cur.stage) || {}).name || '' : '', createdAt: t.createdAt, startedAt: t.startedAt, held: ['cancelled', 'done'].includes(t.status) ? 0 : t.fee * (t.players.size) }));
      const done = await col('tournaments').where('status', 'in', ['done', 'cancelled']).orderBy('finishedAt', 'desc').limit(30).get().catch(() => ({ docs: [] }));
      const past = done.docs.map(d => { const x = d.data(); return { id: d.id, name: x.name, fee: x.fee, cap: x.cap, joined: x.joined || 0, status: x.status, champion: x.championTag || '', payout: x.payout || 0, house: x.house || 0, pool: x.pool || 0, at: x.finishedAt || 0, reason: x.cancelReason || '' }; });
      res.json({ status: 'success', alerts: FAST ? alertLog.slice(-60) : undefined, enabled: R.enabled, types: R.types, champPct: R.champPct, houseFeePct: 100 - R.champPct, startDelaySecs: R.startDelaySecs, playSecs: R.playSecs, breakSecs: R.breakSecs, live, past, houseEarned: past.reduce((n, x) => n + (x.status === 'done' ? x.house : 0), 0), maxFee: maxMoney });
    } catch (e) { console.error('Matatu tournaments admin:', e.message); err(res, 500, 'Could not load the tournaments'); }
  });
  app.post('/admin/tournaments/save', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const b = req.body || {};
      const types = cleanTypes(b.types, maxMoney);
      if (!types) return err(res, 400, `The tournaments: up to ${MAX_TYPES}, each with a different name, a joining fee from ${MIN_FEE}, and 4, 8, 16, 32 ... up to 4096 players.`);
      const chk = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what}: a whole number from ${lo} to ${hi}.`); return n; };
      let doc; try {
        doc = { tourEnabled: b.enabled !== false, tourTypes: types, tourChampPct: chk(b.champPct === undefined ? 75 : b.champPct, 50, 100, 'The champion\'s share (percent)'),
          tourStartDelaySecs: chk(b.startDelaySecs === undefined ? 180 : b.startDelaySecs, FAST ? 0 : 10, 3600, 'Seconds from full to the first game'), tourPlaySecs: chk(b.playSecs === undefined ? 600 : b.playSecs, FAST ? 2 : 60, 3600, 'Seconds a player has to tap Play'),
          tourBreakSecs: chk(b.breakSecs === undefined ? 45 : b.breakSecs, FAST ? 0 : 5, 600, 'Seconds between rounds') };
      } catch (e) { return err(res, 400, e.message); }
      await db.collection('settings').doc('main').set(doc, { merge: true });
      bustSettings();
      logAdminAction(req, 'matatu_tournaments_saved', { enabled: doc.tourEnabled, types: types.length, champPct: doc.tourChampPct });
      await ensureOpen();
      res.json({ status: 'success', types, enabled: doc.tourEnabled, champPct: doc.tourChampPct });
    } catch (e) { console.error('Matatu tournaments save:', e.message); err(res, 500, 'Could not save the tournaments'); }
  });
  app.post('/admin/tournaments/cancel', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const r = await cancelCore((req.body || {}).id, 'cancelled by the owner');
      if (!r) return err(res, 404, 'That tournament cannot be cancelled.');
      logAdminAction(req, 'matatu_tournament_cancelled', { id: String((req.body || {}).id || ''), players: r.players });
      res.json({ status: 'success', refunded: r.refunded, players: r.players });
    } catch (e) { console.error('Matatu tournament cancel:', e.message); err(res, 500, 'Could not cancel the tournament'); }
  });

  return { tick, load, resume, ensureOpen, onDuelDone, rules, cleanTypes, DEFAULT_TYPES, _state: { tours } };
};
module.exports.DEFAULT_TYPES = DEFAULT_TYPES;

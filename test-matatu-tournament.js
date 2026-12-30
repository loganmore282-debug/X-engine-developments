'use strict';
// MATATU TOURNAMENTS on the real server (own database, child process, short waits): the owner's list (editable), joining (the fee leaves the wallet once), leaving, a full tournament closing its
// registration and opening the next, the group stage and the knockout rounds really played, the champion paid the owner's share ONCE and the house keeping the rest, a no-show losing by walkover,
// the owner's cancel returning every fee once, a restart in the middle of a tournament, and what a phone is allowed to see.   node test-matatu-tournament.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-tour-')), PORT = 5400 + Math.floor(Math.random() * 90), KEY = 'matatu-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '', child = null;
function boot() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1' }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
}
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
async function up() { for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start\n' + out.slice(-1500)); }
const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { pin: '123456', referralCode: '' }, su.j.token); ok(reg.s === 200, 'registered', reg.j);
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid };
}
const wallet = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
const list = m => J('GET', '/tour/list', undefined, m.tok);
const info = (m, q) => J('GET', '/tour/info?' + q, undefined, m.tok);
const tjoin = (m, id) => J('POST', '/tour/join', { id }, m.tok);
const tleave = (m, id) => J('POST', '/tour/leave', { id }, m.tok);
const tplay = (m, id) => J('POST', '/tour/play', { id }, m.tok);
const sync = (m, seat) => J('POST', '/duel/sync', { seat }, m.tok);
const mv = (m, seat, mvv) => J('POST', '/duel/move', { seat, m: mvv }, m.tok);
const txs = async m => (await J('GET', '/transactions', undefined, m.tok)).j;
const openOf = async (m, typeId) => ((await list(m)).j.tournaments || []).find(t => t.typeId === typeId);
const SAVE = { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 1, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 1 };
const TYPES = [{ id: 'mini', name: 'Mini', fee: 1000, cap: 4, on: true }, { id: 'octo', name: 'Octo', fee: 2000, cap: 8, on: true }, { id: 'off', name: 'Switched off', fee: 3000, cap: 16, on: false }];
const TSAVE = { enabled: true, champPct: 75, startDelaySecs: 0, playSecs: 3, breakSecs: 0, types: TYPES };
// plays one game to its end with the first option the phone is offered each time
async function autoplay(players, seats, maxMoves) {
  let late = 0;
  for (let i = 0; i < (maxMoves || 600); i++) {
    const vs = [await sync(players[0], seats[0]), await sync(players[1], seats[1])];
    if (vs[0].j.phase === 'done' && vs[1].j.phase === 'done') return vs.map(v => v.j);
    for (let k = 0; k < 2; k++) {
      const v = vs[k].j; if (v.phase !== 'playing' || !v.yourTurn) continue;
      const c = v.g.can; let m = c.cut ? { t: 'cut' } : c.play.length ? { t: 'play', c: c.play[0], suit: c.play[0].startsWith('A') ? 'S' : undefined } : c.draw ? { t: 'draw' } : { t: 'pass' };
      const r = await mv(players[k], seats[k], m); if (r.s === 429) { await sleep(500); continue; }   // the server's own limit on requests from one network: wait a moment, then go on
      if (r.s !== 200) { late++; ok(r.s < 500 && late <= 6, 'a move the phone was offered is accepted (a few may arrive after the turn moved on, never an error): ' + JSON.stringify(m), r); }
    }
    await sleep(15);
  }
  throw new Error('the game did not end');
}
// drives a whole tournament: everybody taps Play when there is a game, the games are played, until the tournament is done. `lazy` = members who never tap Play.
async function drive(tid, members, lazy, ms) {
  const t0 = Date.now(), played = new Set(), log = [], grp = [];
  while (Date.now() - t0 < (ms || 120000)) {
    const infos = [];
    for (const m of members) infos.push((await info(m, 'id=' + tid)).j);
    infos.forEach((x, i) => { if (x.group) grp[i] = x.group; });
    if (infos[0].state === 'done' || infos[0].state === 'cancelled') return { infos, log, grp };
    const live = [];
    members.forEach((m, i) => {
      const mt = infos[i].match; if (!mt) return;
      if (mt.status === 'ready' && !mt.iReady && !(lazy || []).includes(m)) log.push(['play', tplay(m, tid)]);
      if (mt.status === 'live' && mt.seat) live.push([m, mt.seat, mt.id]);
    });
    await Promise.all(log.filter(x => x[0] === 'play').map(x => x[1])); log.length = 0;
    const byId = new Map(); for (const x of live) { const a = byId.get(x[2]) || []; a.push(x); byId.set(x[2], a); }
    const jobs = []; for (const [id, pair] of byId) if (pair.length === 2 && !played.has(id + ':' + pair[0][1])) { played.add(id + ':' + pair[0][1]); jobs.push(autoplay([pair[0][0], pair[1][0]], [pair[0][1], pair[1][1]]).then(r => { log.push(['game', id, r.map(v => v.result)]); })); }
    await Promise.all(jobs); await sleep(120);
  }
  throw new Error('the tournament did not finish\n' + out.slice(-1500));
}

(async () => {
  boot(); await up(); await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  const A = await member(100000), B = await member(100000), C = await member(100000), D = await member(100000), E = await member(100000), F = await member(100000), G = await member(100000), H = await member(100000), Poor = await member(500);
  await J('POST', '/admin/tapduel/save', SAVE, null, true);

  // ===== the owner's list: the ten tournaments of the owner's table, the prize is the champion's share of the whole pool =====
  let r = await J('GET', '/tour/list'); eq(r.s, 401, 'the list needs a login');
  r = await list(A); eq(r.s, 200, 'the list loads'); eq(r.j.enabled, true, 'tournaments are on by default');
  eq(r.j.tournaments.map(t => [t.name, t.fee, t.cap]), [['Rookie', 1000, 4], ['Starter', 2000, 8], ['Bronze', 3000, 16], ['Silver', 5000, 32], ['Gold', 10000, 64], ['Platinum', 20000, 128], ['Diamond', 30000, 256], ['Master', 50000, 512], ['Champion', 100000, 1024], ['Legend', 200000, 2048]], 'the ten tournaments of the owner\'s table');
  eq(r.j.tournaments.map(t => t.prize), [3000, 12000, 36000, 120000, 480000, 1920000, 5760000, 19200000, 76800000, 307200000], 'the prize is 75% of the whole pool');
  ok(r.j.tournaments.every(t => t.joined === 0 && t.status === 'open' && t.mine === false), 'all open and empty');
  ok(!/tour[A-Z]|tourTypes/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'public settings do not carry the tournament settings');
  // the owner's page, checked whole
  for (const bad of [{ types: [] }, { types: [{ id: 'x', name: 'X', fee: 1000, cap: 4 }] }, { types: [{ id: 'xy', name: 'Xy', fee: 100, cap: 4 }] }, { types: [{ id: 'xy', name: 'Xy', fee: 1000, cap: 6 }] }, { types: [{ id: 'xy', name: 'Xy', fee: 1000, cap: 2 }] },
    { types: [{ id: 'xy', name: 'Xy', fee: 1000, cap: 8192 }] }, { types: [{ id: 'xy', name: 'Xy', fee: 1000.5, cap: 8 }] }, { types: [{ id: 'xy', name: 'Xy', fee: 1000, cap: 8 }, { id: 'xy', name: 'Xz', fee: 1000, cap: 8 }] },
    { types: [{ id: 'xy', name: 'Xy', fee: 1000, cap: 8 }], champPct: 40 }, { types: [{ id: 'xy', name: 'Xy', fee: 1000, cap: 8 }], champPct: 101 }, { types: [{ id: 'xy', name: 'Xy', fee: 1000, cap: 8 }], playSecs: 99999 }, { types: 'nope' }]) {
    r = await J('POST', '/admin/tournaments/save', Object.assign({}, TSAVE, bad), null, true); ok(r.s === 400, 'refused: ' + JSON.stringify(bad).slice(0, 90), r.s);
  }
  eq((await J('POST', '/admin/tournaments/save', TSAVE, A.tok)).s, 401, 'a member cannot save');
  eq((await J('GET', '/admin/tournaments', undefined, A.tok)).s, 401, 'a member cannot read the owner page');
  r = await J('POST', '/admin/tournaments/save', TSAVE, null, true); eq(r.s, 200, 'the owner saves the list');
  r = await list(A); eq(r.j.tournaments.map(t => [t.name, t.fee, t.cap, t.prize]), [['Mini', 1000, 4, 3000], ['Octo', 2000, 8, 12000]], 'the owner\'s own list shows (the switched-off one is hidden)');
  r = await J('GET', '/admin/tournaments', undefined, null, true); eq(r.s, 200, 'the owner page loads'); eq(r.j.types.length, 3, 'all three are in the owner list'); eq([r.j.champPct, r.j.houseFeePct], [75, 25], '75 / 25');

  // ===== joining and leaving: the fee leaves the wallet once; leaving returns it; joining again pays again =====
  let mini = await openOf(A, 'mini'), a0 = await wallet(A);
  r = await tjoin(A, mini.id); eq(r.s, 200, 'A joins', r.j); eq(await wallet(A), a0 - 1000, 'the joining fee left the wallet'); eq([r.j.joined, r.j.mine], [1, true], 'one player, A is in');
  r = await tjoin(A, mini.id); eq(r.s, 409, 'joining twice is refused'); eq(await wallet(A), a0 - 1000, 'and nothing more was taken');
  r = await tjoin(Poor, mini.id); eq(r.s, 400, 'a member without the money is refused'); eq(r.j.code, 'FUNDS', 'with the reason'); eq(await wallet(Poor), 500, 'and nothing was taken');
  r = await tleave(A, mini.id); eq(r.s, 200, 'A leaves'); eq(await wallet(A), a0, 'the whole fee came back'); r = await tleave(A, mini.id); eq(r.s, 404, 'leaving twice is refused'); eq(await wallet(A), a0, 'and nothing was paid twice');
  r = await tjoin(A, mini.id); eq(r.s, 200, 'A joins again'); eq(await wallet(A), a0 - 1000, 'and pays again');
  r = await tjoin(A, 'nope'); eq(r.s, 404, 'a tournament that does not exist');

  // ===== a full tournament: registration closes, the next one opens =====
  for (const m of [B, C]) { r = await tjoin(m, mini.id); eq(r.s, 200, 'joined'); }
  r = await info(A, 'id=' + mini.id); eq([r.j.joined, r.j.state], [3, 'open'], 'three of four');
  const w0 = [a0 - 1000, ...await Promise.all([B, C, D].map(wallet))];
  r = await tjoin(D, mini.id); eq(r.s, 200, 'the fourth joins'); eq(r.j.state === 'full' || r.j.state === 'running', true, 'registration closed'); eq(r.j.status, 'success', 'the answer says success, the tournament\'s own state is in `state`');
  r = await tjoin(E, mini.id); eq(r.s, 409, 'a fifth is refused: no more places'); eq(r.j.code, 'CLOSED', 'closed'); eq(await wallet(E), 100000, 'and nothing was taken');
  r = await tleave(D, mini.id); eq(r.s, 409, 'nobody can leave once it is full');
  const next = await openOf(E, 'mini'); ok(next && next.id !== mini.id && next.joined === 0, 'the next Mini tournament is open and empty', next);
  r = await tjoin(E, mini.id); eq(r.s, 409, 'the closed one still refuses');

  // ===== the whole tournament is played =====
  const players = [A, B, C, D], before = await Promise.all(players.map(wallet));
  const res = await drive(mini.id, players);
  const fin = res.infos[0];
  eq(fin.state, 'done', 'the tournament is done'); ok(fin.champion, 'it has a champion', fin);
  eq([fin.payout, fin.house, fin.pool], [3000, 1000, 4000], 'the champion\'s 75% of the pool and the 25% house fee');
  const after = await Promise.all(players.map(wallet)), champs = players.filter((m, i) => after[i] - before[i] === 3000);
  eq(champs.length, 1, 'exactly one player was paid the prize');
  { // everybody who had a game was told to open the app and tap Play, and only the champion was told they won
    const al = (await J('GET', '/admin/tournaments', undefined, null, true)).j.alerts || [];
    const ready = al.filter(x => x.type === 'tour' && /is ready\. Open Matatu and tap Play\./.test(x.body) && x.url === '/?tour=mini');
    ok(ready.length >= 4, 'a play alert went out for every round of the group (3) and the final (1)', al.map(x => x.body));
    for (const m of players) ok(ready.some(x => x.uids.includes(m.uid)), 'every player was asked to play at least once');
    ok(ready.every(x => /Mini tournament/.test(x.title)), 'the alert names the tournament', ready.map(x => x.title));
    const win = al.filter(x => x.title === 'You are the champion!'); eq(win.length, 1, 'one champion alert'); eq(win[0].uids, [champs[0].uid], 'it went to the champion only'); ok(/UGX 3,000/.test(win[0].body), 'and says what was won', win[0].body);
  } eq(after.reduce((x, y) => x + y, 0) - before.reduce((x, y) => x + y, 0), 3000, 'only the prize was paid out: no stake moved in the games');
  for (let i = 0; i < 4; i++) ok(after[i] === before[i] || after[i] === before[i] + 3000, 'every other wallet is untouched by the games', [before[i], after[i]]);
  const myInfo = await Promise.all(players.map(m => info(m, 'id=' + mini.id)));
  eq(myInfo.filter(x => x.j.me && x.j.me.champion).length, 1, 'one of them is shown as the champion');
  const gameResults = res.log.filter(x => x[0] === 'game'); ok(true, 'games played: ' + gameResults.length);
  for (const m of players) { const t = await txs(m); const rows = (t.transactions || t).filter(x => /tournament/.test(x.type || '')); ok(rows.filter(x => x.type === 'tournament_fee').length - rows.filter(x => x.type === 'tournament_refund').length === 1, 'one joining fee each (A paid, left, paid again)', rows.map(x => x.type)); ok(rows.filter(x => x.type === 'tournament_win').length <= 1, 'at most one prize row'); }
  const adm = await J('GET', '/admin/tournaments', undefined, null, true); const past = adm.j.past.find(x => x.id === mini.id);
  ok(past && past.status === 'done' && past.payout === 3000 && past.house === 1000, 'the owner page shows the finished tournament and the house fee', adm.j.past);
  eq(adm.j.houseEarned >= 1000, true, 'the house fee is counted');

  // ===== a player who never taps Play loses by walkover; nobody tapping at all still ends with one paid champion =====
  const oc = await openOf(A, 'mini'); for (const m of [A, B, C, D]) { r = await tjoin(m, oc.id); eq(r.s, 200, 'joined the second Mini'); }
  const b2 = await Promise.all(players.map(wallet));
  const res2 = await drive(oc.id, players, [D]);
  eq(res2.infos[0].state, 'done', 'a tournament with one absent player finishes');
  const after2 = await Promise.all(players.map(wallet)); eq(after2.reduce((x, y) => x + y, 0) - b2.reduce((x, y) => x + y, 0), 3000, 'exactly the prize left the house');
  const dInfo = (await info(D, 'id=' + oc.id)).j; ok(dInfo.me.out || dInfo.me.champion === false, 'the absent player is out', dInfo.me);
  { const dRow = (res2.grp[3] || { rows: [] }).rows.find(x => x.you); ok(dRow, 'the absent player had a group table', res2.grp[3]);
    eq([dRow.played, dRow.wins, dRow.losses], [3, 0, 3], 'the absent player lost all 3 group games by walkover (no win, 3 losses)');
    const won = [0, 1, 2].reduce((n, i) => n + (((res2.grp[i] || { rows: [] }).rows.find(x => x.you) || {}).wins || 0), 0); ok(won >= 3 + 3 - 0 || won === 6, 'the three who came won 6 games between them (3 against each other, 3 by walkover)', won); }
  eq(after2[3], b2[3], 'the absent player won nothing');

  // ===== the owner cancels: every fee goes back once =====
  const o8 = await openOf(A, 'octo'); const e0 = [await wallet(E), await wallet(F)];
  await tjoin(E, o8.id); await tjoin(F, o8.id); eq([await wallet(E), await wallet(F)], [e0[0] - 2000, e0[1] - 2000], 'two joined the Octo');
  r = await J('POST', '/admin/tournaments/cancel', { id: o8.id }, A.tok); eq(r.s, 401, 'a member cannot cancel');
  r = await J('POST', '/admin/tournaments/cancel', { id: o8.id }, null, true); eq(r.s, 200, 'the owner cancels'); eq(r.j.refunded, true, 'refunded');
  eq([await wallet(E), await wallet(F)], e0, 'both fees came back, in full');
  r = await J('POST', '/admin/tournaments/cancel', { id: o8.id }, null, true); eq(r.s, 404, 'cancelling again does nothing'); eq([await wallet(E), await wallet(F)], e0, 'and nothing was paid twice');
  const o8b = await openOf(A, 'octo'); ok(o8b && o8b.id !== o8.id && o8b.joined === 0, 'a fresh Octo is open', o8b);

  // ===== editing the list: an EMPTY open tournament follows the owner's new fee at once; one with players keeps what it was sold at =====
  await J('POST', '/admin/tournaments/save', Object.assign({}, TSAVE, { types: [{ id: 'mini', name: 'Mini', fee: 1500, cap: 4, on: true }, { id: 'octo', name: 'Octo', fee: 2000, cap: 8, on: true }] }), null, true);
  await sleep(400); let mi = await openOf(A, 'mini'); eq(mi.fee, 1500, 'an empty tournament took the new joining fee');
  await tjoin(A, mi.id); await J('POST', '/admin/tournaments/save', Object.assign({}, TSAVE, { types: [{ id: 'mini', name: 'Mini', fee: 2500, cap: 4, on: true }, { id: 'octo', name: 'Octo', fee: 2000, cap: 8, on: true }] }), null, true);
  await sleep(400); mi = await openOf(A, 'mini'); eq([mi.fee, mi.joined], [1500, 1], 'a tournament with a player in it keeps the fee it was joined at');
  r = await J('POST', '/admin/tournaments/cancel', { id: mi.id }, null, true); await sleep(400); mi = await openOf(A, 'mini'); eq([mi.fee, mi.joined], [2500, 0], 'after the cancel the new fee applies');

  // ===== a tournament in progress survives a restart; games that were live are played again; the money is not touched =====
  const mr = await openOf(A, 'mini'); const R4 = [A, B, C, D], rb = await Promise.all(R4.map(wallet));
  for (const m of R4) await tjoin(m, mr.id);
  const rj = await Promise.all(R4.map(wallet)); eq(rj.map((x, i) => rb[i] - x), [2500, 2500, 2500, 2500], 'each paid the new fee');
  for (let i = 0; i < 80; i++) { const x = (await info(A, 'id=' + mr.id)).j; if (x.state === 'running' && x.match) break; await sleep(100); }
  child.kill('SIGKILL'); await sleep(500); boot(); await up(); await sleep(1500);
  eq(await Promise.all(R4.map(wallet)), rj, 'the restart moved no money');
  const ri = (await info(A, 'id=' + mr.id)).j; eq([ri.state, ri.joined], ['running', 4], 'the tournament is still running with its four players'); ok(ri.match, 'and A still has a game');
  const res3 = await drive(mr.id, R4); eq(res3.infos[0].state, 'done', 'it finished after the restart');
  const ra = await Promise.all(R4.map(wallet)); eq(ra.reduce((x, y) => x + y, 0) - rj.reduce((x, y) => x + y, 0), 7500, 'the champion was paid 75% of 10,000 once');

  // ===== the first-deposit rule: a member who never deposited cannot join while the rule is on =====
  { const Nod = await member(0), Fresh = await openOf(A, 'mini'); ok(Fresh, 'a Mini is open for the first-deposit check');
    await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { needsDeposit: true }), null, true); await sleep(300);
    const w0 = await wallet(Nod); r = await tjoin(Nod, Fresh.id);
    eq([r.s, r.j.code], [403, 'NEEDS_DEPOSIT'], 'a member who never made a deposit is told to make one first'); eq(await wallet(Nod), w0, 'and nothing was taken');
    r = await tjoin(E, Fresh.id); eq(r.s, 200, 'a member who has deposited joins as usual while the rule is on'); r = await tleave(E, Fresh.id); eq(r.s, 200, '(and leaves again)');
    await J('POST', '/admin/tapduel/save', SAVE, null, true); await sleep(300); }

  // ===== the owner switches tournaments off =====
  // an Octo that already has a player waiting stays open (a tournament with players is never taken away), but nobody new may join it
  const waiting = await openOf(A, 'octo'); ok(waiting, 'an Octo is open'); r = await tjoin(G, waiting.id); eq(r.s, 200, 'G joins it before the owner switches tournaments off');
  await J('POST', '/admin/tournaments/save', Object.assign({}, TSAVE, { enabled: false }), null, true); await sleep(400);
  r = await list(A); eq(r.j.enabled, false, 'tournaments are off');
  r = await tjoin(A, waiting.id); eq([r.s, r.j.message], [400, 'Tournaments are not available right now.'], 'nobody new can join a tournament that has players while tournaments are off');
  const gInfo = (await info(G, 'id=' + waiting.id)).j; eq([gInfo.state, gInfo.mine], ['open', true], 'the player who was already in is still in (and can still leave)');
  r = await tleave(G, waiting.id); eq(r.s, 200, 'and G can leave and get the fee back');

  console.log(`all ${n} checks pass`); child.kill(); process.exit(0);
})().catch(e => { console.error('FAILED:', e.message || e); console.error(out.slice(-1800)); try { child.kill(); } catch (_) {} process.exit(1); });

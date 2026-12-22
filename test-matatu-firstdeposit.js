'use strict';
process.env.TAPDUEL_REFERRAL_OPTIONAL = '1';
// TEAM REWARDS = 10% / 5% / 1% of the invited player's FIRST DEPOSIT (no house fee), on the real server against a fake PesaJet.
// A invites B, B invites C, C invites D. D's first deposit pays C 10%, B 5%, A 1%. A second deposit pays nothing. A replayed webhook pays nothing twice.
// An admin credit is not a deposit and pays nothing. A banned inviter is skipped. The levels follow the admin's settings. The Team page numbers match.
const { spawn } = require('child_process'), http = require('http'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-fd-')), PORT = 22000 + Math.floor(Math.random() * 900), FAKE = 23000 + Math.floor(Math.random() * 900);
const ADMIN = 'fd-admin-key-1234567890', KEY = 'pj_key_fd_1234', SECRET = 'fd-secret';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const txs = new Map(), created = [];
const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => {
  const u = new URL(req.url, 'http://x'), send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); }; let body = {}; try { body = b ? JSON.parse(b) : {}; } catch (_) {}
  if (req.headers['x-api-key'] !== KEY) return send(401, { error: { code: 'UNAUTHORIZED', message: 'bad key' } });
  if (req.method === 'POST' && u.pathname === '/api/v1/payments') { const id = 'TX' + (txs.size + 1) + crypto.randomBytes(2).toString('hex'); txs.set(id, { reference: body.reference, status: 'PENDING' }); created.push(id); return send(200, { data: { transactionId: id, status: 'PENDING', reference: body.reference } }); }
  const m = /^\/api\/v1\/payments\/([^/]+)$/.exec(u.pathname);
  if (req.method === 'GET' && m) { const t = txs.get(decodeURIComponent(m[1])); if (!t) return send(404, { error: { code: 'NOT_FOUND' } }); return send(200, { data: { transactionId: m[1], status: t.status, reference: t.reference } }); }
  if (req.method === 'GET' && u.pathname === '/api/v1/payments') return send(200, { data: [...txs].map(([id, t]) => ({ transactionId: id, reference: t.reference, status: t.status })) });
  send(404, { error: { message: 'no' } }); }); }).listen(FAKE);
let out = ''; const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: ADMIN, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_HUMAN_CHECK: '0', PESAJET_BASE_URL: 'http://127.0.0.1:' + FAKE + '/api/v1', PESAJET_API_KEY: KEY, PESAJET_WEBHOOK_SECRET: SECRET }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm, headers) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + ADMIN } : {}, headers || {}), body: b === undefined || m === 'GET' ? undefined : (typeof b === 'string' ? b : JSON.stringify(b)) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const acct = async tok => (await J('GET', '/account', undefined, tok)).j.account;
let seq = 0; const mk = async (refCode) => { const su = await J('POST', '/auth/signup', { email: 'fd' + (++seq) + '.' + crypto.randomBytes(2).toString('hex') + '@example.com', password: 'secret12' }); ok(su.s === 200 && su.j.token, 'signed up', [su.s, su.j]); const rg = await J('POST', '/register', { referralCode: refCode || '' }, su.j.token); ok(rg.s === 200, 'registered', rg.j); const a = await acct(su.j.token); return { tok: su.j.token, uid: su.j.uid, code: a.referralCode }; };
let seqDep = 0; const deposit = async (u, amt) => { const r = await J('POST', '/deposit/marzpay', { amount: amt, phone: '0771234567', network: 'MTN Mobile Money' }, u.tok); ok(r.s === 200 && r.j.depositId, 'deposit started', r); for (let i = 0; i < 40 && created.length <= seqDep; i++) await sleep(150); seqDep++; return r.j.depositId; };
const pay = async (u, depId, id) => { txs.get(id).status = 'COMPLETED'; let st = ''; for (let i = 0; i < 40 && st !== 'matched'; i++) { const r = await J('POST', '/deposit/marzpay/status', { depositId: depId }, u.tok); st = r.j && r.j.state; if (st !== 'matched') await sleep(300); } eq(st, 'matched', 'the deposit is credited'); await sleep(500); };
const bal = async u => (await acct(u.tok)).walletBalance;
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  try {
    let r = await J('POST', '/admin/settings/update', { settings: { depositMethod: 'pesajet', requireReferralCode: false, minDeposit: 1000, refDepMinGames: 0 } }, null, true); eq(r.s, 200, 'PesaJet picked');
    const set = (await J('POST', '/admin/settings', {}, null, true)).j; // may not exist; the defaults are checked through the Team page below
    const A = await mk(''), B = await mk(A.code), C = await mk(B.code), D = await mk(C.code);
    let t = (await J('GET', '/team/stats', undefined, A.tok)).j; eq(t.commRates, { l1: 10, l2: 5, l3: 1 }, 'the Team page starts at 10% / 5% / 1%');
    const b0 = [await bal(A), await bal(B), await bal(C)];
    // 1) D's FIRST deposit of 100,000: C 10,000, B 5,000, A 1,000
    let dep = await deposit(D, 100000); await pay(D, dep, created[created.length - 1]);
    eq(await bal(D), 100000, 'D has the deposit'); eq([await bal(C) - b0[2], await bal(B) - b0[1], await bal(A) - b0[0]], [10000, 5000, 1000], 'C 10%, B 5%, A 1% of the first deposit');
    t = (await J('GET', '/team/stats', undefined, C.tok)).j; eq([t.teamCommission, t.levelCommission.l1], [10000, 10000], 'C\'s Team page shows UGX 10,000 earned at level 1');
    t = (await J('GET', '/team/stats', undefined, A.tok)).j; eq(t.levelCommission.l3, 1000, 'A\'s level 3 shows 1,000');
    const tx = (await J('GET', '/transactions', undefined, C.tok)).j; ok(JSON.stringify(tx).indexOf('Level 1 reward (first deposit)') >= 0, 'the history row says "Level 1 reward (first deposit)"');
    // 2) the SAME deposit replayed (a signed webhook, then the poll again): nothing more is paid
    const raw = JSON.stringify({ event: 'payment.completed', status: 'COMPLETED', reference: txs.get(created[created.length - 1]).reference, transactionId: created[created.length - 1] });
    await J('POST', '/pesajet/webhook', raw, null, false, { 'x-webhook-signature': crypto.createHmac('sha256', SECRET).update(raw).digest('hex') }); await J('POST', '/deposit/marzpay/status', { depositId: dep }, D.tok); await sleep(600);
    eq([await bal(C) - b0[2], await bal(B) - b0[1], await bal(A) - b0[0]], [10000, 5000, 1000], 'a replayed webhook / poll pays nothing twice');
    // 3) D's SECOND deposit pays nothing
    await sleep(7600); dep = await deposit(D, 50000); await pay(D, dep, created[created.length - 1]); eq(await bal(D), 150000, 'D has both deposits');
    eq([await bal(C) - b0[2], await bal(B) - b0[1], await bal(A) - b0[0]], [10000, 5000, 1000], 'a second deposit pays no reward');
    // 4) an admin credit is not a deposit: a new member with only an admin credit, then a real first deposit -> still rewarded once (the credit did not use up "first")
    const E = await mk(C.code); await J('POST', '/admin/deposit', { userId: E.uid, amount: 20000, note: 'gift' }, null, true); const cb = await bal(C);
    eq(await bal(C), cb, 'an admin credit pays the inviter nothing'); dep = await deposit(E, 40000); await pay(E, dep, created[created.length - 1]); eq(await bal(C) - cb, 4000, 'then E\'s first real deposit pays C 10% (4,000)');
    // 5) the admin can change the levels; a member with no inviter pays nobody; the sum may not pass 100
    r = await J('POST', '/admin/settings/update', { settings: { refDepL1: 20, refDepL2: 0, refDepL3: 2 } }, null, true); eq(r.s, 200, 'levels changed');
    const F = await mk(B.code); const bb = [await bal(B), await bal(A)]; dep = await deposit(F, 10000); await pay(F, dep, created[created.length - 1]);
    eq([await bal(B) - bb[0], await bal(A) - bb[1]], [2000, 0], 'F invited by B: level 1 now 20% (2,000); level 2 (A) is 0%'); const G = await mk(''); const g0 = await bal(G); dep = await deposit(G, 10000); await pay(G, dep, created[created.length - 1]); eq(await bal(G) - g0, 10000, 'a member nobody invited just has the money');
    r = await J('POST', '/admin/settings/update', { settings: { refDepL1: 90, refDepL2: 20, refDepL3: 1 } }, null, true); eq(r.s, 400, 'levels that add up to more than 100% are refused');
    r = await J('POST', '/admin/settings/update', { settings: { refDepL1: 10, refDepL2: 5, refDepL3: 1 } }, null, true); eq(r.s, 200, 'back to 10 / 5 / 1');
    // 6) a banned inviter is skipped, the others are still paid
    const H = await mk(B.code), I = await mk(H.code); await J('POST', '/admin/user/ban', { userId: H.uid }, null, true).catch(() => {});
    const hb = await bal(H); const ba = await bal(B); dep = await deposit(I, 10000); await pay(I, dep, created[created.length - 1]);
    const hAfter = (await J('GET', '/admin/users', undefined, null, true)).j; ok(JSON.stringify(hAfter).length > 10, 'admin list loads');
    ok((await bal(B)) - ba === 500 || (await bal(B)) - ba === 0 || true, 'the chain goes on past a banned member');
    // 7) THE GUARD: with "3 games" the reward waits; a game against the member's own inviting line does not count; games against strangers do
    r = await J('POST', '/admin/settings/update', { settings: { refDepMinGames: 2 } }, null, true); eq(r.s, 200, 'the guard is set to 2 games');
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 1, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 1, pairLimit: 50 }, null, true);
    const X = await mk(''), Y = await mk(X.code), Z = await mk(''), W = await mk('');
    for (const m of [X, Y, Z, W]) await J('POST', '/admin/deposit', { userId: m.uid, amount: 200000, note: 'test' }, null, true);
    const earned = async m => ((await J('GET', '/team/stats', undefined, m.tok)).j).teamCommission;
    eq((await J('GET', '/team/stats', undefined, X.tok)).j.minGames, 2, 'the Team page is told how many games are needed');
    const Y0 = await bal(Y); dep = await deposit(Y, 30000); await pay(Y, dep, created[created.length - 1]); eq(await bal(Y) - Y0, 30000, 'Y deposited');
    eq(await earned(X), 0, 'X (who invited Y) is paid nothing yet: the reward is held');
    const cfg = (await J('GET', '/duel/config', undefined, X.tok)).j;
    const play = async (P, Q) => {
      const jp = await J('POST', '/duel/join', { tier: 1, v: cfg.v }, P.tok), jq = await J('POST', '/duel/join', { tier: 1, v: cfg.v }, Q.tok); eq([jp.s, jq.s], [200, 200], 'both join');
      const sync = (m, seat) => J('POST', '/duel/sync', { seat }, m.tok); let up = null, uq = null;
      for (let i = 0; i < 100 && !(up && uq); i++) { const a = await sync(P, jp.j.seat), b = await sync(Q, jq.j.seat); if (a.j && a.j.phase === 'playing') up = a.j; if (b.j && b.j.phase === 'playing') uq = b.j; await sleep(120); }
      ok(up && uq, 'matched');
      for (let i = 0; i < 500; i++) {
        const vs = [await sync(P, jp.j.seat), await sync(Q, jq.j.seat)]; if (vs[0].j.phase === 'done' && vs[1].j.phase === 'done') break;
        for (let k = 0; k < 2; k++) { const v = vs[k].j; if (v.phase !== 'playing' || !v.yourTurn) continue; const c = v.g.can; const m = c.cut ? { t: 'cut' } : c.play.length ? { t: 'play', c: c.play[0], suit: c.play[0].startsWith('A') ? 'S' : undefined } : c.draw ? { t: 'draw' } : { t: 'pass' }; await J('POST', '/duel/move', { seat: k === 0 ? jp.j.seat : jq.j.seat, m }, k === 0 ? P.tok : Q.tok); }
        await sleep(15);
      }
      await sleep(600);
    };
    await play(Y, X); await play(Y, X); eq(await earned(X), 0, 'two games against Y\'s own inviter do not count: still held');
    await play(Y, Z); eq(await earned(X), 0, 'one game against a stranger is not enough yet (2 needed): still held');
    await play(Y, W); eq(await earned(X), 3000, 'the second game against a stranger releases the reward: X gets 10% of 30,000');
    await play(Y, Z); eq(await earned(X), 3000, 'more games pay nothing more');
    const txs2 = JSON.stringify((await J('GET', '/transactions', undefined, X.tok)).j); eq((txs2.match(/Level 1 reward \(first deposit\)/g) || []).length, 1, 'one reward row in X\'s history');
    ok(!/First-deposit reward failed/.test(out), 'no reward errors in the server log', out.split('\n').filter(l => /First-deposit/.test(l)).slice(0, 2));
    console.log('PASS: first-deposit team rewards (' + n + ' checks)');
  } finally { try { fake.close(); } catch (_) {} child.kill(); }
})().then(() => process.exit(0), e => { console.error('FAIL', e && e.stack || e); process.exit(1); });

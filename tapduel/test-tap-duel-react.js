'use strict';
process.env.TAPDUEL_REFERRAL_OPTIONAL = '1';
// TAP DUEL EMOJIS on the real server: ten emojis to pick from, at most five sent by each player per duel, a short wait between two, only by a player of that duel, sent during the countdown,
// the round and after it, pushed to the other phone at once over its WebSocket (and carried on its next sync in case the note is missed), never shown back to the sender.
//   node test-tap-duel-react.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict'), WebSocket = require('ws');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-react-')), PORT = 24000 + Math.floor(Math.random() * 90), KEY = 'react-admin-key-12345678';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1', TAPDUEL_BOTCHECK: '0' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 100000, note: 't' }, null, true); return { tok: su.j.token, uid: su.j.uid }; }
const sync = (m, seat) => J('POST', '/duel/sync', { seat, taps: 0 }, m.tok);
async function until(m, seat, phase, ms) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 20000)) { r = await sync(m, seat); if (r.j && r.j.phase === phase) return r.j; await sleep(80); } throw new Error('never reached ' + phase + ' ' + JSON.stringify(r && r.j)); }
const EMO = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'];
const react = (m, seat, emoji) => J('POST', '/duel/react', { seat, emoji }, m.tok);
function wsPhone(tok) { return new Promise((res, rej) => { const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/duel/ws'), pushes = []; ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', token: tok }))); ws.on('message', raw => { const m = JSON.parse(raw); if (m.t === 'hi') res({ ws, pushes }); else pushes.push(m); }); ws.on('error', rej); }); }
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(150); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [5000], seconds: [5], feePct: 10, maxTps: 12, needsDeposit: true }, null, true)).s, 200, 'one entry fee, 5-second rounds');
  const A = await member(), B = await member(), C = await member();
  const cfg = (await J('GET', '/duel/config', undefined, A.tok)).j;
  const ra = await J('POST', '/duel/join', { tier: 0, seconds: 5, v: cfg.v }, A.tok), rb = await J('POST', '/duel/join', { tier: 0, seconds: 5, v: cfg.v }, B.tok), sa = ra.j.seat, sb = rb.j.seat;
  // before the match there is nothing to send to
  const waiting = await J('POST', '/duel/join', { tier: 0, seconds: 5, v: cfg.v }, C.tok);
  eq((await react(C, waiting.j.seat, EMO[0])).s, 409, 'a player still searching has nobody to send an emoji to');
  await J('POST', '/duel/cancel', { seat: waiting.j.seat }, C.tok);
  let va = await until(A, sa, 'countdown'); await until(B, sb, 'countdown');
  eq([va.reactMax, va.myReacts, va.reacts], [5, 0, []], 'the round starts with no emojis, five to send');
  // B listens on a WebSocket (as the app does) and gets the note the moment A sends
  const wb = await wsPhone(B.tok); await new Promise(r => { wb.ws.send(JSON.stringify({ t: 'sync', n: 1, seat: sb, taps: 0 })); setTimeout(r, 250); });
  // the rules
  eq((await react(A, sa, 'x')).s, 400, 'a made-up emoji is refused'); eq((await react(A, sa, '')).s, 400, 'an empty one too');
  eq((await react(C, sa, EMO[0])).s, 404, 'a member who is not in this duel cannot send into it'); eq((await react({ tok: 'bad-token-123456789012345' }, sa, EMO[0])).s, 401, 'signing in is needed');
  eq((await react(B, sa, EMO[0])).s, 404, 'a seat that is the other player\'s is refused too');
  // the first one: during the countdown, in 200 ms the other phone has it
  let r = await react(A, sa, EMO[0]); eq([r.s, r.j.n, r.j.left], [200, 1, 4], 'the laughing emoji is sent during the countdown (4 left)');
  await sleep(120);
  ok(wb.pushes.some(p => p.t === 'react' && p.e === EMO[0] && p.n === 1), 'B\'s WebSocket is told at once', wb.pushes);
  eq((await react(A, sa, EMO[1])).s, 429, 'a second one straight away is held back for a moment (not counted)');
  va = (await sync(A, sa)).j; const vb = (await sync(B, sb)).j;
  eq([va.myReacts, va.reacts.length], [1, 0], 'the sender\'s answer says one is used and shows nothing back to the sender');
  eq([vb.myReacts, vb.reacts.map(x => x.e), vb.reacts.map(x => x.n)], [0, [EMO[0]], [1]], 'the other player\'s answer carries the list in case the note was missed');
  // up to five, each after a short wait
  for (let i = 1; i < 5; i++) { await sleep(560); r = await react(A, sa, EMO[i]); eq([r.s, r.j.n, r.j.left], [200, i + 1, 4 - i], 'emoji ' + (i + 1) + ' of 5'); }
  await sleep(560); r = await react(A, sa, EMO[5]); eq([r.s, r.j.code], [429, 'REACT_MAX'], 'the sixth is refused: five per duel');
  eq((await sync(B, sb)).j.reacts.map(x => x.e), EMO.slice(0, 5), 'B has all five, in order');
  // B is not limited by A's count
  r = await react(B, sb, EMO[9]); eq([r.s, r.j.left], [200, 4], 'B still has its own five');
  // after the round: the result screen carries them, and emojis can still be sent
  await until(A, sa, 'done', 30000); const da = await until(B, sb, 'done', 30000);
  eq(da.reacts.map(x => x.e), EMO.slice(0, 5), 'the result answer still lists them (for a phone that was away)');
  await sleep(560); r = await react(B, sb, EMO[8]); eq([r.s, r.j.left], [200, 3], 'after the round an emoji can still be sent (the result screens have the row)');
  eq((await sync(A, sa)).j.reacts.map(x => x.e), [EMO[9], EMO[8]], 'and A sees it on its result');
  // each emoji of the set is accepted
  const D = await member(), E = await member(); const rd = await J('POST', '/duel/join', { tier: 0, seconds: 5, v: cfg.v }, D.tok), re = await J('POST', '/duel/join', { tier: 0, seconds: 5, v: cfg.v }, E.tok);
  await until(D, rd.j.seat, 'countdown'); const seen = []; for (let i = 0; i < 5; i++) { const x = await react(D, rd.j.seat, EMO[i * 2 + 1]); seen.push(x.s); await sleep(540); }
  eq(seen, [200, 200, 200, 200, 200], 'the odd ones of the set are accepted too');
  eq((await sync(E, re.j.seat)).j.reacts.map(x => x.e), [1, 3, 5, 7, 9].map(i => EMO[i]), 'and arrive in the order sent');
  wb.ws.close();
  console.log('PASS: Tap Duel emojis (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });

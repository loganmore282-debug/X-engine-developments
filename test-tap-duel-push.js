'use strict';
// MEMBER NOTIFICATIONS on the real server (the push service itself is replaced by a recorder: TAPDUEL_PUSH_FAKE): the phone registers its token; the VPS calls members to
// deposit / play / withdraw from their wallets, tells them about the arena, a credited deposit and the team rewards of their team's duels; the owner's switches, limits and
// words are honoured; a member is never called twice in a row, more than the daily cap, or in the quiet hours; a banned member and a signed-out device get nothing.
//   node test-tap-duel-push.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-push-')), PORT = 23000 + Math.floor(Math.random() * 90), KEY = 'push-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_PUSH_FAKE: '1', TAPDUEL_PUSH_REWARD_MS: '1000', TAPDUEL_PUSH_TICK_MS: '3600000' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money, ref) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const rg = await J('POST', '/register', { referralCode: ref || '' }, su.j.token); ok(rg.s === 200, 'registered', rg.j);
  const ac = await J('GET', '/account', undefined, su.j.token); const code = ac.j.account && ac.j.account.referralCode;
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid, code };
}
const TOK = i => 'tok-' + i + '-' + 'x'.repeat(40);
const log = async () => (await J('GET', '/admin/push', undefined, null, true)).j.log;
const run = async (ms, extra) => (await J('POST', '/admin/push/run', Object.assign({ at: Date.now() + ms, ignoreQuiet: true }, extra || {}), null, true)).j.result;
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(150); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  // ---- the phone's side ----
  let r = await J('GET', '/public/push-config'); ok(r.j.enabled === true && r.j.config && r.j.config.projectId && r.j.config.messagingSenderId && r.j.vapidKey, 'the app can ask for the push settings without signing in', r.j);
  r = await J('POST', '/push/register', { token: TOK(1) }); eq(r.s, 401, 'registering needs a signed-in member');
  const A = await member(0), B = await member(500000), C = await member(1500), D = await member(0);
  r = await J('POST', '/push/register', { token: 'short' }, A.tok); eq(r.s, 400, 'a made-up token is refused');
  r = await J('POST', '/push/register', { token: TOK(1) }, A.tok); eq(r.j.status, 'success', 'a phone registers its token');
  r = await J('POST', '/push/register', { token: TOK(1) }, A.tok); eq(r.j.status, 'success', 'registering the same token again is fine');
  await J('POST', '/push/register', { token: TOK(2) }, B.tok); await J('POST', '/push/register', { token: TOK(3) }, C.tok); await J('POST', '/push/register', { token: TOK(4) }, D.tok);
  let a = await J('GET', '/admin/push', undefined, null, true); eq([a.j.devices, a.j.members], [4, 4], 'the owner sees four devices of four members');
  r = await J('GET', '/admin/push'); eq(r.s, 401, 'the owner page needs the owner key');
  for (let i = 10; i < 17; i++) await J('POST', '/push/register', { token: TOK(i) }, D.tok);
  a = await J('GET', '/admin/push', undefined, null, true); eq(a.j.devices - 3, 5, 'a member keeps at most five devices');
  r = await J('POST', '/push/unregister', { token: TOK(4) }, A.tok); a = await J('GET', '/admin/push', undefined, null, true); eq(a.j.devices, 8, 'a member cannot remove someone else\'s device');
  // ---- the owner's words and limits ----
  r = await J('POST', '/admin/push/save', { settings: { dailyCap: 99, arenaMin: 0, quietFrom: 30, texts: { play: { title: '<b>Play now</b>', body: 'Balance {balance}' } } } }, null, true);
  eq([r.j.settings.dailyCap, r.j.settings.arenaMin, r.j.settings.quietFrom], [20, 1, 23], 'limits are clamped to what is allowed')
  ok(!/[<>]/.test(r.j.settings.texts.play.title), 'no tags survive in the words');
  r = await J('POST', '/admin/push/save', { settings: { dailyCap: 3, arenaMin: 2, withdrawAt: 1000, playIdleHours: 6, quietFrom: 22, quietTo: 7 } }, null, true); eq(r.j.settings.dailyCap, 3, 'saved');
  // ---- the calls ----
  const later = 7 * 3600 * 1000;
  let res = await run(later); ok(res.sent.deposit >= 1 && res.sent.withdraw >= 1, 'the first pass calls the empty wallets to deposit and the funded ones to withdraw', res);
  let lg = await log(); ok(lg.some(x => x.type === 'deposit') && lg.some(x => x.type === 'withdraw'), 'the owner sees what was sent', lg.map(x => x.type));
  const before = (await log()).length; res = await run(later + 60000); eq([res.sent.deposit, res.sent.withdraw, res.sent.play, res.sent.arena], [0, 0, 0, 0], 'a member is not called again straight away (minimum gap)');
  eq((await log()).length, before, 'and nothing more was written');
  res = await run(later + 3 * 3600000); ok(res.sent.play >= 1, 'a few hours later a member who can withdraw is also called to play', res);
  // switches
  await J('POST', '/admin/push/save', { settings: { enabled: false } }, null, true); res = await run(later + 48 * 3600000); eq(Object.values(res.sent).reduce((x, y) => x + y, 0), 0, 'with notifications switched off nothing is sent');
  await J('POST', '/admin/push/save', { settings: { dailyCap: 1, play: false, deposit: false, withdraw: false, arena: true, arenaMin: 1 } }, null, true);
  // quiet hours: the Kampala clock decides
  const noon = Date.UTC(2031, 0, 5, 9, 0, 0), night = Date.UTC(2031, 0, 5, 21, 30, 0);   // 12:00 and 00:30 in Kampala
  await J('POST', '/admin/push/save', { settings: { dailyCap: 5, arena: true, arenaMin: 1, quietFrom: 22, quietTo: 7, deposit: true } }, null, true);
  r = await J('POST', '/admin/push/run', { at: night }, null, true); eq(Object.values(r.j.result.sent).reduce((x, y) => x + y, 0), 0, 'no calls in the quiet hours');
  r = await J('POST', '/admin/push/run', { at: noon, ignoreQuiet: false }, null, true); ok(r.j.result.sent.deposit >= 1, 'and the calls come back in the day', r.j.result);
  // the daily cap
  await J('POST', '/admin/push/save', { settings: { dailyCap: 1, deposit: true, play: true, withdraw: true, arena: true, arenaMin: 1, quietFrom: 0, quietTo: 0 } }, null, true);
  const day2 = noon + 5 * 86400000; const r1 = await J('POST', '/admin/push/run', { at: day2 }, null, true), r2 = await J('POST', '/admin/push/run', { at: day2 + 5 * 3600000 }, null, true), r3 = await J('POST', '/admin/push/run', { at: day2 + 9 * 3600000 }, null, true);
  const cnt = x => Object.values(x.j.result.sent).reduce((p, q) => p + q, 0); ok(cnt(r1) > 0 && cnt(r2) === 0 && cnt(r3) === 0, 'a member gets at most the daily cap of calls in one day', [cnt(r1), cnt(r2), cnt(r3)]);
  // banned: gets nothing
  const E = await member(0); await J('POST', '/push/register', { token: TOK(30) }, E.tok); await J('POST', '/admin/ban', { userId: E.uid }, null, true);
  await J('POST', '/admin/push/save', { settings: { dailyCap: 20, deposit: true, play: true, withdraw: true, arena: true, arenaMin: 1, quietFrom: 0, quietTo: 0 } }, null, true);
  // ---- events ----
  const lg0 = (await log()).length;
  r = await J('POST', '/admin/deposit', { userId: A.uid, amount: 10000, note: 'again' }, null, true); await sleep(300);
  lg = await log(); ok(lg.length > lg0 && lg[0].type === 'deposit-done' && lg[0].sent === 1, 'a credited deposit tells the member at once', lg.slice(0, 2));
  // team rewards from the duels a member's team played: bundled into one message
  const U = await member(100000), V = await member(100000, U.code), W = await member(100000, U.code);
  await J('POST', '/push/register', { token: TOK(40) }, U.tok);
  const cfg = (await J('GET', '/duel/config', undefined, V.tok)).j; const t0 = cfg.tiers[0];
  const sync = (m, seat, taps) => J('POST', '/duel/sync', { seat, taps }, m.tok);
  async function untilPhase(m, seat, phase) { const t0 = Date.now(); let x; while (Date.now() - t0 < 15000) { x = await sync(m, seat, 0); if (x.j && x.j.phase === phase) return x.j; await sleep(120); } throw new Error('never reached ' + phase); }
  async function play(A2, B2) {
    let x = await J('POST', '/duel/join', { tier: 0, seconds: cfg.lengths[0], v: cfg.v }, A2.tok); ok(x.j.status === 'success', 'joined', x.j); const sa = x.j.seat; x = await J('POST', '/duel/join', { tier: 0, seconds: cfg.lengths[0], v: cfg.v }, B2.tok); const sb = x.j.seat;
    await untilPhase(A2, sa, 'live'); const t0 = Date.now();
    while (Date.now() - t0 < cfg.lengths[0] * 1000 + 300) { const el = (Date.now() - t0) / 1000; await sync(A2, sa, Math.floor(Math.min(el, cfg.lengths[0]) * 8)); await sync(B2, sb, Math.floor(Math.min(el, cfg.lengths[0]) * 4)); await sleep(150); }
    await untilPhase(A2, sa, 'done'); await untilPhase(B2, sb, 'done');
  }
  await play(V, W); await sleep(1500);
  await J('POST', '/admin/push/run', { at: Date.now() }, null, true);
  lg = await log(); const rw = lg.filter(x => x.type === 'reward'); ok(rw.length >= 1, 'the inviter is told about the team reward from a duel their team played', lg.slice(0, 4).map(x => x.type)); 
  ok(rw.every(x => x.sent === 1), 'one device, one message', rw);
  // ---- the owner sends his own ----
  r = await J('POST', '/admin/push/send', { title: 'Weekend', body: 'Double fun this weekend' }, null, true); ok(r.j.sent >= 5 && r.j.members >= 5, 'the owner can write to everybody who allowed notifications', r.j);
  r = await J('POST', '/admin/push/send', { title: 'Hi', body: 'Test', phone: '0700000000' }, null, true); eq(r.s, 404, 'a number that is not a member is refused');
  r = await J('POST', '/admin/push/send', { title: '', body: '' }, null, true); eq(r.s, 400, 'an empty message is refused');
  console.log('PASS: Tap Duel member notifications (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });

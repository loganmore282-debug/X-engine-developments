'use strict';
// TAP DUEL AUTO-TAPPER CHECK. A machine repeats itself (even gaps between taps, every tap on one spot, taps made by a script or an automation tool); a person does not. The check
// (a) is exact on the pure function with human-like and machine-like data, (b) on the real server: a player caught loses the duel even with MORE taps, gets a strike, is blocked at
// the owner's limit, can be forgiven by the owner, both caught = nobody wins and both entry fees go back, the owner can switch it off, and hammering "Find opponent" is slowed.
//   node test-tap-duel-bot.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const { botVerdict } = require('./tapduel.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
// ---- (a) the pure check ----
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const build = (count, gap, jitter, spot, spread) => { const t = [], x = [], y = []; let c = 1000; for (let i = 0; i < count; i++) { c += Math.max(40, gap + (rnd() - 0.5) * 2 * jitter); t.push(Math.round(c)); x.push(Math.round(spot[0] + (rnd() - 0.5) * 2 * spread)); y.push(Math.round(spot[1] + (rnd() - 0.5) * 2 * spread)); } return { t, x, y }; };
ok(botVerdict(build(40, 110, 45, [150, 150], 40), { tr: 1, pt: 'touch' }, 12, 5) === '', 'a person (uneven gaps, taps all over the circle) is never flagged');
ok(botVerdict(build(45, 100, 35, [150, 150], 25), { tr: 1, pt: 'touch' }, 12, 5) === '', 'a fast (9 a second) but uneven person is not flagged');
ok(/steady/.test(botVerdict(build(62, 80, 22, [150, 150], 25), { tr: 1, pt: 'touch' }, 12, 5)), 'a steady 12 taps every second for five seconds is beyond a person');
ok(/rhythm/.test(botVerdict(build(40, 100, 0, [150, 150], 40), { tr: 1 }, 12, 5)), 'perfectly even gaps are a machine');
ok(/rhythm/.test(botVerdict(build(40, 100, 3, [150, 150], 40), { tr: 1 }, 12, 5)), 'gaps that vary by only a few milliseconds are a machine too');
ok(/spot/.test(botVerdict(build(40, 110, 45, [150, 150], 0), { tr: 1, pt: 'touch' }, 12, 5)), 'every tap on exactly the same spot is a machine');
ok(botVerdict(build(40, 110, 45, [150, 150], 3), { tr: 1, pt: 'touch' }, 12, 5) === '', 'a thumb that stays within a few pixels is a person');
ok(botVerdict(build(12, 100, 0, [150, 150], 0), { tr: 1 }, 12, 5) === '', 'fewer than 20 taps are never judged on rhythm');
ok(/script/.test(botVerdict(build(5, 110, 45, [1, 1], 5), { tr: 0 }, 12, 5)), 'a tap made by a script is caught at once');
ok(/automation/.test(botVerdict(build(5, 110, 45, [1, 1], 5), { tr: 1, wd: 1 }, 12, 5)), 'an automation tool is caught at once');
// ---- (b) the real server ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-bot-')), PORT = 5800 + Math.floor(Math.random() * 90), KEY = 'bot-admin-key-12345678901';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const rg = await J('POST', '/register', { referralCode: '' }, su.j.token); ok(rg.s === 200, 'registered', rg.j);
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid };
}
const wallet = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
const sync = (m, body) => J('POST', '/duel/sync', body, m.tok);
async function untilPhase(m, seat, phase, ms) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 20000)) { r = await sync(m, { seat, taps: 0 }); if (r.j && r.j.phase === phase) return r.j; await sleep(120); } throw new Error('never reached ' + phase + ' ' + JSON.stringify(r && r.j).slice(0, 200)); }
// A round where each player's phone sends the taps it recorded: {count, gap, jitter, spread, meta}
async function round(A, B, a, b, v) {
  let r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, A.tok); if (r.s !== 200) return { joinFail: r }; const sa = r.j.seat;
  r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, B.tok); if (r.s !== 200) return { joinFail: r }; const sb = r.j.seat;
  const va = await untilPhase(A, sa, 'live');
  while (Date.now() < va.endAt + 50) await sleep(100);
  const mk = (o, from) => { const t = [], x = [], y = []; let c = va.startAt + 120; for (let i = 0; i < o.count; i++) { c += o.gap + (rnd() - 0.5) * 2 * o.jitter; t.push(Math.round(c)); x.push(Math.round(150 + (rnd() - 0.5) * 2 * o.spread)); y.push(Math.round(150 + (rnd() - 0.5) * 2 * o.spread)); } const pos = []; t.forEach((_, i) => pos.push(x[i], y[i])); return { seat: from, stamps: t, pos, from: 0, total: t.length, fin: true, meta: o.meta }; };
  await sync(A, mk(a, sa)); await sync(B, mk(b, sb));
  return [await untilPhase(A, sa, 'done'), await untilPhase(B, sb, 'done')];
}
const HUMAN = { count: 25, gap: 105, jitter: 40, spread: 45, meta: { tr: 1, wd: 0, pt: 'touch', mt: 0 } };
const BOT = { count: 28, gap: 100, jitter: 0, spread: 0, meta: { tr: 1, wd: 0, pt: 'touch', mt: 0 } };
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [5000], seconds: [3], feePct: 10, maxTps: 12, needsDeposit: true, botCheck: true, botLimit: 3 }, null, true)).s, 200, 'one entry fee, 3-second rounds, the check on, 3 strikes');
  const A = await member(100000), B = await member(100000), C = await member(100000), D = await member(100000);
  const v = (await J('GET', '/duel/config', undefined, A.tok)).j.v;
  // 1) a person with FEWER taps beats a machine with more
  let [ra, rb] = await round(A, B, BOT, HUMAN, v);
  ok(ra.myTaps > rb.myTaps, 'the machine really tapped more', [ra.myTaps, rb.myTaps]);
  eq([ra.result, rb.result], ['lose', 'win'], 'the machine loses although it tapped more; the person wins');
  ok(/Auto|auto/.test(ra.flag || '') || /machine/.test(ra.flag || ''), 'the machine is told why', ra.flag); eq(rb.flag || '', '', 'the person is not accused');
  eq([await wallet(A), await wallet(B)], [95000, 100000 + 4500], 'the money follows the verdict (the winner is paid, the loser loses the entry fee)');
  let ad = (await J('GET', '/admin/tapduel', undefined, null, true)).j; eq(ad.flagged.map(f => f.strikes), [1], 'the owner sees one flagged player with 1 strike');
  // 2) strikes add up and block
  await round(A, B, BOT, HUMAN, v); await round(A, B, BOT, HUMAN, v);
  ad = (await J('GET', '/admin/tapduel', undefined, null, true)).j; eq(ad.flagged.map(f => f.strikes), [3], 'three strikes');
  let jr = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, A.tok); eq([jr.s, jr.j.code], [403, 'BOT_BLOCKED'], 'at the limit the player cannot join duels');
  // 3) forgiven
  eq((await J('POST', '/admin/tapduel/clear-strikes', { userId: A.uid }, null, true)).s, 200, 'the owner clears the strikes');
  eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.flagged.length, 0, 'nobody is flagged any more');
  // 4) both machines: nobody wins, both entry fees go back
  const [c0, d0] = [await wallet(C), await wallet(D)];
  const [rc, rd] = await round(C, D, BOT, Object.assign({}, BOT, { count: 31 }), v); eq([rc.result, rd.result], ['draw', 'draw'], 'two machines: a draw');
  eq([await wallet(C), await wallet(D)], [c0, d0], 'both entry fees came back');
  // 5) a tap made by a script / an automation tool
  [ra, rb] = await round(B, A, Object.assign({}, HUMAN, { meta: { tr: 0, wd: 0 } }), Object.assign({}, HUMAN, { count: 10 }), v); eq([ra.result, rb.result], ['lose', 'win'], 'script-made taps lose the duel');
  [ra, rb] = await round(A, B, Object.assign({}, HUMAN, { count: 10 }), Object.assign({}, HUMAN, { meta: { tr: 1, wd: 1 } }), v); eq([ra.result, rb.result], ['win', 'lose'], 'a phone driven by an automation tool loses the duel');
  // 6) the owner can switch the check off
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [5000], seconds: [3], feePct: 10, maxTps: 12, needsDeposit: true, botCheck: false, botLimit: 3 }, null, true)).s, 200, 'the check is switched off');
  [ra, rb] = await round(C, D, BOT, HUMAN, v); eq([ra.result, rb.result], ['win', 'lose'], 'with the check off the faster tapper wins as before');
  // 7) hammering Find opponent is slowed
  const E = await member(0); let last = null; for (let i = 0; i < 14; i++) last = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, E.tok);
  eq(last.s, 429, 'more than 12 tries a minute are slowed');
  console.log('PASS: Tap Duel auto-tapper check (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1200)); child.kill('SIGKILL'); process.exit(1); });

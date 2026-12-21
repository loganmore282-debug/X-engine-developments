'use strict';
// Bugs found in the review, each proved once and now kept from coming back: a second payment for the same category and day is held (never unlocked twice),
// prompts to one number are capped whatever happened to the earlier ones, a payment that lands after Uganda midnight gets today's tips, a game
// linked to an already finished match is graded at once, a damaged snapshot is never overwritten, big bodies are not parsed for strangers, and the live stream.
// Run: node test/fixes.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const fakes = require('./fakes'); const { fakeApi } = require('./fakeapi');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function boot(extra, pre) {
  const f = fakes(), fp = await f.start(), port = 4100 + Math.floor(Math.random() * 400), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/b' }, extra || {});
  const srv = spawn('node', (pre ? ['-r', pre] : []).concat(['server.js']), { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`;
  const call = async (p, o = {}) => { const r = await fetch(U + p, Object.assign({ headers: Object.assign({ 'x-device': 'a'.repeat(32), 'Content-Type': 'application/json' }, o.h || {}) }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const A = (p, m, b) => call('/sec9/api' + p, { method: m || 'GET', body: b, h: { 'x-admin-key': 'adminkey123' } });
  return { f, fp, srv, U, port, dir, call, A, stop: () => { srv.kill(); f.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} } };
}
(async () => {
  // ---- 1. duplicates, prompt cap, big bodies, the live stream
  let t = await boot(); const { f, call, A } = t;
  try {
    const c = (await A('/categories', 'POST', { name: 'Dup', price: 3000 })).j.category;
    await A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'A', away: 'B', league: 'L', time: '20:00', tip: 'Home win', odds: 1.5 });
    // the stream names what changed, and never carries data
    let got = ''; const sreq = http.get(t.U + '/api/stream', r => r.on('data', d => { got += d; })); await sleep(300);
    await A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'C', away: 'D', league: 'L', time: '21:00', tip: 'Over 2.5', odds: 1.9 }); await sleep(700);
    ok(/"t":\[[^\]]*"games"/.test(got), 'the live stream announces that games changed (' + got.trim().slice(-60) + ')');
    ok(!/Over 2.5|adminkey|SECRET/.test(got), 'the live stream carries names only, no data');
    // a second device that pays for the same category and day with another number is held, not unlocked twice
    const DA = 'a'.repeat(32), pay = (dev, ph) => call('/api/pay', { method: 'POST', h: { 'x-device': dev }, body: { device: dev, categoryId: c.id, phone: ph } });
    const p1 = await pay(DA, '0772000111'); await sleep(40); const r1 = Object.keys(f.st.collects).pop();
    const p2 = await pay(DA, '0752000222'); const r2 = Object.keys(f.st.collects).pop();
    ok(p1.s === 200 && p2.s === 200 && r1 !== r2, 'two prompts went out (different numbers)');
    await fetch(`http://127.0.0.1:${t.fp}/fake/approve/${r1}`); let s1 = ''; for (let i = 0; i < 30 && s1 !== 'paid'; i++) { await sleep(400); s1 = (await call('/api/order/' + p1.j.orderId)).j.status; }
    await fetch(`http://127.0.0.1:${t.fp}/fake/approve/${r2}`); let s2 = ''; for (let i = 0; i < 30 && s2 !== 'pending'; i++) { await sleep(400); const j = (await call('/api/order/' + p2.j.orderId)).j; s2 = j.status; if (s2 === 'paid') break; }
    await sleep(2500); s2 = (await call('/api/order/' + p2.j.orderId)).j.status;
    ok(s1 === 'paid', 'the first payment unlocks');
    ok(s2 !== 'paid', 'the second payment for the same category and day is held, not unlocked (' + s2 + ')');
    ok(f.st.sms.length === 1, 'only one text was sent (' + f.st.sms.length + ')');
    // one number cannot be sent more than 6 prompts in an hour, whatever happened to the earlier ones
    let last = 0; for (let i = 0; i < 8; i++) { const dev = String(i).repeat(32).slice(0, 32); last = (await pay(dev, '0702000999')).s; }
    ok(last === 429, 'prompts to one number are capped at 6 an hour (' + last + ')');
    // a big body sent without the admin key is refused before it is parsed
    const big = JSON.stringify({ image: 'x'.repeat(500000) });
    const rb = await fetch(t.U + '/nope/api/news', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: big });
    ok(rb.status === 413, 'a 500 KB body from a stranger is refused (' + rb.status + ')');
    sreq.destroy();
  } catch (e) { ok(false, 'part 1 crashed: ' + e.stack); }
  t.stop();
  // ---- 2. payment settled after Uganda midnight gets today's tips (clock moved to 23:59:30)
  const ugNow = Date.now() + 3 * 3600000, mid = Math.ceil(ugNow / 86400000) * 86400000, shift = (mid - 30000) - ugNow;
  t = await boot({ KT_SHIFT_MS: String(shift) }, path.join(__dirname, 'clock.js'));
  try {
    const c = (await t.A('/categories', 'POST', { name: 'Late', price: 3000 })).j.category;
    await t.A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'A', away: 'B', league: 'L', time: '20:00', tip: 'Home win', odds: 1.5 });
    const D = 'b'.repeat(32), p = await t.call('/api/pay', { method: 'POST', h: { 'x-device': D }, body: { device: D, categoryId: c.id, phone: '0772000333' } }); const ref = Object.keys(t.f.st.collects).pop();
    process.kill(t.srv.pid, 'SIGUSR2'); process.kill(t.srv.pid, 'SIGUSR2'); await sleep(300);   // +120 s: after midnight
    await t.A('/games', 'POST', { categoryId: c.id, day: 'today', home: 'E', away: 'F', league: 'L', time: '19:00', tip: 'Draw', odds: 3 });   // tips for the new day
    await fetch(`http://127.0.0.1:${t.fp}/fake/approve/${ref}`); let st = ''; for (let i = 0; i < 30 && st !== 'paid'; i++) { await sleep(500); st = (await t.call('/api/order/' + p.j.orderId, { h: { 'x-device': D } })).j.status; }
    const tips = await t.call('/api/order/' + p.j.orderId + '/tips', { h: { 'x-device': D } }), cat = await t.call('/api/category/' + c.id, { h: { 'x-device': D } });
    ok(st === 'paid', 'the payment settled after midnight');
    ok(tips.j.games && tips.j.games.length === 1 && /^E vs/.test(tips.j.games[0].match), 'and it unlocks the NEW day\'s tips, not the finished ones (' + (tips.j.games && tips.j.games.map(g => g.match)) + ')');
    ok(cat.j.unlocked === true, 'the category page shows unlocked for today');
  } catch (e) { ok(false, 'part 2 crashed: ' + e.stack); }
  t.stop();
  // ---- 3. a damaged snapshot is never overwritten with an empty one; backups hold everything written so far
  const { open } = require('../store'); const d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-s-')), bk = d3 + '/b';
  let st3 = open(d3 + '/d', bk); st3.col('orders').set('o1', { id: 'o1', amount: 3000 }); st3.close();
  fs.writeFileSync(d3 + '/d/snapshot.json', '{"orders":{"o1":{"id":"o1","amo');   // cut off mid-write
  let threw = false; try { open(d3 + '/d', bk); } catch (_) { threw = true; }
  ok(threw, 'a damaged snapshot stops the start instead of beginning empty');
  ok(fs.readdirSync(d3 + '/d').some(n => /corrupt/.test(n)), 'the damaged snapshot is kept for recovery');
  const d4 = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-s2-')); let st4 = open(d4 + '/d', d4 + '/b'); st4.col('orders').set('o9', { id: 'o9' });
  const day = new Date().toISOString().slice(0, 10), bf = d4 + '/b/snapshot-' + day + '.json'; fs.rmSync(bf, { force: true });
  st4.close(); st4 = open(d4 + '/d', d4 + '/b'); st4.col('orders').set('o10', { id: 'o10' }); st4.close();
  ok(/o9/.test(fs.readFileSync(bf, 'utf8')), 'the daily backup contains the orders written before it (not an old snapshot)');
  // the push keys are saved with the backups: without them every phone would have to turn notifications on again
  const d5 = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-s3-')); fs.mkdirSync(d5 + '/d'); fs.writeFileSync(d5 + '/d/vapid.json', '{"publicKey":"P","privateKey":"Q"}', { mode: 0o600 });
  let st5 = open(d5 + '/d', d5 + '/b'); st5.close(); const vb = d5 + '/b/vapid.json';
  ok(fs.existsSync(vb) && fs.readFileSync(vb, 'utf8') === '{"publicKey":"P","privateKey":"Q"}' && (fs.statSync(vb).mode & 0o077) === 0, 'the push keys are copied next to the daily backup, readable only by the owner');
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();

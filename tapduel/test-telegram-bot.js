'use strict';
// THE TELEGRAM BOT on the real server with a FAKE Telegram (no internet): agents relay both ways and /close, password reset (exact details, capitals count, guards, auto and manual with approve / reject),
// withdrawal-ID rewards (once, completed only, age, daily cap), the live duel feed in the feed group, linking groups with a code from the admin panel, owner-only admin routes.
//   node test-telegram-bot.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tgb-')), API = 7400 + Math.floor(Math.random() * 40), TG = API + 50, KEY = 'tg-admin-key-1234567890', base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child, out = ''; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
// ---- the fake Telegram ----
const sent = [], calls = []; let queue = [], mid = 100;
const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
  const method = req.url.split('/').pop(); let p = {}; try { p = JSON.parse(b || '{}'); } catch (_) {}
  const reply = r => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r })); };
  if (method === 'getMe') return reply({ id: 1, is_bot: true, username: 'tapduel_help_bot' });
  if (method === 'getUpdates') { const t0 = Date.now(); while (!queue.some(u => u.update_id >= (p.offset || 0)) && Date.now() - t0 < 700) await sleep(30); const ups = queue.filter(u => u.update_id >= (p.offset || 0)); return reply(ups); }
  calls.push({ method, p });
  if (method === 'sendMessage') { const m = { message_id: ++mid, chat: { id: p.chat_id } }; sent.push({ chat: String(p.chat_id), text: p.text, id: m.message_id, kb: p.reply_markup, reply_to: p.reply_to_message_id }); return reply(m); }
  if (method === 'copyMessage') { const id = ++mid; sent.push({ chat: String(p.chat_id), copyOf: p.message_id, from: String(p.from_chat_id), id, reply_to: p.reply_to_message_id }); return reply({ message_id: id }); }
  if (method === 'editMessageText') { sent.push({ chat: String(p.chat_id), edit: p.message_id, text: p.text }); return reply(true); }
  return reply(true);
}); }).listen(TG);
let uid_ = 1000; const nextUpdate = o => Object.assign({ update_id: ++uid_ }, o);
let msgNo = 5000;
const say = (chat, text, o) => queue.push(nextUpdate({ message: Object.assign({ message_id: ++msgNo, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' }, from: { id: (o && o.fromId) || Math.abs(chat), first_name: (o && o.name) || 'Joe', username: o && o.username }, text }, o && o.reply ? { reply_to_message: { message_id: o.reply } } : {}) }));
const tap = (chat, data, o) => queue.push(nextUpdate({ callback_query: { id: 'cb' + uid_, data, from: { id: (o && o.fromId) || 1, first_name: 'Boss', username: 'boss' }, message: { message_id: 1, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' } } } }));
const waitFor = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = sent.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 8000)) throw new Error('never saw: ' + what + '\n' + sent.slice(-6).map(s => JSON.stringify(s).slice(0, 200)).join('\n')); await sleep(40); } };
const mark = () => sent.length; const since = i => sent.slice(i);
const boot = async (env) => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_REFERRAL_OPTIONAL: '1', TAPDUEL_HUMAN_CHECK: '0', TAPDUEL_BOTCHECK: '0' }, env || {}) }); child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; }); for (let i = 0; i < 200; i++) { try { if ((await fetch(base + '/health')).ok) return; } catch (_) {} await sleep(150); } throw new Error('server did not start'); };
const J = async (m, p, b, adm, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const login = async (ph, pw) => (await J('POST', '/auth/login', { phone: ph, password: pw, account: true })).s;
const balance = async m => (await J('GET', '/account', undefined, false, m.tok)).j.account.walletBalance;
(async () => {
  // ---- 1) members, made while the server runs plainly; then the saved withdrawal accounts and withdrawals are written in ----
  await boot();
  const mk = async (ph, pw) => { const r = await J('POST', '/auth/signup', { phone: ph, password: pw || 'oldpass12' }); await J('POST', '/register', { pin: '123456', referralCode: '' }, false, r.j.token); return { uid: r.j.uid, tok: r.j.token, phone: ph }; };
  const M1 = await mk('+256742730382'), M2 = await mk('+256751000222'), M3 = await mk('+256752000333'), M4 = await mk('+256753000444');
  for (const m of [M3, M4]) await J('POST', '/admin/deposit', { userId: m.uid, amount: 100000, note: 't' }, true);
  child.kill('SIGKILL'); await sleep(900);
  { const { openStore } = require('./localstore'), st = openStore({ dir, log: { log() {}, error() {}, warn() {} } }), now = Date.now();
    await st.collection('bankAccounts').insertOne({ _id: 'b1', userId: M1.uid, holder: 'John Okello', network: 'MTN Mobile Money', phone: '+256771234567' });
    await st.collection('bankAccounts').insertOne({ _id: 'b3', userId: M3.uid, holder: 'Sam Opio', network: 'MTN Mobile Money', phone: '0752000333' });
    await st.collection('bankAccounts').insertOne({ _id: 'b2', userId: M2.uid, holder: 'Mary Atim', network: 'Airtel Money', phone: '+256751000222' });
    const wd = (id, ref, userId, status, ago) => st.collection('withdrawals').insertOne({ _id: id, userId, ref, status, amount: 20000, createdAt: now - ago, processedAt: now - ago });
    await wd('w1', 'B2612060000111', M1.uid, 'processed', 3600e3); await wd('w2', 'B2612060000222', M1.uid, 'sending', 1000); await wd('w3', 'B2501010000333', M1.uid, 'processed', 90 * 86400e3);
    await wd('w4', 'B2612060000444', M1.uid, 'processed', 7200e3); await wd('w5', 'B2612060000555', M1.uid, 'processed', 7200e3); await st.close(); }
  await boot({ TELEGRAM_BOT_TOKEN: 'test-token', TAPDUEL_TELEGRAM_API: 'http://127.0.0.1:' + TG, TAPDUEL_TELEGRAM_POLL_SECS: '1', TAPDUEL_TELEGRAM_FEED_MS: '300', TAPDUEL_FAST: '1', TAPDUEL_COUNTDOWN_MS: '1500' });
  // ---- 2) the owner's panel: owner only, switch on, link the groups with a code ----
  eq((await J('GET', '/admin/bot/status')).s, 401, 'the bot panel needs the owner key'); eq((await J('POST', '/admin/bot/save', { enabled: true })).s, 401, 'and so does saving');
  let r = await J('GET', '/admin/bot/status', null, true); eq([r.j.tokenSet, r.j.config.enabled], [true, false], 'the token is set, the bot is off until the owner switches it on');
  eq((await J('POST', '/admin/bot/save', { resetMode: 'sometimes' }, true)).s, 400, 'a made-up reset mode is refused');
  eq((await J('POST', '/admin/bot/save', { enabled: true, resetMode: 'auto', rewardEnabled: true, rewardAmount: 50, rewardPerDay: 3, rewardMaxAgeDays: 30, feedEnabled: true }, true)).s, 200, 'the owner switches the bot on');
  const STAFF = -1001, FEED = -1002;
  r = await J('POST', '/admin/bot/pair', { role: 'staff' }, true); ok(/^[0-9A-F]{8}$/.test(r.j.code), 'a link code is made', r.j);
  say(STAFF, '/link WRONGCODE', { group: true }); await waitFor(s => s.chat === String(STAFF) && /not valid/.test(s.text || ''), 'a wrong code is refused');
  say(STAFF, '/link ' + r.j.code, { group: true }); await waitFor(s => s.chat === String(STAFF) && /staff group/.test(s.text || ''), 'the staff group is linked');
  r = await J('POST', '/admin/bot/pair', { role: 'feed' }, true); say(FEED, '/link ' + r.j.code, { group: true }); await waitFor(s => s.chat === String(FEED) && /duel feed/.test(s.text || ''), 'the feed group is linked');
  r = await J('GET', '/admin/bot/status', null, true); eq([r.j.config.staffLinked, r.j.config.feedLinked, r.j.running], [true, true, true], 'the panel shows both groups linked and the bot running');
  // ---- 3) the menu ----
  const U1 = 7001; say(U1, '/start'); const menu = await waitFor(s => s.chat === String(U1) && /customer service/.test(s.text || ''), 'welcome'); eq(menu.kb.inline_keyboard.map(x => x[0].callback_data), ['m:reset', 'm:reward', 'm:agent'], 'the menu has Reset, Reward and Agent');
  // ---- 4) password reset (auto) ----
  tap(U1, 'm:reset'); await waitFor(s => s.chat === String(U1) && /Step 1 of 3/.test(s.text || ''), 'step 1');
  say(U1, 'abc'); await waitFor(s => s.chat === String(U1) && /valid phone number/.test(s.text || ''), 'a bad number is told so');
  say(U1, '0742730382'); await waitFor(s => s.chat === String(U1) && /Step 2 of 3/.test(s.text || ''), 'step 2'); say(U1, '0771234567'); await waitFor(s => s.chat === String(U1) && /Step 3 of 3/.test(s.text || ''), 'step 3');
  let i0 = mark(); say(U1, 'john okello'); await waitFor(s => s.chat === String(U1) && /could not verify/.test(s.text || '') && /4 more tries/.test(s.text), 'the name in small letters is refused (capitals count) and the tries left are told');
  eq(await login('742730382', 'oldpass12'), 200, 'the password did not change');
  tap(U1, 'm:reset'); say(U1, '0742730382'); say(U1, '0779999999'); say(U1, 'John Okello'); await waitFor(s => s.chat === String(U1) && /3 more tries/.test(s.text || ''), 'a wrong withdrawal number is refused');
  tap(U1, 'm:reset'); say(U1, '0700000000'); say(U1, '0771234567'); say(U1, 'John Okello'); await waitFor(s => s.chat === String(U1) && /2 more tries/.test(s.text || ''), 'an unknown account gets the same answer (nothing is revealed)');
  tap(U1, 'm:reset'); say(U1, '+256 742 730 382'); say(U1, '+256771234567'); say(U1, 'John Okello');
  const pwm = await waitFor(s => s.chat === String(U1) && /Your password has been reset/.test(s.text || ''), 'the exact details reset the password'); const pw = (pwm.text.match(/New password: <code>([^<]+)<\/code>/) || [])[1];
  ok(pw && pw.length === 8, 'a new password of 8 characters is sent', pwm.text); eq([await login('742730382', pw), await login('742730382', 'oldpass12')], [200, 401], 'the new password logs in and the old one does not');
  ok(/Number: <code>\+256742730382<\/code>/.test(pwm.text), 'the message says which number to log in with');
  eq((await J('GET', '/admin/bot/status', null, true)).s, 200, 'status still works');
  // second reset within a day -> an agent
  tap(U1, 'm:reset'); say(U1, '0742730382'); say(U1, '0771234567'); say(U1, 'John Okello'); await waitFor(s => s.chat === String(U1) && /already reset/.test(s.text || ''), 'a second reset within 24 hours is not done by the bot'); await waitFor(s => s.chat === String(STAFF) && /Ticket #1/.test(s.text || '') && /Second reset/.test(s.text), 'and an agent ticket is opened instead');
  // ---- 5) agents ----
  const head = sent.find(s => s.chat === String(STAFF) && /Ticket #1/.test(s.text || '')); say(U1, 'hello, I still cannot log in');
  const cp = await waitFor(s => s.chat === String(STAFF) && s.copyOf && s.from === String(U1), 'the member message is copied to the staff group'); eq(cp.reply_to, head.id, 'under the ticket line');
  say(STAFF, 'Hello, how can I help?', { group: true, reply: cp.id, username: 'agent1' }); await waitFor(s => s.chat === String(U1) && s.from === String(STAFF) && s.copyOf, 'the agent\'s answer is copied to the member');
  say(STAFF, 'a message that answers nothing', { group: true }); await sleep(300); eq(sent.filter(s => s.chat === String(U1) && s.from === String(STAFF)).length, 1, 'a message that is not a reply to a ticket goes nowhere');
  say(STAFF, '/close', { group: true, reply: cp.id }); await waitFor(s => s.chat === String(U1) && /closed by our team/.test(s.text || ''), 'the agent closes the ticket and the member is told');
  say(U1, 'one more thing'); await waitFor(s => s.chat === String(U1) && /Please choose what you need/.test(s.text || ''), 'after the ticket is closed the member gets the menu again');
  // the member asks for an agent by the button, and ends it themselves
  const U2 = 7002; tap(U2, 'm:agent'); await waitFor(s => s.chat === String(STAFF) && /Ticket #2/.test(s.text || ''), 'the button opens a ticket'); say(U2, '/end'); await waitFor(s => s.chat === String(STAFF) && /ended by the member/.test(s.text || ''), 'the member can end it');
  // ---- 5b) agents in their own private chat with the bot (no group needed) ----
  { const AG = 80010; eq((await J('POST', '/admin/bot/agent/add', { id: AG })).s, 401, 'adding an agent needs the owner key'); eq((await J('POST', '/admin/bot/agent/add', { id: 'abc' }, true)).s, 400, 'an agent ID is only digits');
    say(AG, '/myid', { fromId: AG }); await waitFor(s => s.chat === String(AG) && new RegExp('Your Telegram ID: <code>' + AG + '</code>').test(s.text || ''), '/myid tells a person their Telegram ID');
    eq((await J('POST', '/admin/bot/agent/add', { id: String(AG) }, true)).s, 200, 'the owner adds their ID as an agent'); await waitFor(s => s.chat === String(AG) && /customer service agent/.test(s.text || ''), 'the bot greets the new agent in their own chat');
    eq((await J('GET', '/admin/bot/status', null, true)).j.agents, [String(AG)], 'the panel lists the agent');
    const U9 = 7009; tap(U9, 'm:agent'); const ah = await waitFor(s => s.chat === String(AG) && /Ticket #/.test(s.text || '') && /opened by/.test(s.text), 'the ticket arrives in the agent\'s own chat (not only the group)');
    say(U9, 'good evening'); const ac = await waitFor(s => s.chat === String(AG) && s.copyOf && s.from === String(U9), 'the member\'s message is copied to the agent'); eq(ac.reply_to, ah.id, 'under the ticket line');
    say(AG, 'Hello, I am here', { fromId: AG, reply: ac.id }); await waitFor(s => s.chat === String(U9) && s.from === String(AG) && s.copyOf, 'the agent\'s reply in the private chat reaches the member');
    say(AG, '/close', { fromId: AG, reply: ac.id }); await waitFor(s => s.chat === String(U9) && /closed by our team/.test(s.text || ''), 'the agent closes it from the private chat');
    say(AG, 'random text, not a reply', { fromId: AG }); await waitFor(s => s.chat === String(AG) && /Please choose what you need/.test(s.text || ''), 'a plain message from an agent just shows the menu');
    { tap(AG, 'm:agent'); await waitFor(s => s.chat === String(STAFF) && /Ticket #4/.test(s.text || ''), 'an agent who opens a chat themselves reaches the other targets (the group), never themselves'); eq(sent.some(s => s.chat === String(AG) && /Ticket #4/.test(s.text || '')), false, 'and gets no ticket of their own'); say(AG, '/end', { fromId: AG }); await waitFor(s => s.chat === String(STAFF) && /Ticket #4 was ended/.test(s.text || ''), 'ended'); }
    eq((await J('POST', '/admin/bot/test', { role: 'agent' }, true)).s, 200, 'Send test reaches the agents'); eq((await J('POST', '/admin/bot/agent/add', { id: '99999999' }, true)).s, 200, 'another agent');
    eq((await J('POST', '/admin/bot/agent/remove', { id: '99999999' }, true)).s, 200, 'and can be removed'); }
  // ---- 6) manual approval ----
  eq((await J('POST', '/admin/bot/save', { resetMode: 'manual' }, true)).s, 200, 'the owner turns on manual approval');
  const U3 = 7003; i0 = mark(); tap(U3, 'm:reset'); say(U3, '0751000222'); say(U3, '0751000222'); say(U3, 'Mary Atim');
  await waitFor(s => s.chat === String(U3) && /sent to our team/.test(s.text || ''), 'the member is told the request was sent');
  const req = await waitFor(s => s.chat === String(STAFF) && /Password reset request/.test(s.text || '') && s.kb, 'the request arrives in the staff group with buttons'); ok(/256\*\*\*\*222/.test(req.text), 'with the masked number', req.text);
  eq(await login('0751000222', 'oldpass12'), 200, 'nothing changed before the approval');
  const rid = req.kb.inline_keyboard[0][0].callback_data.split(':')[2]; eq((await J('GET', '/admin/bot/status', null, true)).j.pendingResets, 1, 'the panel counts one pending request');
  tap(STAFF, 'rs:ok:' + rid, { group: true }); const pw2m = await waitFor(s => s.chat === String(U3) && /Your password has been reset/.test(s.text || ''), 'after Approve the member gets the new password'); const pw2 = (pw2m.text.match(/New password: <code>([^<]+)<\/code>/) || [])[1];
  eq(await login('0751000222', pw2), 200, 'and it works'); tap(STAFF, 'rs:ok:' + rid, { group: true }); await sleep(400); eq(sent.filter(s => s.chat === String(U3) && /Your password has been reset/.test(s.text || '')).length, 1, 'pressing Approve twice resets once');
  // reject, decided from the admin panel
  const U4 = 7004; tap(U4, 'm:reset'); say(U4, '0751000222'); say(U4, '0751000222'); say(U4, 'Mary Atim');
  await waitFor(s => s.chat === String(U4) && /already reset/.test(s.text || ''), 'a member reset an hour ago is not reset again');
  // a fresh request that the owner rejects in the panel: use a different member whose details are right (M1 was reset by the bot already, so use the guard reset path through status)
  { const reqA = sent.filter(s => s.chat === '80010' && /Password reset request/.test(s.text || '') && s.kb); ok(reqA.length >= 1 && reqA[0].kb.inline_keyboard[0][0].callback_data.startsWith('rs:ok:'), 'the reset request also arrived in the agent\'s own chat with the buttons'); }
  // a request the owner rejects from the admin panel (a saved number written the other way round still matches: 0752000333 = +256752000333)
  { const U6 = 7006; tap(U6, 'm:reset'); say(U6, '0752000333'); say(U6, '+256 752 000 333'); say(U6, 'Sam Opio'); const rq = await waitFor(s => s.chat === String(STAFF) && /Password reset request/.test(s.text || '') && /256\*\*\*\*333/.test(s.text), 'a number saved as 0752000333 matches +256752000333');
    const rid6 = rq.kb.inline_keyboard[0][1].callback_data.split(':')[2]; eq((await J('POST', '/admin/bot/reset/decide', { id: rid6, approve: false })).s, 401, 'deciding needs the owner key'); eq((await J('POST', '/admin/bot/reset/decide', { id: rid6, approve: false }, true)).s, 200, 'the owner rejects it in the admin panel');
    await waitFor(s => s.chat === String(U6) && /was not approved/.test(s.text || ''), 'the member is told'); await waitFor(s => s.edit === rq.id && /Rejected/.test(s.text || ''), 'the staff message is updated'); eq(await login('0752000333', 'oldpass12'), 200, 'the password stayed');
    r = await J('POST', '/admin/bot/reset/decide', { id: rid6, approve: true }, true); eq([r.s, /already rejected/.test(r.j.message)], [400, true], 'a decided request cannot be decided again'); }
  // five wrong tries in a row hand the member to an agent
  { const U7 = 7007; for (let k = 0; k < 5; k++) { tap(U7, 'm:reset'); say(U7, '0752000333'); say(U7, '0700111222'); say(U7, 'Nobody'); await waitFor(s => s.chat === String(U7) && new RegExp('could not verify').test(s.text || '') && sent.filter(x => x.chat === String(U7) && /could not verify/.test(x.text || '')).length >= k + 1, 'wrong try ' + (k + 1)); }
    await waitFor(s => s.chat === String(STAFF) && /could not verify/.test(s.text || '') && /Ticket/.test(s.text), 'after five wrong tries an agent ticket is opened'); }
  // off: the member goes to an agent
  eq((await J('POST', '/admin/bot/save', { resetMode: 'off' }, true)).s, 200, 'the owner turns bot resets off'); { const U8 = 7008; tap(U8, 'm:reset'); say(U8, '0752000333'); say(U8, '0752000333'); say(U8, 'Sam Opio'); await waitFor(s => s.chat === String(U8) && /handled by our agents/.test(s.text || ''), 'with resets off the member is handed to an agent'); eq(await login('0752000333', 'oldpass12'), 200, 'and nothing changed'); }
  // ---- 7) rewards ----
  const U5 = 7005; tap(U5, 'm:reward'); await waitFor(s => s.chat === String(U5) && /withdrawal ID/.test(s.text || '') && /UGX 50/.test(s.text), 'the reward asks for the withdrawal ID and names the reward');
  const s1 = async () => (await J('POST', '/auth/login', { phone: '742730382', password: pw, account: true })).j, bal1 = async () => (await J('GET', '/account', undefined, false, (await s1()).token)).j.account.walletBalance; const b0 = await bal1(); say(U5, 'B2612060000111'); await waitFor(s => s.chat === String(U5) && /256\*\*\*\*382/.test(s.text || '') && /reward of <b>UGX 50<\/b> has been added/.test(s.text), 'the reward is added and the masked number is shown'); eq((await bal1()) - b0, 50, 'the wallet got UGX 50');
  tap(U5, 'm:reward'); say(U5, 'B2612060000111'); await waitFor(s => s.chat === String(U5) && /already added/.test(s.text || ''), 'the same withdrawal ID cannot be rewarded twice'); eq((await bal1()) - b0, 50, 'and the wallet did not move');
  tap(U5, 'm:reward'); say(U5, 'b2612060000222'); await waitFor(s => s.chat === String(U5) && /not completed yet/.test(s.text || ''), 'a withdrawal that is not completed earns nothing');
  tap(U5, 'm:reward'); say(U5, 'B2501010000333'); await waitFor(s => s.chat === String(U5) && /older than 30 days/.test(s.text || ''), 'an old withdrawal earns nothing');
  tap(U5, 'm:reward'); say(U5, 'B9999999999999'); await waitFor(s => s.chat === String(U5) && /could not find/.test(s.text || ''), 'an unknown ID is told so');
  tap(U5, 'm:reward'); say(U5, '12'); await waitFor(s => s.chat === String(U5) && /not a withdrawal ID/.test(s.text || ''), 'rubbish is told so');
  eq((await J('POST', '/admin/bot/save', { rewardPerDay: 2 }, true)).s, 200, 'the owner sets 2 rewards a day'); tap(U5, 'm:reward'); say(U5, 'B2612060000444'); await waitFor(s => s.chat === String(U5) && /reward of/.test(s.text || '') && /B2612060000444|256\*\*\*\*382/.test(s.text), 'a second one is paid');
  tap(U5, 'm:reward'); say(U5, 'B2612060000555'); await waitFor(s => s.chat === String(U5) && /today's reward limit/.test(s.text || ''), 'the third is stopped by the daily limit');
  eq((await J('POST', '/admin/bot/save', { rewardEnabled: false }, true)).s, 200, 'the owner switches rewards off'); tap(U5, 'm:reward'); await waitFor(s => s.chat === String(U5) && /not available right now/.test(s.text || ''), 'rewards off: the member is told');
  const tx = (await J('GET', '/transactions', undefined, false, (await s1()).token)).j.transactions || []; ok(tx.some(t => t.type === 'withdrawal_reward' && t.amount === 50), 'the reward is in the member\'s records', tx.slice(0, 3));
  // ---- 8) the live duel feed ----
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000], seconds: [3, 5], feePct: 10, maxTps: 12, needsDeposit: false }, true)).s, 200, 'Tap Duel on'); const v = (await J('GET', '/duel/config', undefined, false, M3.tok)).j.v;
  const ph = (m, skew) => { const p = { m, off: 0, best: 1e9, stamps: [], ack: 0, seat: null, view: null }; p.srv = () => Date.now() + skew + p.off;
    p.sync = async extra => { const sent0 = Date.now() + skew, r = await J('POST', '/duel/sync', Object.assign({ seat: p.seat, taps: p.stamps.length }, extra || {}), false, m.tok), got = Date.now() + skew, rtt = got - sent0; if (r.j && typeof r.j.serverNow === 'number' && rtt <= p.best) { p.best = rtt; p.off = r.j.serverNow + rtt / 2 - got; } if (r.j && typeof r.j.ack === 'number') p.ack = r.j.ack; p.view = r.j; return r.j; };
    p.send = fin => p.sync({ stamps: p.stamps.slice(p.ack, p.ack + 240), from: p.ack, total: p.stamps.length, fin: !!fin }); return p; };
  const pa = ph(M3, 0), pb = ph(M4, 0); let j = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, false, M3.tok); pa.seat = j.j.seat; j = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, false, M4.tok); pb.seat = j.j.seat;
  for (let k = 0; k < 6; k++) { await pa.sync(); await pb.sync(); await sleep(60); } const start = pa.view.startAt, end = pa.view.endAt; while (pa.srv() < start) await sleep(10);
  const t0 = Date.now(); let na = 0, nb = 0; while (pa.srv() <= end) { const el = Date.now() - t0; if (el >= na) { pa.stamps.push(Math.round(pa.srv())); na += 1000 / 8; } if (el >= nb) { pb.stamps.push(Math.round(pb.srv())); nb += 1000 / 4; } if (el % 200 < 12) { await pa.send(false); await pb.send(false); } await sleep(8); }
  await pa.send(true); await pb.send(true); { let v2; for (let k = 0; k < 60; k++) { v2 = await pa.sync(); if (v2 && v2.phase === 'done') break; await sleep(100); } ok(v2 && v2.phase === 'done', 'the duel finished', v2); }
  const feed = await waitFor(s => s.chat === String(FEED) && /Duel #/.test(s.text || ''), 'the finished duel is posted to the feed group', 15000);
  ok(/Duel #[0-9A-F]{8}/.test(feed.text) && /256\*\*\*\*333/.test(feed.text) && /256\*\*\*\*444/.test(feed.text) && /Winner/.test(feed.text) && /taps/.test(feed.text) && /Won UGX/.test(feed.text) && /3s/.test(feed.text) && /stake UGX 2,500/.test(feed.text), 'with the duel ID, both masked numbers, the taps, the stake and the winnings', feed.text);
  ok(!/\+256|2567/.test(feed.text), 'and never a full number');
  eq((await J('POST', '/admin/bot/save', { feedEnabled: false }, true)).s, 200, 'the owner switches the feed off');
  // ---- 9) unlink + test message ----
  r = await J('POST', '/admin/bot/test', { role: 'staff' }, true); eq(r.s, 200, 'the test message works'); await waitFor(s => s.chat === String(STAFF) && /Test message/.test(s.text || ''), 'and arrives');
  eq((await J('POST', '/admin/bot/unlink', { role: 'feed' }, true)).s, 200, 'a group can be unlinked'); eq((await J('POST', '/admin/bot/test', { role: 'feed' }, true)).s, 400, 'and then it cannot be written to');
  // ---- 10) off: nothing is read ----
  eq((await J('POST', '/admin/bot/save', { enabled: false }, true)).s, 200, 'switched off'); await sleep(1500); const before = sent.length; say(7099, '/start'); await sleep(2500); eq(sent.length, before, 'a switched-off bot does not answer');
  console.log('PASS: Telegram bot (' + n + ' checks)'); child.kill('SIGKILL'); fake.close(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-1500)); try { child.kill('SIGKILL'); } catch (_) {} fake.close(); process.exit(1); });

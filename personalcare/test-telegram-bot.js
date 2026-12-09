'use strict';
// THE TELEGRAM BOT on the real server with a FAKE Telegram (no internet): agents relay both ways and /close, password reset (exact details, capitals count, guards, auto and manual with approve / reject),
// withdrawal-ID rewards (once, completed only, age, daily cap), the live withdrawal feed in the feed group, linking groups with a code from the admin panel, owner-only admin routes.
//   node test-telegram-bot.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-tgb-')), API = 7400 + Math.floor(Math.random() * 40), TG = API + 50, KEY = 'tg-admin-key-1234567890', base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child, out = ''; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
// ---- the fake Telegram ----
const channelMembers = new Set(); const sent = [], calls = [], admins = new Set(['900']); let rejectEmoji = false; let queue = [], mid = 100;
const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
  const method = req.url.split('/').pop(); let p = {}; try { p = JSON.parse(b || '{}'); } catch (_) {}
  if (/multipart/.test(req.headers['content-type'] || '')) { p = { __multipart: true }; for (const m of b.matchAll(/name="([a-z_]+)"\r\n\r\n([^\r]*)\r\n--/g)) p[m[1]] = m[2]; if (p.reply_markup) { try { p.reply_markup = JSON.parse(p.reply_markup); } catch (_) {} } }
  const reply = r => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r })); };
  if (method === 'getMe') return reply({ id: 1, is_bot: true, username: 'personalcare_help_bot' });
  if (method === 'getUpdates') { const t0 = Date.now(); while (!queue.some(u => u.update_id >= (p.offset || 0)) && Date.now() - t0 < 700) await sleep(30); const ups = queue.filter(u => u.update_id >= (p.offset || 0)); return reply(ups); }
  calls.push({ method, p });
  if (method === 'sendMessage' && rejectEmoji && /<tg-emoji/.test(p.text || '')) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: can't parse entities" })); }
  if (method === 'sendMessage') { const m = { message_id: ++mid, chat: { id: p.chat_id } }; sent.push({ chat: String(p.chat_id), text: p.text, id: m.message_id, kb: p.reply_markup, reply_to: p.reply_to_message_id }); return reply(m); }
  if (method === 'copyMessage') { const id = ++mid; sent.push({ chat: String(p.chat_id), copyOf: p.message_id, from: String(p.from_chat_id), id, reply_to: p.reply_to_message_id }); return reply({ message_id: id }); }
  if (method === 'sendPhoto' || method === 'sendAnimation') { const id = ++mid; sent.push({ chat: String(p.chat_id), media: method, upload: !!p.__multipart, fileId: p.photo || p.animation, caption: p.caption, kb: p.reply_markup, id }); return reply({ message_id: id, photo: [{ file_id: 'FID-small' }, { file_id: 'FID1' }] }); }
  if (method === 'getChatMember') { if (String(p.chat_id) === '@broken') { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: chat not found' })); } return reply({ status: Number(p.user_id) === 1 ? 'administrator' : (channelMembers.has(String(p.user_id)) ? 'member' : 'left'), user: { id: p.user_id } }); }
  if (method === 'getChat') return reply({ id: p.chat_id, title: 'Our Channel' });
  if (method === 'editMessageText') { sent.push({ chat: String(p.chat_id), edit: p.message_id, text: p.text }); return reply(true); }
  return reply(true);
}); }).listen(TG);
let uid_ = 1000; const nextUpdate = o => Object.assign({ update_id: ++uid_ }, o);
let msgNo = 5000;
const say = (chat, text, o) => { const id = msgNo + 1; queue.push(nextUpdate({ message: Object.assign({ message_id: ++msgNo, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' }, from: { id: (o && o.fromId) || Math.abs(chat), first_name: (o && o.name) || 'Joe', username: o && o.username, language_code: o && o.lang }, text }, o && o.reply ? { reply_to_message: { message_id: o.reply } } : {}, o && o.extra ? o.extra : {}) })); return id; };
const tap = (chat, data, o) => queue.push(nextUpdate({ callback_query: { id: 'cb' + uid_, data, from: { id: (o && o.fromId) || 1, first_name: 'Boss', username: 'boss' }, message: { message_id: 1, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' } } } }));
const waitFor = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = sent.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 8000)) throw new Error('never saw: ' + what + '\n' + sent.slice(-6).map(s => JSON.stringify(s).slice(0, 200)).join('\n')); await sleep(40); } };
const mark = () => sent.length; const since = i => sent.slice(i);
const boot = async (env) => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', PERSONALCARE_REFERRAL_OPTIONAL: '1' }, env || {}) }); child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; }); for (let i = 0; i < 200; i++) { try { if ((await fetch(base + '/health')).ok) return; } catch (_) {} await sleep(150); } throw new Error('server did not start'); };
const J = async (m, p, b, adm, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const login = async (ph, pw) => (await J('POST', '/auth/login', { phone: ph, password: pw, account: true })).s;
const balance = async m => (await J('GET', '/account', undefined, false, m.tok)).j.account.walletBalance;
(async () => {
  ok(/telegram\.js/.test(fs.readFileSync(path.join(__dirname, 'deploy', 'deploy.sh'), 'utf8')) && /bot-i18n\.js/.test(fs.readFileSync(path.join(__dirname, 'deploy', 'deploy.sh'), 'utf8')), 'deploy.sh ships telegram.js and bot-i18n.js to the VPS');
  { const adm = fs.readFileSync(path.join(__dirname, 'admin-src', 'index.html'), 'utf8'); ok(/data-tab="bot"/.test(adm) && /async function renderBot/.test(adm) && !/data-pair=|welTest|modOn|botFeed|Staff group/.test(adm), 'the admin has a Telegram tab with no group, feed, welcome or moderation controls'); }
  // ---- 1) members, made while the server runs plainly; then the saved withdrawal accounts and withdrawals are written in ----
  await boot();
  const mk = async (ph, pw) => { const r = await J('POST', '/auth/signup', { phone: ph, password: pw || 'oldpass12' }); await J('POST', '/register', { pin: '123456', referralCode: '' }, false, r.j.token); return { uid: r.j.uid, tok: r.j.token, phone: ph }; };
  const M1 = await mk('911000111'), M2 = await mk('912000222'), M3 = await mk('913000333'), M4 = await mk('914000444');
  child.kill('SIGKILL'); await sleep(900);
  { const { openStore } = require('./localstore'), st = openStore({ dir, log: { log() {}, error() {}, warn() {} } }), now = Date.now();
    await st.collection('bankAccounts').insertOne({ _id: 'b1', userId: M1.uid, holder: 'John Okello', network: 'Telebirr', phone: '+251922334455' });
    await st.collection('bankAccounts').insertOne({ _id: 'b3', userId: M3.uid, holder: 'Sam Opio', network: 'Telebirr', phone: '0913000333' });
    await st.collection('bankAccounts').insertOne({ _id: 'b2', userId: M2.uid, holder: 'Mary Atim', network: 'M-Pesa', phone: '+251912000222' });
    const wd = (id, ref, userId, status, ago) => st.collection('withdrawals').insertOne({ _id: id, userId, ref, status, amount: 20000, fee: 3000, net: 17000, network: 'Telebirr', phone: '+251922334455', createdAt: now - ago, processedAt: now - ago });
    await wd('w1', 'S2612060000111', M1.uid, 'processed', 3600e3); await wd('w2', 'S2612060000222', M1.uid, 'sending', 1000); await wd('w3', 'S2501010000333', M1.uid, 'processed', 90 * 86400e3);
    await wd('w4', 'S2612060000444', M1.uid, 'processed', 7200e3); await wd('w5', 'S2612060000555', M1.uid, 'processed', 7200e3); await st.close(); }
  await boot({ TELEGRAM_BOT_TOKEN: 'test-token', PERSONALCARE_TELEGRAM_API: 'http://127.0.0.1:' + TG, PERSONALCARE_TELEGRAM_POLL_SECS: '1' });
  // ---- 2) the owner's panel: owner only, switch on, add an agent ----
  eq((await J('GET', '/admin/bot/status')).s, 401, 'the bot panel needs the owner key'); eq((await J('POST', '/admin/bot/save', { enabled: true })).s, 401, 'and so does saving');
  let r = await J('GET', '/admin/bot/status', null, true); eq([r.j.tokenSet, r.j.config.enabled], [true, false], 'the token is set, the bot is off until the owner switches it on');
  ok(!('pairCode' in r.j) && !('welcomeImage' in r.j) && !('staffLinked' in r.j.config) && !('feedLinked' in r.j.config) && !('mod' in r.j.config), 'the panel has nothing about groups, feeds, welcomes or moderation', r.j);
  eq((await J('POST', '/admin/bot/save', { resetMode: 'sometimes' }, true)).s, 400, 'a made-up reset mode is refused');
  eq((await J('POST', '/admin/bot/save', { enabled: true, resetMode: 'auto', rewardEnabled: true, rewardAmount: 50, rewardPerDay: 3, rewardMaxAgeDays: 30 }, true)).s, 200, 'the owner switches the bot on');
  for (const gone of ['/admin/bot/pair', '/admin/bot/unlink', '/admin/bot/welcome-test', '/admin/bot/welcome-image']) eq((await J('POST', gone, {}, true)).s, 404, gone + ' no longer exists');
  const AG = 80010;
  eq((await J('POST', '/admin/bot/agent/add', { id: AG })).s, 401, 'adding an agent needs the owner key'); eq((await J('POST', '/admin/bot/agent/add', { id: 'abc' }, true)).s, 400, 'an agent ID is only digits');
  say(AG, '/myid', { fromId: AG }); await waitFor(s => s.chat === String(AG) && new RegExp('Your Telegram ID: <code>' + AG + '</code>').test(s.text || ''), '/myid tells a person their Telegram ID');
  eq((await J('POST', '/admin/bot/agent/add', { id: String(AG) }, true)).s, 200, 'the owner adds the ID as an agent'); await waitFor(s => s.chat === String(AG) && /customer service agent/.test(s.text || ''), 'the agent is told');
  eq((await J('GET', '/admin/bot/status', null, true)).j.agents, [String(AG)], 'the panel lists the agent'); eq((await J('POST', '/admin/bot/test', {}, true)).s, 200, 'Send test reaches the agent');
  // ---- 3) the menu, and groups are ignored completely ----
  const U1 = 7001; say(U1, '/start'); const menu = await waitFor(s => s.chat === String(U1) && /customer service/.test(s.text || ''), 'welcome'); eq(menu.kb.inline_keyboard.map(x => x[0].callback_data), ['m:reset', 'm:reward', 'm:agent', 'm:lang'], 'the menu has Reset, Reward, Agent and Language');
  { const n0 = sent.length; say(-1005, '/start', { group: true }); say(-1005, 'http://spam.example', { group: true }); say(-1005, '/link ABCD1234', { group: true }); say(-1005, '', { group: true, extra: { new_chat_members: [{ id: 600, first_name: 'Ann' }] } }); await sleep(1500);
    eq(sent.length, n0, 'the bot does nothing in a group: no answer, no welcome, no deleting, no link'); eq(calls.filter(c => ['deleteMessage', 'restrictChatMember'].includes(c.method)).length, 0, 'and it deletes and mutes nothing'); }
  // ---- 4) password reset (auto) ----
  tap(U1, 'm:reset'); await waitFor(s => s.chat === String(U1) && /Step 1 of 3/.test(s.text || ''), 'step 1');
  say(U1, 'abc'); await waitFor(s => s.chat === String(U1) && /valid phone number/.test(s.text || ''), 'a bad number is told so');
  say(U1, '0911000111'); await waitFor(s => s.chat === String(U1) && /Step 2 of 3/.test(s.text || ''), 'step 2'); say(U1, '0922334455'); await waitFor(s => s.chat === String(U1) && /Step 3 of 3/.test(s.text || ''), 'step 3');
  say(U1, 'john okello'); await waitFor(s => s.chat === String(U1) && /could not verify/.test(s.text || '') && /4 more tries/.test(s.text), 'the name in small letters is refused (capitals count) and the tries left are told');
  eq(await login('911000111', 'oldpass12'), 200, 'the password did not change');
  tap(U1, 'm:reset'); say(U1, '0911000111'); say(U1, '0929999999'); say(U1, 'John Okello'); await waitFor(s => s.chat === String(U1) && /3 more tries/.test(s.text || ''), 'a wrong withdrawal number is refused');
  tap(U1, 'm:reset'); say(U1, '0900000000'); say(U1, '0922334455'); say(U1, 'John Okello'); await waitFor(s => s.chat === String(U1) && /2 more tries/.test(s.text || ''), 'an unknown account gets the same answer');
  tap(U1, 'm:reset'); say(U1, '+251 911 000 111'); say(U1, '+251922334455'); say(U1, 'John Okello');
  const pwm = await waitFor(s => s.chat === String(U1) && /Your password has been reset/.test(s.text || ''), 'the exact details reset the password'); const pw = (pwm.text.match(/New password: <code>([^<]+)<\/code>/) || [])[1];
  ok(pw && pw.length === 8, 'a new password of 8 characters is sent', pwm.text); eq([await login('911000111', pw), await login('911000111', 'oldpass12')], [200, 401], 'the new password logs in and the old one does not');
  ok(/Number: <code>\+251911000111<\/code>/.test(pwm.text), 'the message says which number to log in with');
  tap(U1, 'm:reset'); say(U1, '0911000111'); say(U1, '0922334455'); say(U1, 'John Okello'); await waitFor(s => s.chat === String(U1) && /already reset/.test(s.text || ''), 'a second reset within 24 hours is not done by the bot');
  // ---- 5) agents, in their own private chat with the bot ----
  const head = await waitFor(s => s.chat === String(AG) && /Ticket #1/.test(s.text || '') && /opened by/.test(s.text), 'the ticket arrives in the agent\'s own chat'); ok(head.kb && /tk:x:/.test(head.kb.inline_keyboard[0][0].callback_data), 'with a Close button');
  say(U1, 'hello, I still cannot log in'); const cp = await waitFor(s => s.chat === String(AG) && s.copyOf && s.from === String(U1), 'the member message is copied to the agent'); eq(cp.reply_to, head.id, 'under the ticket line');
  say(AG, 'Hello, how can I help?', { fromId: AG, reply: cp.id }); await waitFor(s => s.chat === String(U1) && s.from === String(AG) && s.copyOf, 'the agent\'s reply reaches the member');
  say(AG, '/close', { fromId: AG, reply: cp.id }); await waitFor(s => s.chat === String(U1) && /closed by our team/.test(s.text || ''), 'the agent closes the ticket and the member is told');
  say(U1, 'one more thing'); await waitFor(s => s.chat === String(U1) && /Please choose what you need/.test(s.text || ''), 'after the ticket is closed the member gets the menu again');
  say(AG, 'random text, not a reply', { fromId: AG }); await waitFor(s => s.chat === String(AG) && /Please choose what you need/.test(s.text || ''), 'a plain message from an agent just shows the menu');
  const U2 = 7002; tap(U2, 'm:agent'); await waitFor(s => s.chat === String(AG) && /Ticket #2/.test(s.text || ''), 'the button opens a ticket'); say(U2, '/end'); await waitFor(s => s.chat === String(AG) && /ended by the member/.test(s.text || ''), 'the member ends it themselves');
  // the Close button, plain /close and /tickets
  { const U20 = 7020; tap(U20, 'm:agent'); const h20 = await waitFor(s => s.chat === String(AG) && /Ticket #3/.test(s.text || ''), 'a new ticket'); const tid = h20.kb.inline_keyboard[0][0].callback_data;
    tap(AG, tid, { fromId: AG }); await waitFor(s => s.chat === String(U20) && /closed by our team/.test(s.text || ''), 'the button closes the ticket and the member is told');
    const k1 = mark(); tap(AG, tid, { fromId: AG }); await waitFor(s => sent.indexOf(s) >= k1 && s.chat === String(AG) && /already closed/.test(s.text || ''), 'pressing it again says it is already closed');
    const U21 = 7021, U22 = 7022; tap(U21, 'm:agent'); await waitFor(s => s.chat === String(AG) && /Ticket #4/.test(s.text || ''), 'ticket 4'); say(AG, '/close', { fromId: AG }); await waitFor(s => s.chat === String(U21) && /closed by our team/.test(s.text || ''), 'a plain /close closes the only open ticket');
    tap(U21, 'm:agent'); await waitFor(s => s.chat === String(AG) && /Ticket #5/.test(s.text || ''), 'ticket 5'); tap(U22, 'm:agent'); await waitFor(s => s.chat === String(AG) && /Ticket #6/.test(s.text || ''), 'ticket 6');
    const k3 = mark(); say(AG, '/tickets', { fromId: AG }); const lst = await waitFor(s => sent.indexOf(s) >= k3 && s.chat === String(AG) && /Open tickets/.test(s.text || ''), '/tickets lists the open tickets'); eq(lst.kb.inline_keyboard.length, 2, 'two of them');
    const k4 = mark(); say(AG, '/close', { fromId: AG }); await waitFor(s => sent.indexOf(s) >= k4 && s.chat === String(AG) && /more than one open ticket/.test(s.text || ''), 'a plain /close with several tickets asks which');
    for (const row of lst.kb.inline_keyboard) tap(AG, row[0].callback_data, { fromId: AG }); await waitFor(s => s.chat === String(U22) && /closed by our team/.test(s.text || ''), 'both are closed from the list'); }
  { const U24 = 7024; tap(U24, 'm:reset'); await waitFor(s => s.chat === String(U24) && /Step 1 of 3/.test(s.text || ''), 'a member starts a reset request'); say(U24, '/close'); await waitFor(s => s.chat === String(U24) && /waiting for the information/.test(s.text || ''), 'a command is never taken as an answer'); say(U24, '/cancel'); await waitFor(s => s.chat === String(U24) && /Cancelled/.test(s.text || ''), 'and /cancel stops it'); }
  // ---- 6) manual approval ----
  eq((await J('POST', '/admin/bot/save', { resetMode: 'manual' }, true)).s, 200, 'the owner turns on manual approval');
  const U3 = 7003; tap(U3, 'm:reset'); say(U3, '0912000222'); say(U3, '0912000222'); say(U3, 'Mary Atim');
  await waitFor(s => s.chat === String(U3) && /sent to our team/.test(s.text || ''), 'the member is told the request was sent');
  const req = await waitFor(s => s.chat === String(AG) && /Password reset request/.test(s.text || '') && s.kb, 'the request arrives in the agent\'s chat with buttons'); ok(/251\*\*\*\*222/.test(req.text), 'with the member number masked');
  eq(await login('912000222', 'oldpass12'), 200, 'nothing changed before the approval');
  const rid = req.kb.inline_keyboard[0][0].callback_data.split(':')[2]; eq((await J('GET', '/admin/bot/status', null, true)).j.pendingResets, 1, 'the panel counts one pending request');
  eq((await J('GET', '/admin/badges', null, true)).j.pendingBotResets, 1, 'and so does the tab badge');
  tap(AG, 'rs:ok:' + rid, { fromId: AG }); const pw2m = await waitFor(s => s.chat === String(U3) && /Your password has been reset/.test(s.text || ''), 'after Approve the member gets the new password'); const pw2 = (pw2m.text.match(/New password: <code>([^<]+)<\/code>/) || [])[1];
  eq(await login('912000222', pw2), 200, 'and it works'); tap(AG, 'rs:ok:' + rid, { fromId: AG }); await sleep(400); eq(sent.filter(s => s.chat === String(U3) && /Your password has been reset/.test(s.text || '')).length, 1, 'pressing Approve twice resets only once');
  { const U6 = 7006; tap(U6, 'm:reset'); say(U6, '0913000333'); say(U6, '+251 913 000 333'); say(U6, 'Sam Opio'); const rq = await waitFor(s => s.chat === String(AG) && /Password reset request/.test(s.text || '') && /251\*\*\*\*333/.test(s.text) && s.kb, 'a saved number written the other way round still matches (0913000333 = +251913000333)');
    const rid6 = rq.kb.inline_keyboard[0][1].callback_data.split(':')[2]; eq((await J('POST', '/admin/bot/reset/decide', { id: rid6, approve: false })).s, 401, 'deciding needs the owner key'); eq((await J('POST', '/admin/bot/reset/decide', { id: rid6, approve: false }, true)).s, 200, 'the owner rejects it in the panel');
    await waitFor(s => s.chat === String(U6) && /was not approved/.test(s.text || ''), 'the member is told'); await waitFor(s => s.edit === rq.id && /Rejected/.test(s.text || ''), 'the agent\'s message is updated');
    r = await J('POST', '/admin/bot/reset/decide', { id: rid6, approve: true }, true); eq([r.s, /already rejected/.test(r.j.message)], [400, true], 'a decided request cannot be decided again'); }
  { const U7 = 7007; for (let k = 0; k < 5; k++) { tap(U7, 'm:reset'); say(U7, '0913000333'); say(U7, '0900111222'); say(U7, 'Nobody'); await waitFor(s => s.chat === String(U7) && new RegExp('could not verify').test(s.text || '') && (k === 4 ? /No more tries/.test(s.text) : true), 'wrong try ' + (k + 1)); }
    await waitFor(s => s.chat === String(AG) && /could not verify/.test(s.text || '') && /Ticket/.test(s.text), 'after five wrong tries an agent ticket is opened'); }
  eq((await J('POST', '/admin/bot/save', { resetMode: 'off' }, true)).s, 200, 'the owner turns bot resets off'); { const U8 = 7008; tap(U8, 'm:reset'); say(U8, '0913000333'); say(U8, '0913000333'); say(U8, 'Sam Opio'); await waitFor(s => s.chat === String(U8) && /handled by our agents/.test(s.text || ''), 'with resets off the member is handed to an agent'); }
  // ---- 7) rewards ----
  const U5 = 7005; tap(U5, 'm:reward'); await waitFor(s => s.chat === String(U5) && /withdrawal ID/.test(s.text || '') && /ETB 50/.test(s.text), 'the reward asks for the withdrawal ID and names the reward');
  const s1 = async () => (await J('POST', '/auth/login', { phone: '911000111', password: pw })).j, bal1 = async () => (await J('GET', '/account', undefined, false, (await s1()).token)).j.account.walletBalance, b0 = await bal1();
  say(U5, 'S2612060000111'); await waitFor(s => s.chat === String(U5) && /your reward of/.test(s.text || '') && /ETB 50/.test(s.text), 'a completed withdrawal earns the reward'); eq((await bal1()) - b0, 50, 'and the wallet got it');
  tap(U5, 'm:reward'); say(U5, 'S2612060000111'); await waitFor(s => s.chat === String(U5) && /already added/.test(s.text || ''), 'the same withdrawal ID cannot be rewarded twice'); eq((await bal1()) - b0, 50, 'the wallet did not change');
  tap(U5, 'm:reward'); say(U5, 's2612060000222'); await waitFor(s => s.chat === String(U5) && /not completed yet/.test(s.text || ''), 'a withdrawal that is not completed earns nothing');
  tap(U5, 'm:reward'); say(U5, 'S2501010000333'); await waitFor(s => s.chat === String(U5) && /older than 30 days/.test(s.text || ''), 'an old withdrawal earns nothing');
  tap(U5, 'm:reward'); say(U5, 'S9999999999999'); await waitFor(s => s.chat === String(U5) && /could not find/.test(s.text || ''), 'an unknown ID is told so');
  tap(U5, 'm:reward'); say(U5, '12'); await waitFor(s => s.chat === String(U5) && /not a withdrawal ID/.test(s.text || ''), 'rubbish is told so');
  eq((await J('POST', '/admin/bot/save', { rewardPerDay: 2 }, true)).s, 200, 'the owner sets 2 rewards a day'); tap(U5, 'm:reward'); say(U5, 'S2612060000444'); await waitFor(s => s.chat === String(U5) && /your reward of/.test(s.text || '') && sent.filter(x => x.chat === String(U5) && /your reward of/.test(x.text || '')).length === 2, 'the second reward of the day');
  tap(U5, 'm:reward'); say(U5, 'S2612060000555'); await waitFor(s => s.chat === String(U5) && /today's reward limit/.test(s.text || ''), 'the third is stopped by the daily limit');
  eq((await J('POST', '/admin/bot/save', { rewardEnabled: false }, true)).s, 200, 'the owner switches rewards off'); tap(U5, 'm:reward'); await waitFor(s => s.chat === String(U5) && /not available right now/.test(s.text || ''), 'rewards off');
  const tx = (await J('GET', '/transactions', undefined, false, (await s1()).token)).j.transactions || []; ok(tx.some(t => t.type === 'withdrawal_reward' && t.amount === 50), 'the reward is in the member\'s records', tx.slice(0, 3));
  // ---- 7b) daily check-in through the bot: the account number alone (no password), the owner sets the amount ----
  { const mn = () => sent.slice(-1)[0];
    const U30 = 7030; tap(U30, 'm:checkin'); await waitFor(s => s.chat === String(U30) && /not available right now/.test(s.text || ''), 'check-in is off until the owner switches it on');
    eq((await J('POST', '/admin/bot/save', { checkinEnabled: true, checkinAmount: 0 }, true)).s, 400, 'a check-in amount of 0 is refused'); eq((await J('POST', '/admin/bot/save', { checkinEnabled: true, checkinAmount: 7 }, true)).s, 200, 'the owner turns check-in on and sets the amount to 7');
    eq((await J('GET', '/admin/bot/status', null, true)).j.config.checkinAmount, 7, 'the panel shows the amount');
    say(U30, '/start'); const m2 = await waitFor(s => s.chat === String(U30) && /customer service/.test(s.text || '') && s.kb && s.kb.inline_keyboard[0][0].callback_data === 'm:checkin', 'the menu now has Daily check-in'); ok(m2.kb.inline_keyboard.length === 5, 'next to the other four buttons (with Language)');
    const bw = async () => (await J('GET', '/account', undefined, false, (await s1()).token)).j.account.walletBalance, w0 = await bw();
    tap(U30, 'm:checkin'); await waitFor(s => s.chat === String(U30) && /Daily check-in: <b>ETB 7<\/b>/.test(s.text || '') && /account number/.test(s.text), 'it names the amount and asks for the account number');
    say(U30, 'abc'); await waitFor(s => s.chat === String(U30) && /valid phone number/.test(s.text || ''), 'a bad number is told so');
    say(U30, '0911000111'); const done = await waitFor(s => s.chat === String(U30) && /check-in done/.test(s.text || ''), 'the number alone checks in: no password is asked');
    ok(!/password/i.test(sent.filter(s => s.chat === String(U30)).slice(-3).map(s => s.text).join(' ')), 'and no password was asked for');
    ok(/ETB 7/.test(done.text) && /streak: 1 day/.test(done.text), 'the reply names the amount and the streak', done.text); eq((await bw()) - w0, 7, 'the wallet got 7');
    const k1 = mark(); tap(U30, 'm:checkin'); say(U30, '0911000111'); await waitFor(s => sent.indexOf(s) >= k1 && s.chat === String(U30) && /already checked in today/.test(s.text || ''), 'a second check-in the same day is refused'); eq((await bw()) - w0, 7, 'nothing more was paid');
    const k2 = mark(); tap(U30, 'm:checkin'); say(U30, '0900000000'); await waitFor(s => sent.indexOf(s) >= k2 && s.chat === String(U30) && /could not find an account/.test(s.text || '') && /tries left/.test(s.text), 'a number that has no account is refused and the tries left are told');
    { const k3 = mark(); for (let i = 0; i < 4; i++) { tap(U30, 'm:checkin'); say(U30, '09000000' + (10 + i)); } await waitFor(s => sent.indexOf(s) >= k3 && s.chat === String(U30) && /No more tries for today/.test(s.text || ''), 'five numbers that do not exist stop the guessing for the day (nobody can probe for accounts)');
      const k4 = mark(); tap(U30, 'm:checkin'); say(U30, '0911000111'); await waitFor(s => sent.indexOf(s) >= k4 && s.chat === String(U30) && /Too many unsuccessful tries/.test(s.text || ''), 'and the guard holds even for a real number'); }
    const tx2 = (await J('GET', '/transactions', undefined, false, (await s1()).token)).j.transactions || []; eq(tx2.filter(t => t.type === 'checkin').length, 1, 'only one check-in row in the records');
    eq((await J('POST', '/admin/bot/save', { checkinAmount: 9 }, true)).s, 200, 'the owner changes the amount'); ok(true, ''); }
  // ---- 7c) the channel gate: join our channel first ----
  { eq((await J('POST', '/admin/bot/save', { channelId: 'not a channel' }, true)).s, 400, 'a made-up channel name is refused'); eq((await J('POST', '/admin/bot/save', { channelLink: 'http://evil.example' }, true)).s, 400, 'a channel link must be a https://t.me link');
    eq((await J('POST', '/admin/bot/save', { channelRequired: true, channelId: '@mychan', channelLink: 'https://t.me/mychan' }, true)).s, 200, 'the owner requires the channel');
    const U40 = 7040; say(U40, '/start'); const g1 = await waitFor(s => s.chat === String(U40) && /join our channel/.test(s.text || ''), 'a member who is not in the channel is asked to join'); eq([g1.kb.inline_keyboard[0][0].url, g1.kb.inline_keyboard[1][0].callback_data], ['https://t.me/mychan', 'gate:ok'], 'with a Join button and a Verify button');
    tap(U40, 'm:reset', { fromId: U40 }); await waitFor(s => s.chat === String(U40) && sent.filter(x => x.chat === String(U40) && /join our channel/.test(x.text || '')).length === 2, 'a menu button is held back too');
    const k = mark(); tap(U40, 'gate:ok', { fromId: U40 }); await waitFor(s => sent.indexOf(s) >= k && s.chat === String(U40) && /could not see you in the channel/.test(s.text || ''), 'Verify before joining says so');
    channelMembers.add(String(U40)); tap(U40, 'gate:ok', { fromId: U40 }); await waitFor(s => s.chat === String(U40) && /Thank you for joining/.test(s.text || ''), 'after joining, Verify lets the member in');
    // he joined, then leaves: check-in and reset ask Telegram every time (no remembering)
    { const k = mark(); say(U40, '/start', { fromId: U40 }); await waitFor(s => sent.indexOf(s) >= k && s.chat === String(U40) && /customer service/.test(s.text || ''), 'a member in the channel is let in'); channelMembers.delete(String(U40));
      const k2 = mark(); tap(U40, 'm:checkin', { fromId: U40 }); await waitFor(s => sent.indexOf(s) >= k2 && s.chat === String(U40) && /join our channel/.test(s.text || ''), 'a member who LEFT is stopped at once on Daily check-in, even right after being verified');
      const k3 = mark(); tap(U40, 'm:reset', { fromId: U40 }); await waitFor(s => sent.indexOf(s) >= k3 && s.chat === String(U40) && /join our channel/.test(s.text || ''), 'and on Reset my password'); channelMembers.add(String(U40)); }
    channelMembers.add('7041'); say(7041, '/start'); await waitFor(s => s.chat === '7041' && /customer service/.test(s.text || ''), 'a member who joined needs no button: the next message works by itself');
    say(AG, '/start', { fromId: AG }); await waitFor(s => s.chat === String(AG) && /customer service/.test(s.text || ''), 'agents are never held back by the gate');
    r = await J('POST', '/admin/bot/channel-test', {}, true); eq([r.s, r.j.title], [200, 'Our Channel'], 'Check the channel works when the bot is an administrator there');
    eq((await J('POST', '/admin/bot/save', { channelId: '@broken' }, true)).s, 200, 'a wrong channel is saved'); say(7042, '/start'); await waitFor(s => s.chat === '7042' && /customer service/.test(s.text || ''), 'a wrong channel never locks members out'); r = await J('GET', '/admin/bot/status', null, true); ok(/chat not found/.test(r.j.gateError || ''), 'but the panel shows what Telegram said', r.j.gateError);
    eq((await J('POST', '/admin/bot/channel-test', {}, true)).s, 400, 'and Check the channel reports it');
    // a private channel has no @username: the bot tells its number ID
    { const k = mark(); queue.push(nextUpdate({ my_chat_member: { chat: { id: -1009876543210, type: 'channel', title: 'Private News' }, new_chat_member: { status: 'administrator', user: { id: 1 } } } })); await waitFor(s => sent.indexOf(s) >= k && s.chat === String(AG) && /Private News/.test(s.text || '') && /<code>-1009876543210<\/code>/.test(s.text), 'when the bot becomes an administrator of a channel, the agents get the channel ID');
      const k2 = mark(); queue.push(nextUpdate({ channel_post: { message_id: 9, chat: { id: -1009876543210, type: 'channel', title: 'Private News' }, text: '/chatid' } })); await waitFor(s => sent.indexOf(s) >= k2 && s.chat === '-1009876543210' && /Channel ID: <code>-1009876543210<\/code>/.test(s.text || ''), '/chatid written in the channel is answered with its ID');
      eq((await J('POST', '/admin/bot/save', { channelId: '-1009876543210', channelLink: 'https://t.me/+JwN-z6zY8OtlNjc0' }, true)).s, 200, 'a private channel is saved by its number ID with an invite link (t.me/+...)'); }
    eq((await J('POST', '/admin/bot/save', { channelRequired: false }, true)).s, 200, 'the owner switches the gate off'); }
  // ---- 7d) languages: English, French, Amharic ----
  { const i18n = require('./bot-i18n');
    eq(i18n.CODES, ['en', 'fr', 'am'], 'the bot speaks English, French and Amharic');
    for (const [en, fr, am] of i18n.ROWS) { const ph = x => (x.match(/\{\d\}/g) || []).sort().join(), tags = x => (x.match(/<\/?[a-z]+>/g) || []).sort().join();
      ok(fr && am && fr !== en && am !== en, 'every sentence has a French and an Amharic version: ' + en.slice(0, 40)); eq([ph(fr), ph(am)], [ph(en), ph(en)], 'same values in every language: ' + en.slice(0, 40)); eq([tags(fr), tags(am)], [tags(en), tags(en)], 'same formatting in every language: ' + en.slice(0, 40)); }
    { const src = fs.readFileSync(path.join(__dirname, 'telegram.js'), 'utf8'); for (const [en] of i18n.ROWS) for (const seg of en.split(/\{\d\}/).filter(x => x.length > 6 && !/^ more tr(y|ies) left\.$/.test(x))) ok(src.replace(/\\'/g, "'").includes(seg) || src.includes(seg.replace(/\n/g, '\\n')), 'every sentence of the table is really in telegram.js (no typo): ' + seg.slice(0, 50)); }
    const missBefore = (out.match(/bot-i18n: no /g) || []).length;
    const U50 = 7050, last = async (pred, what) => { const k = sent.length; return k; };
    const seen = async (chat, re, what, k) => waitFor(s => sent.indexOf(s) >= k && s.chat === String(chat) && re.test(s.text || ''), what);
    // a member whose Telegram app is in French is spoken to in French from the first message
    let k = mark(); say(U50, '/start', { lang: 'fr', fromId: U50 }); let w = await seen(U50, /Bienvenue au service client/, 'French welcome by the Telegram app language', k);
    eq(w.kb.inline_keyboard.map(x => x[0].text), ['Pointage quotidien', 'Réinitialiser mon mot de passe', 'Réclamer la récompense de retrait', 'Parler à un agent', 'Langue'], 'the French menu buttons');
    k = mark(); tap(U50, 'm:lang', { fromId: U50 }); w = await seen(U50, /Choose your language/, 'the language chooser', k); eq(w.kb.inline_keyboard[0].map(b => [b.text, b.callback_data]), [['English', 'lang:en'], ['Français', 'lang:fr'], ['አማርኛ', 'lang:am']], 'English, Français and Amharic are offered');
    k = mark(); tap(U50, 'lang:am', { fromId: U50 }); await seen(U50, /ቋንቋ ተቀምጧል/, 'language saved in Amharic', k); w = await seen(U50, /እንኳን በደህና መጡ/, 'the Amharic welcome', k); eq(w.kb.inline_keyboard.map(x => x[0].text).slice(-2), ['ከወኪል ጋር ተነጋገር', 'ቋንቋ'], 'the Amharic menu buttons');
    // the whole reset flow in Amharic, with its tries left
    k = mark(); tap(U50, 'm:reset', { fromId: U50 }); await seen(U50, /ደረጃ 1 ከ 3/, 'reset step 1 in Amharic', k);
    k = mark(); say(U50, 'abc', { fromId: U50 }); await seen(U50, /ትክክለኛ የስልክ ቁጥር አይመስልም/, 'a bad number in Amharic', k);
    say(U50, '0900000001', { fromId: U50 }); await seen(U50, /ደረጃ 2 ከ 3/, 'step 2', k); say(U50, '0919999999', { fromId: U50 }); await seen(U50, /ደረጃ 3 ከ 3/, 'step 3', k); say(U50, 'Sam Opio', { fromId: U50 });
    w = await seen(U50, /ማረጋገጥ አልቻልንም/, 'a failed check in Amharic', k); ok(/ሙከራዎች ቀርተዋል/.test(w.text) && /4/.test(w.text), 'with the tries left in Amharic', w.text);
    // the reward flow in French (the owner has switched rewards on)
    eq((await J('POST', '/admin/bot/save', { rewardEnabled: true, checkinEnabled: true }, true)).s, 200, 'rewards and check-in are on');
    k = mark(); tap(U50, 'lang:fr', { fromId: U50 }); await seen(U50, /Langue enregistrée/, 'back to French', k);
    k = mark(); tap(U50, 'm:reward', { fromId: U50 }); w = await seen(U50, /Envoyez l'<b>identifiant de retrait<\/b>/, 'reward prompt in French', k); ok(/Récompense : <b>/.test(w.text) && !/Reward:/.test(w.text), 'amount kept, words translated', w.text);
    k = mark(); say(U50, 'zz', { fromId: U50 }); await seen(U50, /Ce n'est pas un identifiant de retrait/, 'a bad ID in French', k);
    tap(U50, 'm:reward', { fromId: U50 }); say(U50, 'S9999999999999', { fromId: U50 }); await seen(U50, /pas trouvé cet identifiant/, 'an unknown ID in French', k);
    // check-in in French: an unknown number, then a correct one, then the second try of the day
    const U52 = 7052; k = mark(); say(U52, '/start', { lang: 'fr', fromId: U52 }); await seen(U52, /Bienvenue/, 'a second French member', k);
    k = mark(); tap(U52, 'm:checkin', { fromId: U52 }); await seen(U52, /Pointage quotidien : <b>/, 'check-in prompt in French', k); say(U52, '0900000077', { fromId: U52 });
    w = await seen(U52, /Nous n'avons trouvé aucun compte avec ce numéro/, 'an unknown number in French', k); ok(/Encore \d tentatives\./.test(w.text), 'with the tries left in French', w.text);
    tap(U52, 'm:checkin', { fromId: U52 }); say(U52, '0914000444', { fromId: U52 }); w = await seen(U52, /pointage effectué/, 'a correct check-in in French', k); ok(/Série de pointages : \d+ jour/.test(w.text) && /Revenez demain/.test(w.text), 'streak and the next-day line in French', w.text);
    tap(U52, 'm:checkin', { fromId: U52 }); say(U52, '0914000444', { fromId: U52 }); await seen(U52, /vous avez déjà pointé aujourd'hui/, 'a second check-in the same day in French', k);
    // the owner tests from an AGENT account: an agent who picks French gets French too (this was English-only once)
    k = mark(); tap(AG, 'lang:fr', { fromId: AG }); await seen(AG, /Langue enregistrée/, 'an agent who picks French is answered in French', k); w = await seen(AG, /Bienvenue au service client/, 'and gets the French menu', k);
    k = mark(); tap(AG, 'm:checkin', { fromId: AG }); await seen(AG, /Pointage quotidien : <b>/, 'the agent account sees the check-in prompt in French', k); tap(AG, 'lang:en', { fromId: AG }); await seen(AG, /Language saved/, 'and can go back to English', k);
    // /language works as a command; a language of the app that is not ours means English; the agents are spoken to in English
    k = mark(); say(U50, '/language', { fromId: U50 }); await seen(U50, /Choose your language/, '/language shows the chooser', k);
    k = mark(); say(7051, '/start', { lang: 'de', fromId: 7051 }); await seen(7051, /Welcome to .*customer service/, 'an unknown app language means English', k);
    eq((out.match(/bot-i18n: no /g) || []).length, missBefore, 'no sentence of these flows was missing from the French or Amharic table: ' + (out.match(/bot-i18n: no [^\n]*/g) || []).slice(-3).join(' | ')); }
  // ---- blocking a member from tickets: "Talk to an agent" shows nothing ----
  { const UB = 7301, UC = 7302, nb0 = sent.length; tap(UB, 'm:agent'); const hb = await waitFor(s => sent.indexOf(s) >= nb0 && s.chat === String(AG) && /opened by/.test(s.text || '') && s.kb && s.kb.inline_keyboard[0].some(b => /^tk:b:/.test(b.callback_data)), 'a ticket with a Block member button');
    const blockBtn = hb.kb.inline_keyboard[0].find(b => /^tk:b:/.test(b.callback_data)); ok(blockBtn && /Block/.test(blockBtn.text), 'the ticket has a Block member button');
    tap(AG, blockBtn.callback_data, { fromId: AG }); await waitFor(s => s.chat === String(AG) && /Blocked .* by /.test(s.text || '') && new RegExp('/unblock ' + UB).test(s.text), 'the agent is told the member is blocked');
    let n1 = sent.length; say(UB, 'hello?'); await sleep(900); eq(sent.filter((x, i) => i >= n1 && x.chat === String(AG)).length, 0, 'what a blocked member writes never reaches the agent'); ok(!sent.some((x, i) => i >= n1 && x.chat === String(UB) && /agent will join|ticket/i.test(x.text || '')), 'and no ticket message is shown to them');
    n1 = sent.length; tap(UB, 'm:agent', { fromId: UB }); await sleep(900); eq(sent.filter((x, i) => i >= n1).length, 0, 'a blocked member tapping Talk to an agent: nothing at all is sent');
    ok((await J('GET', '/admin/bot/status', null, true)).j.blocked.some(b => b.id === String(UB)), 'the admin panel lists the blocked member');
    const nc0 = sent.length; tap(UC, 'm:agent', { fromId: UC }); await waitFor(s => sent.indexOf(s) >= nc0 && s.chat === String(AG) && /opened by/.test(s.text || ''), 'another member can still open a ticket'); }
  { const UD = 730003; eq((await J('POST', '/admin/bot/block', { id: String(UD) })).s, 401, 'blocking needs the owner key'); eq((await J('POST', '/admin/bot/block', { id: 'abc' }, true)).s, 400, 'a Telegram ID is only digits'); eq((await J('POST', '/admin/bot/block', { id: String(AG) }, true)).s, 400, 'an agent cannot be blocked');
    { const rb = await J('POST', '/admin/bot/block', { id: String(UD) }, true); eq(rb.s, 200, 'the owner blocks an ID from the panel ' + JSON.stringify(rb.j)); } let n2 = sent.length; tap(UD, 'm:agent', { fromId: UD }); await sleep(900); eq(sent.length, n2, 'that member gets nothing on Talk to an agent');
    eq((await J('POST', '/admin/bot/unblock', { id: String(UD) }, true)).s, 200, 'the owner unblocks'); tap(UD, 'm:agent', { fromId: UD }); await waitFor(s => sent.indexOf(s) >= n2 && s.chat === String(AG) && /opened by/.test(s.text || ''), 'after unblocking the ticket opens again');
    const UE = 730004; say(AG, '/block ' + UE, { fromId: AG }); await waitFor(s => s.chat === String(AG) && /Blocked/.test(s.text || '') && /730004/.test(s.text || ''), 'an agent blocks by /block ID'); let n3 = sent.length; tap(UE, 'm:agent', { fromId: UE }); await sleep(900); eq(sent.length, n3, 'the member blocked with /block gets nothing');
    say(AG, '/unblock ' + UE, { fromId: AG }); await waitFor(s => s.chat === String(AG) && /Unblocked/.test(s.text || ''), 'an agent unblocks with /unblock ID'); }
  // ---- two agents share one conversation: each sees the member's messages AND the other agent's answers ----
  { const AG2 = 80011, UF = 730005, nf = sent.length; eq((await J('POST', '/admin/bot/agent/add', { id: String(AG2) }, true)).s, 200, 'a second agent is added');
    tap(UF, 'm:agent', { fromId: UF }); const h1 = await waitFor(s => sent.indexOf(s) >= nf && s.chat === String(AG) && /opened by/.test(s.text || ''), 'agent 1 gets the ticket'); const h2 = await waitFor(s => sent.indexOf(s) >= nf && s.chat === String(AG2) && /opened by/.test(s.text || ''), 'agent 2 gets the same ticket');
    const nm = sent.length; say(UF, 'my money is missing', { fromId: UF });
    const c1 = await waitFor(s => sent.indexOf(s) >= nm && s.chat === String(AG) && s.copyOf && s.from === String(UF), 'agent 1 sees the member message'); const c2 = await waitFor(s => sent.indexOf(s) >= nm && s.chat === String(AG2) && s.copyOf && s.from === String(UF), 'agent 2 sees the member message too');
    const na = sent.length; say(AG, 'Please send me the transaction ID', { fromId: AG, reply: c1.id });
    await waitFor(s => sent.indexOf(s) >= na && s.chat === String(UF) && s.copyOf && s.from === String(AG), 'the member gets the first agent\'s answer');
    await waitFor(s => sent.indexOf(s) >= na && s.chat === String(AG2) && /answered:/.test(s.text || ''), 'the second agent is told who answered'); const seen2 = await waitFor(s => sent.indexOf(s) >= na && s.chat === String(AG2) && s.copyOf && s.from === String(AG), 'and sees the first agent\'s answer in the same conversation');
    eq(sent.filter((s, i) => i >= na && s.chat === String(AG) && (/answered:/.test(s.text || '') || (s.copyOf && s.from === String(AG)))).length, 0, 'the agent who answered is not sent his own answer back');
    const nb = sent.length; say(AG2, 'Also, what is the amount?', { fromId: AG2, reply: seen2.id });
    await waitFor(s => sent.indexOf(s) >= nb && s.chat === String(UF) && s.copyOf && s.from === String(AG2), 'the second agent can answer by replying to the shared copy'); await waitFor(s => sent.indexOf(s) >= nb && s.chat === String(AG) && /answered:/.test(s.text || ''), 'and the first agent sees that answer');
    say(AG2, '/close', { fromId: AG2, reply: seen2.id }); await waitFor(s => s.chat === String(UF) && /closed by our team/.test(s.text || '') && sent.indexOf(s) >= nb, 'either agent can close it');
    eq((await J('POST', '/admin/bot/agent/remove', { id: String(AG2) }, true)).s, 200, 'the second agent is removed again'); }
  // ---- 8) off: nothing is read ----
  eq((await J('POST', '/admin/bot/save', { enabled: false }, true)).s, 200, 'switched off'); await sleep(1500); const before = sent.length; say(7099, '/start'); await sleep(2500); eq(sent.length, before, 'a switched-off bot answers nobody');
  console.log('PASS: Telegram bot (' + n + ' checks)'); child.kill('SIGKILL'); fake.close(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-1500)); try { child.kill('SIGKILL'); } catch (_) {} fake.close(); process.exit(1); });

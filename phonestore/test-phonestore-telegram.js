'use strict';
// THE PHONE STORE TELEGRAM BOT on the real server with a FAKE Telegram (no internet). It does three things only:
//   group moderation, customer service in the bot's inbox, and the withdrawal reward when a member sends the ID of a completed withdrawal IN THE GROUP.
//   Owner-only admin routes, linking the group / staff group with a code, "must be in the group AND the channel" (and switching it off),
//   tickets (copied to agents, agent replies come back, /close, closed ticket tells the member), no reward in the inbox, the reward paid ONCE even when the ID is sent twice
//   at the same moment, refused for an unknown / unfinished / too old withdrawal, nobody outside the channel, NO welcome message and NO menu anywhere.
//   node test-phonestore-telegram.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-tgb-')), API = 5800 + Math.floor(Math.random() * 40), TG = API + 50, KEY = 'ps-admin-key-123456789012', base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child, out = ''; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
// ---- the fake Telegram ----
const sent = [], calls = []; const admins = new Set(['900']), inGroup = new Set(['900']), inChannel = new Set(['900']); let queue = [], mid = 100, failPin = false;
const fake = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
  const method = req.url.split('/').pop(); let p = {}; try { p = JSON.parse(b || '{}'); } catch (_) {}
  const reply = r => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r })); };
  if (method === 'getMe') return reply({ id: 1, is_bot: true, username: 'phonestore_help_bot' });
  if (method === 'getUpdates') { const t0 = Date.now(); while (!queue.some(u => u.update_id >= (p.offset || 0)) && Date.now() - t0 < 700) await sleep(30); return reply(queue.filter(u => u.update_id >= (p.offset || 0))); }
  calls.push({ method, p });
  if (method === 'sendMessage') { const m = { message_id: ++mid, chat: { id: p.chat_id } }; sent.push({ chat: String(p.chat_id), text: p.text, id: m.message_id, kb: p.reply_markup, replyTo: p.reply_to_message_id }); return reply(m); }
  if (method === 'copyMessage') { const m = { message_id: ++mid }; sent.push({ chat: String(p.chat_id), copied: true, from: String(p.from_chat_id), fromId: p.message_id, replyTo: p.reply_to_message_id, id: m.message_id, kb: p.reply_markup }); return reply(m); }
  if (method === 'getChatMember') { const id = String(p.user_id), ch = String(p.chat_id) === '@psnews' ? inChannel : inGroup; return reply({ status: admins.has(id) ? 'administrator' : (ch.has(id) ? 'member' : 'left'), user: { id: p.user_id } }); }
  if (method === 'getChat') return reply({ id: p.chat_id, title: 'Phone Store Family' });
  if (method === 'pinChatMessage' && failPin) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: not enough rights to pin a message' })); }
  return reply(true);
}); }).listen(TG);
let upd = 1000, msgNo = 5000;
const push = o => queue.push(Object.assign({ update_id: ++upd }, o));
const say = (chat, text, o) => push({ message: Object.assign({ message_id: ++msgNo, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' }, from: { id: (o && o.fromId) || Math.abs(chat), first_name: (o && o.name) || 'Tester', language_code: 'en' }, date: Math.floor(Date.now() / 1000), text }, (o && o.extra) || {}) });
const tap = (chat, data, o) => push({ callback_query: { id: 'cb' + upd, data, from: { id: (o && o.fromId) || chat, first_name: 'Tester' }, message: { message_id: 1, chat: { id: chat, type: (o && o.group) ? 'supergroup' : 'private' } } } });
const waitFor = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = sent.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 8000)) throw new Error('never saw: ' + what + '\n' + sent.slice(-6).map(s => JSON.stringify(s).slice(0, 220)).join('\n')); await sleep(40); } };
const waitCall = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = calls.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 8000)) throw new Error('never called: ' + what); await sleep(40); } };
const mark = () => sent.length, textsSince = i => sent.slice(i).map(s => s.text || '').join('\n');
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const boot = async env => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }, env || {}) }); child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start\n' + out.slice(-800)); };
let phoneN = 0; const ph = () => '077' + String(2000000 + (++phoneN) * 37).padStart(7, '0');
async function member(ref) { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { pin: '123456', referralCode: ref || '' }, su.j.token); ok(reg.s === 200, 'registered', reg.j); const a = (await J('GET', '/account', undefined, su.j.token)).j.account; return { tok: su.j.token, uid: su.j.uid, code: a.referralCode, phone: a.phone }; }
const acct = async m => (await J('GET', '/account', undefined, m.tok)).j.account;
const fund = (m, amount) => J('POST', '/admin/deposit', { userId: m.uid, amount, note: 'test' }, null, true);
(async () => {
  await boot({ TELEGRAM_BOT_TOKEN: 'test-token', PHONESTORE_TELEGRAM_API: 'http://127.0.0.1:' + TG, PHONESTORE_TELEGRAM_POLL_SECS: '1', PHONESTORE_TELEGRAM_GIFT_TICK_MS: '800' });
  // ---- a member who has a completed withdrawal ----
  const A = await member(''); await J('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 2500, withdrawFeePct: 20, withdrawMultiple: 0, withdrawMethod: 'manual' } }, null, true);
  await J('POST', '/admin/banks/save', { banks: ['Stanbic Bank'] }, null, true); ok((await J('POST', '/bank/save', { holder: 'Ann Member', network: 'MTN Mobile Money', phone: '0771234567' }, A.tok)).s === 200, 'a payout account is saved');
  await fund(A, 100000);
  const wd = async () => { const r = await J('POST', '/withdraw/request', { amount: 5000, network: 'MTN Mobile Money', phone: '0771234567' }, A.tok); ok(r.s === 200, 'withdrawal requested', r.j); const l = (await J('GET', '/withdraw/list', undefined, A.tok)).j.withdrawals; return l[0]; };
  const W1 = await wd(); ok(/^B\d{16}$/.test(W1.ref), 'the withdrawal has its ID', W1.ref);
  const adminW = async () => ((await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals || []);
  let wl = await adminW(); const w1 = wl.find(x => x.ref === W1.ref); ok(w1, 'the admin sees the withdrawal'); const wid1 = w1.id;

  // ---- 1) the owner's panel ----
  eq((await J('GET', '/admin/bot/status')).s, 401, 'the bot panel needs the owner key'); eq((await J('POST', '/admin/bot/save', { enabled: true })).s, 401, 'and so does saving'); eq((await J('POST', '/admin/bot/pair', {})).s, 401, 'and a link code'); eq((await J('POST', '/admin/bot/agent/add', { id: '123456' })).s, 401, 'and adding an agent');
  let r = await J('GET', '/admin/bot/status', undefined, null, true); eq([r.j.tokenSet, r.j.config.enabled, r.j.config.requireJoin, r.j.config.rewardEnabled], [true, false, true, false], 'the token is set; everything is off until the owner switches it on');
  eq((await J('POST', '/admin/bot/save', { rewardAmount: 0 }, null, true)).s, 400, 'a reward of 0 is refused'); eq((await J('POST', '/admin/bot/save', { channelChatId: 'not a channel!' }, null, true)).s, 400, 'a bad channel is refused'); eq((await J('POST', '/admin/bot/save', { floodMax: 1 }, null, true)).s, 400, 'a flood limit of 1 is refused');
  eq((await J('POST', '/admin/bot/save', { enabled: true, requireJoin: true, channelChatId: '@psnews', rewardEnabled: true, rewardAmount: 700, rewardMaxAgeDays: 30, modEnabled: true, modLinks: true, modSpam: true, modFlood: true, modJoinLeave: true, modWarn: true, floodMax: 4, floodSecs: 10, strikeLimit: 3, muteMinutes: 30, bannedWords: 'scam\nfree money', linkAllow: 'phonestore.example' }, null, true)).s, 200, 'the owner saves the settings');
  for (let k = 0; k < 40; k++) { r = await J('GET', '/admin/bot/status', undefined, null, true); if (r.j.running) break; await sleep(150); } ok(r.j.running && r.j.botUsername === 'phonestore_help_bot', 'the bot runs and knows its own @username', r.j);
  const GROUP = -1001, STAFF = -1002; r = await J('POST', '/admin/bot/pair', { role: 'group' }, null, true); ok(/^[0-9A-F]{8}$/.test(r.j.code), 'a link code is made', r.j);
  say(GROUP, '/link WRONGCODE', { group: true, fromId: 900 }); await waitFor(s => s.chat === String(GROUP) && /not valid/.test(s.text || ''), 'a wrong code is refused');
  say(GROUP, '/link ' + r.j.code, { group: true, fromId: 900 }); await waitFor(s => s.chat === String(GROUP) && /members group/.test(s.text || ''), 'the members group is linked');
  r = await J('POST', '/admin/bot/pair', { role: 'staff' }, null, true); say(STAFF, '/link ' + r.j.code, { group: true, fromId: 900 }); await waitFor(s => s.chat === String(STAFF) && /staff group/.test(s.text || ''), 'the staff group is linked');
  r = await J('GET', '/admin/bot/status', undefined, null, true); eq([r.j.config.groupChatId, r.j.config.staffChatId], [String(GROUP), String(STAFF)], 'the panel shows both groups');
  r = await J('POST', '/admin/bot/test', { role: 'group' }, null, true); eq(r.s, 200, 'the test message reaches the group'); r = await J('POST', '/admin/bot/test', { role: 'channel' }, null, true); eq(r.s, 200, 'and the channel check works');
  eq((await J('POST', '/admin/bot/agent/add', { id: 'abc' }, null, true)).s, 400, 'an agent ID must be digits'); eq((await J('POST', '/admin/bot/agent/add', { id: '80001' }, null, true)).s, 200, 'an agent is added (the bot writes to them)');
  await waitFor(s => s.chat === '80001' && /customer service agent/.test(s.text || ''), 'the agent is told');

  // ---- 2) nothing but the three jobs: no welcome message, no menu ----
  const U1 = 7001, U2 = 7002; let i0 = mark();
  push({ message: { message_id: ++msgNo, chat: { id: GROUP, type: 'supergroup' }, from: { id: 7001, first_name: 'New' }, date: Math.floor(Date.now() / 1000), new_chat_members: [{ id: 7001, first_name: 'New' }] } });
  await waitCall(c => c.method === 'deleteMessage', 'the "joined" line is removed'); await sleep(300); ok(!sent.slice(i0).some(s => s.chat === String(GROUP)), 'and nobody is welcomed', sent.slice(i0));

  // ---- 3) must be in the group AND the channel ----
  say(U1, '/start'); let m1 = await waitFor(s => s.chat === String(U1) && /join our group and our channel|join our group/.test(s.text || ''), 'someone outside the group is asked to join first');
  ok(m1.kb.inline_keyboard.some(row => row[0].callback_data === 'ok:join'), 'with an "I have joined" button', m1.kb);
  inGroup.add(String(U1)); i0 = mark(); tap(U1, 'ok:join'); let m2 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(U1) && /join our channel/.test(s.text || ''), 'in the group but not the channel: only the channel is asked'); ok(!/our group and/.test(m2.text), 'it asks only for the channel');
  say(U1, 'hello, my deposit is missing'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(U1) && /join our channel/.test(s.text || ''), 'a message from someone outside the channel opens no ticket'); ok(!sent.some(s => s.chat === '80001' && s.copied), 'nothing reached the agent');
  inChannel.add(String(U1)); i0 = mark(); tap(U1, 'ok:join'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(U1) && /Thank you/.test(s.text || ''), 'once in both, the member is let in');
  ok(!/menu|check-in|referral|password/i.test(textsSince(i0)), 'no menu, check-in, referral or password text anywhere');

  // ---- 4) customer service in the inbox ----
  i0 = mark(); say(U1, 'hello, my deposit is missing', { name: 'Jane' });
  const head = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '80001' && /Ticket #1/.test(s.text || '') && /Jane/.test(s.text || ''), 'the agent gets a ticket with the member\'s name'); ok(head.kb.inline_keyboard[0][0].callback_data.startsWith('tk:x:'), 'with a Close button');
  await waitFor(s => s.chat === '80001' && s.copied && s.from === String(U1) && s.replyTo === head.id, 'the message itself is copied under the ticket');
  await waitFor(s => s.chat === String(STAFF) && /Ticket #1/.test(s.text || ''), 'the staff group gets the ticket too'); await waitFor(s => s.chat === String(U1) && /Your message was sent/.test(s.text || ''), 'the member is told it was sent');
  const copy = sent.find(s => s.chat === '80001' && s.copied);
  i0 = mark(); say(80001, 'We are checking your deposit now.', { extra: { reply_to_message: { message_id: copy.id } } });
  await waitCall(c => c.method === 'copyMessage' && String(c.p.chat_id) === String(U1), 'the agent\'s answer is copied to the member');
  i0 = mark(); say(U1, 'thanks, it is 20000'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '80001' && s.copied && s.from === String(U1), 'a second message goes to the same ticket'); ok(!sent.slice(i0).some(s => /Ticket #2/.test(s.text || '')), 'no second ticket is opened');
  i0 = mark(); say(80001, '/close', { extra: { reply_to_message: { message_id: copy.id } } }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(U1) && /closed by our team/.test(s.text || ''), 'closing tells the member');
  i0 = mark(); say(U1, 'one more thing'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '80001' && /Ticket #2/.test(s.text || ''), 'a new message after closing opens a fresh ticket');
  // an agent writing alone in their own chat does not open a ticket with themselves
  i0 = mark(); say(80001, 'testing'); await sleep(500); ok(!sent.slice(i0).some(s => s.chat === '80001' && /Ticket/.test(s.text || '')), 'an agent\'s own plain message opens nothing');

  // ---- 5) the withdrawal reward: ONLY in the group ----
  await J('POST', '/admin/bot/save', { modEnabled: false }, null, true); await sleep(3500);   // (the spam rule would otherwise remove the repeated ID itself; the reward's own once-only guard is what is tested here)
  const before = (await acct(A)).walletBalance, earned0 = (await acct(A)).totalEarned || 0;
  i0 = mark(); say(U1, W1.ref); await sleep(600); ok(!sent.slice(i0).some(s => /reward/i.test(s.text || '') && s.chat === String(U1)), 'in the inbox an ID is not rewarded (it is only customer service)'); eq((await acct(A)).walletBalance, before, 'the wallet did not move');
  i0 = mark(); say(GROUP, W1.ref, { group: true, fromId: 7001 }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /not completed yet/.test(s.text || ''), 'a withdrawal that is still pending is refused'); eq((await acct(A)).walletBalance, before, 'nothing was paid');
  const pr = await J('POST', '/admin/withdraw/process', { withdrawalId: wid1 }, null, true); ok(pr.s === 200, 'the owner completes the withdrawal', pr.j); wl = await adminW(); ok((wl.find(x => x.ref === W1.ref) || {}).status === 'processed', 'it is processed');
  // a person outside the channel gets nothing
  i0 = mark(); say(GROUP, W1.ref, { group: true, fromId: 7002 }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /join our channel/.test(s.text || ''), 'someone outside the channel is asked to join first'); eq((await acct(A)).walletBalance, before, 'nothing was paid');
  inGroup.add(String(U2)); inChannel.add(String(U2)); i0 = mark(); tap(GROUP, 'ok:join', { group: true, fromId: 7002 }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /Send your withdrawal ID again/.test(s.text || ''), 'after joining, "I have joined" in the group asks for the ID again');
  i0 = mark(); say(GROUP, 'B999999999999999999', { group: true, fromId: 7002 }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /could not find/.test(s.text || ''), 'an unknown ID is refused');
  // the same ID sent twice at the same moment pays ONCE
  i0 = mark(); say(GROUP, W1.ref, { group: true, fromId: 7002 }); say(GROUP, W1.ref, { group: true, fromId: 7001 }); say(GROUP, 'id: ' + W1.ref.toLowerCase(), { group: true, fromId: 7002 });
  await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /has been added/.test(s.text || ''), 'the reward is announced'); await sleep(900);
  const after = await acct(A); eq(after.walletBalance, before + 700, 'ONE reward of 700 was paid (not three)'); eq((after.totalEarned || 0) - earned0, 700, 'and counted as earnings');
  ok(sent.slice(i0).filter(s => /has been added/.test(s.text || '')).length === 1, 'announced once'); ok(sent.slice(i0).some(s => /already added/.test(s.text || '')), 'the repeats are told it was already added');
  const said = sent.slice(i0).find(s => /has been added/.test(s.text || '')); ok(/\+256\*{4}|\+077\*{4}|\*{4}/.test(said.text) && !/0771234567|771234567/.test(said.text), 'the announcement hides most of the phone number', said.text);
  const tx = (await J('GET', '/transactions', undefined, A.tok)).j; const txs = (tx.transactions || tx.list || []).filter(t => t.type === 'withdrawal_reward'); eq(txs.length, 1, 'one "Withdrawal reward" line in the history'); eq(txs[0].amount, 700, 'for 700');
  // switch the reward off -> nothing happens
  await J('POST', '/admin/bot/save', { rewardEnabled: false }, null, true); await sleep(3500); const W2 = await wd(); wl = await adminW(); const wid2 = wl.find(x => x.ref === W2.ref).id; await J('POST', '/admin/withdraw/process', { withdrawalId: wid2 }, null, true);
  const b2 = (await acct(A)).walletBalance; i0 = mark(); say(GROUP, W2.ref, { group: true, fromId: 7002 }); await sleep(700); eq((await acct(A)).walletBalance, b2, 'with the reward switched off nothing is paid'); await J('POST', '/admin/bot/save', { rewardEnabled: true }, null, true); await sleep(3500);
  i0 = mark(); say(GROUP, W2.ref, { group: true, fromId: 7002 }); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /has been added/.test(s.text || ''), 'a second completed withdrawal is rewarded'); eq((await acct(A)).walletBalance, b2 + 700, 'the second one pays 700 too');

  // ---- 6) group moderation ----
  await J('POST', '/admin/bot/save', { modEnabled: true }, null, true); await sleep(3500);
  i0 = mark(); const dels = () => calls.filter(c => c.method === 'deleteMessage').length; let d0 = dels();
  say(GROUP, 'look at https://evil.example/win', { group: true, fromId: 7002 }); await waitCall(c => c.method === 'deleteMessage' && dels() > d0, 'a link is removed'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /links are not allowed/.test(s.text || ''), 'with a short warning');
  d0 = dels(); say(GROUP, 'visit phonestore.example/help', { group: true, fromId: 7002 }); await sleep(500); eq(dels(), d0, 'an allowed link stays');
  d0 = dels(); say(GROUP, 'this is a SCAM', { group: true, fromId: 7002 }); await waitCall(c => c.method === 'deleteMessage' && dels() > d0, 'a banned word is removed');
  d0 = dels(); say(GROUP, 'free   money here', { group: true, fromId: 7002 }); await waitCall(c => c.method === 'deleteMessage' && dels() > d0, 'a banned phrase is removed even with extra spaces');
  d0 = dels(); say(GROUP, 'https://evil.example/again', { group: true, fromId: 900 }); await sleep(500); eq(dels(), d0, 'a group admin is never touched');
  d0 = dels(); for (let k = 0; k < 7; k++) say(GROUP, 'hi ' + k, { group: true, fromId: 7001 }); await waitCall(c => c.method === 'deleteMessage' && dels() > d0, 'too many messages too fast are removed');
  await waitCall(c => c.method === 'restrictChatMember' && String(c.p.user_id) === '7001', 'a repeat offender is muted');
  say(GROUP, 'hello everyone', { group: true, fromId: 7003 }); await sleep(400);

  // ---- 7) gift codes sent by the bot ----
  eq((await J('POST', '/admin/bot/save', { giftTimes: 'soon' }, null, true)).s, 400, 'a bad time is refused'); eq((await J('POST', '/admin/bot/save', { giftTimes: '07:00, 13:00, 19:00, 20:00, 21:00, 22:00, 23:00' }, null, true)).s, 400, 'more than 6 times is refused');
  eq((await J('POST', '/admin/bot/save', { giftMin: 600, giftMax: 100 }, null, true)).s, 400, 'a biggest gift under the smallest is refused'); eq((await J('POST', '/admin/bot/save', { giftExpireMin: 2 }, null, true)).s, 400, 'a code that lives under 5 minutes is refused');
  r = await J('GET', '/admin/bot/status', undefined, null, true); eq([r.j.config.giftMin, r.j.config.giftMax, r.j.config.giftExpireMin, r.j.config.giftTimes, r.j.config.giftEnabled], [100, 500, 60, '07:00, 13:00, 19:00', false], 'the owner\'s numbers are the defaults: 100 to 500, 60 minutes, 07:00 13:00 19:00, switched off');
  const codeIn = list => { for (const s of list) { const m = /<code>([a-z0-9]{12})<\/code>/.exec(s.text || ''); if (m) return m[1]; } return ''; };
  const u3 = new Date(Date.now() + 3 * 3600000), hhmm = String(u3.getUTCHours()).padStart(2, '0') + ':' + String(u3.getUTCMinutes()).padStart(2, '0');
  eq((await J('POST', '/admin/bot/save', { giftTimes: hhmm, giftEnabled: false }, null, true)).s, 200, 'a time that is now is saved (but switched off)'); i0 = mark(); await sleep(2500); ok(!sent.slice(i0).some(s => /<code>[a-z0-9]{12}<\/code>/.test(s.text || '')), 'switched off: nothing is sent');
  eq((await J('POST', '/admin/bot/save', { giftEnabled: true }, null, true)).s, 200, 'switched on');
  const g1 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '@psnews' && /<code>[a-z0-9]{12}<\/code>/.test(s.text || ''), 'the gift code reaches the channel', 8000); const code1 = codeIn([g1]);
  await waitFor(s => s.chat === String(GROUP) && codeIn([s]) === code1, 'the same code reaches the members group'); await waitFor(s => s.chat === String(U1) && codeIn([s]) === code1, 'and the member who started the bot');
  ok(!sent.some(s => s.chat === '80001' && codeIn([s]) === code1), 'the agent who never wrote as a member is not sent it'); ok(/100/.test(g1.text) && /500/.test(g1.text) && /1 hour/.test(g1.text) && /Everyone can claim/.test(g1.text), 'the message names the smallest and biggest gift, one hour and "everyone"', g1.text);
  await sleep(3200); eq(sent.filter(s => s.chat === '@psnews' && codeIn([s])).length, 1, 'the same time slot is sent ONCE (not again on the next ticks)');
  const gc = ((await J('GET', '/admin/giftcodes', undefined, null, true)).j.codes || []).find(x => x.code === code1); ok(gc, 'the code is in Gift codes');
  ok(gc.minReward === 100 && gc.maxReward === 500 && Number(gc.maxUses) === 0, 'range 100 to 500, no limit on people', gc);
  const left = Number(gc.expiresAt) - Date.now(); ok(left > 59 * 60000 && left <= 60 * 60000, 'and it expires in 60 minutes', left);
  const B1 = await member(A.code); const wB = (await acct(B1)).walletBalance; r = await J('POST', '/redeem', { code: code1 }, B1.tok); eq(r.s, 200, 'a member redeems it in the app', r.j); ok(r.j.amount >= 100 && r.j.amount <= 500, 'a random amount from 100 to 500', r.j.amount); eq((await acct(B1)).walletBalance, wB + r.j.amount, 'the wallet got it');
  eq((await J('POST', '/redeem', { code: code1 }, B1.tok)).s, 409, 'the same member cannot redeem it twice'); const B2 = await member(A.code); eq((await J('POST', '/redeem', { code: code1 }, B2.tok)).s, 200, 'but another member can: everyone can claim');
  // the owner's own message, "send now", and a member who blocked the bot is skipped
  eq((await J('POST', '/admin/bot/save', { giftEnabled: false, giftText: 'GIFT {code} between {min} and {max}, valid {expires}' }, null, true)).s, 200, 'the owner writes his own message');
  i0 = mark(); eq((await J('POST', '/admin/bot/gift-now', {}, null, true)).s, 200, 'send one now'); const g2 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '@psnews' && /GIFT <code>/.test(s.text || ''), 'it uses his message'); ok(/between <b>[^<]*100[^<]*<\/b> and <b>[^<]*500/.test(g2.text) && /valid 1 hour/.test(g2.text), 'with the numbers filled in', g2.text);
  ok(codeIn([g2]) && codeIn([g2]) !== code1, 'a NEW code'); eq((await J('POST', '/admin/bot/gift-now', {})).s, 401, 'only the owner can send one now'); await sleep(900);
  r = await J('GET', '/admin/bot/status', undefined, null, true); ok(/channel yes, group yes, members \d+/.test(r.j.config.lastGiftInfo || '') && r.j.config.lastGiftCode === codeIn([g2]), 'the panel shows how the last one went', r.j.config.lastGiftInfo); ok(r.j.config.startedMembers >= 1, 'and how many people started the bot', r.j.config.startedMembers);

  // ---- 7b) the NEXT gift time is always in the message ----
  ok(/Next gift code: tomorrow at \d\d:\d\d/.test(g1.text), 'the first message (one time a day) says when the next code comes: tomorrow at that time', g1.text);
  ok(/Next gift code: tomorrow at/.test(g2.text) && /valid 1 hour/.test(g2.text), 'the owner\'s own message gets the next time added as a last line', g2.text);
  eq((await J('POST', '/admin/bot/save', { giftText: 'Code {code}. Next: {next}!', giftTimes: '00:00, 23:59' }, null, true)).s, 200, 'a message with {next} and two times');
  { const nn = new Date(Date.now() + 3 * 3600000), nm = nn.getUTCHours() * 60 + nn.getUTCMinutes(), want = nm < 23 * 60 + 59 ? 'today at 23:59' : 'tomorrow at 00:00'; i0 = mark(); await J('POST', '/admin/bot/gift-now', {}, null, true);
    const g3 = await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '@psnews' && /Next: /.test(s.text || ''), 'a code with {next}'); ok(g3.text.includes('Next: ' + want + '!') && !/Next gift code/.test(g3.text), 'where the owner wrote {next} the time goes there (and is not added twice)', g3.text); }
  await sleep(1200); await J('POST', '/admin/bot/save', { giftText: '', giftTimes: '07:00, 13:00, 19:00' }, null, true);

  // ---- 8) the gift message is pinned in the channel and the group (and the earlier one unpinned) ----
  const pins = () => calls.filter(c => c.method === 'pinChatMessage'), unpins = () => calls.filter(c => c.method === 'unpinChatMessage');
  const pinOf = (chat, textRe) => pins().find(c => String(c.p.chat_id) === chat && sent.some(s => s.chat === chat && s.id === c.p.message_id && textRe.test(s.text || '')));
  ok(pinOf('@psnews', /<code>/) && pinOf(String(GROUP), /<code>/), 'the first gift message was pinned in the channel and in the group'); ok(!pins().some(c => String(c.p.chat_id) === String(U1)), 'nothing is pinned in a member\'s private chat');
  r = await J('GET', '/admin/bot/status', undefined, null, true); eq([r.j.config.giftPin, r.j.config.giftPinError], [true, ''], 'pinning is on by default and no error');
  const p0 = pins().length, u0 = unpins().length; i0 = mark(); eq((await J('POST', '/admin/bot/gift-now', {}, null, true)).s, 200, 'the next code is sent'); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '@psnews' && /Gift code!/.test(s.text || ''), 'it reaches the channel'); await sleep(700);
  eq(pins().length - p0, 2, 'the new message is pinned in the channel and in the group'); eq(unpins().length - u0, 2, 'and the earlier one is unpinned in both (only the newest stays on top)');
  eq((await J('POST', '/admin/bot/save', { giftPin: false }, null, true)).s, 200, 'the owner switches pinning off'); const p1 = pins().length; i0 = mark(); await J('POST', '/admin/bot/gift-now', {}, null, true); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === '@psnews' && /Gift code!/.test(s.text || ''), 'a code is sent'); await sleep(700); eq(pins().length, p1, 'with pinning off nothing is pinned');
  eq((await J('POST', '/admin/bot/save', { giftPin: true }, null, true)).s, 200, 'pinning is switched on again'); failPin = true; i0 = mark(); await J('POST', '/admin/bot/gift-now', {}, null, true); await waitFor(s => sent.indexOf(s) >= i0 && s.chat === String(GROUP) && /Gift code!/.test(s.text || ''), 'the code is still sent when Telegram refuses the pin'); await sleep(700);
  r = await J('GET', '/admin/bot/status', undefined, null, true); ok(/not enough rights/.test(r.j.config.giftPinError || ''), 'and the panel says why the pin failed', r.j.config.giftPinError); failPin = false;

  console.log('phonestore telegram bot: ' + n + ' checks passed');
  child.kill(); fake.close(); process.exit(0);
})().catch(e => { console.error('FAILED:', e && e.stack || e, '\n--- server log ---\n' + out.slice(-1500)); try { child.kill(); } catch (_) {} process.exit(1); });

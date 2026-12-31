#!/usr/bin/env node
/** Live support chat through the real server routes: user side, admin side, live events, limits, isolation between users, help page, saved replies. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000';
const { makeDb, stubDb, ObjectId } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const http = require('http');
// A recording stand-in for the bell: the real notifier is the other agent's; here we only look at how the support chat calls it.
const notes = []; let noteResult = null; let noteBroken = false;
const notifMod = require('./notifications'); notifMod.create = () => ({ notify: async (uid, p) => { if (noteBroken) throw new Error('bell broke'); notes.push({ uid, ...p }); return noteResult; }, notifyAll: async () => 0 });
const { app } = require('./server');
const support = require('./support');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const col = (n) => db.collection(n);

(async () => {
  const srv = app.listen(0); const port = srv.address().port;
  const call = (method, path, body, token) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = {}; } resolve({ status: res.statusCode, json: j, raw: b, headers: res.headers }); }); }); r.on('error', () => resolve({ status: 0, json: {}, raw: '', headers: {} })); r.write(d); r.end(); });
  // Server-Sent Events client
  const openLive = (path, token) => new Promise((resolve) => {
    const events = []; let buf = '';
    const req = http.get({ port, path, headers: { authorization: 'Bearer ' + token } }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /^event: (.*)$/m.exec(blk); const da = /^data: (.*)$/m.exec(blk); if (ev) events.push({ event: ev[1], data: da ? JSON.parse(da[1]) : {} }); } });
      const h = { events, close: () => req.destroy(), find: (kind, from = 0) => events.slice(from).find((e) => e.event === 'support' && e.data.kind === kind), count: () => events.length, support: () => events.filter((e) => e.event === 'support').map((e) => e.data) };
      const t0 = Date.now(); const wait = setInterval(() => { if (events.some((e) => e.event === 'hello') || Date.now() - t0 > 2000) { clearInterval(wait); resolve(h); } }, 5);
    });
    req.on('error', () => {});
  });
  const until = async (fn, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(10); } return null; };

  const A = (await call('POST', '/admin/login', { key: process.env.ADMIN_KEY })).json.token;
  const adm = (path, body) => call('POST', path, body || {}, A);
  const users = [];
  const mkUser = async (name, phone) => { const r = await call('POST', '/auth/register', { name, phone, password: 'secret1', acceptRisk: true }); const u = { name, phone, token: r.json.token, id: r.json.user.id }; users.push(u); return u; };
  const say = (u, text, extra) => call('POST', '/support/message', { text, ...(extra || {}) }, u.token);
  const thread = (u, q) => call('GET', '/support/thread' + (q || ''), null, u.token);

  // ── sign-in and help page ───────────────────────────────────────────────────
  ck((await call('GET', '/support/thread')).status === 401 && (await call('POST', '/support/message', { text: 'x' })).status === 401 && (await call('POST', '/support/read', {})).status === 401 && (await call('POST', '/support/typing', {})).status === 401, 'the chat routes need a sign-in');
  const u1 = await mkUser('Alice Customer', '0704111001'); const u2 = await mkUser('Bob Customer', '0704111002'); const u3 = await mkUser('Carol Customer', '0704111003');
  let r = await thread(u1);
  ck(r.status === 200 && r.json.thread === null && r.json.messages.length === 0 && r.json.hasMore === false && r.json.help && r.json.help.faq.length >= 8 && r.json.help.troubleshooting.length >= 6, 'a new user has no thread yet; the thread answer carries the help page');
  r = await call('GET', '/support/help');
  const titles = r.json.troubleshooting.map((t) => t.title.toLowerCase()).join(' | ');
  ck(r.status === 200 && Object.keys(r.json.contact).sort().join() === 'community,email,hours,phone,telegram' && r.json.faq.every((f) => f.q && f.a) && r.json.troubleshooting.every((t) => t.title && Array.isArray(t.steps) && t.steps.length), 'GET /support/help needs no sign-in: faq [{q,a}], troubleshooting [{title,steps}], contact');
  ck(/connect my mt5/.test(titles) && /server name/.test(titles) && /investor password/.test(titles) && /login paused/.test(titles) && /not trading/.test(titles) && /payment/.test(titles) && /plan expired/.test(titles), 'default guides: MT5 login, server name, investor vs trading password, Login paused, bot not trading, payments, plan expiry');
  const helpText = JSON.stringify(r.json).toLowerCase();
  ck(/news/.test(helpText) && /demo/.test(helpText) && /engine/.test(helpText) && /txid/.test(helpText) && !/guaranteed (profit|return|income)|risk[- ]free|you will (earn|make)|make money fast/.test(helpText) && /not (an investment|a promise|guarantee)|no\. trading/.test(helpText), 'the default help names news pause, engine off, demo only, payments, and promises no profit');
  await adm('/admin/settings/save', { supportTelegram: '@pilot_help', whatsappCommunity: 'https://chat.whatsapp.com/abc123', supportEmail: 'help@example.com', supportPhone: '+256700000001', supportHours: 'Mon-Fri 9-17', supportFaq: [{ q: 'Own question?', a: 'Own answer.' }], supportTroubleshooting: [{ title: 'Own guide', steps: ['One', 'Two'] }] });
  r = await call('GET', '/support/help');
  ck(r.json.contact.telegram === '@pilot_help' && r.json.contact.community === 'https://chat.whatsapp.com/abc123' && r.json.contact.email === 'help@example.com' && r.json.contact.hours === 'Mon-Fri 9-17' && r.json.faq.length === 1 && r.json.faq[0].q === 'Own question?' && r.json.troubleshooting[0].steps.join() === 'One,Two', 'the admin edits the contact details, the FAQ and the guides (settings supportFaq, supportTroubleshooting)');
  ck((await adm('/admin/settings/save', { supportFaq: [{ q: '', a: 'x' }] })).status === 400 && (await adm('/admin/settings/save', { supportFaq: 'no' })).status === 400 && (await adm('/admin/settings/save', { supportTroubleshooting: [{ title: 'T', steps: [] }] })).status === 400, 'bad FAQ / guide lists are refused');
  await adm('/admin/settings/save', { supportFaq: null, supportTroubleshooting: null });
  ck((await call('GET', '/support/help')).json.faq.length >= 8, 'null brings back the built-in texts');

  // ── writing ─────────────────────────────────────────────────────────────────
  r = await say(u1, 'Hello, my MT5 will not connect');
  const m1 = r.json.message;
  ck(r.status === 200 && m1.from === 'user' && m1.text === 'Hello, my MT5 will not connect' && m1.readAt === null && r.json.thread.status === 'open' && r.json.thread.lastFrom === 'user' && r.json.duplicate === false, 'POST /support/message creates the thread and the message');
  ck(Object.keys(m1).sort().join() === 'at,from,id,readAt,text' && !('adminUnread' in r.json.thread) && Object.keys(r.json.thread).sort().join() === 'createdAt,id,lastFrom,lastMessageAt,status,subject,userUnread', 'exact message and thread fields; the user never sees the admin counters');
  r = await say(u1, 'Second line', { subject: 'MT5 trouble' }); const tid = r.json.thread.id;
  ck(col('supportThreads') && (await col('supportThreads').countDocuments({ userId: u1.id })) === 1 && (await col('supportMessages').countDocuments({ userId: u1.id })) === 2 && !r.json.thread.subject, 'one thread per user (a second message joins it); the subject is set only when the thread is created');
  ck((await say(u1, '   ')).status === 400 && (await say(u1, '')).status === 400 && (await call('POST', '/support/message', {}, u1.token)).status === 400 && (await call('POST', '/support/message', { text: 123 }, u1.token)).status === 400 && (await call('POST', '/support/message', { text: ['a'] }, u1.token)).status === 400 && (await call('POST', '/support/message', { text: { $gt: '' } }, u1.token)).status === 400, 'empty, blank, missing or non-text messages are refused');
  ck((await say(u1, 'z'.repeat(2001))).status === 400 && (await say(u1, 'z'.repeat(2000))).status === 200 && (await say(u1, '\u{1F600}'.repeat(2000))).status === 200 && (await say(u1, '\u{1F600}'.repeat(2001))).status === 400, 'at most 2000 characters (emoji count once)');
  const dirty = 'Line one\u0000\u0007\u001b[31m\r\nLine two\u202e evil\u200b\ufeff\u2066x\u2069 \u0085end  \t\n\n\n\n\n\nBye  ';
  r = await say(u1, dirty);
  ck(r.json.message.text === 'Line one[31m\nLine two evilx end\n\n\nBye' && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200b\ufeff]/.test(r.json.message.text) && r.json.message.text.includes('\n'), 'control characters, direction overrides and zero-width spaces are stripped; newlines stay; runs of blank lines are shortened');
  ck(support.cleanText('नमस्ते\u200dअ \u200c ok') === 'नमस्ते\u200dअ \u200c ok' && support.cleanText('\ud800 broken') === 'broken', 'joiners used by Hindi stay; a broken surrogate is removed');
  const html = '<script>alert(1)</script> <img src=x onerror=alert(2)> &amp; "q"';
  r = await say(u1, html); const back = (await thread(u1)).json.messages.pop();
  ck(r.json.message.text === html && back.text === html && /^application\/json/.test((await thread(u1)).headers['content-type']), 'text is stored and returned as PLAIN TEXT, exactly as typed (clients must escape it)');
  // duplicates
  r = await say(u1, 'tap tap'); const first = r.json.message.id; const again = await say(u1, 'tap tap');
  ck(again.status === 200 && again.json.duplicate === true && again.json.message.id === first && (await col('supportMessages').countDocuments({ userId: u1.id, text: 'tap tap' })) === 1, 'the same text twice within 3 seconds is ignored (answered with the first message, duplicate:true)');
  await col('supportMessages').updateOne({ _id: new ObjectId(first) }, { $set: { at: new Date(Date.now() - 4000) } });
  ck((await say(u1, 'tap tap')).json.duplicate === false && (await col('supportMessages').countDocuments({ userId: u1.id, text: 'tap tap' })) === 2, 'after 3 seconds the same text is a new message');
  await say(u1, 'other'); ck((await say(u1, 'tap tap')).json.duplicate === false, 'only the PREVIOUS message counts for the duplicate check');

  // ── five at once make exactly one thread ────────────────────────────────────
  const rc = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((x) => say(u3, 'racing ' + x)));
  ck(rc.every((x) => x.status === 200) && (await col('supportThreads').countDocuments({ userId: u3.id })) === 1 && (await col('supportMessages').countDocuments({ userId: u3.id })) === 5, 'five messages at once still make exactly one thread');

  // ── limits ──────────────────────────────────────────────────────────────────
  const u4 = await mkUser('Limit Larry', '0704111004'); let ok20 = 0; let last;
  for (let i = 0; i < 21; i += 1) { last = await say(u4, 'message ' + i); if (last.status === 200) ok20 += 1; }
  ck(ok20 === 20 && last.status === 429 && /too fast/.test(last.json.message) && last.headers['retry-after'] === '60', 'at most 20 messages a minute (the 21st: 429 with Retry-After)');
  const u5 = await mkUser('Day Dan', '0704111005'); await say(u5, 'start');
  const th5 = await col('supportThreads').findOne({ userId: u5.id });
  for (let i = 0; i < 299; i += 1) await col('supportMessages').insertOne({ threadId: String(th5._id), userId: u5.id, from: 'user', text: 'old ' + i, at: new Date(Date.now() - 3 * 3600 * 1000), readAt: null });
  r = await say(u5, 'one too many'); ck(r.status === 429 && /today/.test(r.json.message), 'at most 300 messages a day (rolling 24 hours)');
  await col('supportMessages').updateMany({ userId: u5.id, text: { $regex: '^old' } }, { $set: { at: new Date(Date.now() - 25 * 3600 * 1000) } });
  ck((await say(u5, 'a new day')).status === 200, 'messages older than 24 hours do not count');
  const u6 = await mkUser('Banned Ben', '0704111006'); await col('users').updateOne({ phone: '+256704111006' }, { $set: { status: 'banned' } });
  ck((await say(u6, 'let me in')).status === 403 && (await call('POST', '/support/typing', {}, u6.token)).status === 403 && (await col('supportMessages').countDocuments({ userId: u6.id })) === 0, 'a banned or suspended user cannot write');

  // ── isolation between users ─────────────────────────────────────────────────
  await say(u2, 'Bob secret question: my login is 5551234');
  const mine = (await thread(u1)).json; const bobs = (await thread(u2)).json;
  ck(mine.messages.every((m) => !m.text.includes('Bob secret')) && bobs.messages.length === 1 && bobs.messages[0].text.includes('Bob secret') && mine.thread.id !== bobs.thread.id && !JSON.stringify(mine).includes('Bob secret'), 'a user reads only their own thread');
  const bobMsgId = bobs.messages[0].id;
  r = await thread(u1, '?before=' + bobMsgId); ck(r.status === 200 && !r.raw.includes('Bob secret') && r.json.messages.every((m) => m.id !== bobMsgId), 'asking for older messages with another user\'s message id returns nothing of theirs');
  r = await thread(u3, '?before=000000000000000000000001'); ck(r.status === 200 && r.json.messages.length === 0, 'an id older than everything gives an empty page');
  ck((await thread(u1, '?before=not-an-id')).status === 400, 'a malformed before is refused');
  ck((await call('GET', '/support/thread?userId=' + u2.id + '&threadId=' + bobs.thread.id, null, u1.token)).json.thread.id === mine.thread.id, 'ids in the query string cannot select another user\'s thread');
  ck((await call('POST', '/support/message', { text: 'sneaky', threadId: bobs.thread.id, userId: u2.id }, u1.token)).json.thread.id === mine.thread.id && (await col('supportMessages').countDocuments({ threadId: bobs.thread.id })) === 1, 'a message sent with another thread id still lands in the sender\'s own thread');

  // ── pagination ──────────────────────────────────────────────────────────────
  const u7 = await mkUser('Pager Pat', '0704111007'); await say(u7, 'first of many'); const th7 = await col('supportThreads').findOne({ userId: u7.id });
  for (let i = 0; i < 119; i += 1) await col('supportMessages').insertOne({ threadId: String(th7._id), userId: u7.id, from: i % 3 ? 'user' : 'admin', text: 'msg ' + String(i).padStart(3, '0'), at: new Date(Date.now() + i), readAt: null });
  const p1 = (await thread(u7)).json;
  ck(p1.messages.length === 50 && p1.hasMore === true && p1.messages[49].text === 'msg 118' && p1.messages[0].text === 'msg 069', 'the thread answer has the last 50 messages, oldest first, hasMore true');
  const p2 = (await thread(u7, '?before=' + p1.messages[0].id)).json; const p3 = (await thread(u7, '?before=' + p2.messages[0].id)).json;
  ck(p2.messages.length === 50 && p2.hasMore === true && p2.messages[49].text === 'msg 068' && p3.messages.length === 20 && p3.hasMore === false && p3.messages[0].text === 'first of many' && !('help' in p2), 'before=<id> pages back 50 at a time to the first message (no help block on later pages)');

  // ── admin: lists ────────────────────────────────────────────────────────────
  await col('users').updateOne({ _id: new ObjectId(u1.id) }, { $set: { subscriptionUntil: new Date(Date.now() + 86400000) } });
  await col('brokerAccounts').insertOne({ userId: u1.id, status: 'connected', botRunning: true, login: '5001', server: 'Pretend-Server', passwordEnc: 'SECRETCIPHER', info: { accountType: 'demo', balance: 1000 } });
  ck((await call('POST', '/admin/support/threads', {})).status === 401 && (await call('POST', '/admin/support/reply', {})).status === 401, 'the admin routes need an admin');
  // a clean slate of four conversations to check the order
  for (const t of ['supportThreads', 'supportMessages']) { const rows = db.data[t]; rows.length = 0; }
  const w = []; for (const [n, p] of [['Zed Alpha', '0704222001'], ['Yan Bravo', '0704222002'], ['Xia Charlie', '0704222003'], ['Wes Delta', '0704222004']]) { w.push(await mkUser(n, p)); }
  const [wa, wb, wc, wd] = w;
  await say(wa, 'from Alpha'); await sleep(8); await say(wb, 'from Bravo'); await sleep(8); await say(wc, 'from Charlie'); await sleep(8);
  r = await adm('/admin/support/threads', {});
  const order = (x) => x.json.threads.map((t) => t.name.split(' ')[0]).join();
  ck(r.status === 200 && order(r) === 'Xia,Yan,Zed' && r.json.nextCursor === null, 'threads: unread first, newest first');
  const row = r.json.threads[0];
  ck(Object.keys(row).sort().join() === 'adminUnread,closedAt,createdAt,id,lastFrom,lastMessageAt,name,phone,preview,status,subject,subscribed,subscriptionUntil,userId,userUnread' && row.name === 'Xia Charlie' && row.phone === '+256704222003' && row.preview === 'from Charlie' && row.adminUnread === 1 && row.userId === wc.id && row.subscribed === false && row.lastFrom === 'user', 'each row: user name, phone, last message preview, unread count, plan state');
  await adm('/admin/support/read', { id: r.json.threads[1].id });   // Yan read
  r = await adm('/admin/support/threads', {}); ck(order(r) === 'Xia,Zed,Yan', 'once an admin has read a conversation it drops below the unread ones');
  await sleep(8); const tZed = r.json.threads.find((t) => t.name.startsWith('Zed')).id;
  r = await adm('/admin/support/reply', { id: tZed, text: 'Hello Zed' });
  r = await adm('/admin/support/threads', {}); ck(order(r) === 'Xia,Zed,Yan' && r.json.threads[1].adminUnread === 0 && r.json.threads[1].lastFrom === 'admin' && r.json.threads[1].userUnread === 1, 'a replied conversation is read; the newest read ones come first among the read');
  await say(wd, 'Wes here'); r = await adm('/admin/support/threads', {}); ck(order(r) === 'Wes,Xia,Zed,Yan', 'a new message jumps to the top');
  r = await adm('/admin/support/threads', { limit: 2 }); const r2 = await adm('/admin/support/threads', { limit: 2, cursor: r.json.nextCursor });
  ck(order(r) === 'Wes,Xia' && r.json.nextCursor && order(r2) === 'Zed,Yan' && r2.json.nextCursor === null, 'limit and cursor page through the list');
  ck((await adm('/admin/support/threads', { cursor: 'junk' })).status === 400, 'a bad cursor is refused');
  r = await adm('/admin/support/threads', { q: 'bravo' }); ck(order(r) === 'Yan', 'search by name');
  r = await adm('/admin/support/threads', { q: '222003' }); ck(order(r) === 'Xia', 'search by phone digits');
  r = await adm('/admin/support/threads', { q: 'nobody-called-this' }); ck(r.json.threads.length === 0, 'a search with no match is empty');
  await adm('/admin/support/close', { id: tZed });
  r = await adm('/admin/support/threads', { status: 'closed' }); const ro = await adm('/admin/support/threads', { status: 'open' });
  ck(order(r) === 'Zed' && r.json.threads[0].status === 'closed' && r.json.threads[0].closedAt && order(ro) === 'Wes,Xia,Yan', 'filter by status closed / open');
  r = await adm('/admin/stats'); ck(r.json.supportOpen === 3 && r.json.supportUnread === 2 && r.json.users >= 5 && 'subscribers' in r.json && 'online' in r.json && 'payments' in r.json, 'POST /admin/stats gains supportOpen and supportUnread and keeps its other fields');

  // ── admin: one conversation ─────────────────────────────────────────────────
  for (const t of ['supportThreads', 'supportMessages']) db.data[t].length = 0;
  await say(u1, 'Please help me'); await say(u1, 'Second message');
  const tId = (await col('supportThreads').findOne({ userId: u1.id }))._id.toString();
  r = await adm('/admin/support/thread', { id: tId });
  ck(r.status === 200 && r.json.messages.length === 2 && r.json.hasMore === false && r.json.thread.adminUnread === 2 && r.json.thread.userId === u1.id, 'POST /admin/support/thread: the messages and the thread');
  ck(r.json.user.name === 'Alice Customer' && r.json.user.phone === '+256704111001' && r.json.user.subscribed === true && r.json.user.broker.status === 'connected' && r.json.user.broker.accountType === 'demo' && r.json.user.botRunning === true && !r.raw.includes('SECRETCIPHER') && !r.raw.includes('passwordHash'), 'user summary: name, phone, subscribed, broker status, bot running (and nothing secret)');
  ck((await adm('/admin/support/thread', { id: 'nope' })).status === 400 && (await adm('/admin/support/thread', { id: String(new ObjectId()) })).status === 404, 'a bad or unknown id: 400 / 404');
  // live: the user is online
  notes.length = 0;
  const userLive = await openLive('/live', u1.token); const adminLive = await openLive('/admin/live', A);
  const otherLive = await openLive('/live', u2.token);
  r = await adm('/admin/support/reply', { id: tId, text: 'Hi Alice, try the trading password <b>not</b> the investor one.' });
  ck(r.status === 200 && r.json.message.from === 'admin' && r.json.message.text.includes('<b>not</b>') && r.json.thread.adminUnread === 0 && r.json.thread.userUnread === 1 && r.json.thread.lastFrom === 'admin' && r.json.delivered === true && r.json.notified === false, 'reply: stored as admin text (plain text with the tag as typed), admin unread cleared, user unread 1, delivered live');
  const ev = await until(() => userLive.find('message'));
  ck(ev && ev.data.kind === 'message' && ev.data.threadId === tId && ev.data.message.from === 'admin' && ev.data.message.text.includes('trading password') && ev.data.thread.userUnread === 1 && !('adminUnread' in ev.data.thread), 'the user sees the admin reply instantly: live event "support" {kind:"message", threadId, message, thread}');
  ck(notes.length === 0, 'no bell notification when the user is online');
  const evRead = await until(() => userLive.find('read'));
  ck(evRead && evRead.data.by === 'admin' && evRead.data.threadId === tId, 'replying also tells the user their messages were read (kind "read", by "admin")');
  await sleep(50); ck(otherLive.support().length === 0, 'another user\'s live connection hears nothing about it');
  ck(adminLive.support().some((e) => e.kind === 'message' && e.message.from === 'admin' && e.threadId === tId), 'the admin channel gets it too (other admin tabs)');
  // another user opens their chat and presses "read": it must not touch Alice's unread reply
  await say(u2, 'Bob is here too'); await call('POST', '/support/read', {}, u2.token);
  // user reads
  r = await thread(u1); ck(r.json.thread.userUnread === 1 && r.json.messages.length === 3 && r.json.messages[2].readAt === null, 'the user sees the unread count (and another user pressing read did not clear it)');
  r = await call('POST', '/support/read', {}, u1.token);
  ck(r.status === 200 && r.json.updated === 1 && r.json.thread.userUnread === 0, 'POST /support/read marks the admin messages read');
  const evR = await until(() => adminLive.support().find((e) => e.kind === 'read' && e.by === 'user'));
  ck(evR && evR.threadId === tId && evR.thread.adminUnread === 0, 'the admin sees "read by user" live');
  r = await thread(u1); ck(r.json.messages[2].readAt && r.json.thread.userUnread === 0, 'the message now has readAt');
  r = await call('POST', '/support/read', {}, u1.token); ck(r.json.updated === 0, 'reading again changes nothing');
  // user writes while online
  await say(u1, 'Thanks, trying now');
  const evU = await until(() => adminLive.support().find((e) => e.kind === 'message' && e.message.from === 'user' && e.message.text === 'Thanks, trying now'));
  ck(evU && evU.threadId === tId && evU.userId === u1.id && evU.userName === 'Alice Customer' && evU.thread.adminUnread === 1, 'a user message reaches the admin channel at once, with the user name');
  const rb = userLive.support().filter((e) => e.kind === 'read' && e.by === 'admin').length;
  r = await adm('/admin/support/read', { id: tId });
  ck(r.status === 200 && r.json.updated === 1 && r.json.thread.adminUnread === 0, 'POST /admin/support/read');
  const evAR = await until(() => userLive.support().filter((e) => e.kind === 'read' && e.by === 'admin').length > rb); ck(evAR, 'the user sees "read by admin"');
  // user offline -> bell
  userLive.close(); await sleep(60);
  noteResult = { id: 'n1' };
  r = await adm('/admin/support/reply', { id: tId, text: 'Are you still there?' });
  ck(r.json.delivered === false && r.json.notified === true && notes.length === 1 && notes[0].uid === u1.id && notes[0].type === 'support' && notes[0].title && notes[0].body === 'Are you still there?' && notes[0].data.threadId === tId && /^support:/.test(notes[0].dedupeKey), 'with no live connection the admin reply also goes to the bell: notifier.notify(userId, {type:"support", title, body, data:{threadId}, dedupeKey})');
  noteBroken = true; r = await adm('/admin/support/reply', { id: tId, text: 'The bell is broken' }); noteBroken = false;
  ck(r.status === 200 && r.json.delivered === false && r.json.notified === false && r.json.message.text === 'The bell is broken', 'a failing bell never fails the reply');
  // validation
  ck((await adm('/admin/support/reply', { id: tId, text: '  ' })).status === 400 && (await adm('/admin/support/reply', { id: tId, text: 'x'.repeat(2001) })).status === 400 && (await adm('/admin/support/reply', { id: String(new ObjectId()), text: 'x' })).status === 404 && (await adm('/admin/support/reply', { text: 'x' })).status === 400, 'reply: empty, too long, unknown or missing conversation are refused');
  // audit
  const log = JSON.stringify(db.data.auditLog || []);
  ck((db.data.auditLog || []).some((e) => e.action === 'Replied in support chat' && e.detail.threadId === tId && e.detail.characters > 0) && !log.includes('Are you still there') && !log.includes('trading password') && !log.includes('Hi Alice'), 'replies are audit-logged without the message text');
  // close / reopen
  r = await adm('/admin/support/close', { id: tId });
  ck(r.status === 200 && r.json.thread.status === 'closed' && (await thread(u1)).json.thread.status === 'closed', 'close');
  const evS = await until(() => adminLive.support().find((e) => e.kind === 'status' && e.status === 'closed')); ck(evS && evS.threadId === tId, 'the admin channel hears the status change');
  ck((await adm('/admin/support/reply', { id: tId, text: 'late reply' })).status === 409, 'a closed conversation cannot be replied to until it is reopened');
  const closedBefore = (db.data.auditLog || []).filter((e) => e.action === 'Closed a support chat').length;
  ck((await adm('/admin/support/close', { id: tId })).status === 200 && (db.data.auditLog || []).filter((e) => e.action === 'Closed a support chat').length === closedBefore, 'closing twice is harmless and audited only when something changed');
  const n0 = adminLive.support().length;
  r = await say(u1, 'One more thing');
  ck(r.json.reopened === true && r.json.thread.status === 'open' && (await adm('/admin/support/thread', { id: tId })).json.thread.status === 'open', 'a closed thread re-opens when the user writes');
  ck(adminLive.support().slice(n0).some((e) => e.kind === 'status' && e.status === 'open'), 'and the admin channel is told');
  await adm('/admin/support/close', { id: tId });
  r = await adm('/admin/support/reopen', { id: tId }); ck(r.status === 200 && r.json.thread.status === 'open' && (db.data.auditLog || []).some((e) => e.action === 'Reopened a support chat'), 'reopen (audited)');
  ck((await adm('/admin/support/reply', { id: tId, text: 'Back again' })).status === 200, 'replies work again after reopening');
  // typing
  const aN = adminLive.support().length;
  r = await call('POST', '/support/typing', {}, u1.token); const r2t = await call('POST', '/support/typing', {}, u1.token);
  const evT = await until(() => adminLive.support().slice(aN).find((e) => e.kind === 'typing'));
  ck(r.status === 200 && r.json.sent === true && r2t.status === 200 && r2t.json.sent === false && evT && evT.from === 'user' && evT.userId === u1.id && evT.threadId === tId && adminLive.support().slice(aN).filter((e) => e.kind === 'typing').length === 1, 'user typing reaches the admin; the second one within 2 seconds is not sent');
  await sleep(2100); r = await call('POST', '/support/typing', {}, u1.token); ck(r.json.sent === true, 'typing may be sent again after 2 seconds');
  const ul2 = await openLive('/live', u1.token);
  r = await adm('/admin/support/typing', { id: tId }); const r3 = await adm('/admin/support/typing', { id: tId });
  const evAT = await until(() => ul2.find('typing'));
  ck(r.json.sent === true && r3.json.sent === false && evAT && evAT.data.from === 'admin' && evAT.data.threadId === tId && ul2.support().filter((e) => e.kind === 'typing').length === 1, 'admin typing reaches the user (throttled too)');
  ck((await col('supportMessages').countDocuments({ text: { $regex: 'typing' } })) === 0, 'typing is never stored');
  ck((await adm('/admin/support/typing', { id: String(new ObjectId()) })).status === 404, 'typing for an unknown conversation: 404');
  ul2.close(); userLive.close(); adminLive.close(); otherLive.close();

  // ── saved replies ───────────────────────────────────────────────────────────
  r = await adm('/admin/support/canned/list');
  ck(r.status === 200 && r.json.canned.length === 6 && r.json.canned.every((c) => c.id && c.title && c.text) && /password/i.test(JSON.stringify(r.json.canned)), 'six default saved replies');
  r = await adm('/admin/support/canned/save', { title: 'Weekend hours', text: 'We reply on Monday.' });
  const cid = r.json.canned.id; ck(r.status === 200 && cid && (await adm('/admin/support/canned/list')).json.canned.length === 7, 'save a new one');
  r = await adm('/admin/support/canned/save', { id: cid, title: 'Weekend', text: 'We reply on Monday morning.' });
  ck(r.status === 200 && (await adm('/admin/support/canned/list')).json.canned.find((c) => c.id === cid).text === 'We reply on Monday morning.' && (await adm('/admin/support/canned/list')).json.canned.length === 7 && Array.isArray((await adm('/admin/settings/get')).json.settings.supportCanned), 'saving with an id edits it; it lives in the settings key supportCanned');
  ck((await adm('/admin/support/canned/save', { title: '', text: 'x' })).status === 400 && (await adm('/admin/support/canned/save', { title: 'x', text: '' })).status === 400 && (await adm('/admin/support/canned/save', { id: 'ghost', title: 'x', text: 'y' })).status === 404, 'a saved reply needs a title and a text; editing an unknown one is 404');
  ck((await adm('/admin/support/canned/delete', { id: 'c-hello' })).status === 200 && (await adm('/admin/support/canned/delete', { id: 'c-hello' })).status === 404 && (await adm('/admin/support/canned/list')).json.canned.length === 6, 'delete (a default too); unknown is 404');
  for (const c of (await adm('/admin/support/canned/list')).json.canned) await adm('/admin/support/canned/delete', { id: c.id });
  ck((await adm('/admin/support/canned/list')).json.canned.length === 0, 'an empty list stays empty (it does not fall back to the defaults)');
  ck((db.data.auditLog || []).some((e) => e.action === 'Saved a support reply template') && (db.data.auditLog || []).some((e) => e.action === 'Deleted a support reply template'), 'saved-reply changes are audited');

  // ── indexes ─────────────────────────────────────────────────────────────────
  const made = []; const fakeDb = { collection: (c) => ({ createIndex: async (k, o) => { made.push({ c, k, o: o || {} }); } }) };
  await support.ensureIndexes(fakeDb); await require('./i18n-service').ensureIndexes(fakeDb);
  const has = (c, k, o) => made.some((m) => m.c === c && JSON.stringify(m.k) === JSON.stringify(k) && Object.entries(o || {}).every(([a, b]) => m.o[a] === b));
  ck(has('supportThreads', { userId: 1 }, { unique: true }) && has('supportMessages', { at: 1 }, { expireAfterSeconds: 63072000 }) && has('supportMessages', { threadId: 1, _id: -1 }) && has('supportThreads', { sortKey: -1, _id: -1 }), 'indexes: one thread per user (unique), messages expire after 2 years, thread paging, admin list order');
  ck(has('translations', { lang: 1, hash: 1 }, { unique: true }) && has('translationOverrides', { lang: 1, hash: 1 }, { unique: true }) && made.some((m) => m.c === 'translationUsage' && m.o.expireAfterSeconds > 0), 'indexes: translation cache and overrides unique per (lang, hash)');
  ck(support.MESSAGE_TTL_SECONDS === 2 * 365 * 24 * 3600, 'the message TTL is 2 years');

  srv.close(); console.log(bad ? `\n${bad} check(s) failed` : '\nall support chat checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

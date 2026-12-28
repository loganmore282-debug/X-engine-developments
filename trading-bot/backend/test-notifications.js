#!/usr/bin/env node
/** Notifications: storage, de-duplication, muting, paging, live push; what fires them (link, bot, trades, payments, plan notices); routes; admin announcements. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000'; process.env.CREDENTIAL_KEY = 'c6'.repeat(32);
const { makeDb, stubDb, ObjectId } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const http = require('http');
const notifications = require('./notifications'); const { createLink } = require('./broker-link'); const { createVault, generateKey } = require('./vault'); const sweep = require('./subscription-sweep'); const billing = require('./billing');
const { app } = require('./server');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { info() {}, warn() {}, error() {} }; const DAY = 86400000;
const oid = () => String(new ObjectId());
(async () => {
  console.log('— storing, de-duplicating, muting —');
  const pushed = []; let clock = Date.UTC(2026, 3, 1, 10); const live = { publish: (k, e, d) => pushed.push({ k, e, d }) };
  const N = notifications.create({ getDb: () => db, live, now: () => clock, log: quiet });
  const u1 = oid(); const u2 = oid();
  let n = await N.notify(u1, { type: 'trade', title: 'Trade opened: BUY EURUSD', body: '0.1 lots', data: { symbol: 'EURUSD' } });
  const row = await db.collection('notifications').findOne({ userId: u1 });
  ck(n && n.id && n.type === 'trade' && n.readAt === null && row.userId === u1 && row.readAt === null && row.createdAt instanceof Date && row.data.symbol === 'EURUSD', 'a notification is stored with userId, type, title, body, data, createdAt and readAt null');
  ck(pushed.length === 1 && pushed[0].k === 'user:' + u1 && pushed[0].e === 'notification' && pushed[0].d.id === n.id && pushed[0].d.title === 'Trade opened: BUY EURUSD' && pushed[0].d.createdAt === new Date(clock).toISOString(), 'it is pushed live as the event "notification" to user:<id>');
  ck((await N.notify(u1, { type: 'link', title: 'MT5 connected', dedupeKey: 'k1' })) && (await N.notify(u1, { type: 'link', title: 'MT5 connected', dedupeKey: 'k1' })) === null && (await db.collection('notifications').find({ userId: u1, dedupeKey: 'k1' }).toArray()).length === 1, 'the same dedupeKey for the same user is created once');
  ck(await N.notify(u2, { type: 'link', title: 'MT5 connected', dedupeKey: 'k1' }), 'the same key for another user is a different notification');
  ck((await N.notify(u1, { type: 'bogus', title: 'x' })) === null && (await N.notify(u1, { type: 'trade', title: '   ' })) === null && (await N.notify('', { type: 'trade', title: 'x' })) === null, 'an unknown type, an empty title or no user creates nothing');
  const odd = await N.notify(u1, { type: 'bot', title: 'A\u0000B\nC ' + 'x'.repeat(300), body: 'y'.repeat(900), data: { big: 'z'.repeat(5000) } });
  ck(odd.title.length <= 120 && !/[\u0000-\u001f]/.test(odd.title) && odd.body.length <= 500 && odd.data === null, 'text is cleaned and cut; oversized data is dropped');
  ck((await N.setMuted(u1, ['trade'])).ok && (await N.notify(u1, { type: 'trade', title: 'muted one' })) === null && (await N.notify(u1, { type: 'bot', title: 'not muted' })), 'a muted type is not created; other types still are');
  const mutedCount = pushed.length; await N.notify(u1, { type: 'trade', title: 'muted two' }); ck(pushed.length === mutedCount, 'and nothing is pushed live for it');
  for (const t of ['security', 'payment', 'subscription', 'announcement', 'maintenance']) { const r = await N.setMuted(u1, [t]); ck(r.ok === false && r.status === 400, `${t} can never be muted`); }
  ck((await N.setMuted(u1, 'trade')).ok === false && (await N.setMuted(u1, ['trade', 'nonsense'])).ok === false, 'a bad list is refused');
  ck((await N.notify(u2, { type: 'support', title: 'New reply from support', dedupeKey: 'support:1' })) !== null && (await N.setMuted(u2, ['support'])).ok === false, 'support replies (the chat agent\'s type) are accepted and cannot be muted');
  for (const t of ['security', 'payment', 'subscription']) ck(await N.notify(u1, { type: t, title: 'always on ' + t }), `${t} notifications are delivered even when the user muted everything they can`);
  await N.setMuted(u1, ['trade', 'bot', 'link', 'marketing']); ck((await N.mutedOf(u1)).length === 4 && (await N.setMuted(u1, [])).muted.length === 0 && (await N.mutedOf(u1)).length === 0, 'muting can be set and cleared');
  const broken = notifications.create({ getDb: () => ({ collection: () => { throw new Error('db down'); } }), live, log: quiet }); ck((await broken.notify(u1, { type: 'trade', title: 'x' })) === null && (await broken.notifyAll([u1], { type: 'trade', title: 'x' })) === 0, 'a failing database never makes notify throw');

  console.log('— listing, paging, reading —');
  const u3 = oid(); for (let i = 0; i < 25; i += 1) { if (i % 5 === 0) clock += 1000; await N.notify(u3, { type: 'bot', title: 'n' + i }); }   // five rows share each timestamp
  let page = await N.list(u3, { limit: 10 }); const got = page.notifications.map((x) => x.title);
  ck(page.ok && got.length === 10 && page.nextCursor && page.unread === 25 && got[0] === 'n24', 'newest first, 10 per page, a cursor, and the unread count');
  const all = [...got]; let cur = page.nextCursor; while (cur) { page = await N.list(u3, { limit: 10, cursor: cur }); all.push(...page.notifications.map((x) => x.title)); cur = page.nextCursor; }
  ck(all.length === 25 && new Set(all).size === 25 && all[24] === 'n0' && all.every((t, i) => t === 'n' + (24 - i)), 'paging through rows with equal timestamps gives all 25 once, strictly newest first');
  ck((await N.list(u3, { cursor: 'bogus' })).status === 400 && (await N.list(u3, { limit: 500 })).notifications.length === 25, 'a bad cursor is refused; the limit is capped at 100');
  const ids = (await N.list(u3, { limit: 3 })).notifications.map((x) => x.id);
  ck((await N.markRead(u3, { ids })).unread === 22 && (await N.markRead(u3, { ids })).unread === 22, 'marking by id lowers unread (and doing it twice changes nothing)');
  const otherId = (await N.list(u1, { limit: 1 })).notifications[0].id; await N.markRead(u3, { ids: [otherId, 'not-an-id'] }); ck((await N.unreadCount(u1)) > 0 && (await db.collection('notifications').findOne({ _id: new ObjectId(otherId) })).readAt === null, 'ids of someone else\'s notifications (or junk) change nothing');
  ck((await N.markRead(u3, { all: true })).unread === 0 && (await N.list(u3, { limit: 1 })).notifications[0].readAt, 'mark all read');

  console.log('— announcements to many (batch) —');
  const many = Array.from({ length: 2500 }, () => oid()); await N.setMuted(many[0], ['marketing']);
  ck((await N.notifyAll(many, { type: 'marketing', title: 'Promo', dedupeKey: 'ann:1' })) === 2499, 'a batch of 2500 users, one of them muted marketing: 2499 created');
  ck((await N.notifyAll(many, { type: 'marketing', title: 'Promo', dedupeKey: 'ann:1' })) === 0 && (await db.collection('notifications').find({ dedupeKey: 'ann:1' }).toArray()).length === 2499, 'running the same batch again creates nobody twice');
  ck((await N.notifyAll(many.slice(0, 3), { type: 'maintenance', title: 'Maintenance tonight' })) === 3, 'maintenance cannot be muted');

  console.log('— what the link tells the user —');
  const notes = []; const mem = notifications.create({ getDb: () => db, live: { publish() {} }, now: () => clock, log: quiet });
  let behaviour = 'ok'; const alive = new Set();
  const connector = {
    async connect(c) { if (behaviour === 'badpw') throw new Error('Authentication failed: invalid account'); if (behaviour === 'down') throw new Error('ECONNRESET'); alive.add('acc1'); return { accountId: 'acc1', info: { balance: 1000, equity: 1000, freeMargin: 990, currency: 'USD', leverage: 500, accountType: 'demo', server: c.server }, symbols: [{ symbol: 'XAUUSDm', contractSize: 100 }] }; },
    async isConnected(id) { return alive.has(id); },
    async reconnect(id) { if (behaviour === 'down') throw new Error('ECONNRESET'); if (behaviour === 'badpw') throw new Error('Authentication failed: invalid account'); alive.add(id); return { accountId: id, info: { balance: 1000, equity: 1000, freeMargin: 990, currency: 'USD', leverage: 500, accountType: 'demo' }, symbols: [{ symbol: 'XAUUSDm', contractSize: 100 }] }; },
    async remove() {}, async disconnect() {},
  };
  const link = createLink({ getDb: () => db, connector, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({ storeBrokerPassword: true }), symbolNames: async () => ['XAUUSD'], now: () => clock, publish: () => {}, log: quiet, notify: async (uid, p) => { notes.push({ uid, ...p }); await mem.notify(uid, p); } });
  const U = oid(); const titles = () => notes.map((x) => x.title);
  await link.connect(U, { login: '12345678', password: 'SecretPw#1', server: 'S' }); ck(titles().join('|') === 'MT5 connected', 'linking: "MT5 connected" once');
  await link.startBot(U, { subscribed: true }); ck(titles().includes('Bot started') && (await db.collection('equitySnapshots').find({ userId: U }).toArray()).length === 1, 'starting the bot: "Bot started" and one equity snapshot');
  await link.startBot(U, { subscribed: true }); ck(titles().filter((t) => t === 'Bot started').length === 1, 'starting an already running bot says nothing more');
  const snapsOf = async () => (await db.collection('equitySnapshots').find({ userId: U }).toArray()).length;
  await link.updateInfo(U, { balance: 1001, equity: 1002, margin: 0, freeMargin: 1002 }); await link.updateInfo(U, { balance: 1001, equity: 1003, margin: 0, freeMargin: 1003 });
  ck(await snapsOf() === 1, 'refreshing the figures within 15 minutes adds no equity snapshot (start of the bot wrote one)');
  clock += 16 * 60000; await link.updateInfo(U, { balance: 1001, equity: 1004, margin: 0, freeMargin: 1004 }); await link.updateInfo(U, { balance: 1001, equity: 1005, margin: 0, freeMargin: 1005 });
  ck(await snapsOf() === 2 && (await db.collection('equitySnapshots').find({ userId: U }).toArray()).pop().equity === 1004, 'after 15 minutes the next refresh writes one (equity 1004), and only one');
  notes.length = 0; alive.delete('acc1'); behaviour = 'down'; await link.tick();
  ck(titles().join('|') === 'MT5 connection lost', 'a dropped link: "MT5 connection lost" once');
  for (let i = 0; i < 10; i += 1) { clock += 700000; await link.tick(); }
  ck(titles().join('|') === 'MT5 connection lost', 'ten failed reconnect attempts after that: nothing more (only on a CHANGE of state, never every retry)');
  behaviour = 'ok'; clock += 700000; await link.tick(); ck(titles().join('|') === 'MT5 connection lost|MT5 reconnected', 'when it is back: "MT5 reconnected" once');
  notes.length = 0; alive.delete('acc1'); clock += 11 * 60000; await link.tick(); await link.tick(); clock += 700000; await link.tick();
  ck(titles().filter((t) => t === 'MT5 connection lost').length === 1 && titles().filter((t) => /reconnected/.test(t)).length === 1, 'a link that keeps flapping tells the user at most once per state per 10 minutes');
  notes.length = 0; behaviour = 'badpw'; alive.delete('acc1'); clock += 11 * 60000; await link.tick(); clock += 1000; await link.tick();
  ck(titles().some((t) => /^MT5 link problem: Invalid MT5 password/.test(t)) && titles().some((t) => /^Bot stopped: Invalid MT5 password/.test(t)), 'a wrong password: a link-problem notice and "Bot stopped" (the bot was running)');
  const nn = notes.length; clock += 3600000; await link.tick(); ck(notes.length === nn, 'and no repeat while it stays in that state');
  behaviour = 'ok'; notes.length = 0; await link.connect(U, { login: '12345678', password: 'SecretPw#1', server: 'S' }); await link.startBot(U, { subscribed: true }); notes.length = 0;
  await link.stopBot(U, 'user'); ck(titles().join('|') === 'Bot stopped', 'the user stops the bot: "Bot stopped"');
  await link.stopBot(U, 'user'); ck(notes.length === 1, 'stopping a stopped bot says nothing');
  await link.startBot(U, { subscribed: true }); notes.length = 0; await link.stopBot(U, 'subscription_expired'); ck(/plan ended/.test(titles()[0]), 'stopped because the plan ended says so');
  await link.startBot(U, { subscribed: true }); notes.length = 0; await link.disconnect(U); ck(titles().join('|') === 'MT5 disconnected', 'disconnecting: "MT5 disconnected"');
  const noNotifier = createLink({ getDb: () => db, connector, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({}), symbolNames: async () => ['XAUUSD'], now: () => clock, publish: () => {}, log: quiet });
  ck((await noNotifier.connect(oid(), { login: '12345678', password: 'x1', server: 'S' })).ok, 'a link built without a notifier works as before');
  const thrower = createLink({ getDb: () => db, connector, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({}), symbolNames: async () => ['XAUUSD'], now: () => clock, publish: () => {}, log: quiet, notify: async () => { throw new Error('bell broke'); } });
  ck((await thrower.connect(oid(), { login: '12345678', password: 'x1', server: 'S' })).ok, 'a notifier that throws cannot break linking');

  console.log('— plan notices (subscription sweep) —');
  const bu = new ObjectId(); const base = Date.UTC(2026, 5, 1, 12); const sNotes = []; const sn = async (uid, p) => { sNotes.push({ uid, ...p }); await mem.notify(uid, p); };
  await db.collection('users').insertOne({ _id: bu, name: 'Plan Person', subscriptionUntil: new Date(base + 6.5 * DAY) });
  await db.collection('brokerAccounts').insertOne({ userId: String(bu), botRunning: true, status: 'connected' });
  const run = async (t) => sweep.sweep({ getDb: () => db, now: () => t, publish: () => {}, notify: sn });
  await run(base); ck(sNotes.length === 1 && sNotes[0].type === 'subscription' && /ends in 7 days/.test(sNotes[0].title) && /^sub_expiring_7:/.test(sNotes[0].dedupeKey), '6.5 days before the end: the 7-day notice');
  await run(base + 1000); await run(base + 60000); ck(sNotes.length === 1, 'running the sweep again (every minute) does not repeat it');
  await run(base + 3.6 * DAY); ck(sNotes.length === 2 && /in 3 days/.test(sNotes[1].title), 'under 3 days left: the 3-day notice, once');
  await run(base + 5.6 * DAY); ck(sNotes.length === 3 && /within a day/.test(sNotes[2].title), 'under 1 day left: the 1-day notice, once');
  await run(base + 5.7 * DAY); ck(sNotes.length === 3, 'and nothing more');
  await run(base + 6.6 * DAY); ck(sNotes.some((x) => /plan has ended/.test(x.title)) && sNotes.some((x) => /^Bot stopped: your plan ended/.test(x.title)) && sNotes.length === 5, 'when it ends: "Your plan has ended" and "Bot stopped: your plan ended", once each');
  await run(base + 6.7 * DAY); ck(sNotes.length === 5, 'and not again');
  await db.collection('users').updateOne({ _id: bu }, { $set: { subscriptionUntil: new Date(base + 6.7 * DAY + 5 * DAY) }, $unset: { subscriptionExpiredAt: '' } }); await run(base + 6.7 * DAY + 1000);
  ck(sNotes.length === 6 && /ends in 7 days/.test(sNotes[5].title), 'a renewal starts a new round of notices');
  const all2 = await db.collection('notifications').find({ userId: String(bu) }).toArray(); ck(all2.length === 6 && all2.every((x) => x.type === 'subscription' || x.type === 'bot'), 'they are stored for the user (types subscription and bot)');

  console.log('— payments —');
  const pn = []; billing.setNotifier(async (uid, p) => { pn.push({ uid, ...p }); await mem.notify(uid, p); });
  const pu = oid(); const pid = new ObjectId();
  billing.announcePayment({ _id: pid, userId: pu, status: 'paid', planName: 'Yearly', method: 'crypto' }); billing.announcePayment({ _id: pid, userId: pu, status: 'paid', planName: 'Yearly' });
  await new Promise((r) => setTimeout(r, 50));
  ck(pn.length === 2 && pn[0].type === 'payment' && pn[0].title === 'Payment confirmed' && pn[0].dedupeKey === 'payment_paid:' + pid && (await db.collection('notifications').find({ userId: pu }).toArray()).length === 1, 'a confirmed payment tells the user (announced twice, stored once)');
  const rid = new ObjectId(); billing.announcePayment({ _id: rid, userId: pu, status: 'pending', needsReview: true, verifyNote: 'The amount does not match.' }); await new Promise((r) => setTimeout(r, 50));
  ck(pn.some((x) => x.title === 'Your payment needs a look' && /does not match/.test(x.body)), 'a payment held for review: "Your payment needs a look"');
  billing.announcePayment({ _id: new ObjectId(), userId: pu, status: 'pending', needsReview: false }); billing.announcePayment({ _id: new ObjectId(), userId: pu, status: 'failed' }); await new Promise((r) => setTimeout(r, 50));
  ck(pn.length === 3, 'a pending or failed payment sends no bell');
  billing.setNotifier(null);

  console.log('— the routes —');
  const srv = app.listen(0); const port = srv.address().port;
  const call = (method, path, body, token) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = { message: b }; } resolve({ status: res.statusCode, json: j, raw: b }); }); }); r.write(d); r.end(); });
  const A = (await call('POST', '/admin/login', { key: process.env.ADMIN_KEY })).json.token;
  const reg = async (name, phone) => { const r = await call('POST', '/auth/register', { name, phone, password: 'secret1', acceptRisk: true }); return { token: r.json.token, id: r.json.user.id }; };
  const P = await reg('Bell One', '0704002001'); const Q = await reg('Bell Two', '0704002002');
  ck((await call('GET', '/notifications')).status === 401 && (await call('POST', '/notifications/read', { all: true })).status === 401 && (await call('POST', '/notifications/prefs', { muted: [] })).status === 401, 'every user route needs a sign-in');
  for (let i = 0; i < 4; i += 1) await db.collection('notifications').insertOne({ userId: P.id, type: 'bot', title: 'B' + i, body: '', data: null, createdAt: new Date(Date.now() + i), readAt: null });
  await db.collection('notifications').insertOne({ userId: Q.id, type: 'bot', title: 'QQ', body: '', data: null, createdAt: new Date(), readAt: null });
  let r = await call('GET', '/notifications?limit=3', null, P.token);
  ck(r.status === 200 && r.json.status === 'success' && r.json.notifications.length === 3 && r.json.notifications[0].title === 'B3' && r.json.unread === 4 && r.json.nextCursor && !r.raw.includes('userId') && !r.raw.includes('QQ'), 'GET /notifications: own rows only, newest first, unread count, cursor, no internal ids');
  r = await call('GET', '/notifications?limit=3&cursor=' + encodeURIComponent(r.json.nextCursor), null, P.token); ck(r.json.notifications.length === 1 && r.json.nextCursor === null, 'the next page');
  ck((await call('GET', '/notifications/unread-count', null, P.token)).json.unread === 4 && (await call('GET', '/notifications/unread-count', null, Q.token)).json.unread === 1, 'unread count per user');
  const firstId = (await call('GET', '/notifications?limit=1', null, P.token)).json.notifications[0].id;
  ck((await call('POST', '/notifications/read', { ids: [firstId] }, P.token)).json.unread === 3, 'POST /notifications/read with ids');
  ck((await call('POST', '/notifications/read', { ids: [firstId] }, Q.token)).json.unread === 1, 'someone else cannot mark it');
  ck((await call('POST', '/notifications/read', {}, P.token)).status === 400, 'neither ids nor all: refused');
  ck((await call('POST', '/notifications/read', { all: true }, P.token)).json.unread === 0, 'POST /notifications/read all');
  r = await call('POST', '/notifications/prefs', { muted: ['trade', 'bot'] }, P.token); ck(r.status === 200 && r.json.muted.join() === 'trade,bot' && r.json.mutable.join() === 'trade,bot,link,marketing' && r.json.alwaysOn.includes('security'), 'POST /notifications/prefs saves what is muted');
  ck((await call('GET', '/notifications/prefs', null, P.token)).json.muted.join() === 'trade,bot', 'GET /notifications/prefs reads it back');
  r = await call('POST', '/notifications/prefs', { muted: ['security'] }, P.token); ck(r.status === 400 && /cannot be muted/.test(r.json.message), 'security cannot be muted through the route either');

  console.log('— admin announcements —');
  ck((await call('POST', '/admin/announcements', { title: 'Hi' })).status === 401, 'admin only');
  ck((await call('POST', '/admin/announcements', { title: '', body: 'x' }, A)).status === 400 && (await call('POST', '/admin/announcements', { title: 'x', body: 'y'.repeat(501) }, A)).status === 400 && (await call('POST', '/admin/announcements', { title: 'x', type: 'weird' }, A)).status === 400 && (await call('POST', '/admin/announcements', { title: 'x', userId: oid() }, A)).status === 404, 'bad input is refused');
  r = await call('POST', '/admin/announcements', { title: 'Hello all', body: 'A short note.' }, A);
  const nUsers = await db.collection('users').countDocuments({});
  ck(r.status === 200 && r.json.sent === nUsers && r.json.capped === false && r.json.nextAfterId === null && r.json.announcementId, `to every active user (${nUsers} here)`);
  const pn1 = (await call('GET', '/notifications?limit=1', null, Q.token)).json.notifications[0]; ck(pn1.type === 'announcement' && pn1.title === 'Hello all' && pn1.data.announcementId === r.json.announcementId, 'it shows up in their bell as an announcement');
  r = await call('POST', '/admin/announcements', { title: 'Only you', body: 'x', userId: Q.id, type: 'maintenance' }, A); ck(r.json.sent === 1 && (await call('GET', '/notifications/unread-count', null, Q.token)).json.unread === 3 && (await call('GET', '/notifications/unread-count', null, P.token)).json.unread === 1, 'to one user only (maintenance type)');
  await call('POST', '/admin/users/status', { id: Q.id, status: 'banned' }, A); r = await call('POST', '/admin/announcements', { title: 'Banned skip', body: '' }, A); ck(r.json.sent === nUsers - 1, 'suspended users are skipped');
  await call('POST', '/admin/users/status', { id: Q.id, status: 'active' }, A);
  const liveSeen = []; const realPublish = require('./live').publish; require('./live').publish = (k, e, d) => { liveSeen.push({ k, e }); return realPublish(k, e, d); };
  await call('POST', '/admin/announcements', { title: 'Live check', body: '' }, A); require('./live').publish = realPublish;
  ck(liveSeen.some((x) => x.k === 'user:' + P.id && x.e === 'notification'), 'announcements are pushed live too');
  const aud = (await call('POST', '/admin/activity', {}, A)).json.events; ck(aud.some((e) => e.action === 'Sent an announcement' && e.detail.title === 'Hello all' && e.detail.sent === nUsers), 'every announcement is in the admin activity log');
  const lst = await call('POST', '/admin/announcements/list', {}, A); ck(lst.json.total === 4 && lst.json.announcements[0].title === 'Live check' && lst.json.announcements.find((x) => x.title === 'Hello all').recipients === nUsers, 'POST /admin/announcements/list: newest first with the number of recipients');
  // the cap: 20 000 users per call
  for (let i = 0; i < 20003; i += 1) await db.collection('users').insertOne({ name: 'Bulk' + i, phone: '7' + i, status: 'active' });
  r = await call('POST', '/admin/announcements', { title: 'Big one', body: '' }, A);
  const total = await db.collection('users').countDocuments({ status: { $ne: 'banned' } });
  ck(r.json.sent === 20000 && r.json.capped === true && r.json.nextAfterId, 'more than 20 000 users: one call sends 20 000 and says where to continue');
  const r2 = await call('POST', '/admin/announcements', { title: 'Big one', body: '', announcementId: r.json.announcementId, afterId: r.json.nextAfterId }, A);
  ck(r2.json.sent === total - 20000 && r2.json.capped === false, 'the next call (announcementId + afterId) sends the rest');
  const r3 = await call('POST', '/admin/announcements', { title: 'Big one', body: '', announcementId: r.json.announcementId, afterId: r.json.nextAfterId }, A); ck(r3.json.sent === 0, 'and repeating it sends nobody twice');

  srv.close(); console.log(bad ? `\n${bad} check(s) failed` : '\nall notification checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

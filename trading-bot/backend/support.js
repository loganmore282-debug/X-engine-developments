// Live support chat between a user and the admin: one conversation ("thread") per user, plain-text messages, real-time events.
// Routes live in routes-support.js; this file holds the rules. See API-SUPPORT.md for every field.
//
// Collections
//   supportThreads  { userId (string, UNIQUE: one thread per user, it flips between open and closed), status 'open'|'closed', createdAt, lastMessageAt, lastFrom 'user'|'admin',
//                     userUnread, adminUnread (counters of messages the other side has not read), subject?, lastPreview (first 120 characters), sortKey (see below), closedAt? }
//   supportMessages { threadId (string), userId, from 'user'|'admin', text (plain text, <= 2000 characters), at, readAt|null }  (TTL: 2 years after `at`)
// sortKey is what the admin list sorts by ("unread first, then newest" in ONE sortable number): UNREAD_BASE + lastMessageAt(ms) while the admin has unread messages, else lastMessageAt(ms).
'use strict';

const MAX_TEXT = 2000;
const PAGE = 50;
const UNREAD_BASE = 1e13;                 // larger than any epoch-milliseconds value for thousands of years, and still exact in a double
const DUPLICATE_MS = 3000;                // the same text twice within 3 s is ignored (a double tap)
const PER_MINUTE = 20, PER_DAY = 300;     // messages per user
const TYPING_GAP_MS = 2000;
const MESSAGE_TTL_SECONDS = 2 * 365 * 24 * 3600;

// Control characters and invisible direction tricks are removed; newlines and tabs stay. Zero-width joiners stay (Hindi and emoji need them).
const STRIP = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffc]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
function cleanText(v, max = MAX_TEXT) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\r\n?/g, '\n').replace(STRIP, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  if (Array.from(s).length > max) return { tooLong: true };
  return s;
}
const oneLine = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// ── what the help page says until the admin edits it (no promise of profit anywhere) ───────────────────────────────────────
const DEFAULT_FAQ = [
  { q: 'What does the activation fee pay for?', a: 'It pays for access to the software for the period shown on your plan. It is not an investment, and it does not promise any result.' },
  { q: 'Does the bot guarantee a profit?', a: 'No. Trading with leverage can lose money, including everything in your trading account. The bot follows fixed rules and can lose, especially around news, in fast markets and over weekend gaps. Start on a demo account and only trade money you can afford to lose.' },
  { q: 'Which account do I link?', a: 'A MetaTrader 5 (MT5) account from your broker. We recommend a DEMO account first. You need the account login number, the broker server name and the account password.' },
  { q: 'Does the platform hold my money?', a: 'No. Your money stays with your broker. The bot only places and manages trades on the account you linked. It cannot withdraw money from it.' },
  { q: 'Can I stop the bot at any time?', a: 'Yes. Press Stop on the Bot page. Trades that are already open stay open and keep the stop-loss and take-profit that were set at your broker, so close them yourself in MT5 if you want them closed. Scalping on a demo without limits has no stop-loss: its open trades are closed when you press Stop.' },
  { q: 'What happens when my plan ends?', a: 'The bot is switched off and opens no new trades. Trades that are already open keep their stop-loss and take-profit at your broker. Renew your plan and press Start to continue.' },
  { q: 'How do I pay?', a: 'Open the Plan page, choose the coin and the network, send exactly the amount shown to the address shown, then paste the transaction ID (txid) into the box. The payment is confirmed automatically after enough network confirmations.' },
  { q: 'Which coins and networks can I use?', a: 'Only the coins and networks shown on the Plan page. A payment sent on a different network, to a different address or with a different amount cannot be matched automatically and needs a manual check by support.' },
  { q: 'Why did the bot pause around news?', a: 'To reduce risk, it does not open new trades shortly before and after high-impact news events for the currencies involved. It continues by itself afterwards.' },
  { q: 'How do I reach a person?', a: 'Write to us in this chat. Never send your passwords: support will never ask for your trading password.' },
];
const DEFAULT_TROUBLESHOOTING = [
  { title: 'I cannot connect my MT5 account', steps: [
    'Open the MetaTrader 5 app or website and make sure you can sign in there with the same login, password and server.',
    'Type the login number only (digits, no spaces).',
    'Copy the server name exactly as MT5 shows it (for example Broker-Demo or Broker-Real3).',
    'Use your TRADING password, not the investor (read-only) password.',
    'Press Connect once and wait up to one minute. Several wrong attempts in a row can make the broker pause your logins for a while.',
  ] },
  { title: 'The server name is wrong or not found', steps: [
    'In MT5 open File, then Open an Account, and search for your broker to see its exact server names.',
    'Demo and real accounts use different servers. Check which type of account you have.',
    'Copy the name with the same capital letters, dashes and numbers. Do not add spaces.',
  ] },
  { title: 'Investor password or trading password?', steps: [
    'The investor password only lets you look at an account. It cannot place trades, so the bot cannot work with it.',
    'The trading (master) password is the one you use to place trades in MT5.',
    'If you forgot the trading password, reset it in your broker\'s client area, then connect again with the new one.',
  ] },
  { title: 'It says "Login paused" or too many attempts', steps: [
    'Your broker (or the connection service) paused logins after several wrong tries. Do not keep pressing Connect.',
    'Wait one hour, and meanwhile check the login, server and trading password by signing in to MT5 yourself.',
    'Then connect again once with the correct details.',
    'If it is still paused after an hour, write to us in this chat and tell us the time of your last attempt.',
  ] },
  { title: 'The bot is on but is not trading', steps: [
    'News pause: no new trades are opened shortly before and after high-impact news. The Bot page says "Paused due to High-Impact News" when this is the reason.',
    'Engine off: the trading engine may be switched off by the platform for now. The Bot page shows a note when it is off.',
    'Demo only: real accounts may not be open yet. Link a demo account to run the bot.',
    'The market may be closed (weekends) or outside the trading hours the bot uses.',
    'Your plan may have ended, or the MT5 link may be reconnecting. Check the Plan and MT5 pages.',
    'The risk limits may refuse a trade: with a small balance even the smallest lot can risk more than your risk setting allows. Under 1,000 dollars you can switch on small account trades in Bot settings. The activity feed explains each refusal in plain words.',
    'No trade is also a normal result: the bot only trades when its rules are met.',
  ] },
  { title: 'My payment is not confirmed', steps: [
    'Check that you sent the exact amount shown (including the cents), on the exact network shown, to the exact address shown.',
    'Paste the transaction ID (txid) of YOUR transfer into the payment box and press Check.',
    'Wait for the network confirmations. Tron and BNB Smart Chain take a few minutes, Bitcoin can take an hour or more.',
    'If you sent a different amount or used another network, write to us in this chat with the txid so we can check it by hand.',
  ] },
  { title: 'My plan expired', steps: [
    'When a plan ends the bot is switched off and opens no new trades. Open trades keep their stop-loss and take-profit at your broker.',
    'Open the Plan page and pay again. The new days are added to the end of your plan.',
    'After the payment is confirmed, press Start on the Bot page.',
  ] },
];
const DEFAULT_CANNED = [
  { id: 'c-hello', title: 'Greeting', text: 'Hello, thank you for writing to us. How can we help you today?' },
  { id: 'c-details', title: 'Ask for details', text: 'Please tell us exactly what you see on the screen (the message or the page) and what you did just before it. A screenshot description is welcome. Please do not send any password.' },
  { id: 'c-investor', title: 'Investor password', text: 'The investor password only allows viewing an account, so the bot cannot trade with it. Please connect with your TRADING password (the one you use to place trades in MT5). You can reset it in your broker\'s client area.' },
  { id: 'c-payment', title: 'Payment check', text: 'Please send us the transaction ID (txid) of your payment, the coin and the network you used. We will check it and confirm here.' },
  { id: 'c-notrading', title: 'Bot not trading', text: 'The bot only opens a trade when all of its rules are met, so quiet periods are normal. It also pauses around high-impact news and when the market is closed. The Bot page shows the reason for the last decision of each pair. If it says everything is fine and you still have a question, tell us the pair and the time and we will look.' },
  { id: 'c-thanks', title: 'Closing', text: 'Glad we could help. If anything else comes up, just write here again.' },
];

// ── validation of the admin-editable lists (used by settings.js) ───────────────────────────────────────────────────────────
const plain = (v, max) => { const s = cleanText(String(v == null ? '' : v), max); return typeof s === 'string' ? s : null; };
function cleanFaq(input) {
  if (!Array.isArray(input)) return { ok: false, message: 'The FAQ must be a list of questions and answers.' };
  if (input.length > 50) return { ok: false, message: 'The FAQ can have at most 50 entries.' };
  const out = [];
  for (const it of input) {
    const q = plain(it && it.q, 200), a = plain(it && it.a, 2000);
    if (!q || !a) return { ok: false, message: 'Every FAQ entry needs a question (up to 200 characters) and an answer (up to 2000 characters).' };
    out.push({ q, a });
  }
  return { ok: true, value: out };
}
function cleanTroubleshooting(input) {
  if (!Array.isArray(input)) return { ok: false, message: 'The troubleshooting guides must be a list.' };
  if (input.length > 30) return { ok: false, message: 'There can be at most 30 troubleshooting guides.' };
  const out = [];
  for (const it of input) {
    const title = plain(it && it.title, 120);
    const steps = it && Array.isArray(it.steps) ? it.steps.map((s) => plain(s, 600)) : null;
    if (!title || !steps || !steps.length || steps.length > 15 || steps.some((s) => !s)) return { ok: false, message: 'Every guide needs a title (up to 120 characters) and 1 to 15 steps (up to 600 characters each).' };
    out.push({ title, steps });
  }
  return { ok: true, value: out };
}
function cleanCanned(input) {
  if (!Array.isArray(input)) return { ok: false, message: 'The saved replies must be a list.' };
  if (input.length > 50) return { ok: false, message: 'There can be at most 50 saved replies.' };
  const out = []; const seen = new Set();
  for (const it of input) {
    const title = plain(it && it.title, 60), text = plain(it && it.text, MAX_TEXT);
    const id = String((it && it.id) || '');
    if (!title || !text || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || seen.has(id)) return { ok: false, message: 'Every saved reply needs a different id, a title (up to 60 characters) and a text (up to 2000 characters).' };
    seen.add(id); out.push({ id, title, text });
  }
  return { ok: true, value: out };
}
const helpOf = (s) => ({
  faq: Array.isArray(s.supportFaq) ? s.supportFaq : DEFAULT_FAQ,
  troubleshooting: Array.isArray(s.supportTroubleshooting) ? s.supportTroubleshooting : DEFAULT_TROUBLESHOOTING,
  contact: { telegram: s.supportTelegram || '', community: s.whatsappCommunity || '', email: s.supportEmail || '', phone: s.supportPhone || '', hours: s.supportHours || '' },
});
const cannedOf = (s) => (Array.isArray(s.supportCanned) ? s.supportCanned : DEFAULT_CANNED);

async function ensureIndexes(db) {
  await db.collection('supportThreads').createIndex({ userId: 1 }, { unique: true });
  await db.collection('supportThreads').createIndex({ sortKey: -1, _id: -1 });
  await db.collection('supportThreads').createIndex({ status: 1, sortKey: -1, _id: -1 });
  await db.collection('supportThreads').createIndex({ adminUnread: 1 });
  await db.collection('supportMessages').createIndex({ threadId: 1, _id: -1 });
  await db.collection('supportMessages').createIndex({ threadId: 1, from: 1, readAt: 1 });
  await db.collection('supportMessages').createIndex({ userId: 1, from: 1, at: -1 });
  await db.collection('supportMessages').createIndex({ at: 1 }, { expireAfterSeconds: MESSAGE_TTL_SECONDS });
}

function createSupport({ getDb, live, notifier, getSettings, saveSettings, billing, toId, now = () => Date.now(), log = console }) {
  const threads = () => getDb().collection('supportThreads');
  const msgs = () => getDb().collection('supportMessages');
  const users = () => getDb().collection('users');
  const sortKeyOf = (lastAt, unread) => (unread > 0 ? UNREAD_BASE : 0) + new Date(lastAt).getTime();

  // One request at a time per user: no double thread, no race between the duplicate check and the insert, a firm rate limit.
  const locks = new Map();
  function withLock(key, fn) {
    const prev = locks.get(key) || Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tail = run.catch(() => {});
    locks.set(key, tail);
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
    return run;
  }

  const pubMsg = (m) => ({ id: String(m._id), from: m.from, text: m.text, at: m.at, readAt: m.readAt || null });
  const userView = (t) => (t ? { id: String(t._id), status: t.status, subject: t.subject || '', createdAt: t.createdAt, lastMessageAt: t.lastMessageAt, lastFrom: t.lastFrom, userUnread: t.userUnread || 0 } : null);
  const adminView = (t) => (t ? { id: String(t._id), userId: t.userId, status: t.status, subject: t.subject || '', createdAt: t.createdAt, lastMessageAt: t.lastMessageAt, lastFrom: t.lastFrom, userUnread: t.userUnread || 0, adminUnread: t.adminUnread || 0, closedAt: t.closedAt || null } : null);
  const toUser = (userId, data) => { try { return live.publish('user:' + userId, 'support', data); } catch (_) { return 0; } };
  const toAdmin = (data) => { try { return live.publish('admin', 'support', data); } catch (_) { return 0; } };

  async function page(thread, before) {
    const q = { threadId: String(thread._id) };
    if (before) q._id = { $lt: before };
    const rows = await (await msgs().find(q).sort({ _id: -1 }).limit(PAGE + 1)).toArray();
    const hasMore = rows.length > PAGE;
    return { messages: rows.slice(0, PAGE).reverse().map(pubMsg), hasMore };
  }

  // Recount unread from the messages themselves (self-correcting if two things happened at once), and refresh the sort key.
  async function recount(thread) {
    const id = String(thread._id);
    const [userUnread, adminUnread] = await Promise.all([msgs().countDocuments({ threadId: id, from: 'admin', readAt: null }), msgs().countDocuments({ threadId: id, from: 'user', readAt: null })]);
    const fresh = await threads().findOne({ _id: thread._id });
    await threads().updateOne({ _id: thread._id }, { $set: { userUnread, adminUnread, sortKey: sortKeyOf(fresh.lastMessageAt, adminUnread) } });
    return threads().findOne({ _id: thread._id });
  }

  // ── user side ─────────────────────────────────────────────────────────────
  async function userThread(userId, before) {
    const thread = await threads().findOne({ userId: String(userId) });
    if (!thread) return { thread: null, messages: [], hasMore: false };
    return { thread: userView(thread), ...(await page(thread, before)) };
  }

  async function userPost(userId, rawText, rawSubject) {
    const user = await users().findOne({ _id: toId(userId) });
    if (!user) return { ok: false, status: 401, message: 'Please sign in again' };
    if (user.status === 'banned') return { ok: false, status: 403, message: 'This account is suspended, so it cannot send messages.' };
    const text = cleanText(rawText);
    if (text === null) return { ok: false, status: 400, message: 'Write a message first.' };
    if (text && text.tooLong) return { ok: false, status: 400, message: `That message is too long. Use at most ${MAX_TEXT} characters.` };
    if (!text) return { ok: false, status: 400, message: 'Write a message first.' };
    return withLock('u:' + userId, async () => {
      const uid = String(userId);
      let thread = await threads().findOne({ userId: uid });
      if (thread) {
        const last = (await (await msgs().find({ threadId: String(thread._id) }).sort({ _id: -1 }).limit(1)).toArray())[0];
        if (last && last.from === 'user' && last.text === text && now() - new Date(last.at).getTime() < DUPLICATE_MS) return { ok: true, duplicate: true, message: pubMsg(last), thread: userView(thread) };
      }
      const t = new Date(now());
      const inMinute = await msgs().countDocuments({ userId: uid, from: 'user', at: { $gt: new Date(t.getTime() - 60 * 1000) } });
      if (inMinute >= PER_MINUTE) return { ok: false, status: 429, message: 'You are sending messages too fast. Please wait a minute.', retryAfter: 60 };
      const inDay = await msgs().countDocuments({ userId: uid, from: 'user', at: { $gt: new Date(t.getTime() - 24 * 3600 * 1000) } });
      if (inDay >= PER_DAY) return { ok: false, status: 429, message: 'You have reached today\'s message limit. Please try again tomorrow, or use the contact details on the help page.', retryAfter: 3600 };
      if (!thread) {
        const subject = rawSubject === undefined ? '' : (plain(rawSubject, 80) || '');
        try { await threads().insertOne({ userId: uid, status: 'open', createdAt: t, lastMessageAt: t, lastFrom: 'user', userUnread: 0, adminUnread: 0, sortKey: t.getTime(), ...(subject ? { subject } : {}) }); }
        catch (e) { if (!e || e.code !== 11000) throw e; /* a racing request made it first */ }
        thread = await threads().findOne({ userId: uid });
      }
      const reopened = thread.status === 'closed';
      const ins = await msgs().insertOne({ threadId: String(thread._id), userId: uid, from: 'user', text, at: t, readAt: null });
      await threads().updateOne({ _id: thread._id }, { $set: { status: 'open', lastMessageAt: t, lastFrom: 'user', lastPreview: oneLine(text, 120), sortKey: UNREAD_BASE + t.getTime() }, $inc: { adminUnread: 1 }, $unset: { closedAt: '' } });
      const fresh = await threads().findOne({ _id: thread._id });
      const message = { id: String(ins.insertedId), from: 'user', text, at: t, readAt: null };
      if (reopened) toAdmin({ kind: 'status', threadId: String(thread._id), userId: uid, status: 'open' });
      toAdmin({ kind: 'message', threadId: String(thread._id), userId: uid, userName: user.name || '', message, thread: adminView(fresh) });
      toUser(uid, { kind: 'message', threadId: String(thread._id), message, thread: userView(fresh) }); // the user's other open tabs and devices
      return { ok: true, message, thread: userView(fresh), reopened };
    });
  }

  async function userRead(userId) {
    const thread = await threads().findOne({ userId: String(userId) });
    if (!thread) return { ok: true, updated: 0 };
    const at = new Date(now());
    const r = await msgs().updateMany({ threadId: String(thread._id), from: 'admin', readAt: null }, { $set: { readAt: at } });
    const fresh = await recount(thread);
    const updated = (r && r.modifiedCount) || 0;
    if (updated) {
      toAdmin({ kind: 'read', threadId: String(thread._id), userId: String(userId), by: 'user', at, thread: adminView(fresh) });
      toUser(String(userId), { kind: 'read', threadId: String(thread._id), by: 'user', at, thread: userView(fresh) }); // other tabs clear their badge
    }
    return { ok: true, updated, thread: userView(fresh) };
  }

  // "is typing" is never stored; each side may send one per 2 seconds.
  const typingAt = new Map();
  function throttled(key) {
    const t = now(); const last = typingAt.get(key) || 0;
    if (t - last < TYPING_GAP_MS) return true;
    if (typingAt.size > 5000) for (const [k, v] of typingAt) if (t - v > 10000) typingAt.delete(k);
    typingAt.set(key, t);
    return false;
  }
  async function userTyping(userId) {
    const user = await users().findOne({ _id: toId(userId) });
    if (!user || user.status === 'banned') return { ok: false, status: 403, message: 'This account cannot send messages.' };
    if (throttled('u:' + userId)) return { ok: true, sent: false };
    const thread = await threads().findOne({ userId: String(userId) });
    toAdmin({ kind: 'typing', threadId: thread ? String(thread._id) : null, userId: String(userId), userName: user.name || '', from: 'user' });
    return { ok: true, sent: true };
  }

  async function help() { return helpOf(await getSettings()); }

  // ── admin side ────────────────────────────────────────────────────────────
  async function userSummary(userId) {
    const u = toId(userId) ? await users().findOne({ _id: toId(userId) }) : null;
    if (!u) return { id: String(userId), name: '(deleted account)', phone: '', deleted: true, subscribed: false, subscriptionUntil: null, banned: false, broker: null, botRunning: false };
    const b = await getDb().collection('brokerAccounts').findOne({ userId: String(userId) });
    return {
      id: String(u._id), name: u.name || '', phone: u.phone || '', deleted: false, banned: u.status === 'banned', createdAt: u.createdAt || null, lastLoginAt: u.lastLoginAt || null,
      subscribed: billing.hasSubscription(u), subscriptionUntil: u.subscriptionUntil || null,
      broker: b ? { status: b.status || 'disconnected', accountType: (b.info || {}).accountType || null, login: b.login || '', server: b.server || '', error: b.error ? b.error.title || '' : '' } : null,
      botRunning: !!(b && b.botRunning),
    };
  }

  async function adminList({ status, q, cursor, limit } = {}) {
    const size = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
    const filter = {};
    if (status === 'open' || status === 'closed') filter.status = status;
    const text = String(q || '').trim().slice(0, 40);
    if (text) {
      const digits = text.replace(/\D/g, '');
      const ors = [{ name: { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }];
      if (digits.length >= 4) ors.push({ phone: { $regex: digits.slice(-9) } });
      const found = await (await users().find({ $or: ors }).limit(500)).toArray();
      filter.userId = { $in: found.map((u) => String(u._id)) };
    }
    if (cursor) {
      const m = /^(\d+):([0-9a-f]{24})$/.exec(String(cursor));
      if (!m) return { ok: false, status: 400, message: 'That page marker is not valid.' };
      filter.$or = [{ sortKey: { $lt: Number(m[1]) } }, { sortKey: Number(m[1]), _id: { $lt: toId(m[2]) } }];
    }
    const rows = await (await threads().find(filter).sort({ sortKey: -1, _id: -1 }).limit(size + 1)).toArray();
    const more = rows.length > size; const page_ = rows.slice(0, size);
    const ids = page_.map((t) => toId(t.userId)).filter(Boolean);
    const us = ids.length ? await (await users().find({ _id: { $in: ids } })).toArray() : [];
    const byId = new Map(us.map((u) => [String(u._id), u]));
    const threadsOut = page_.map((t) => {
      const u = byId.get(t.userId);
      return { ...adminView(t), name: u ? u.name || '' : '(deleted account)', phone: u ? u.phone || '' : '', subscribed: !!u && billing.hasSubscription(u), subscriptionUntil: u ? u.subscriptionUntil || null : null, preview: t.lastPreview || '' };
    });
    const last = page_[page_.length - 1];
    return { ok: true, threads: threadsOut, nextCursor: more && last ? `${last.sortKey}:${String(last._id)}` : null };
  }

  async function adminThread(id, before) {
    const thread = await threads().findOne({ _id: id });
    if (!thread) return { ok: false, status: 404, message: 'Conversation not found' };
    return { ok: true, thread: adminView(thread), user: await userSummary(thread.userId), ...(await page(thread, before)) };
  }

  async function adminReply(id, rawText) {
    const text = cleanText(rawText);
    if (text === null || text === '') return { ok: false, status: 400, message: 'Write a reply first.' };
    if (text.tooLong) return { ok: false, status: 400, message: `That reply is too long. Use at most ${MAX_TEXT} characters.` };
    const thread = await threads().findOne({ _id: id });
    if (!thread) return { ok: false, status: 404, message: 'Conversation not found' };
    if (thread.status !== 'open') return { ok: false, status: 409, message: 'This conversation is closed. Reopen it before replying.' };
    const t = new Date(now());
    const ins = await msgs().insertOne({ threadId: String(thread._id), userId: thread.userId, from: 'admin', text, at: t, readAt: null });
    // Answering means the admin has seen what the user wrote.
    const seen = await msgs().updateMany({ threadId: String(thread._id), from: 'user', readAt: null }, { $set: { readAt: t } });
    await threads().updateOne({ _id: thread._id }, { $set: { lastMessageAt: t, lastFrom: 'admin', lastPreview: oneLine(text, 120), adminUnread: 0, sortKey: t.getTime() }, $inc: { userUnread: 1 } });
    const fresh = await threads().findOne({ _id: thread._id });
    const message = { id: String(ins.insertedId), from: 'admin', text, at: t, readAt: null };
    if (seen && seen.modifiedCount) toUser(thread.userId, { kind: 'read', threadId: String(thread._id), by: 'admin', at: t, thread: userView(fresh) });
    const listeners = toUser(thread.userId, { kind: 'message', threadId: String(thread._id), message, thread: userView(fresh) });
    toAdmin({ kind: 'message', threadId: String(thread._id), userId: thread.userId, message, thread: adminView(fresh) }); // the admin's other tabs
    let notified = false;
    if (!listeners) { // nobody has the site open: tell them in the bell (the notifier may be a stub that returns null)
      try { await Promise.resolve(notifier.notify(thread.userId, { type: 'support', title: 'New reply from support', body: oneLine(text, 140), data: { threadId: String(thread._id), messageId: message.id }, dedupeKey: 'support:' + message.id })); notified = true; }
      catch (e) { log.error('support notification failed:', e && e.message); }
    }
    return { ok: true, message, thread: adminView(fresh), delivered: listeners > 0, notified };
  }

  async function adminRead(id) {
    const thread = await threads().findOne({ _id: id });
    if (!thread) return { ok: false, status: 404, message: 'Conversation not found' };
    const at = new Date(now());
    const r = await msgs().updateMany({ threadId: String(thread._id), from: 'user', readAt: null }, { $set: { readAt: at } });
    const fresh = await recount(thread);
    const updated = (r && r.modifiedCount) || 0;
    if (updated) {
      toUser(thread.userId, { kind: 'read', threadId: String(thread._id), by: 'admin', at, thread: userView(fresh) });
      toAdmin({ kind: 'read', threadId: String(thread._id), userId: thread.userId, by: 'admin', at, thread: adminView(fresh) });
    }
    return { ok: true, updated, thread: adminView(fresh) };
  }

  async function setStatus(id, status) {
    const thread = await threads().findOne({ _id: id });
    if (!thread) return { ok: false, status: 404, message: 'Conversation not found' };
    if (thread.status !== status) {
      await threads().updateOne({ _id: thread._id }, status === 'closed' ? { $set: { status, closedAt: new Date(now()) } } : { $set: { status }, $unset: { closedAt: '' } });
      const fresh = await threads().findOne({ _id: thread._id });
      toUser(thread.userId, { kind: 'status', threadId: String(thread._id), status, thread: userView(fresh) });
      toAdmin({ kind: 'status', threadId: String(thread._id), userId: thread.userId, status, thread: adminView(fresh) });
      return { ok: true, thread: adminView(fresh), changed: true };
    }
    return { ok: true, thread: adminView(thread), changed: false };
  }

  async function adminTyping(id) {
    const thread = await threads().findOne({ _id: id });
    if (!thread) return { ok: false, status: 404, message: 'Conversation not found' };
    if (throttled('a:' + String(id))) return { ok: true, sent: false };
    toUser(thread.userId, { kind: 'typing', threadId: String(thread._id), from: 'admin' });
    return { ok: true, sent: true };
  }

  // Saved replies live in the settings (key supportCanned) so they survive restarts and are shared by every admin.
  async function cannedList() { return cannedOf(await getSettings()); }
  async function cannedSave({ id, title, text }) {
    const list = [...(await cannedList())];
    const cleanId = id ? String(id) : 'c' + require('crypto').randomBytes(5).toString('hex');
    const item = { id: cleanId, title: plain(title, 60), text: plain(text, MAX_TEXT) };
    if (!item.title || !item.text) return { ok: false, status: 400, message: 'A saved reply needs a title and a text.' };
    const i = list.findIndex((c) => c.id === cleanId);
    if (id && i < 0) return { ok: false, status: 404, message: 'That saved reply does not exist.' };
    if (i >= 0) list[i] = item; else list.push(item);
    const r = await saveSettings({ supportCanned: list });
    return r.ok ? { ok: true, canned: item } : { ok: false, status: 400, message: r.message };
  }
  async function cannedDelete(id) {
    const list = await cannedList();
    if (!list.some((c) => c.id === String(id))) return { ok: false, status: 404, message: 'That saved reply does not exist.' };
    const r = await saveSettings({ supportCanned: list.filter((c) => c.id !== String(id)) });
    return r.ok ? { ok: true } : { ok: false, status: 400, message: r.message };
  }

  async function counts() {
    const [supportOpen, supportUnread] = await Promise.all([threads().countDocuments({ status: 'open' }), threads().countDocuments({ adminUnread: { $gt: 0 } })]);
    return { supportOpen, supportUnread };
  }

  return { userThread, userPost, userRead, userTyping, help, adminList, adminThread, adminReply, adminRead, close: (id) => setStatus(id, 'closed'), reopen: (id) => setStatus(id, 'open'), adminTyping, cannedList, cannedSave, cannedDelete, counts };
}

module.exports = {
  createSupport, ensureIndexes, cleanText, cleanFaq, cleanTroubleshooting, cleanCanned, helpOf, cannedOf,
  DEFAULT_FAQ, DEFAULT_TROUBLESHOOTING, DEFAULT_CANNED, MAX_TEXT, PAGE, PER_MINUTE, PER_DAY, DUPLICATE_MS, TYPING_GAP_MS, UNREAD_BASE, MESSAGE_TTL_SECONDS,
};

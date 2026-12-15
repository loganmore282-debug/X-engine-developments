'use strict';
// THE PHONE STORE TELEGRAM BOT. Three jobs, and nothing else (no welcome messages, no menus, no check-in, no drops):
//   1. GROUP MODERATION: links, spam, flood, banned words, "joined / left" lines, warnings, mutes. Group admins and the owner's agents are never touched.
//   2. CUSTOMER SERVICE in the bot's private chat: whatever a member writes there is copied to the agents (their own chats with the bot and/or a staff group) under a
//      ticket; an agent answers by REPLYING to it and the answer is copied back. "/close" (as a reply) ends the ticket, the member can send /end.
//   3. WITHDRAWAL REWARDS in the GROUP (not in the private chat): a member sends the withdrawal ID of a completed withdrawal in the group and the account that made it
//      gets the reward the owner set (once per withdrawal ID, only while the withdrawal is not older than the days the owner set).
// To use the bot a person must be in the GROUP and in the CHANNEL (the owner can switch that off). It reads Telegram with long polling (no webhook, no domain, nothing to
// open on the firewall) and starts only when TELEGRAM_BOT_TOKEN is set AND the owner switched it on in Admin > Telegram bot. The group (and the staff group) is linked from
// the admin panel: it shows a code and the owner sends  /link CODE  in that group. Updates are handled at the same time (one waiting line per chat), so one slow call never
// holds everybody up.
const crypto = require('node:crypto');

const API_BASE = (process.env.NODE_ENV !== 'production' && process.env.PHONESTORE_TELEGRAM_API) || 'https://api.telegram.org';
const POLL_SECS = Number(process.env.PHONESTORE_TELEGRAM_POLL_SECS) || 25;
// Every call to Telegram rides ONE kept-open IPv4 connection pool: no new TLS handshake per message, and no wait on an IPv6 route that goes nowhere.
const nodeHttp = require('http'), nodeHttps = require('https');
const AGENT_S = new nodeHttps.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 64, maxFreeSockets: 16 });
const AGENT_P = new nodeHttp.Agent({ keepAlive: true, keepAliveMsecs: 20000, maxSockets: 64, maxFreeSockets: 16 });
function postJson(url, bodyText, ms) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), https = u.protocol === 'https:', lib = https ? nodeHttps : nodeHttp; let done = false, timer = null;
    const fin = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    const req = lib.request({ protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: 'POST', family: 4, agent: https ? AGENT_S : AGENT_P,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(bodyText) } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => fin(resolve, { status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') })); res.on('error', e => fin(reject, e));
    });
    timer = setTimeout(() => { const e = new Error('Telegram did not answer in time'); fin(reject, e); req.destroy(); }, ms);
    req.on('error', e => fin(reject, e)); req.end(bodyText);
  });
}
const DAY = 24 * 3600 * 1000;
const GIFT_TICK_MS = (process.env.NODE_ENV !== 'production' && Number(process.env.PHONESTORE_TELEGRAM_GIFT_TICK_MS)) || 20000;
const MOD_DEFAULTS = { modEnabled: false, modLinks: true, modSpam: true, modFlood: true, modJoinLeave: true, modWarn: true, floodMax: 5, floodSecs: 10, strikeLimit: 3, muteMinutes: 30, linkAllow: '', bannedWords: '' };
const DEFAULTS = Object.assign({ enabled: false, groupChatId: '', channelChatId: '', requireJoin: true, agentIds: [], staffChatId: '', rewardEnabled: false, rewardAmount: 500, rewardMaxAgeDays: 30, botUsername: '',
  giftEnabled: false, giftTimes: '07:00, 13:00, 19:00', giftMin: 100, giftMax: 500, giftExpireMin: 60, giftToChannel: true, giftToGroup: true, giftToUsers: true, giftText: '', giftPin: true, lastGiftPins: {}, giftPinError: '',
  lastGiftSlot: '', lastGiftAt: 0, lastGiftCode: '', lastGiftInfo: '' }, MOD_DEFAULTS);

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const maskPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 6 ? '+' + d.slice(0, 3) + '****' + d.slice(-3) : '****'; };
// What a withdrawal ID looks like (a letter or two, then the date, the time and four digits). A message that is only such an ID is treated as a reward claim.
// "07:00, 13:00, 19:00" -> [420, 780, 1140] (sorted, no repeats, at most 6); null when something is not a time
const toMin = x => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(x || '').trim()); if (!m) return null; const h = +m[1], mi = +m[2]; return h < 24 && mi < 60 ? h * 60 + mi : null; };
const fmtHM = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function parseTimes(csv) { const out = []; for (const x of String(csv || '').split(/[,;\s]+/)) { if (!x) continue; const m = toMin(x); if (m === null) return null; if (!out.includes(m)) out.push(m); } return out.length > 6 ? null : out.sort((a, b) => a - b); }
// the latest daily time that has already passed today: { slot: "YYYY-MM-DD HH:MM", lateMin } ('' when none yet)
function latestSlot(times, todayKey, localMin) { let best = null; for (const m of times) if (m <= localMin) best = m; return best === null ? null : { slot: todayKey + ' ' + fmtHM(best), lateMin: localMin - best }; }
// when the NEXT gift code goes out: "today at 19:00", or "tomorrow at 07:00" after the last time of the day ('' when nothing is scheduled)
function nextGiftWhen(cfg, localMin) { const times = parseTimes(cfg && cfg.giftTimes); if (!times || !times.length) return ''; const t = times.find(m => m > localMin); return t !== undefined ? 'today at ' + fmtHM(t) : 'tomorrow at ' + fmtHM(times[0]); }
const GIFT_TEXT = '🎁 <b>Gift code!</b>\n\nCode: {code}\nReward: {min} to {max}\nValid for {expires}. Everyone can claim it!\n\nOpen the app, tap Redeem Gift and enter the code.';
const REF_RE = /^(?:id\s*[:#-]?\s*)?([A-Za-z][A-Za-z0-9]{0,14}\d{10,24})$/i;

module.exports = function createBot(ctx) {
  const { app, db, FieldValue, withLock, getSettings, verifyOwner, newStatementId, nowStr, fmtMoney } = ctx, eatNow = ctx.eatNow || (() => new Date(Date.now() + 3 * 3600000));
  const log = ctx.log || console;
  const TOKEN = () => String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const st = { running: false, stop: false, offset: 0, me: null, lastError: '', groupError: '', channelError: '', lastUpdateAt: 0, lastOkAt: 0, polls: 0 };
  let cfgCache = null, cfgAt = 0;

  // ---------- Telegram ----------
  async function tg(method, params, ms) {
    const r = await postJson(API_BASE + '/bot' + TOKEN() + '/' + method, JSON.stringify(params || {}), ms || 12000);
    let j = null; try { j = JSON.parse(r.text); } catch (_) {}
    if (!j || j.ok !== true) { const e = new Error((j && j.description) || ('Telegram answered ' + r.status)); e.code = j && j.error_code; throw e; }
    return j.result;
  }
  const say = (chatId, text, extra) => tg('sendMessage', Object.assign({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }, extra || {})).catch(e => { log.warn && log.warn('Telegram send failed: ' + e.message); return null; });
  const kb = rows => ({ reply_markup: { inline_keyboard: rows } });

  // ---------- the owner's settings (kept in their own document) ----------
  async function config(force) {
    if (!force && cfgCache && Date.now() - cfgAt < 3000) return cfgCache;
    let d = {}; try { const s = await db.collection('botConfig').doc('main').get(); d = s.exists ? s.data() : {}; } catch (_) {}
    cfgCache = Object.assign({}, DEFAULTS, d); cfgAt = Date.now(); return cfgCache;
  }
  const saveConfig = async patch => { await db.collection('botConfig').doc('main').set(patch, { merge: true }); cfgCache = null; return config(true); };
  // where tickets are delivered: the agents' own private chats with the bot (their Telegram user ID is their chat ID) and, if linked, the staff group
  const targetsOf = cfg => { const t = (Array.isArray(cfg.agentIds) ? cfg.agentIds : []).map(String); if (cfg.staffChatId) t.push(String(cfg.staffChatId)); return Array.from(new Set(t)); };
  const chatDoc = id => db.collection('botChats').doc(String(id));
  const getChat = async id => { const s = await chatDoc(id).get(); return s.exists ? s.data() : {}; };
  const putChat = (id, patch) => chatDoc(id).set(Object.assign({ updatedAt: Date.now() }, patch), { merge: true });
  const recent = (arr, ms) => (Array.isArray(arr) ? arr : []).filter(t => Date.now() - t < (ms || DAY));
  async function audit(action, meta) { try { await db.collection('adminAuditLog').add({ actor: 'telegram-bot', role: 'bot', action, meta: meta || {}, ip: null, createdAt: FieldValue.serverTimestamp() }); } catch (_) {} }
  async function ticketNumber() { return withLock('bot:ticketno', async () => { const r = db.collection('botMeta').doc('tickets'), s = await r.get(), n = (s.exists ? Number(s.data().n) || 0 : 0) + 1; await r.set({ n }, { merge: true }); return n; }); }

  // ---------- who may use the bot: people who are in the group AND in the channel ----------
  const joinCache = new Map();
  async function isIn(chatRef, userId, which) {
    let v = true;
    try {
      const m = await tg('getChatMember', { chat_id: chatRef, user_id: userId });
      v = ['creator', 'administrator', 'member'].includes(m.status) || (m.status === 'restricted' && m.is_member !== false);
      st[which + 'Error'] = '';
    } catch (e) { st[which + 'Error'] = e.message; v = true; log.warn && log.warn('Telegram could not check the ' + which + ' (is the bot an admin of it?): ' + e.message); }   // Telegram not answering must never lock everybody out
    return v;
  }
  // { group, channel }: both true when nothing is asked for (the owner switched it off, or nothing is linked yet)
  async function joined(cfg, userId) {
    if (!cfg.requireJoin) return { group: true, channel: true };
    const k = String(userId), c = joinCache.get(k); if (c && Date.now() - c.t < 60 * 1000) return c.v;
    const v = { group: cfg.groupChatId ? await isIn(cfg.groupChatId, userId, 'group') : true, channel: cfg.channelChatId ? await isIn(cfg.channelChatId, userId, 'channel') : true };
    joinCache.set(k, { t: Date.now(), v }); if (joinCache.size > 5000) joinCache.clear(); return v;
  }
  const okJoin = j => j.group && j.channel;
  async function linkOf(key) { try { const u = String((await getSettings())[key] || '').trim(); return /^https:\/\/[^\s]{3,300}$/.test(u) ? u : ''; } catch (_) { return ''; } }
  async function askJoin(chatId, j, extra) {
    const rows = [], g = await linkOf('telegramGroup'), c = await linkOf('telegramChannel');
    if (!j.group && g) rows.push([{ text: 'Join our group', url: g }]);
    if (!j.channel && c) rows.push([{ text: 'Join our channel', url: c }]);
    rows.push([{ text: 'I have joined', callback_data: 'ok:join' }]);
    const what = !j.group && !j.channel ? 'our group and our channel' : !j.group ? 'our group' : 'our channel';
    return say(chatId, 'To use this bot, please join ' + what + ' first, then tap “I have joined”.', Object.assign(kb(rows), extra || {}));
  }

  // ---------- customer service: tickets ----------
  const closeKeys = ticketId => ({ reply_markup: { inline_keyboard: [[{ text: 'Close ticket', callback_data: 'tk:x:' + ticketId }]] } });
  async function openTicket(chatId, from) {
    const cfg = await config(), c = await getChat(chatId), targets = targetsOf(cfg).filter(t => t !== String(chatId));
    if (!targets.length) { await say(chatId, targetsOf(cfg).includes(String(chatId)) ? 'You are one of the agents of this bot, so you cannot open a chat with yourself. To test it, write to the bot from another Telegram account.' : 'Our agents are not connected to this bot yet. Please try again later.'); return null; }
    if (c.ticketId) { const t = await db.collection('botTickets').doc(c.ticketId).get(); if (t.exists && t.data().status === 'open') return t.data(); }
    const no = await ticketNumber(), id = 'T' + no;
    const t = { id, no, chatId: String(chatId), userName: [from && from.first_name, from && from.last_name].filter(Boolean).join(' ').slice(0, 60), username: (from && from.username) || '', status: 'open', openedAt: Date.now(), heads: {} };
    await putChat(chatId, { ticketId: id });
    const text = `<b>Ticket #${no}</b> from ${esc(t.userName || 'a member')}${t.username ? ' (@' + esc(t.username) + ')' : ''}\n<i>Reply to any message of this ticket to answer. Reply /close to end it.</i>`;
    for (const tg_ of targets) { const head = await say(tg_, text, closeKeys(id)); if (head) { t.heads[tg_] = head.message_id; await db.collection('botRelay').doc(tg_ + ':' + head.message_id).set({ ticketId: id, chatId: String(chatId) }); } }
    await db.collection('botTickets').doc(id).set(t);
    if (!Object.keys(t.heads).length) { await db.collection('botTickets').doc(id).update({ status: 'closed', closedAt: Date.now(), closedBy: 'nobody reachable' }); await putChat(chatId, { ticketId: '' }); await say(chatId, 'Our agents cannot be reached right now. Please try again later.'); return null; }
    return t;
  }
  async function toStaff(chatId, msg) {
    const c = await getChat(chatId); if (!c.ticketId) return false;
    const t = await db.collection('botTickets').doc(c.ticketId).get(); if (!t.exists || t.data().status !== 'open') return false;
    const heads = t.data().heads || {}; let sent = 0;
    for (const tg_ of Object.keys(heads)) {
      const copy = await tg('copyMessage', { chat_id: tg_, from_chat_id: chatId, message_id: msg.message_id, reply_to_message_id: heads[tg_], allow_sending_without_reply: true, reply_markup: closeKeys(c.ticketId).reply_markup }).catch(e => { log.warn && log.warn('copy to an agent failed: ' + e.message); return null; });
      if (copy) { sent++; await db.collection('botRelay').doc(tg_ + ':' + copy.message_id).set({ ticketId: c.ticketId, chatId: String(chatId) }); }
    }
    await db.collection('botTickets').doc(c.ticketId).update({ lastUserAt: Date.now() }); return sent > 0;
  }
  async function tellAgents(text, except) { const cfg = await config(); for (const t of targetsOf(cfg)) if (t !== String(except || '')) await say(t, text); }
  async function closeTicket(ticketId, byLabel) {
    const r = db.collection('botTickets').doc(ticketId), s = await r.get(); if (!s.exists || s.data().status !== 'open') return null;
    await r.update({ status: 'closed', closedAt: Date.now(), closedBy: byLabel || '' }); await putChat(s.data().chatId, { ticketId: '' }); return s.data();
  }
  // closing a ticket from anywhere (button, /close as a reply, plain /close, /tickets): the member is told, the buttons disappear, every agent sees who closed it
  async function closeFull(ticketId, who, replyChat) {
    const t = await closeTicket(ticketId, who);
    if (!t) { if (replyChat) await say(replyChat, 'That ticket is already closed.'); return false; }
    await say(t.chatId, 'This conversation was closed by our team. Send us a message any time if you need us again.');
    for (const [tg_, id] of Object.entries(t.heads || {})) tg('editMessageReplyMarkup', { chat_id: tg_, message_id: id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    await tellAgents(`Ticket #${t.no} closed by ${esc(who)}.`); return true;
  }
  async function listTickets(chatId) {
    const open = (await db.collection('botTickets').where('status', '==', 'open').get()).docs.map(d => d.data()).sort((a, b) => a.openedAt - b.openedAt).slice(0, 20);
    if (!open.length) return say(chatId, 'No open tickets.');
    return say(chatId, '<b>Open tickets</b>\n' + open.map(t => `#${t.no} ${esc(t.userName || 'member')}${t.username ? ' (@' + esc(t.username) + ')' : ''}`).join('\n'), { reply_markup: { inline_keyboard: open.map(t => [{ text: 'Close #' + t.no, callback_data: 'tk:x:' + t.id }]) } });
  }
  async function closePlain(msg, who) {   // "/close" without replying to a message of a ticket
    const cfg = await config(); if (!targetsOf(cfg).includes(String(msg.chat.id))) return false;
    const c = await getChat(msg.chat.id);
    if (c.lastTicket) { const t = await db.collection('botTickets').doc(c.lastTicket).get(); if (t.exists && t.data().status === 'open') { await closeFull(c.lastTicket, who, msg.chat.id); return true; } }
    const open = (await db.collection('botTickets').where('status', '==', 'open').get()).docs.map(d => d.data());
    if (open.length === 1) { await closeFull(open[0].id, who, msg.chat.id); return true; }
    if (!open.length) { await say(msg.chat.id, 'No open tickets.'); return true; }
    await say(msg.chat.id, 'There is more than one open ticket. Tap the one to close, or reply /close to that member\'s message.'); await listTickets(msg.chat.id); return true;
  }
  async function fromStaff(msg) {
    const cfg = await config(); if (!targetsOf(cfg).includes(String(msg.chat.id))) return false;
    const rep = msg.reply_to_message; if (!rep) return false;
    const link = await db.collection('botRelay').doc(String(msg.chat.id) + ':' + rep.message_id).get(); if (!link.exists) return false;
    const { ticketId, chatId } = link.data(), t = await db.collection('botTickets').doc(ticketId).get();
    const who = (msg.from && (msg.from.username || msg.from.first_name)) || 'agent';
    if (/^\/close(@\w+)?\b/i.test(msg.text || '')) { await closeFull(ticketId, who, msg.chat.id); return true; }
    await putChat(msg.chat.id, { lastTicket: ticketId });
    if (!t.exists || t.data().status !== 'open') { await say(msg.chat.id, 'That ticket is closed.', { reply_to_message_id: msg.message_id }); return true; }
    await tg('copyMessage', { chat_id: chatId, from_chat_id: msg.chat.id, message_id: msg.message_id }).catch(e => log.warn && log.warn('copy to member failed: ' + e.message));
    await db.collection('botTickets').doc(ticketId).update({ lastAgentAt: Date.now(), lastAgent: who }); return true;
  }

  // ---------- withdrawal reward: the ID is sent in the GROUP ----------
  const tries = new Map();   // Telegram user -> times a withdrawal ID was looked up in the last minute (nobody can hammer the lookup)
  const tsMs = v => (v && v.toMillis ? v.toMillis() : v ? new Date(v).getTime() : 0);
  async function phoneOf(uid) { try { const u = await db.collection('users').doc(uid).get(); return u.exists ? u.data().phone : ''; } catch (_) { return ''; } }
  async function rewardClaim(msg, ref) {
    const chatId = msg.chat.id, u = msg.from || {}, reply = text => say(chatId, text, { reply_to_message_id: msg.message_id, allow_sending_without_reply: true });
    const cfg = await config(true); if (!cfg.rewardEnabled) return false;
    const key = String(u.id), list = recent(tries.get(key), 60000); if (list.length >= 8) return true; list.push(Date.now()); tries.set(key, list); if (tries.size > 5000) tries.clear();
    const j = await joined(cfg, u.id);
    if (!j.channel) return askJoin(chatId, { group: true, channel: false }, { reply_to_message_id: msg.message_id, allow_sending_without_reply: true });
    let snap = { empty: true };
    for (const cand of Array.from(new Set([String(ref), String(ref).toUpperCase(), String(ref).toLowerCase()]))) { snap = await db.collection('withdrawals').where('ref', '==', cand).limit(1).get(); if (!snap.empty) break; }
    if (snap.empty) return reply('We could not find that withdrawal ID. Check it in Withdrawal Records and send it again.');
    const wd = snap.docs[0].data(), wid = snap.docs[0].id, who = maskPhone(await phoneOf(wd.userId));
    if (wd.status !== 'processed') return reply(`<b>${esc(who)}</b> that withdrawal is not completed yet. Send the ID again when it shows Success.`);
    const when = tsMs(wd.processedAt) || tsMs(wd.createdAt) || Date.now();
    if (Date.now() - when > cfg.rewardMaxAgeDays * DAY) return reply(`<b>${esc(who)}</b> that withdrawal is older than ${cfg.rewardMaxAgeDays} days, so it no longer earns a reward.`);
    const out = await withLock('bal:' + wd.userId, async () => {
      const uref = db.collection('users').doc(wd.userId), us = await uref.get(); if (!us.exists || us.data().status === 'banned') return 'refused';
      const first = await db.collection('botRewards').doc(wid).createIfAbsent({ userId: wd.userId, ref: wd.ref, amount: cfg.rewardAmount, at: Date.now(), chatId: String(chatId), tgUser: String(u.id) });
      if (!first) return 'dup';
      await uref.update({ walletBalance: FieldValue.increment(cfg.rewardAmount), totalEarned: FieldValue.increment(cfg.rewardAmount) });
      const { date, time } = nowStr();
      await db.collection('transactions').doc('wreward:' + wid).createIfAbsent({ userId: wd.userId, statementId: newStatementId(), type: 'withdrawal_reward', description: 'Withdrawal reward', amount: cfg.rewardAmount, displayAmount: cfg.rewardAmount, status: 'success', date, time, ref: wd.ref, createdAt: FieldValue.serverTimestamp() });
      return 'ok';
    });
    if (out === 'dup') return reply(`<b>${esc(who)}</b> the reward for that withdrawal was already added.`);
    if (out !== 'ok') return reply('This account cannot receive the reward. Please contact customer service.');
    try { if (ctx.onReward) ctx.onReward(wd.userId, cfg.rewardAmount); } catch (_) {}
    await audit('bot_withdrawal_reward', { userId: wd.userId, ref: wd.ref, amount: cfg.rewardAmount });
    return reply(`<b>${esc(who)}</b> your reward of <b>${esc(fmtMoney(cfg.rewardAmount))}</b> has been added to your account.`);
  }

  // ---------- moderating the GROUP (the bot must be an admin there with "Delete messages", and "Restrict members" for the mutes) ----------
  const exemptCache = new Map(), floodMap = new Map(), dupMap = new Map(), strikeMap = new Map(); let wordsKey = '', wordsRe = [];
  const normText = t => String(t || '').normalize('NFKD').replace(/[̀-ͯ​-‍﻿]/g, '').toLowerCase();
  const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const listOf = txt => Array.from(new Set(String(txt || '').split(/[\n,;]+/).map(x => normText(x).replace(/\s+/g, ' ').trim()).filter(x => x.length >= 2))).slice(0, 300);
  function bannedRegexes(cfg) {
    if (wordsKey !== cfg.bannedWords) { wordsKey = cfg.bannedWords; wordsRe = listOf(cfg.bannedWords).map(w => new RegExp('(^|[^\\p{L}\\p{N}])' + escRe(w).replace(/ /g, '\\s+') + '(?=$|[^\\p{L}\\p{N}])', 'u')); }
    return wordsRe;
  }
  async function isExempt(chatId, userId, cfg) {
    if ((cfg.agentIds || []).map(String).includes(String(userId))) return true;
    const k = chatId + ':' + userId, c = exemptCache.get(k); if (c && Date.now() - c.t < 5 * 60 * 1000) return c.v;
    let v = false; try { const m = await tg('getChatMember', { chat_id: chatId, user_id: userId }); v = m.status === 'creator' || m.status === 'administrator'; } catch (_) {}
    exemptCache.set(k, { t: Date.now(), v }); if (exemptCache.size > 5000) exemptCache.clear(); return v;
  }
  const hostsIn = msg => {
    const text = msg.text || msg.caption || '', ents = msg.entities || msg.caption_entities || [], hosts = [];
    for (const e of ents) { if (e.type === 'text_link' && e.url) { try { hosts.push(new URL(e.url).hostname.toLowerCase()); } catch (_) { hosts.push('?'); } } else if (e.type === 'url') hosts.push(text.slice(e.offset, e.offset + e.length).toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[\/?#:]/)[0]); }
    const re = /(?:https?:\/\/|www\.|t\.me\/|wa\.me\/|bit\.ly\/)[^\s]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|me|ug|co|app|link|xyz|ly|to|gg|info|biz|top|site|online|club|vip|click|cc|tv|ru|in|ke|tz)\b/gi;
    for (const m of text.matchAll(re)) hosts.push(m[0].toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[\/?#:]/)[0]);
    return hosts.map(h => h.replace(/^www\./, ''));
  };
  const allowed = (h, cfg) => { const al = listOf(cfg.linkAllow).map(x => x.replace(/^www\./, '')); return al.some(a => h === a || h.endsWith('.' + a)); };
  const warnTemp = async (chatId, text) => { if (!text) return; const m = await say(chatId, text); if (m) { const t = setTimeout(() => tg('deleteMessage', { chat_id: chatId, message_id: m.message_id }).catch(() => {}), 8000); t.unref && t.unref(); } };
  const del = (chatId, id) => tg('deleteMessage', { chat_id: chatId, message_id: id }).catch(e => { log.warn && log.warn('Telegram could not delete a message (is the bot an admin with Delete messages?): ' + e.message); return null; });
  async function punish(chatId, msg, cfg, reason, extraIds) {
    const u = msg.from || {};
    await del(chatId, msg.message_id); for (const id of extraIds || []) await del(chatId, id);
    const key = chatId + ':' + u.id, strikes = recent((strikeMap.get(key) || []), DAY).concat(Date.now()); strikeMap.set(key, strikes); if (strikeMap.size > 5000) strikeMap.clear();
    let muted = false;
    if (cfg.strikeLimit > 0 && cfg.muteMinutes > 0 && strikes.length >= cfg.strikeLimit) { muted = !!(await tg('restrictChatMember', { chat_id: chatId, user_id: u.id, permissions: { can_send_messages: false }, until_date: Math.floor(Date.now() / 1000) + cfg.muteMinutes * 60 }).catch(e => { log.warn && log.warn('Telegram could not mute (is "Restrict members" allowed?): ' + e.message); return null; })); if (muted) strikeMap.delete(key); }
    if (cfg.modWarn) await warnTemp(chatId, `${esc(u.first_name || 'Member')}, your message was removed: ${esc(reason)}.${muted ? ` You are muted for ${cfg.muteMinutes} minutes.` : ''}`);
    await audit('bot_group_removed', { chat: String(chatId), user: String(u.id || ''), reason }); return true;
  }
  async function moderate(msg) {
    const cfg = await config(); if (!cfg.modEnabled) return false;
    const chatId = msg.chat.id;
    if (msg.new_chat_members || msg.left_chat_member) { if (cfg.modJoinLeave) await del(chatId, msg.message_id); return true; }
    const u = msg.from; if (!u || u.is_bot) return false;
    if (msg.sender_chat && String(msg.sender_chat.id) === String(chatId)) return false;   // an anonymous admin
    if (await isExempt(chatId, u.id, cfg)) return false;
    const text = msg.text || msg.caption || '', norm = normText(text), now = Date.now(), key = chatId + ':' + u.id;
    // flood: more than floodMax messages in floodSecs from one member - the extra ones go (and the member is warned / muted by the strikes)
    if (cfg.modFlood) {
      const list = (floodMap.get(key) || []).filter(x => now - x.t < cfg.floodSecs * 1000); list.push({ t: now, id: msg.message_id }); floodMap.set(key, list); if (floodMap.size > 5000) floodMap.clear();
      if (list.length > cfg.floodMax) { const extra = list.slice(cfg.floodMax, -1).map(x => x.id); floodMap.set(key, list.slice(0, cfg.floodMax)); return punish(chatId, msg, cfg, 'too many messages too fast', extra); }
    }
    if (cfg.modLinks) { const bad = hostsIn(msg).filter(h => !allowed(h, cfg)); if (bad.length) return punish(chatId, msg, cfg, 'links are not allowed here'); }
    const res = bannedRegexes(cfg); if (norm && res.some(r => r.test(norm))) return punish(chatId, msg, cfg, 'a word that is not allowed here');
    if (cfg.modSpam) {
      let why = '';
      if (msg.forward_origin || msg.forward_from || msg.forward_from_chat || msg.forward_date) why = 'forwarded messages are not allowed here';
      else if ((msg.entities || []).filter(e => e.type === 'mention' || e.type === 'text_mention').length > 3) why = 'too many mentions';
      else if (text.length > 1500) why = 'message too long';
      else if (norm.length >= 6) {
        const dk = chatId + '|' + norm, seen = recent(dupMap.get(dk) || [], 60000).concat(now); dupMap.set(dk, seen); if (dupMap.size > 5000) dupMap.clear();
        if (seen.length >= 3) why = 'the same message again and again';
      }
      if (why) return punish(chatId, msg, cfg, why);
    }
    return false;
  }

  // ---------- one update ----------
  async function linkGroup(chat, code) {
    const cfg = await config(true), role = cfg.pairCode && cfg.pairExpires > Date.now() && code && code === cfg.pairCode ? cfg.pairRole : '';
    if (!role) return say(chat.id, 'That link code is not valid, or it expired. Make a new one in the admin panel (Telegram bot tab).');
    await saveConfig({ [role === 'staff' ? 'staffChatId' : 'groupChatId']: String(chat.id), pairCode: '', pairRole: '', pairExpires: 0 }); joinCache.clear();
    return say(chat.id, role === 'staff' ? 'This group is now the <b>staff group</b>: member messages arrive here. Reply to a ticket message to answer the member.' : 'This group is now the <b>members group</b>: it is looked after, and withdrawal IDs sent here earn the reward.');
  }
  async function onMessage(msg) {
    const chat = msg.chat || {}, from = msg.from || {}, text = typeof msg.text === 'string' ? msg.text : '';
    if (chat.type !== 'private') {
      const cfg = await config(), cmd = (text.match(/^\/(\w+)(?:@\w+)?(?:\s+(\S+))?/) || []);
      if (cfg.groupChatId && String(chat.id) === String(cfg.groupChatId)) {
        if (await moderate(msg)) return;   // the members group is looked after
        if (!cmd[1] && !msg.new_chat_members && !msg.left_chat_member && !from.is_bot) { const m = REF_RE.exec(text.trim()); if (m && cfg.rewardEnabled) return rewardClaim(msg, m[1]); }
      }
      // groups: only /link, /chatid and the agent replies
      if (!msg.reply_to_message && cmd[1] === 'close' && (await closePlain(msg, from.username || from.first_name || 'agent'))) return;
      if (cmd[1] === 'tickets' && targetsOf(cfg).includes(String(chat.id))) return listTickets(chat.id);
      if (cmd[1] === 'chatid') return say(chat.id, `This chat's ID: <code>${esc(chat.id)}</code>`);
      if (cmd[1] === 'link') return linkGroup(chat, cmd[2]);
      return fromStaff(msg);
    }
    if (from.is_bot) return;
    if (/^\/myid\b/i.test(text)) return say(chat.id, `Your Telegram ID: <code>${esc(from.id)}</code>`);
    if (msg.reply_to_message && (await fromStaff(msg))) return;   // an agent answering a member in a private chat with the bot
    if (/^\/close(@\w+)?\s*$/i.test(text) && (await closePlain(msg, from.username || from.first_name || 'agent'))) return;
    const cfg = await config();
    if (/^\/tickets(@\w+)?\b/i.test(text) && targetsOf(cfg).includes(String(chat.id))) return listTickets(chat.id);
    if (targetsOf(cfg).includes(String(chat.id)) && !msg.reply_to_message) return;   // an agent writing in their own chat without replying to a ticket: nothing to do
    const c = await getChat(chat.id);
    const recentMsgs = recent(c.flood, 60000); if (recentMsgs.length >= 40) return;
    await putChat(chat.id, { flood: recentMsgs.concat(Date.now()), name: from.first_name || '', username: from.username || '', lastAt: Date.now(), started: true, blocked: false });
    const j = await joined(cfg, from.id); if (!okJoin(j)) return askJoin(chat.id, j);
    if (/^\/end\b/i.test(text)) { if (c.ticketId) { const t = await closeTicket(c.ticketId, 'member'); if (t) await tellAgents(`Ticket #${t.no} was ended by the member.`); } return say(chat.id, 'Conversation ended. Write to us any time.'); }
    if (/^\/(start|help|menu)\b/i.test(text)) return say(chat.id, 'Write your message here and our customer service will answer you.');
    // customer service: everything the member writes goes to the agents (a ticket is opened by the first message)
    if (!c.ticketId || !(await toStaff(chat.id, msg))) {
      const t = await openTicket(chat.id, from); if (!t) return;
      if (await toStaff(chat.id, msg)) await say(chat.id, 'Your message was sent. An agent will reply here.');
    }
  }
  async function onCallback(cb) {
    const data = String(cb.data || ''), chat = cb.message && cb.message.chat, from = cb.from || {};
    tg('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    if (!chat) return;
    if (data.startsWith('tk:x:')) {
      const cfg = await config(); if (!targetsOf(cfg).includes(String(chat.id))) return;
      const ok = await closeFull(data.slice(5), from.username || from.first_name || 'agent', chat.id); if (ok) await putChat(chat.id, { lastTicket: '' }); return;
    }
    if (data === 'ok:join') {
      const cfg = await config(); joinCache.delete(String(from.id)); const j = await joined(cfg, from.id);
      if (!okJoin(j)) return askJoin(chat.id, j);
      return say(chat.id, chat.type === 'private' ? 'Thank you. Write your message here and our customer service will answer you.' : 'Thank you. Send your withdrawal ID again.');
    }
  }
  const lat = { n: 0, avgMs: 0, maxMs: 0, lastMs: 0, slow: 0, lagSec: 0 };
  async function handle(u) {
    const t0 = Date.now(), sent = u.message ? u.message.date : 0;
    try { st.lastUpdateAt = Date.now(); if (sent) lat.lagSec = Math.max(0, Math.round((t0 / 1000 - sent) * 10) / 10); if (u.message) await onMessage(u.message); else if (u.callback_query) await onCallback(u.callback_query); }
    catch (e) { log.error && log.error('Telegram update failed: ' + e.message); }
    const ms = Date.now() - t0; lat.n++; lat.lastMs = ms; lat.avgMs = Math.round(lat.n === 1 ? ms : lat.avgMs * 0.9 + ms * 0.1); if (ms > lat.maxMs) lat.maxMs = ms; if (ms > 2000) { lat.slow++; log.warn && log.warn('Telegram: one update took ' + ms + ' ms'); }
  }
  // Updates are handled AT THE SAME TIME (one waiting line per chat, so one person's messages still keep their order). At most 64 are in the air at once.
  const lanes = new Map(); let inflight = 0;
  const chatKeyOf = u => { const m = u.message || (u.callback_query && u.callback_query.message) || {}; return String((m.chat && m.chat.id) || (u.callback_query && u.callback_query.from && u.callback_query.from.id) || 'x'); };
  function dispatch(u) {
    const key = chatKeyOf(u), prev = lanes.get(key) || Promise.resolve(); inflight++;
    const run = prev.then(() => handle(u)).catch(() => {}).then(() => { inflight--; if (lanes.get(key) === run) lanes.delete(key); });
    lanes.set(key, run); return run;
  }

  // ---------- gift codes sent by the bot (the owner sets the times, the amounts and how long a code lives) ----------
  const GIFT_CH = 'abcdefghijklmnopqrstuvwxyz', GIFT_DG = '0123456789';
  const makeGiftCode = () => { for (;;) { let c = ''; for (let i = 0; i < 12; i++) c += (GIFT_CH + GIFT_DG)[crypto.randomInt(36)]; if ((c.match(/[0-9]/g) || []).length >= 3 && (c.match(/[a-z]/g) || []).length >= 3) return c; } };
  const giftBody = (cfg, code) => {
    const raw = String(cfg.giftText || '').trim() || GIFT_TEXT, mins = cfg.giftExpireMin, exp = mins % 60 === 0 && mins >= 60 ? (mins / 60) + (mins === 60 ? ' hour' : ' hours') : mins + ' minutes';
    const nowL = eatNow(), next = nextGiftWhen(cfg, nowL.getUTCHours() * 60 + nowL.getUTCMinutes());
    // the next time is ALWAYS in the message: where the owner wrote {next} it goes there, otherwise it is added as a last line
    const withNext = next ? (/\{next\}/.test(raw) ? raw : raw + '\n\n⏰ Next gift code: {next}') : raw.replace(/\{next\}/g, '');
    return esc(withNext).replace(/\{next\}/g, () => esc(next)).replace(/\{code\}/g, () => '<code>' + esc(code) + '</code>').replace(/\{min\}/g, () => '<b>' + esc(fmtMoney(cfg.giftMin)) + '</b>').replace(/\{max\}/g, () => '<b>' + esc(fmtMoney(cfg.giftMax)) + '</b>').replace(/\{expires\}/g, () => esc(exp)).replace(/&lt;b&gt;/g, '<b>').replace(/&lt;\/b&gt;/g, '</b>');
  };
  let giftBusy = false;
  async function giftSend(cfg, slot, byOwner) {
    if (giftBusy) return { busy: true }; giftBusy = true;
    try {
      // the slot is written down BEFORE anything is sent, so a restart or a second tick can never send the same one twice
      await saveConfig({ lastGiftSlot: slot || cfg.lastGiftSlot || '', lastGiftAt: Date.now() });
      let code = '', made = false;
      for (let i = 0; i < 20 && !made; i++) {
        code = makeGiftCode();
        made = await withLock('gift:' + code, async () => { const ref = db.collection('giftCodes').doc(code); if ((await ref.get()).exists) return false; await ref.set({ code, minReward: cfg.giftMin, maxReward: cfg.giftMax, amount: cfg.giftMin, maxUses: 0, used: 0, claimedTotal: 0, active: true, expiresAt: Date.now() + cfg.giftExpireMin * 60000, createdAt: Date.now(), source: 'bot' }); return true; });
      }
      if (!made) { await saveConfig({ lastGiftInfo: 'Could not make a code' }); return { error: 'Could not make a code' }; }
      const html = giftBody(cfg, code), res = { code, channel: 0, group: 0, users: 0, usersFailed: 0 };
      const posted = {};   // chat -> the message that carries the code (this is the one that is pinned)
      if (cfg.giftToChannel !== false && cfg.channelChatId) { const m = await say(cfg.channelChatId, html); if (m) { res.channel = 1; posted[String(cfg.channelChatId)] = m.message_id; } }
      if (cfg.giftToGroup !== false && cfg.groupChatId) { const m = await say(cfg.groupChatId, html); if (m) { res.group = 1; posted[String(cfg.groupChatId)] = m.message_id; } }
      // pinned at the top of the channel and the group; the earlier code is unpinned first so only the newest stays on top
      if (cfg.giftPin !== false) {
        const pins = Object.assign({}, cfg.lastGiftPins || {}); let pinErr = '';
        for (const [chat, id] of Object.entries(posted)) {
          if (pins[chat]) await tg('unpinChatMessage', { chat_id: chat, message_id: pins[chat] }).catch(() => {});
          try { await tg('pinChatMessage', { chat_id: chat, message_id: id, disable_notification: false }); pins[chat] = id; } catch (e) { pinErr = e.message; log.warn && log.warn('Telegram could not pin the gift code (is the bot an admin that may pin messages?): ' + e.message); }
        }
        await saveConfig({ lastGiftPins: pins, giftPinError: pinErr });
      }
      await saveConfig({ lastGiftCode: code, lastGiftInfo: 'Sent' + (byOwner ? ' (test)' : '') + ': channel ' + (res.channel ? 'yes' : 'no') + ', group ' + (res.group ? 'yes' : 'no') + ', members: sending' });
      if (cfg.giftToUsers !== false) {   // everyone who started the bot, about 25 a second (Telegram's own limit), never blocking the bot's other work
        const snap = await db.collection('botChats').where('started', '==', true).get();
        for (const d of snap.docs) {
          const c = d.data(); if (c.blocked === true) continue; const r = await say(d.id, html);
          if (r) res.users++; else { res.usersFailed++; await db.collection('botChats').doc(d.id).set({ blocked: true }, { merge: true }).catch(() => {}); }
          await new Promise(r2 => setTimeout(r2, 40));
        }
      }
      await saveConfig({ lastGiftInfo: 'Sent' + (byOwner ? ' (test)' : '') + ': channel ' + (res.channel ? 'yes' : 'no') + ', group ' + (res.group ? 'yes' : 'no') + ', members ' + res.users + (res.usersFailed ? ' (' + res.usersFailed + ' could not be reached)' : '') });
      await audit('bot_gift_sent', { code, slot: slot || '', test: !!byOwner, channel: res.channel, group: res.group, users: res.users });
      return res;
    } finally { giftBusy = false; }
  }
  // each daily time fires once; a time missed because the bot was off fires only if it is less than 20 minutes late (a code is only valid for an hour)
  async function giftTick() {
    if (!TOKEN() || !st.me) return;
    const cfg = await config(); if (!cfg.enabled || !cfg.giftEnabled) return;
    const times = parseTimes(cfg.giftTimes); if (!times || !times.length) return;
    const now = eatNow(), todayKey = now.toISOString().slice(0, 10), localMin = now.getUTCHours() * 60 + now.getUTCMinutes();
    const cur = latestSlot(times, todayKey, localMin); if (!cur || String(cfg.lastGiftSlot || '') >= cur.slot) return;
    if (cur.lateMin > 20) { await saveConfig({ lastGiftSlot: cur.slot }); return; }
    await giftSend(cfg, cur.slot, false);
  }
  let giftTimer = null;
  // ---------- the loop ----------
  async function loop() {
    if (st.running) return; st.running = true; st.stop = false; let wait = 1000;
    while (!st.stop) {
      try {
        if (!TOKEN()) { st.lastError = 'TELEGRAM_BOT_TOKEN is not set'; await new Promise(r => setTimeout(r, 10000)); continue; }
        const cfg = await config(true); if (!cfg.enabled) { await new Promise(r => setTimeout(r, 3000)); continue; }
        if (!st.me) { st.me = await tg('getMe', {}); await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {}); if (st.me && st.me.username && st.me.username !== cfg.botUsername) await saveConfig({ botUsername: String(st.me.username) }).catch(() => {}); }
        const ups = await tg('getUpdates', { offset: st.offset, timeout: POLL_SECS, allowed_updates: ['message', 'callback_query'] }, (POLL_SECS + 15) * 1000);
        st.polls++; st.lastOkAt = Date.now(); st.lastError = ''; wait = 1000;
        for (const u of ups) { st.offset = u.update_id + 1; dispatch(u); }
        while (inflight >= 64 && !st.stop) await new Promise(r => setTimeout(r, 15));   // never more than 64 at once
      } catch (e) {
        st.lastError = e.message; if (e.code === 401) { st.me = null; wait = 30000; } else wait = Math.min(30000, wait * 2);
        await new Promise(r => setTimeout(r, wait));
      }
    }
    st.running = false;
  }
  function start() { if (!giftTimer) { giftTimer = setInterval(() => { giftTick().catch(e => log.error && log.error('Gift tick: ' + e.message)); }, GIFT_TICK_MS); if (giftTimer.unref) giftTimer.unref(); } if (!st.running) loop().catch(e => { st.running = false; log.error && log.error('Telegram loop: ' + e.message); }); }
  async function stop() { st.stop = true; if (giftTimer) { clearInterval(giftTimer); giftTimer = null; } }

  // ---------- the owner's panel ----------
  const owner = (req, res) => { if (!verifyOwner(req)) { res.status(401).json({ status: 'error', message: 'Unauthorized' }); return false; } return true; };
  app.get('/admin/bot/status', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const cfg = await config(true), started = (await db.collection('botChats').where('started', '==', true).get()).docs.filter(d => d.data().blocked !== true).length, open = await db.collection('botTickets').where('status', '==', 'open').get(), rw = await db.collection('botRewards').get();
      const day = rw.docs.filter(d => Date.now() - (Number(d.data().at) || 0) < DAY).length;
      res.json({ status: 'success', tokenSet: !!TOKEN(), running: st.running && !!st.me, botUsername: st.me ? st.me.username : (cfg.botUsername || ''), lastError: st.lastError, lastOkAt: st.lastOkAt, groupError: st.groupError, channelError: st.channelError,
        lag: { avgMs: lat.avgMs, lastMs: lat.lastMs, lagSec: lat.lagSec },
        config: { enabled: cfg.enabled, requireJoin: cfg.requireJoin, groupChatId: cfg.groupChatId, channelChatId: cfg.channelChatId, staffChatId: cfg.staffChatId, agentIds: (cfg.agentIds || []).map(String),
          rewardEnabled: cfg.rewardEnabled, rewardAmount: cfg.rewardAmount, rewardMaxAgeDays: cfg.rewardMaxAgeDays, giftEnabled: cfg.giftEnabled, giftTimes: cfg.giftTimes, giftMin: cfg.giftMin, giftMax: cfg.giftMax, giftExpireMin: cfg.giftExpireMin, giftToChannel: cfg.giftToChannel !== false, giftToGroup: cfg.giftToGroup !== false, giftToUsers: cfg.giftToUsers !== false, giftPin: cfg.giftPin !== false, giftPinError: cfg.giftPinError || '', giftText: cfg.giftText || '', lastGiftAt: cfg.lastGiftAt || 0, lastGiftCode: cfg.lastGiftCode || '', lastGiftInfo: cfg.lastGiftInfo || '', startedMembers: started,
          modEnabled: cfg.modEnabled, modLinks: cfg.modLinks, modSpam: cfg.modSpam, modFlood: cfg.modFlood, modJoinLeave: cfg.modJoinLeave, modWarn: cfg.modWarn,
          floodMax: cfg.floodMax, floodSecs: cfg.floodSecs, strikeLimit: cfg.strikeLimit, muteMinutes: cfg.muteMinutes, linkAllow: cfg.linkAllow, bannedWords: cfg.bannedWords },
        pairCode: cfg.pairCode && cfg.pairExpires > Date.now() ? { code: cfg.pairCode, role: cfg.pairRole, secondsLeft: Math.ceil((cfg.pairExpires - Date.now()) / 1000) } : null,
        openTickets: open.docs.length, rewardsToday: day, rewardsTotal: rw.docs.length });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/save', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const b = req.body || {}, p = {};
      for (const k of ['enabled', 'requireJoin', 'rewardEnabled', 'giftEnabled', 'giftToChannel', 'giftToGroup', 'giftToUsers', 'giftPin', 'modEnabled', 'modLinks', 'modSpam', 'modFlood', 'modJoinLeave', 'modWarn']) if (k in b) p[k] = b[k] === true;
      for (const [k, max] of [['bannedWords', 8000], ['linkAllow', 2000], ['giftText', 1500]]) if (k in b) p[k] = String(b[k] == null ? '' : b[k]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
      for (const [k, lo, hi] of [['rewardAmount', 1, 100000000], ['rewardMaxAgeDays', 1, 365], ['giftMin', 1, 100000000], ['giftMax', 1, 100000000], ['giftExpireMin', 5, 1440], ['floodMax', 2, 30], ['floodSecs', 3, 60], ['strikeLimit', 0, 20], ['muteMinutes', 0, 10080]]) if (k in b) {
        const n = Number(b[k]); if (!Number.isFinite(n) || n < lo || n > hi) return res.status(400).json({ status: 'error', message: `${k} must be a number from ${lo} to ${hi}.` }); p[k] = Math.round(n);
      }
      if ('giftTimes' in b) { const t = parseTimes(b.giftTimes); if (t === null || !t.length) return res.status(400).json({ status: 'error', message: 'Write the daily times like 07:00, 13:00, 19:00 (24-hour, up to 6).' }); p.giftTimes = t.map(fmtHM).join(', '); }
      if ('giftMin' in p || 'giftMax' in p) { const cur = await config(true), mn = 'giftMin' in p ? p.giftMin : cur.giftMin, mx = 'giftMax' in p ? p.giftMax : cur.giftMax; if (mx < mn) return res.status(400).json({ status: 'error', message: 'The biggest gift cannot be smaller than the smallest.' }); }
      if ('channelChatId' in b) {
        const v = String(b.channelChatId == null ? '' : b.channelChatId).trim();
        if (v && !/^(@[A-Za-z][A-Za-z0-9_]{3,31}|-?\d{5,20})$/.test(v)) return res.status(400).json({ status: 'error', message: 'The channel is its @username (like @mychannel) or its numeric ID (like -1001234567890).' });
        p.channelChatId = v; joinCache.clear();
      }
      await saveConfig(p); await audit('bot_settings_saved', p); res.json({ status: 'success' });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  // agents: Telegram user IDs the bot writes to privately (the ID is the chat ID); each must have pressed Start in the bot once
  app.post('/admin/bot/agent/add', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || '').replace(/\s+/g, '');
    if (!/^\d{5,15}$/.test(id)) return res.status(400).json({ status: 'error', message: 'A Telegram ID is only digits (send /myid to the bot to see yours).' });
    if (!TOKEN()) return res.status(400).json({ status: 'error', message: 'The bot token is not set on the server yet.' });
    try { await tg('sendMessage', { chat_id: id, parse_mode: 'HTML', text: 'You are now a <b>customer service agent</b> of this bot. Member messages arrive here. Reply to a member message to answer them; reply /close to end a ticket.' }); }
    catch (e) { return res.status(400).json({ status: 'error', message: /blocked|chat not found|forbidden|initiate/i.test(e.message) ? 'The bot cannot write to that ID yet. Open the bot in Telegram, press Start, then add the ID again.' : ('Telegram said: ' + e.message) }); }
    const cfg = await config(true); await saveConfig({ agentIds: Array.from(new Set((cfg.agentIds || []).map(String).concat(id))) }); await audit('bot_agent_added', { id }); res.json({ status: 'success' });
  });
  app.post('/admin/bot/agent/remove', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || ''); const cfg = await config(true);
    await saveConfig({ agentIds: (cfg.agentIds || []).map(String).filter(x => x !== id) }); await audit('bot_agent_removed', { id }); res.json({ status: 'success' });
  });
  app.post('/admin/bot/pair', async (req, res) => {
    if (!owner(req, res)) return;
    const role = (req.body || {}).role === 'staff' ? 'staff' : 'group', code = crypto.randomBytes(4).toString('hex').toUpperCase();
    await saveConfig({ pairCode: code, pairRole: role, pairExpires: Date.now() + 10 * 60 * 1000 });
    res.json({ status: 'success', code, role, command: '/link ' + code, expiresInSec: 600 });
  });
  app.post('/admin/bot/unlink', async (req, res) => {
    if (!owner(req, res)) return; const role = (req.body || {}).role === 'staff' ? 'staffChatId' : 'groupChatId';
    await saveConfig({ [role]: '' }); joinCache.clear(); res.json({ status: 'success' });
  });
  app.post('/admin/bot/gift-now', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true);
    if (!TOKEN() || !st.me) return res.status(400).json({ status: 'error', message: 'The bot is not running yet. Switch it on and save first.' });
    if (!(cfg.giftMin >= 1 && cfg.giftMax >= cfg.giftMin)) return res.status(400).json({ status: 'error', message: 'Set the smallest and biggest gift first.' });
    if (giftBusy) return res.status(409).json({ status: 'error', message: 'A gift code is being sent right now. Wait a moment.' });
    giftSend(cfg, '', true).catch(e => log.error && log.error('Gift now: ' + e.message)); res.json({ status: 'success' });
  });
  // "Test": the bot writes in the group / staff group / each agent's chat, or looks the channel up, so the owner sees at once whether the bot is allowed there
  app.post('/admin/bot/test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true), role = String((req.body || {}).role || '');
    if (!TOKEN()) return res.status(400).json({ status: 'error', message: 'The bot token is not set on the server yet.' });
    if (role === 'channel') {
      if (!cfg.channelChatId) return res.status(400).json({ status: 'error', message: 'No channel is set yet.' });
      try { const c = await tg('getChat', { chat_id: cfg.channelChatId }); await tg('getChatMember', { chat_id: cfg.channelChatId, user_id: (st.me && st.me.id) || (await tg('getMe', {})).id }); return res.json({ status: 'success', title: c.title || '' }); }
      catch (e) { return res.status(400).json({ status: 'error', message: 'Telegram said: ' + e.message + ' (add the bot to the channel as an admin).' }); }
    }
    if (role === 'agent') { const ids = (cfg.agentIds || []).map(String); if (!ids.length) return res.status(400).json({ status: 'error', message: 'No agent added yet.' }); let bad = 0; for (const a of ids) { const r = await say(a, 'Test message from the admin panel. The bot can write to you.'); if (!r) bad++; } return res.status(bad ? 400 : 200).json(bad ? { status: 'error', message: bad + ' agent(s) could not be reached. Each agent must press Start in the bot first.' } : { status: 'success' }); }
    const key = role === 'staff' ? 'staffChatId' : 'groupChatId';
    if (!cfg[key]) return res.status(400).json({ status: 'error', message: 'That group is not linked yet.' });
    const r = await say(cfg[key], 'Test message from the admin panel. The bot can write in this group.'); res.json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Is the bot still in the group?' });
  });

  return { start, stop, config, _state: st, _lat: lat };
};

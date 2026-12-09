'use strict';
// THE TELEGRAM CUSTOMER-SERVICE BOT. Customer service only, in PRIVATE chats: no groups, no feed, no moderation, no welcome messages.
//
//   * Members talk to the bot in a private chat. Buttons: Reset password / Claim a withdrawal reward / Talk to an agent.
//   * AGENTS (their Telegram IDs are added in Admin > Telegram; each presses Start in the bot once): every message from a member who asked for an agent is copied
//     into the agent's own chat with the bot under a ticket line; the agent answers by REPLYING to it and the answer is copied back to the member (any kind of
//     message: text, photo, voice ...). "/close" (as a reply), the Close button, plain /close or /tickets end tickets.
//   * PASSWORD RESET: the member sends the account number, then the withdrawal account number saved on that account, then the name saved with it
//     EXACTLY as it was saved (capitals count). Everything must match ONE saved withdrawal account. Then, by the owner's setting,
//       auto   -> the bot sets a new random password and sends it to the member;
//       manual -> a request with Approve / Reject buttons goes to the agents (and the admin panel) and the member gets the password once approved;
//       off    -> the member is handed to an agent.
//     Guards: 5 wrong tries per Telegram account and 6 per member account in 24 h, one bot reset per member per 24 h, never for a banned member, the new
//     password message deletes itself, every reset is written to the admin audit log.
//   * REWARD: the member sends a withdrawal ID (the "ref" shown in Withdrawal Records). If that withdrawal is completed, not older than the owner's limit,
//     not rewarded before and the member is under the daily cap, the reward is added to the account that made it:  "251****678 your reward of ETB 50 has been added to your account."
// It reads Telegram with long polling (no webhook, no domain, nothing to open on the firewall) and starts only when TELEGRAM_BOT_TOKEN is set and the owner switched it on.
const crypto = require('node:crypto');
const i18n = require('./bot-i18n');

const API_BASE = (process.env.NODE_ENV !== 'production' && process.env.PERSONALCARE_TELEGRAM_API) || 'https://api.telegram.org';
const POLL_SECS = Number(process.env.PERSONALCARE_TELEGRAM_POLL_SECS) || 25;
const DAY = 24 * 3600 * 1000;
const PW_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';   // no 0 O 1 l I: nobody mistypes it
const DEFAULTS = { agentIds: [], enabled: false, resetMode: 'manual', rewardEnabled: false, rewardAmount: 50, rewardMaxAgeDays: 30, rewardPerDay: 3, checkinEnabled: false, checkinAmount: 5, channelRequired: false, channelId: '', channelLink: '' };

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const maskPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 6 ? d.slice(0, 3) + '****' + d.slice(-3) : '****'; };
const digitsOf = s => String(s || '').replace(/\D/g, '');
const nfc = s => String(s == null ? '' : s).normalize('NFC').trim();
const newPassword = () => { let s = ''; for (let i = 0; i < 8; i++) s += PW_ALPHABET[crypto.randomInt(PW_ALPHABET.length)]; return s; };

module.exports = function createBot(ctx) {
  const { app, db, FieldValue, withLock, getSettings, verifyOwner, accountPhone, memberAccountId, setMemberPassword, newStatementId, nowStr, fmtMoney } = ctx;
  const log = ctx.log || console;
  const TOKEN = () => String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const st = { running: false, stop: false, offset: 0, me: null, lastError: '', lastUpdateAt: 0, lastOkAt: 0, polls: 0, gateError: '', i18nMisses: [] };
  let cfgCache = null, cfgAt = 0;

  // ---------- Telegram ----------
  async function tg(method, params, ms) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms || 30000);
    try {
      const r = await fetch(API_BASE + '/bot' + TOKEN() + '/' + method, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params || {}), signal: ac.signal });
      const j = await r.json().catch(() => null);
      if (!j || j.ok !== true) { const e = new Error((j && j.description) || ('Telegram answered ' + r.status)); e.code = j && j.error_code; throw e; }
      return j.result;
    } finally { clearTimeout(t); }
  }
  // Every member-facing message is written in English in this file and translated here into the language the member chose (English, French or Amharic, see
  // bot-i18n.js). Staff messages (tickets, reset requests) are not in the table so they stay English. A sentence missing from the table is sent in English and written to the log.
  const say = async (chatId, text, extra) => {
    let lang = 'en';
    try { lang = (await getChat(chatId)).lang || 'en'; } catch (_) {}
    // (An agent who picks a language gets it too: the owner usually tests the bot from the agent account. Staff messages are not in the table, so they stay English, and are not logged as missing.)
    const staff = !!(cfgCache && targetsOf(cfgCache).includes(String(chatId)));
    if (lang !== 'en') { const miss = line => { if (staff) return; st.i18nMisses.push(line.slice(0, 120)); log.warn && log.warn('bot-i18n: no ' + lang + ' translation for: ' + line.slice(0, 120)); }; text = i18n.translate(text, lang, miss); extra = i18n.translateExtra(extra, lang, miss); }
    return tg('sendMessage', Object.assign({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }, extra || {})).catch(e => { log.warn && log.warn('Telegram send failed: ' + e.message); return null; });
  };
  const menuKeys = () => { const rows = []; if (cfgCache && cfgCache.checkinEnabled) rows.push([{ text: 'Daily check-in', callback_data: 'm:checkin' }]); rows.push([{ text: 'Reset my password', callback_data: 'm:reset' }], [{ text: 'Claim withdrawal reward', callback_data: 'm:reward' }], [{ text: 'Talk to an agent', callback_data: 'm:agent' }], [{ text: 'Language', callback_data: 'm:lang' }]); return { reply_markup: { inline_keyboard: rows } }; };
  const langKeys = () => ({ reply_markup: { inline_keyboard: [i18n.LANGS.map(l => ({ text: l.name, callback_data: 'lang:' + l.code }))] } });
  const langAsk = chatId => tg('sendMessage', { chat_id: chatId, text: 'Choose your language / Choisissez votre langue / ቋንቋዎን ይምረጡ', ...langKeys() }).catch(() => null);
  // ---------- the channel gate: members must be in the owner's channel to use the bot (checked on every message, so joining and writing again is enough) ----------
  const joinedAt = new Map();
  async function gateOk(chatId, userId, cfg, fresh) {
    if (!cfg.channelRequired || !cfg.channelId || targetsOf(cfg).includes(String(chatId))) return true;
    const t = joinedAt.get(String(userId)); if (!fresh && t && Date.now() - t < 60 * 1000) return true;   // ordinary chat remembers a "yes" for 1 minute; check-in and password reset (fresh) ask Telegram every time
    try {
      const m = await tg('getChatMember', { chat_id: cfg.channelId, user_id: userId });
      const ok = ['creator', 'administrator', 'member'].includes(m.status) || (m.status === 'restricted' && m.is_member === true);
      st.gateError = ''; if (ok) joinedAt.set(String(userId), Date.now()); else joinedAt.delete(String(userId)); return ok;
    } catch (e) { st.gateError = e.message; log.warn && log.warn('channel check failed: ' + e.message); return true; }   // a wrong channel or a bot that is not admin there must never lock every member out
  }
  const gateKeys = cfg => ({ reply_markup: { inline_keyboard: [].concat(cfg.channelLink ? [[{ text: 'Join our channel', url: cfg.channelLink }]] : [], [[{ text: 'I have joined, verify', callback_data: 'gate:ok' }]]) } });
  const gateAsk = (chatId, cfg) => say(chatId, 'To use our customer service, please <b>join our channel</b> first. After you join, tap <b>I have joined, verify</b> (or just send any message): it is checked automatically.', gateKeys(cfg));

  // ---------- settings (owner's switches, kept in their own document) ----------
  async function config(force) {
    if (!force && cfgCache && Date.now() - cfgAt < 3000) return cfgCache;
    let d = {}; try { const s = await db.collection('botConfig').doc('main').get(); d = s.exists ? s.data() : {}; } catch (_) {}
    cfgCache = Object.assign({}, DEFAULTS, d); cfgAt = Date.now(); return cfgCache;
  }
  const saveConfig = async patch => { await db.collection('botConfig').doc('main').set(patch, { merge: true }); cfgCache = null; return config(true); };
  // where tickets and reset requests are delivered: the agents' own private chats with the bot (their Telegram user ID is their chat ID)
  const targetsOf = cfg => Array.from(new Set((Array.isArray(cfg.agentIds) ? cfg.agentIds : []).map(String)));
  const brand = async () => { try { return String((await getSettings()).brandName || 'PersonalCare'); } catch (_) { return 'PersonalCare'; } };

  // ---------- small stores ----------
  const chatDoc = id => db.collection('botChats').doc(String(id));
  const getChat = async id => { const s = await chatDoc(id).get(); return s.exists ? s.data() : {}; };
  const putChat = (id, patch) => chatDoc(id).set(Object.assign({ updatedAt: Date.now() }, patch), { merge: true });
  const recent = (arr, ms) => (Array.isArray(arr) ? arr : []).filter(t => Date.now() - t < (ms || DAY));
  async function audit(action, meta) { try { await db.collection('adminAuditLog').add({ actor: 'telegram-bot', role: 'bot', action, meta: meta || {}, ip: null, createdAt: FieldValue.serverTimestamp() }); } catch (_) {} }
  async function ticketNumber() { return withLock('bot:ticketno', async () => { const r = db.collection('botMeta').doc('tickets'), s = await r.get(), n = (s.exists ? Number(s.data().n) || 0 : 0) + 1; await r.set({ n }, { merge: true }); return n; }); }

  // ---------- agents (tickets) ----------
  const closeKeys = ticketId => ({ reply_markup: { inline_keyboard: [[{ text: 'Close ticket', callback_data: 'tk:x:' + ticketId }, { text: 'Block member', callback_data: 'tk:b:' + ticketId }]] } });
  // Blocked members: a Telegram ID in the botBlocked collection. Their "Talk to an agent" (and anything that would open or feed a ticket) shows nothing at all.
  const isBlocked = async id => { try { return (await db.collection('botBlocked').doc(String(id)).get()).exists; } catch (_) { return false; } };
  async function blockMember(id, info, by) {
    id = String(id); await db.collection('botBlocked').doc(id).set({ id, name: String(info && info.name || '').slice(0, 60), username: String(info && info.username || '').slice(0, 40), at: Date.now(), by: String(by || '').slice(0, 60) });
    const open = await db.collection('botTickets').where('chatId', '==', id).where('status', '==', 'open').get().catch(() => ({ docs: [] }));
    for (const d of open.docs) { const t = await closeTicket(d.id, 'blocked'); if (t) { for (const [tg_, mid] of Object.entries(t.heads || {})) tg('editMessageReplyMarkup', { chat_id: tg_, message_id: mid, reply_markup: { inline_keyboard: [] } }).catch(() => {}); } }   // closed without telling the member anything
    await audit('bot_member_blocked', { id, by: String(by || '') });
  }
  async function unblockMember(id, by) { await db.collection('botBlocked').doc(String(id)).delete(); await audit('bot_member_unblocked', { id: String(id), by: String(by || '') }); }
  async function openTicket(chatId, from, why) {
    if (await isBlocked(chatId)) return null;   // blocked: nothing is shown and no ticket is made
    const cfg = await config(), c = await getChat(chatId), targets = targetsOf(cfg).filter(t => t !== String(chatId));
    if (!targets.length) { await say(chatId, targetsOf(cfg).includes(String(chatId)) ? 'You are one of the agents of this bot, so you cannot open a chat with yourself. To test it, write to the bot from another Telegram account.' : 'Our agents are not connected to this bot yet. Please try again later.'); return null; }
    if (c.ticketId) { const t = await db.collection('botTickets').doc(c.ticketId).get(); if (t.exists && t.data().status === 'open') return t.data(); }
    const no = await ticketNumber(), id = 'T' + no;
    const t = { id, no, chatId: String(chatId), userName: [from && from.first_name, from && from.last_name].filter(Boolean).join(' ').slice(0, 60), username: (from && from.username) || '', status: 'open', openedAt: Date.now(), why: why || '', heads: {} };
    await putChat(chatId, { ticketId: id, flow: '', step: '', data: {} });
    const text = `<b>Ticket #${no}</b> opened by ${esc(t.userName || 'a member')}${t.username ? ' (@' + esc(t.username) + ')' : ''}${why ? '\n' + esc(why) : ''}\n<i>Reply to any message of this ticket to answer. Reply /close to end it.</i>`;
    for (const tg_ of targets) { const head = await say(tg_, text, closeKeys(id)); if (head) { t.heads[tg_] = head.message_id; await db.collection('botRelay').doc(tg_ + ':' + head.message_id).set({ ticketId: id, chatId: String(chatId) }); } }
    await db.collection('botTickets').doc(id).set(t);
    if (!Object.keys(t.heads).length) { await db.collection('botTickets').doc(id).update({ status: 'closed', closedAt: Date.now(), closedBy: 'nobody reachable' }); await putChat(chatId, { ticketId: '' }); await say(chatId, 'Our agents cannot be reached right now. Please try again later.'); return null; }
    await say(chatId, `An agent will join you here shortly (ticket #${no}). Write your message now. Send /end when you are done.`);
    return t;
  }
  async function toStaff(chatId, msg) {
    if (await isBlocked(chatId)) return true;   // blocked: swallowed, no reply
    const c = await getChat(chatId), cfg = await config(); if (!c.ticketId) return false;
    const t = await db.collection('botTickets').doc(c.ticketId).get(); if (!t.exists || t.data().status !== 'open') return false;
    const heads = t.data().heads || {};
    for (const tg_ of Object.keys(heads)) {
      const copy = await tg('copyMessage', { chat_id: tg_, from_chat_id: chatId, message_id: msg.message_id, reply_to_message_id: heads[tg_], allow_sending_without_reply: true, reply_markup: closeKeys(c.ticketId).reply_markup }).catch(e => { log.warn && log.warn('copy to an agent failed: ' + e.message); return null; });
      if (copy) await db.collection('botRelay').doc(tg_ + ':' + copy.message_id).set({ ticketId: c.ticketId, chatId: String(chatId) });
    }
    await db.collection('botTickets').doc(c.ticketId).update({ lastUserAt: Date.now() }); return true;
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
    await say(t.chatId, 'This conversation was closed by our team. Send /start any time if you need us again.');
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
    if (/^\/block(@\w+)?\b/i.test(msg.text || '')) { const tt = t.exists ? t.data() : { chatId }; await blockMember(chatId, { name: tt.userName, username: tt.username }, who); await tellAgents(`Blocked ${esc(tt.userName || 'a member')}${tt.username ? ' (@' + esc(tt.username) + ')' : ''} (ID <code>${esc(chatId)}</code>) by ${esc(who)}. Their "Talk to an agent" now shows nothing. To undo: /unblock ${esc(chatId)}`); return true; }
    await putChat(msg.chat.id, { lastTicket: ticketId });
    if (!t.exists || t.data().status !== 'open') { await say(msg.chat.id, 'That ticket is closed.', { reply_to_message_id: msg.message_id }); return true; }
    await tg('copyMessage', { chat_id: chatId, from_chat_id: msg.chat.id, message_id: msg.message_id }).catch(e => log.warn && log.warn('copy to member failed: ' + e.message));
    // The whole conversation is shared: every OTHER agent sees what this agent answered, under the same ticket line, and can reply to it too.
    const heads = t.data().heads || {};
    for (const tg_ of Object.keys(heads)) {
      if (tg_ === String(msg.chat.id)) continue;
      const label = await say(tg_, `<b>${esc(who)}</b> answered:`, { reply_to_message_id: heads[tg_], allow_sending_without_reply: true });
      if (label) await db.collection('botRelay').doc(tg_ + ':' + label.message_id).set({ ticketId, chatId: String(chatId) });
      const cp = await tg('copyMessage', { chat_id: tg_, from_chat_id: msg.chat.id, message_id: msg.message_id, reply_to_message_id: heads[tg_], allow_sending_without_reply: true, reply_markup: closeKeys(ticketId).reply_markup }).catch(e => { log.warn && log.warn('copy to another agent failed: ' + e.message); return null; });
      if (cp) await db.collection('botRelay').doc(tg_ + ':' + cp.message_id).set({ ticketId, chatId: String(chatId) });
    }
    await db.collection('botTickets').doc(ticketId).update({ lastAgentAt: Date.now(), lastAgent: who }); return true;
  }

  // ---------- who is this member ----------
  async function findMember(phoneNorm) {
    if (!phoneNorm) return null;
    const a = await db.collection('authAccounts').doc(memberAccountId(phoneNorm)).get(); if (!a.exists) return null;
    const u = await db.collection('users').doc(a.data().uid).get(); if (!u.exists) return null;
    return { uid: a.data().uid, phone: a.data().phone || phoneNorm, user: u.data() };
  }
  const sameAccountNumber = (saved, typed) => {
    const a = String(saved || '').trim(), b = String(typed || '').trim(); if (!a || !b) return false;
    const da = digitsOf(a), db_ = digitsOf(b);
    if (da.length >= 9 && db_.length >= 9 && /^[+\d\s()-]+$/.test(a) && /^[+\d\s()-]+$/.test(b)) return da.slice(-9) === db_.slice(-9);
    return a === b;   // anything else (a wallet address) must be exactly the same
  };

  // ---------- password reset ----------
  async function guardFails(chatId, uid) {
    const c = await getChat(chatId), g = recent(c.resetFails), m = uid ? await db.collection('botGuard').doc('u:' + uid).get() : null;
    return { chatFails: g.length, uidFails: m && m.exists ? recent(m.data().fails).length : 0 };
  }
  async function noteFail(chatId, uid) {
    const c = await getChat(chatId); await putChat(chatId, { resetFails: recent(c.resetFails).concat(Date.now()) });
    if (uid) { const r = db.collection('botGuard').doc('u:' + uid), s = await r.get(); await r.set({ fails: recent(s.exists ? s.data().fails : []).concat(Date.now()) }, { merge: true }); }
  }
  async function resetStart(chatId) { await putChat(chatId, { flow: 'reset', step: 'acct', data: {} }); await say(chatId, 'To reset your password I need to check it is really you.\n\n<b>Step 1 of 3</b> - send your <b>account number</b> (the number you log in with), for example <code>0912345678</code>.\n\nSend /cancel to stop.'); }
  async function resetStep(chatId, from, text) {
    const c = await getChat(chatId), d = c.data || {};
    if (c.step === 'acct') {
      const p = accountPhone(text); if (!p) return say(chatId, 'That does not look like a valid phone number. Send it like <code>0912345678</code>.');
      await putChat(chatId, { step: 'wnum', data: { phone: p } }); return say(chatId, '<b>Step 2 of 3</b> - send the <b>withdrawal account number</b> that is saved on your account (the mobile money number you withdraw to).');
    }
    if (c.step === 'wnum') {
      const v = nfc(text).slice(0, 120); if (!v) return say(chatId, 'Please send the withdrawal account number.');
      await putChat(chatId, { step: 'wname', data: Object.assign({}, d, { wnum: v }) }); return say(chatId, '<b>Step 3 of 3</b> - send the <b>name saved with that withdrawal account</b>, <b>exactly</b> as it was saved: capital and small letters must be the same.');
    }
    if (c.step === 'wname') return resetVerify(chatId, from, d, nfc(text).slice(0, 120));
  }
  async function resetVerify(chatId, from, d, name) {
    await putChat(chatId, { flow: '', step: '', data: {} });
    const mem = await findMember(d.phone), before = await guardFails(chatId, mem && mem.uid);
    if (before.chatFails >= 5 || before.uidFails >= 6) { await say(chatId, 'Too many unsuccessful tries. An agent will help you instead.'); return openTicket(chatId, from, 'Password reset: too many unsuccessful tries' + (mem ? ' (' + maskPhone(mem.phone) + ')' : '')); }
    let okRow = null;
    if (mem) { const rows = await db.collection('bankAccounts').where('userId', '==', mem.uid).get(); okRow = rows.docs.map(x => x.data()).find(b => sameAccountNumber(b.phone, d.wnum) && nfc(b.holder) === name) || null; }
    if (!mem || !okRow) {
      await noteFail(chatId, mem && mem.uid);
      const left = Math.max(0, 5 - (before.chatFails + 1));
      await say(chatId, 'We could not verify those details. Check the account number, the withdrawal account number and the name (capitals and small letters count) and try again.' + (left ? `\n\n${left} more ${left === 1 ? 'try' : 'tries'} left.` : '\n\nNo more tries. An agent will help you.'), menuKeys());
      if (!left) await openTicket(chatId, from, 'Password reset: could not verify' + (mem ? ' (' + maskPhone(mem.phone) + ')' : ''));
      return;
    }
    if (mem.user.status === 'banned') { await say(chatId, 'This account needs a person to look at it. An agent will help you.'); return openTicket(chatId, from, 'Password reset asked for a restricted account ' + maskPhone(mem.phone)); }
    const gd = await db.collection('botGuard').doc('u:' + mem.uid).get();
    if (gd.exists && Date.now() - (Number(gd.data().lastResetAt) || 0) < DAY) { await say(chatId, 'The password of this account was already reset through the bot in the last 24 hours. An agent will help you.'); return openTicket(chatId, from, 'Second reset within 24 h for ' + maskPhone(mem.phone)); }
    const cfg = await config(true);
    if (cfg.resetMode === 'off' || !targetsOf(cfg).length && cfg.resetMode === 'manual') { await say(chatId, 'Your details are correct. Password resets are handled by our agents.'); return openTicket(chatId, from, 'Password reset (details verified) ' + maskPhone(mem.phone)); }
    if (cfg.resetMode === 'auto') return doReset(chatId, mem, { how: 'auto', tgUser: from && from.id });
    // manual: the owner / an agent decides
    const rid = 'R' + Date.now().toString(36) + crypto.randomInt(100, 999);
    await db.collection('botResetRequests').doc(rid).set({ id: rid, uid: mem.uid, phone: mem.phone, chatId: String(chatId), tgUser: (from && from.id) || 0, tgName: [from && from.first_name, from && from.last_name].filter(Boolean).join(' '), tgUsername: (from && from.username) || '', status: 'pending', createdAt: Date.now() });
    await say(chatId, 'Your details are correct. Your request was sent to our team. You will receive your new password here as soon as it is approved.');
    const staffMsgs = {};
    for (const t_ of targetsOf(cfg)) { const m = await say(t_, `<b>Password reset request</b> ${esc(rid)}\nMember: ${esc(maskPhone(mem.phone))}\nVerified: account number, withdrawal account number and its saved name all match.\nRequested by Telegram ${esc([from && from.first_name, from && from.username ? '@' + from.username : ''].filter(Boolean).join(' '))}`, { reply_markup: { inline_keyboard: [[{ text: 'Approve', callback_data: 'rs:ok:' + rid }, { text: 'Reject', callback_data: 'rs:no:' + rid }]] } }); if (m) staffMsgs[t_] = m.message_id; }
    await db.collection('botResetRequests').doc(rid).update({ staffMsgs });
  }
  async function doReset(chatId, mem, by) {
    const pw = newPassword();
    await setMemberPassword(mem.uid, pw);
    await db.collection('botGuard').doc('u:' + mem.uid).set({ lastResetAt: Date.now(), fails: [] }, { merge: true });
    await audit('bot_password_reset', { userId: mem.uid, phone: maskPhone(mem.phone), how: by.how, by: by.by || '', tgUser: by.tgUser || 0 });
    const m = await say(chatId, `Your password has been reset.\n\nLog in with:\nNumber: <code>${esc(mem.phone)}</code>\nNew password: <code>${esc(pw)}</code>\n\nCapital and small letters count. Please change it in Account, Login Password, after you log in. For your safety this message deletes itself in 15 minutes.`);
    if (m) { const t = setTimeout(() => tg('deleteMessage', { chat_id: chatId, message_id: m.message_id }).catch(() => {}), 15 * 60 * 1000); t.unref && t.unref(); }
    return pw;
  }
  async function decideReset(rid, approve, byLabel) {
    return withLock('bot:reset:' + rid, async () => {
      const r = db.collection('botResetRequests').doc(rid), s = await r.get(); if (!s.exists) return { ok: false, message: 'Request not found.' };
      const q = s.data(); if (q.status !== 'pending') return { ok: false, message: 'That request was already ' + q.status + '.' };
      const cfg = await config();
      if (!approve) { await r.update({ status: 'rejected', decidedAt: Date.now(), decidedBy: byLabel || '' }); await say(q.chatId, 'Your password reset request was not approved. An agent can help you if you send /start and choose Talk to an agent.'); await audit('bot_reset_rejected', { id: rid, by: byLabel || '' }); }
      else {
        const mem = await findMember(q.phone); if (!mem) { await r.update({ status: 'failed', decidedAt: Date.now() }); return { ok: false, message: 'The account no longer exists.' }; }
        await r.update({ status: 'approved', decidedAt: Date.now(), decidedBy: byLabel || '' }); await doReset(q.chatId, mem, { how: 'approved', by: byLabel || '', tgUser: q.tgUser });
      }
      for (const [t_, mid] of Object.entries(q.staffMsgs || {})) await tg('editMessageText', { chat_id: t_, message_id: mid, parse_mode: 'HTML', text: `<b>Password reset request</b> ${esc(rid)} - ${esc(maskPhone(q.phone))}\n${approve ? 'Approved' : 'Rejected'}${byLabel ? ' by ' + esc(byLabel) : ''}.` }).catch(() => {});
      return { ok: true };
    });
  }

  // ---------- daily check-in: the member sends the account number, the bot adds the daily bonus to that account (no password: the bonus only ever goes INTO the account) ----------
  async function checkinStart(chatId) {
    const cfg = await config(true); if (!cfg.checkinEnabled || !(Number(cfg.checkinAmount) > 0)) return say(chatId, 'Daily check-in is not available right now.', menuKeys());
    await putChat(chatId, { flow: 'checkin', step: 'phone', data: {} });
    return say(chatId, `Daily check-in: <b>${esc(fmtMoney(cfg.checkinAmount))}</b> once every day (it renews at midnight, Ethiopia time).\n\nSend your <b>account number</b> (the number you log in with), for example <code>0912345678</code>.\n\nSend /cancel to stop.`);
  }
  async function checkinStep(chatId, from, msg, text) {
    const p = accountPhone(text); if (!p) return say(chatId, 'That does not look like a valid phone number. Send it like <code>0912345678</code>.');
    return checkinGo(chatId, p);
  }
  async function checkinGo(chatId, phone) {
    await putChat(chatId, { flow: '', step: '', data: {} });
    const cfg = await config(true); if (!cfg.checkinEnabled) return say(chatId, 'Daily check-in is not available right now.', menuKeys());
    const mem = await findMember(phone), before = await guardFails(chatId, null);
    if (before.chatFails >= 5) return say(chatId, 'Too many unsuccessful tries. Please try again tomorrow, or choose Talk to an agent.', menuKeys());   // 5 numbers that do not exist per chat per day: nobody can probe for accounts
    if (!mem) {
      await noteFail(chatId, null); const left = Math.max(0, 5 - (before.chatFails + 1));
      return say(chatId, 'We could not find an account with that number.' + (left ? `\n\n${left} more ${left === 1 ? 'try' : 'tries'} left.` : '\n\nNo more tries for today.'), menuKeys());
    }
    const r = await ctx.claimCheckin(mem.uid, cfg.checkinAmount), who = maskPhone(mem.phone);
    if (r.code === 'ok') { await audit('bot_checkin', { userId: mem.uid, amount: r.amount }); return say(chatId, `<b>${esc(who)}</b> check-in done. <b>${esc(fmtMoney(r.amount))}</b> was added to your wallet.\nCheck-in streak: ${r.streak} day${r.streak === 1 ? '' : 's'}.\nCome back tomorrow, after midnight (Ethiopia time).`, menuKeys()); }
    if (r.code === 'already') return say(chatId, `<b>${esc(who)}</b> you already checked in today. Come back after midnight (Ethiopia time).`, menuKeys());
    if (r.code === 'banned') return say(chatId, 'This account needs a person to look at it. Choose Talk to an agent.', menuKeys());
    return say(chatId, 'Check-in is not available right now.', menuKeys());
  }

  // ---------- withdrawal-ID reward ----------
  async function rewardStart(chatId) {
    const cfg = await config(); if (!cfg.rewardEnabled) return say(chatId, 'Withdrawal rewards are not available right now.', menuKeys());
    await putChat(chatId, { flow: 'reward', step: 'id', data: {} });
    return say(chatId, `Send the <b>withdrawal ID</b> of your completed withdrawal (you find it in Withdrawal Records, it starts with a letter and has numbers).\n\nReward: <b>${esc(fmtMoney(cfg.rewardAmount))}</b> per completed withdrawal.\n\nSend /cancel to stop.`);
  }
  async function rewardClaim(chatId, text) {
    await putChat(chatId, { flow: '', step: '', data: {} });
    const cfg = await config(true); if (!cfg.rewardEnabled) return say(chatId, 'Withdrawal rewards are not available right now.', menuKeys());
    const ref = String(text || '').trim().replace(/\s+/g, '').slice(0, 40); if (!/^[A-Za-z0-9-]{6,40}$/.test(ref)) return say(chatId, 'That is not a withdrawal ID. It looks like <code>ETH2612081234567</code>.', menuKeys());
    let snap = await db.collection('withdrawals').where('ref', '==', ref).limit(1).get(); if (snap.empty && ref !== ref.toUpperCase()) snap = await db.collection('withdrawals').where('ref', '==', ref.toUpperCase()).limit(1).get();
    if (snap.empty) return say(chatId, 'We could not find that withdrawal ID. Check it in Withdrawal Records and try again.', menuKeys());
    const wd = snap.docs[0].data(), wid = snap.docs[0].id, who = maskPhone((await findPhoneOf(wd.userId)) || '');
    if (wd.status !== 'processed') return say(chatId, `${esc(who)} that withdrawal is not completed yet. Come back when it shows Successful.`, menuKeys());
    const when = wd.processedAt && wd.processedAt.toMillis ? wd.processedAt.toMillis() : (wd.processedAt ? new Date(wd.processedAt).getTime() : (wd.createdAt && wd.createdAt.toMillis ? wd.createdAt.toMillis() : (wd.createdAt ? new Date(wd.createdAt).getTime() : Date.now())));
    if (Date.now() - when > cfg.rewardMaxAgeDays * DAY) return say(chatId, `${esc(who)} that withdrawal is older than ${cfg.rewardMaxAgeDays} days, so it no longer earns a reward.`, menuKeys());
    const out = await withLock('bal:' + wd.userId, async () => {
      const u = db.collection('users').doc(wd.userId), us = await u.get(); if (!us.exists || us.data().status === 'banned') return 'refused';
      const day = await db.collection('botRewards').where('userId', '==', wd.userId).get(); if (day.docs.filter(x => Date.now() - (Number(x.data().at) || 0) < DAY).length >= cfg.rewardPerDay) return 'cap';
      const first = await db.collection('botRewards').doc(wid).createIfAbsent({ userId: wd.userId, ref: wd.ref, amount: cfg.rewardAmount, at: Date.now(), chatId: String(chatId) });
      if (!first) return 'dup';
      await u.update({ walletBalance: FieldValue.increment(cfg.rewardAmount), totalEarned: FieldValue.increment(cfg.rewardAmount) });
      const { date, time } = nowStr();
      await db.collection('transactions').doc('wreward:' + wid).createIfAbsent({ userId: wd.userId, statementId: newStatementId(), type: 'withdrawal_reward', description: 'Withdrawal reward', amount: cfg.rewardAmount, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() });
      return 'ok';
    });
    if (out === 'dup') return say(chatId, `${esc(who)} the reward for that withdrawal was already added.`, menuKeys());
    if (out === 'cap') return say(chatId, `${esc(who)} this account reached today's reward limit (${cfg.rewardPerDay}). Try again tomorrow.`, menuKeys());
    if (out !== 'ok') return say(chatId, 'This account cannot receive the reward. An agent can help you.', menuKeys());
    try { if (ctx.onReward) ctx.onReward(wd.userId, cfg.rewardAmount); } catch (_) {}
    await audit('bot_withdrawal_reward', { userId: wd.userId, ref: wd.ref, amount: cfg.rewardAmount });
    return say(chatId, `<b>${esc(who)}</b> your reward of <b>${esc(fmtMoney(cfg.rewardAmount))}</b> has been added to your account.`, menuKeys());
  }
  async function findPhoneOf(uid) { try { const u = await db.collection('users').doc(uid).get(); return u.exists ? u.data().phone : ''; } catch (_) { return ''; } }

  // ---------- one update ----------
  async function onMessage(msg) {
    const chat = msg.chat || {}, from = msg.from || {}, text = typeof msg.text === 'string' ? msg.text : '';
    if (chat.type !== 'private') return;   // this bot is customer service in private chats only: it does nothing in groups
    if (from.is_bot) return;
    if (/^\/myid\b/i.test(text)) return say(chat.id, `Your Telegram ID: <code>${esc(from.id)}</code>`);
    if (msg.reply_to_message && (await fromStaff(msg))) return;   // an agent answering a member in a private chat with the bot
    if (/^\/close(@\w+)?\s*$/i.test(text) && (await closePlain(msg, from.username || from.first_name || 'agent'))) return;
    if (/^\/tickets(@\w+)?\b/i.test(text) && targetsOf(await config()).includes(String(chat.id))) return listTickets(chat.id);
    if (/^\/(un)?block(@\w+)?\b/i.test(text) && targetsOf(await config()).includes(String(chat.id))) {   // staff: /unblock 123456789, /block 123456789, or /blocked for the list
      const m = text.match(/^\/(un)?block(?:@\w+)?\s+(\d{5,15})\s*$/i), w = from.username || from.first_name || 'agent';
      if (!m) return say(chat.id, 'To block, reply /block to one of the member\'s messages, or send /block 123456789. To undo: /unblock 123456789. /blocked shows the list.');
      if (m[1]) { await unblockMember(m[2], w); return say(chat.id, `Unblocked <code>${esc(m[2])}</code>.`); }
      if (targetsOf(await config()).includes(m[2])) return say(chat.id, 'That is one of your agents: it cannot be blocked.');
      await blockMember(m[2], {}, w); return say(chat.id, `Blocked <code>${esc(m[2])}</code>. Their "Talk to an agent" now shows nothing.`);
    }
    if (/^\/blocked(@\w+)?\s*$/i.test(text) && targetsOf(await config()).includes(String(chat.id))) { const l = await db.collection('botBlocked').get(); return say(chat.id, l.docs.length ? 'Blocked members:\n' + l.docs.map(d => `<code>${esc(d.id)}</code> ${esc(d.data().name || '')}${d.data().username ? ' @' + esc(d.data().username) : ''}`).join('\n') : 'Nobody is blocked.'); }
    const c = await getChat(chat.id);
    if (!c.lang) { c.lang = i18n.detect(from); await putChat(chat.id, { lang: c.lang }); }   // first contact: the language of the member's Telegram app (English when it is none of ours)
    if (/^\/(language|lang)\b/i.test(text)) return langAsk(chat.id);
    { const cfgG = await config(); if (!(await gateOk(chat.id, from.id, cfgG, c.flow === 'checkin' || c.flow === 'reset'))) return gateAsk(chat.id, cfgG); }
    const recentMsgs = recent(c.flood, 60000); if (recentMsgs.length >= 40) return;
    await putChat(chat.id, { flood: recentMsgs.concat(Date.now()), name: from.first_name || '', username: from.username || '', lastAt: Date.now() });
    if (/^\/start\b/i.test(text) || /^\/menu\b/i.test(text)) { await putChat(chat.id, { flow: '', step: '', data: {} }); return say(chat.id, `Welcome to <b>${esc(await brand())}</b> customer service. How can we help?`, menuKeys()); }
    if (/^\/cancel\b/i.test(text)) { await putChat(chat.id, { flow: '', step: '', data: {} }); return say(chat.id, 'Cancelled.', menuKeys()); }
    if (/^\/end\b/i.test(text)) { if (c.ticketId) { const t = await closeTicket(c.ticketId, 'member'); if (t) await tellAgents(`Ticket #${t.no} was ended by the member.`); } return say(chat.id, 'Conversation ended. Send /start any time.', menuKeys()); }
    if ((c.flow === 'reset' || c.flow === 'reward' || (c.flow === 'checkin' && c.step === 'phone')) && /^\//.test(text)) return say(chat.id, 'I am waiting for the information I asked for. Send it, or send /cancel to stop.');   // a command is never taken as an answer
    if (c.flow === 'reset' && text) return resetStep(chat.id, from, text);
    if (c.flow === 'reward' && text) return rewardClaim(chat.id, text);
    if (c.flow === 'checkin' && text) return checkinStep(chat.id, from, msg, text);
    if (c.ticketId && (await toStaff(chat.id, msg))) return;
    return say(chat.id, 'Please choose what you need:', menuKeys());
  }
  async function onCallback(cb) {
    const data = String(cb.data || ''), chat = cb.message && cb.message.chat, from = cb.from || {};
    tg('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    if (!chat) return;
    if (data.startsWith('rs:')) {
      const cfg = await config(); if (!targetsOf(cfg).includes(String(chat.id))) return;
      const [, act, rid] = data.split(':'); const r = await decideReset(rid, act === 'ok', from.username ? '@' + from.username : from.first_name || 'staff');
      if (!r.ok && r.message) await say(chat.id, r.message); return;
    }
    if (data.startsWith('tk:b:')) {
      const cfg = await config(); if (!targetsOf(cfg).includes(String(chat.id))) return;
      const t = await db.collection('botTickets').doc(data.slice(5)).get(); if (!t.exists) return say(chat.id, 'That ticket was not found.');
      const w = from.username || from.first_name || 'agent', tt = t.data();
      await blockMember(tt.chatId, { name: tt.userName, username: tt.username }, w);
      await tellAgents(`Blocked ${esc(tt.userName || 'a member')}${tt.username ? ' (@' + esc(tt.username) + ')' : ''} (ID <code>${esc(tt.chatId)}</code>) by ${esc(w)}. Their "Talk to an agent" now shows nothing. To undo: /unblock ${esc(tt.chatId)}`); return;
    }
    if (data.startsWith('tk:x:')) {
      const cfg = await config(); if (!targetsOf(cfg).includes(String(chat.id))) return;
      const ok = await closeFull(data.slice(5), from.username || from.first_name || 'agent', chat.id); if (ok) await putChat(chat.id, { lastTicket: '' }); return;
    }
    if (chat.type !== 'private') return;
    { const cfgG = await config(); if (data === 'gate:ok') { if (await gateOk(chat.id, from.id, cfgG)) return say(chat.id, 'Thank you for joining. How can we help?', menuKeys()); return say(chat.id, 'We could not see you in the channel yet. Join it, then tap the button again.', gateKeys(cfgG)); }
      if (!(await gateOk(chat.id, from.id, cfgG, data === 'm:checkin' || data === 'm:reset'))) return gateAsk(chat.id, cfgG); }
    if (data === 'm:lang') return langAsk(chat.id);
    if (data.startsWith('lang:')) { const code = data.slice(5); if (!i18n.CODES.includes(code)) return; await putChat(chat.id, { lang: code }); await say(chat.id, 'Language saved.'); return say(chat.id, `Welcome to <b>${esc(await brand())}</b> customer service. How can we help?`, menuKeys()); }
    if (data === 'm:checkin') return checkinStart(chat.id);
    if (data === 'm:reset') return resetStart(chat.id);
    if (data === 'm:reward') return rewardStart(chat.id);
    if (data === 'm:agent') { if (await isBlocked(chat.id)) return; return openTicket(chat.id, from, ''); }   // a blocked member sees nothing
  }
  // A private channel has no @username: its number ID is what the owner enters in the admin panel. The bot tells it (to the agents) the moment it is made an
  // administrator of a channel, and answers /chatid written in a channel it can read.
  async function onMyChatMember(m) {
    const chat = m.chat || {}, now = m.new_chat_member || {};
    if (chat.type !== 'channel' || !['administrator', 'creator'].includes(now.status)) return;
    await tellAgents(`The bot is now an administrator of the channel <b>${esc(chat.title || '')}</b>.\nChannel ID: <code>${esc(chat.id)}</code>\nEnter this ID in Admin > Telegram, Channel, then press Save.`);
  }
  async function onChannelPost(post) {
    const chat = post.chat || {}; if (chat.type !== 'channel' || !/^\/chatid\b/i.test(String(post.text || ''))) return;
    await say(chat.id, `Channel ID: <code>${esc(chat.id)}</code>`);
  }
  async function handle(u) {
    try {
      st.lastUpdateAt = Date.now();
      if (u.message) await onMessage(u.message); else if (u.callback_query) await onCallback(u.callback_query);
      else if (u.channel_post) await onChannelPost(u.channel_post); else if (u.my_chat_member) await onMyChatMember(u.my_chat_member);
    }
    catch (e) { log.error && log.error('Telegram update failed: ' + e.message); }
  }

  // ---------- the loop ----------
  async function loop() {
    if (st.running) return; st.running = true; st.stop = false; let wait = 1000;
    while (!st.stop) {
      try {
        if (!TOKEN()) { st.lastError = 'TELEGRAM_BOT_TOKEN is not set'; await new Promise(r => setTimeout(r, 10000)); continue; }
        const cfg = await config(true); if (!cfg.enabled) { await new Promise(r => setTimeout(r, 3000)); continue; }
        if (!st.me) { st.me = await tg('getMe', {}); await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {}); }
        const ups = await tg('getUpdates', { offset: st.offset, timeout: POLL_SECS, allowed_updates: ['message', 'callback_query', 'channel_post', 'my_chat_member'] }, (POLL_SECS + 15) * 1000);
        st.polls++; st.lastOkAt = Date.now(); st.lastError = ''; wait = 1000;
        for (const u of ups) { st.offset = u.update_id + 1; await handle(u); }
      } catch (e) {
        st.lastError = e.message; if (e.code === 401) { st.me = null; wait = 30000; } else wait = Math.min(30000, wait * 2);
        await new Promise(r => setTimeout(r, wait));
      }
    }
    st.running = false;
  }
  function start() { if (!st.running) loop().catch(e => { st.running = false; log.error && log.error('Telegram loop: ' + e.message); }); }
  async function stop() { st.stop = true; }

  // ---------- the owner's panel ----------
  const owner = (req, res) => { if (!verifyOwner(req)) { res.status(401).json({ status: 'error', message: 'Unauthorized' }); return false; } return true; };
  app.get('/admin/bot/status', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const cfg = await config(true), pend = await db.collection('botResetRequests').where('status', '==', 'pending').get(), open = await db.collection('botTickets').where('status', '==', 'open').get();
      const recentReq = await db.collection('botResetRequests').orderBy('createdAt', 'desc').limit(15).get().catch(() => ({ docs: [] }));
      res.json({ status: 'success', tokenSet: !!TOKEN(), running: st.running && !!st.me, botUsername: st.me ? st.me.username : '', lastError: st.lastError, gateError: st.gateError, lastOkAt: st.lastOkAt,
        agents: (cfg.agentIds || []).map(String), config: { enabled: cfg.enabled, resetMode: cfg.resetMode, rewardEnabled: cfg.rewardEnabled, rewardAmount: cfg.rewardAmount, rewardMaxAgeDays: cfg.rewardMaxAgeDays, rewardPerDay: cfg.rewardPerDay, checkinEnabled: cfg.checkinEnabled, checkinAmount: cfg.checkinAmount, channelRequired: cfg.channelRequired, channelId: cfg.channelId, channelLink: cfg.channelLink },
        pendingResets: pend.docs.length, openTickets: open.docs.length,
        blocked: (await db.collection('botBlocked').get().catch(() => ({ docs: [] }))).docs.map(d => ({ id: d.id, name: d.data().name || '', username: d.data().username || '', at: d.data().at || 0 })).sort((a, b) => b.at - a.at),
        resets: recentReq.docs.map(d => { const x = d.data(); return { id: x.id, phone: maskPhone(x.phone), status: x.status, at: x.createdAt, who: x.tgUsername ? '@' + x.tgUsername : x.tgName || '' }; }) });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/save', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const b = req.body || {}, p = {};
      if ('enabled' in b) p.enabled = b.enabled === true;
      if ('resetMode' in b) { if (!['auto', 'manual', 'off'].includes(b.resetMode)) return res.status(400).json({ status: 'error', message: 'Password reset must be auto, manual or off.' }); p.resetMode = b.resetMode; }
      if ('rewardEnabled' in b) p.rewardEnabled = b.rewardEnabled === true;
      if ('checkinEnabled' in b) p.checkinEnabled = b.checkinEnabled === true;
      if ('channelRequired' in b) p.channelRequired = b.channelRequired === true;
      if ('channelId' in b) { const v = String(b.channelId || '').trim(); if (v && !/^(@[A-Za-z0-9_]{4,64}|-?\d{5,20})$/.test(v)) return res.status(400).json({ status: 'error', message: 'The channel is its @username (for example @mychannel) or its number ID.' }); p.channelId = v; joinedAt.clear(); }
      if ('channelLink' in b) { const v = String(b.channelLink || '').trim(); if (v && !/^https:\/\/t\.me\/[A-Za-z0-9_+\/.-]{3,100}$/.test(v)) return res.status(400).json({ status: 'error', message: 'The channel link must look like https://t.me/yourchannel' }); p.channelLink = v; }
      for (const [k, lo, hi] of [['rewardAmount', 1, 1000000], ['rewardMaxAgeDays', 1, 365], ['rewardPerDay', 1, 100], ['checkinAmount', 1, 1000000]]) if (k in b) { const n = Math.round(Number(b[k])); if (!Number.isFinite(n) || n < lo || n > hi) return res.status(400).json({ status: 'error', message: `${k} must be a number between ${lo} and ${hi}` }); p[k] = n; }
      await saveConfig(p); await audit('bot_settings_saved', p); res.json({ status: 'success' });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  // agents: Telegram user IDs the bot writes to privately (the ID is the chat ID); each must have pressed Start in the bot once
  app.post('/admin/bot/agent/add', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || '').replace(/\s+/g, '');
    if (!/^\d{5,15}$/.test(id)) return res.status(400).json({ status: 'error', message: 'A Telegram ID is only digits (send /myid to the bot to see yours).' });
    if (!TOKEN()) return res.status(400).json({ status: 'error', message: 'The bot token is not set on the server yet.' });
    try { await tg('sendMessage', { chat_id: id, parse_mode: 'HTML', text: 'You are now a <b>customer service agent</b> of this bot. Member messages and password reset requests will arrive here. Reply to a member message to answer them; reply /close to end a ticket.' }); }
    catch (e) { return res.status(400).json({ status: 'error', message: /blocked|chat not found|forbidden|initiate/i.test(e.message) ? 'The bot cannot write to that ID yet. Open the bot in Telegram, press Start, then add the ID again.' : ('Telegram said: ' + e.message) }); }
    const cfg = await config(true); await saveConfig({ agentIds: Array.from(new Set((cfg.agentIds || []).map(String).concat(id))) }); await audit('bot_agent_added', { id }); res.json({ status: 'success' });
  });
  app.post('/admin/bot/block', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || '').replace(/\s+/g, '');
    if (!/^\d{5,15}$/.test(id)) return res.status(400).json({ status: 'error', message: 'A Telegram ID is only digits.' });
    if (targetsOf(await config(true)).includes(id)) return res.status(400).json({ status: 'error', message: 'That is one of your agents: it cannot be blocked.' });
    try { await blockMember(id, { name: String((req.body || {}).name || '') }, 'owner'); res.json({ status: 'success' }); } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/unblock', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || '').replace(/\s+/g, '');
    if (!/^\d{5,15}$/.test(id)) return res.status(400).json({ status: 'error', message: 'A Telegram ID is only digits.' });
    try { await unblockMember(id, 'owner'); res.json({ status: 'success' }); } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/agent/remove', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || ''); const cfg = await config(true);
    await saveConfig({ agentIds: (cfg.agentIds || []).map(String).filter(x => x !== id) }); await audit('bot_agent_removed', { id }); res.json({ status: 'success' });
  });
  // "Send test": a message to every agent, so the owner sees the bot can reach them
  app.post('/admin/bot/test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true);
    if (!TOKEN()) return res.status(400).json({ status: 'error', message: 'The bot token is not set on the server yet.' });
    const ids = (cfg.agentIds || []).map(String); if (!ids.length) return res.status(400).json({ status: 'error', message: 'No agent added yet.' });
    let bad = 0; for (const a of ids) { const r = await say(a, 'Test message from the admin panel. You will receive tickets and password reset requests here.'); if (!r) bad++; }
    res.status(bad ? 400 : 200).json(bad ? { status: 'error', message: bad + ' agent(s) could not be reached. Each agent must open the bot and press Start.' } : { status: 'success' });
  });
  // "Check the channel": can the bot see the channel and is it an administrator there (needed to see who joined)
  app.post('/admin/bot/channel-test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true);
    if (!TOKEN()) return res.status(400).json({ status: 'error', message: 'The bot token is not set on the server yet.' });
    if (!cfg.channelId) return res.status(400).json({ status: 'error', message: 'Enter the channel first and press Save.' });
    try {
      if (!st.me) st.me = await tg('getMe', {});
      const chat = await tg('getChat', { chat_id: cfg.channelId }), me = await tg('getChatMember', { chat_id: cfg.channelId, user_id: st.me.id });
      if (!['administrator', 'creator'].includes(me.status)) return res.status(400).json({ status: 'error', message: 'The bot is in "' + (chat.title || 'the channel') + '" but it is not an administrator. Make it an administrator of the channel, then try again.' });
      res.json({ status: 'success', title: chat.title || '' });
    } catch (e) { res.status(400).json({ status: 'error', message: 'Telegram said: ' + e.message + '. Add the bot to the channel as an administrator and check the channel name.' }); }
  });
  app.post('/admin/bot/reset/decide', async (req, res) => {
    if (!owner(req, res)) return; const b = req.body || {};
    const r = await decideReset(String(b.id || ''), b.approve === true, 'admin panel'); res.status(r.ok ? 200 : 400).json(r.ok ? { status: 'success' } : { status: 'error', message: r.message || 'Could not do that.' });
  });

  return { start, stop, config, _state: st, _decideReset: decideReset, _i18nMisses: () => st.i18nMisses.slice() };
};

'use strict';
// THE TELEGRAM CUSTOMER-SERVICE BOT.
//
//   * Members talk to the bot in a private chat. Buttons: Reset password / Claim a withdrawal reward / Talk to an agent.
//   * AGENTS: every message from a member who asked for an agent is copied into the STAFF GROUP under a ticket line; an agent answers by REPLYING to
//     it in the group and the answer is copied back to the member (any kind of message: text, photo, voice ...). "/close" (as a reply) ends the ticket.
//   * PASSWORD RESET: the member sends the account number, then the withdrawal account number saved on that account, then the name saved with it
//     EXACTLY as it was saved (capitals count). Everything must match ONE saved withdrawal account. Then, by the owner's setting,
//       auto   -> the bot sets a new random password and sends it to the member;
//       manual -> a request with Approve / Reject buttons goes to the staff group (and the admin panel) and the member gets the password once approved;
//       off    -> the member is handed to an agent.
//     Guards: 5 wrong tries per Telegram account and 6 per member account in 24 h, one bot reset per member per 24 h, never for a banned member, the new
//     password message deletes itself, every reset is written to the admin audit log.
//   * REWARD: the member sends a withdrawal ID (the "ref" shown in Withdrawal Records). If that withdrawal is completed, not older than the owner's limit,
//     not rewarded before and the member is under the daily cap, the reward is added to the account that made it:  "256****678 your reward of UGX 50 has been added to your account."
//   * FEED: every finished duel is posted to the FEED GROUP (masked numbers, duel ID, taps, stake, winnings), several duels per message so Telegram's limits are never hit.
// It reads Telegram with long polling (no webhook, no domain, nothing to open on the firewall) and starts only when TELEGRAM_BOT_TOKEN is set.
// Groups are linked from the admin panel (Bot tab): it shows a code, the owner sends  /link CODE  in the group.
const crypto = require('node:crypto');

const API_BASE = (process.env.NODE_ENV !== 'production' && process.env.TAPDUEL_TELEGRAM_API) || 'https://api.telegram.org';
const POLL_SECS = Number(process.env.TAPDUEL_TELEGRAM_POLL_SECS) || 25;
const DAY = 24 * 3600 * 1000;
const PW_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';   // no 0 O 1 l I: nobody mistypes it
const MOD_DEFAULTS = { modEnabled: false, modLinks: true, modSpam: true, modFlood: true, modJoinLeave: true, modWarn: true, floodMax: 5, floodSecs: 10, strikeLimit: 3, muteMinutes: 30, linkAllow: '', bannedWords: '', welcomeEnabled: false, welcomeText: 'Welcome {name} to {group}! Finished duels are posted here live.', welcomeDeleteSecs: 60, welcomeButtons: [] };
const DEFAULTS = Object.assign({ agentIds: [], enabled: false, resetMode: 'manual', rewardEnabled: false, rewardAmount: 50, rewardMaxAgeDays: 30, rewardPerDay: 3, feedEnabled: true, staffChatId: '', feedChatId: '' }, MOD_DEFAULTS);

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const maskPhone = p => { const s = String(p || ''), at = s.lastIndexOf('@'); if (at > 0) return s.slice(0, Math.min(2, Math.max(1, at - 1))) + '****@' + (s.charAt(at + 1) || '*') + '***'; const d = s.replace(/\D/g, ''); return d.length >= 6 ? d.slice(0, 3) + '****' + d.slice(-3) : '****'; };   // an email login shows as fa****@g***
const digitsOf = s => String(s || '').replace(/\D/g, '');
const nfc = s => String(s == null ? '' : s).normalize('NFC').trim();
const newPassword = () => { let s = ''; for (let i = 0; i < 8; i++) s += PW_ALPHABET[crypto.randomInt(PW_ALPHABET.length)]; return s; };

module.exports = function createBot(ctx) {
  const { app, db, FieldValue, withLock, getSettings, verifyOwner, accountPhone, memberAccountId, setMemberPassword, newStatementId, nowStr, fmtMoney } = ctx;
  const log = ctx.log || console;
  const TOKEN = () => String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const st = { running: false, stop: false, offset: 0, me: null, lastError: '', lastUpdateAt: 0, lastOkAt: 0, polls: 0 };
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
  async function tgForm(method, fd, ms) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms || 60000);
    try { const r = await fetch(API_BASE + '/bot' + TOKEN() + '/' + method, { method: 'POST', body: fd, signal: ac.signal }); const j = await r.json().catch(() => null); if (!j || j.ok !== true) { const e = new Error((j && j.description) || ('Telegram answered ' + r.status)); e.code = j && j.error_code; throw e; } return j.result; }
    finally { clearTimeout(t); }
  }
  const say = (chatId, text, extra) => tg('sendMessage', Object.assign({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }, extra || {})).catch(e => { log.warn && log.warn('Telegram send failed: ' + e.message); return null; });
  const menuKeys = () => ({ reply_markup: { inline_keyboard: [[{ text: 'Reset my password', callback_data: 'm:reset' }], [{ text: 'Claim withdrawal reward', callback_data: 'm:reward' }], [{ text: 'Talk to an agent', callback_data: 'm:agent' }]] } });

  // ---------- settings (owner's switches, kept in their own document) ----------
  async function config(force) {
    if (!force && cfgCache && Date.now() - cfgAt < 3000) return cfgCache;
    let d = {}; try { const s = await db.collection('botConfig').doc('main').get(); d = s.exists ? s.data() : {}; } catch (_) {}
    cfgCache = Object.assign({}, DEFAULTS, d); cfgAt = Date.now(); return cfgCache;
  }
  const saveConfig = async patch => { await db.collection('botConfig').doc('main').set(patch, { merge: true }); cfgCache = null; return config(true); };
  // where tickets and reset requests are delivered: the agents' own private chats with the bot (their Telegram user ID is their chat ID) and, if linked, the staff group
  const targetsOf = cfg => { const t = (Array.isArray(cfg.agentIds) ? cfg.agentIds : []).map(String); if (cfg.staffChatId) t.push(String(cfg.staffChatId)); return Array.from(new Set(t)); };
  const brand = async () => { try { return String((await getSettings()).brandName || 'Matatu'); } catch (_) { return 'Matatu'; } };

  // ---------- small stores ----------
  const chatDoc = id => db.collection('botChats').doc(String(id));
  const getChat = async id => { const s = await chatDoc(id).get(); return s.exists ? s.data() : {}; };
  const putChat = (id, patch) => chatDoc(id).set(Object.assign({ updatedAt: Date.now() }, patch), { merge: true });
  const recent = (arr, ms) => (Array.isArray(arr) ? arr : []).filter(t => Date.now() - t < (ms || DAY));
  async function audit(action, meta) { try { await db.collection('adminAuditLog').add({ actor: 'telegram-bot', role: 'bot', action, meta: meta || {}, ip: null, createdAt: FieldValue.serverTimestamp() }); } catch (_) {} }
  async function ticketNumber() { return withLock('bot:ticketno', async () => { const r = db.collection('botMeta').doc('tickets'), s = await r.get(), n = (s.exists ? Number(s.data().n) || 0 : 0) + 1; await r.set({ n }, { merge: true }); return n; }); }

  // ---------- agents (tickets) ----------
  const closeKeys = ticketId => ({ reply_markup: { inline_keyboard: [[{ text: 'Close ticket', callback_data: 'tk:x:' + ticketId }]] } });
  async function openTicket(chatId, from, why) {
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
    await putChat(msg.chat.id, { lastTicket: ticketId });
    if (!t.exists || t.data().status !== 'open') { await say(msg.chat.id, 'That ticket is closed.', { reply_to_message_id: msg.message_id }); return true; }
    await tg('copyMessage', { chat_id: chatId, from_chat_id: msg.chat.id, message_id: msg.message_id }).catch(e => log.warn && log.warn('copy to member failed: ' + e.message));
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
  async function resetStart(chatId) { await putChat(chatId, { flow: 'reset', step: 'acct', data: {} }); await say(chatId, 'To reset your password I need to check it is really you.\n\n<b>Step 1 of 3</b> - send the <b>email address</b> you log in with, for example <code>name@example.com</code>.\n\nSend /cancel to stop.'); }
  async function resetStep(chatId, from, text) {
    const c = await getChat(chatId), d = c.data || {};
    if (c.step === 'acct') {
      const p = accountPhone(text); if (!p) return say(chatId, 'That does not look like a valid email address. Send it like <code>name@example.com</code> (accounts made with a phone number: <code>0795676789</code>).');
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
    const m = await say(chatId, `Your password has been reset.\n\nLog in with:\n${String(mem.phone).indexOf('@') >= 0 ? 'Email' : 'Number'}: <code>${esc(mem.phone)}</code>\nNew password: <code>${esc(pw)}</code>\n\nCapital and small letters count. Please change it in Account, Login Password, after you log in. For your safety this message deletes itself in 15 minutes.`);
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

  // ---------- withdrawal-ID reward ----------
  async function rewardStart(chatId) {
    const cfg = await config(); if (!cfg.rewardEnabled) return say(chatId, 'Withdrawal rewards are not available right now.', menuKeys());
    await putChat(chatId, { flow: 'reward', step: 'id', data: {} });
    return say(chatId, `Send the <b>withdrawal ID</b> of your completed withdrawal (you find it in Withdrawal Records, it starts with a letter and has numbers).\n\nReward: <b>${esc(fmtMoney(cfg.rewardAmount))}</b> per completed withdrawal.\n\nSend /cancel to stop.`);
  }
  async function rewardClaim(chatId, text) {
    await putChat(chatId, { flow: '', step: '', data: {} });
    const cfg = await config(true); if (!cfg.rewardEnabled) return say(chatId, 'Withdrawal rewards are not available right now.', menuKeys());
    const ref = String(text || '').trim().replace(/\s+/g, '').slice(0, 40); if (!/^[A-Za-z0-9-]{6,40}$/.test(ref)) return say(chatId, 'That is not a withdrawal ID. It looks like <code>B2612061234567</code>.', menuKeys());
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

  // ---------- the live games feed ----------
  let feedBuf = [], feedTimer = null;
  const FEED_MS = Number(process.env.TAPDUEL_TELEGRAM_FEED_MS) || 4000;
  async function feedDuel(info) {
    try {
      const cfg = await config(); if (!TOKEN() || !cfg.enabled || !cfg.feedEnabled || !cfg.feedChatId || !info) return;
      const ph = await Promise.all((info.uids || []).map(findPhoneOf)), t = info.taps || [0, 0], id = String(info.id || '').slice(0, 8).toUpperCase();
      const head = `<b>Game #${esc(id)}</b> - stake ${esc(fmtMoney(info.stake))}`, tt = info.totals || [0, 0];
      let body;
      if (!info.winnerIndex && info.winnerIndex !== 0) body = `Draw: ${esc(maskPhone(ph[0]))} ${tt[0]} : ${tt[1]} ${esc(maskPhone(ph[1]))} (card totals)`;
      else { const w = info.winnerIndex, l = 1 - w; body = `Winner ${esc(maskPhone(ph[w]))} - ${t[w]} cards left\nBeat ${esc(maskPhone(ph[l]))} - ${t[l]} cards left\nWon ${esc(fmtMoney(info.payout))}`; }
      feedBuf.push(head + '\n' + body);
      if (!feedTimer) feedTimer = setTimeout(flushFeed, FEED_MS);
    } catch (e) { log.warn && log.warn('feed: ' + e.message); }
  }
  async function flushFeed() {
    feedTimer = null; const cfg = await config(); const lines = feedBuf; feedBuf = [];
    if (!lines.length || !cfg.feedChatId) return;
    let chunk = [], len = 0; const out = [];
    for (const l of lines) { if (len + l.length > 3500 && chunk.length) { out.push(chunk.join('\n\n')); chunk = []; len = 0; } chunk.push(l); len += l.length + 2; }
    if (chunk.length) out.push(chunk.join('\n\n'));
    for (const text of out) { await say(cfg.feedChatId, text); await new Promise(r => setTimeout(r, 1100)); }
  }

  // ---------- moderating the FEED GROUP (the bot must be an admin there with "Delete messages", and "Restrict members" for the mutes) ----------
  // Removes links, flood, spam, banned words and the "joined / left" lines, welcomes newcomers, mutes repeat offenders. Admins of the group, the owner's agents and the bot itself are never touched.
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
    if (cfg.strikeLimit > 0 && cfg.muteMinutes > 0 && strikes.length >= cfg.strikeLimit) { muted = !!(await tg('restrictChatMember', { chat_id: chatId, user_id: u.id, permissions: { can_send_messages: false }, until_date: Math.floor(Date.now() / 1000) + cfg.muteMinutes * 60 }).catch(e => { log.warn && log.warn('Telegram could not mute (is "Restrict members" allowed?): ' + e.message); return null; })); if (muted) strikeMap.set(key, []); }
    if (cfg.modWarn) await warnTemp(chatId, `${esc(u.first_name || 'Member')}, your message was removed: ${esc(reason)}.${muted ? ` You are muted for ${cfg.muteMinutes} minutes.` : ''}`);
    await audit('bot_group_removed', { chat: String(chatId), user: String(u.id || ''), reason }); return true;
  }
  // the welcome can carry a picture (uploaded in the admin panel; sent once as a file, then by Telegram's file_id) and link buttons ("Register now" ...)
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  const buttonsOf = cfg => (Array.isArray(cfg.welcomeButtons) ? cfg.welcomeButtons : []).filter(b => b && b.text && /^https?:\/\/\S+$/.test(String(b.url || ''))).slice(0, 4).map(b => [{ text: String(b.text).slice(0, 40), url: String(b.url).slice(0, 500) }]);
  // Telegram's animated (custom) emoji: the owner writes [[ID|🔥]] in the welcome text; it is sent as <tg-emoji>. If Telegram does not let this bot use them, the plain emoji is sent instead.
  const richEmoji = escaped => escaped.replace(/\[\[(\d{5,25})\|([^\]\[|<>&]{1,12})\]\]/g, '<tg-emoji emoji-id="$1">$2</tg-emoji>');
  async function sendWelcome(chatId, rich, cfg) {
    const plain = rich.replace(/<tg-emoji[^>]*>([^<]*)<\/tg-emoji>/g, '$1');
    for (const text of (rich === plain ? [rich] : [rich, plain])) { const r = await sendWelcomeOnce(chatId, text, cfg); if (r) return r; }
    return null;
  }
  async function sendWelcomeOnce(chatId, text, cfg) {
    const kb = buttonsOf(cfg), markup = kb.length ? { inline_keyboard: kb } : undefined;
    let media = null; try { const d = await db.collection('botMedia').doc('welcome').get(); media = d.exists ? d.data() : null; } catch (_) {}
    if (media && media.b64) {
      const gif = media.mime === 'image/gif', field = gif ? 'animation' : 'photo', method = gif ? 'sendAnimation' : 'sendPhoto', short = text.length <= 1000;
      try {
        let r;
        if (media.fileId) r = await tg(method, Object.assign({ chat_id: chatId, [field]: media.fileId }, short ? { caption: text, parse_mode: 'HTML' } : {}, short && markup ? { reply_markup: markup } : {}));
        else {
          const fd = new FormData(); fd.append('chat_id', String(chatId)); if (short) { fd.append('caption', text); fd.append('parse_mode', 'HTML'); if (markup) fd.append('reply_markup', JSON.stringify(markup)); }
          fd.append(field, new Blob([Buffer.from(media.b64, 'base64')], { type: media.mime }), 'welcome.' + (EXT[media.mime] || 'jpg')); r = await tgForm(method, fd);
          const id = gif ? (r.animation && r.animation.file_id) : (Array.isArray(r.photo) && r.photo.length ? r.photo[r.photo.length - 1].file_id : ''); if (id) await db.collection('botMedia').doc('welcome').update({ fileId: id }).catch(() => {});
        }
        if (!short) return (await say(chatId, text, markup ? { reply_markup: markup } : {})) || r;
        return r;
      } catch (e) { log.warn && log.warn('welcome picture failed, sending the text only: ' + e.message); if (media.fileId) await db.collection('botMedia').doc('welcome').update({ fileId: '' }).catch(() => {}); }
    }
    return say(chatId, text, markup ? { reply_markup: markup } : {});
  }
  let welcomeBuf = [], welcomeTimer = null;
  function welcomeLater(chatId, names) {
    welcomeBuf = welcomeBuf.concat(names);
    if (!welcomeTimer) welcomeTimer = setTimeout(async () => {
      welcomeTimer = null; const list = Array.from(new Set(welcomeBuf)).slice(0, 8); welcomeBuf = []; const cfg = await config(); if (!cfg.welcomeEnabled || !list.length) return;
      let title = 'this group'; try { title = (await tg('getChat', { chat_id: chatId })).title || title; } catch (_) {}
      const text = richEmoji(esc(String(cfg.welcomeText || MOD_DEFAULTS.welcomeText))).replace(/\{name\}/g, '<b>' + list.map(esc).join(', ') + '</b>').replace(/\{group\}/g, esc(title));
      const m = await sendWelcome(chatId, text, cfg); if (m && cfg.welcomeDeleteSecs > 0) { const t = setTimeout(() => tg('deleteMessage', { chat_id: chatId, message_id: m.message_id }).catch(() => {}), cfg.welcomeDeleteSecs * 1000); t.unref && t.unref(); }
    }, 2500);
  }
  async function moderate(msg) {
    const cfg = await config(); if (!cfg.modEnabled) return false;
    const chatId = msg.chat.id;
    if (msg.new_chat_members || msg.left_chat_member) {
      if (msg.new_chat_members) { const humans = msg.new_chat_members.filter(m => !m.is_bot); if (cfg.welcomeEnabled && humans.length) welcomeLater(chatId, humans.map(m => m.first_name || 'friend')); }
      if (cfg.modJoinLeave) await del(chatId, msg.message_id);
      return true;
    }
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
  async function onMessage(msg) {
    const chat = msg.chat || {}, from = msg.from || {}, text = typeof msg.text === 'string' ? msg.text : '';
    if (chat.type !== 'private') {
      { const fc = (await config()).feedChatId; if (fc && String(chat.id) === String(fc) && (await moderate(msg))) return; }   // the feed group is looked after
      // groups: only /link, /chatid and the agent replies
      const cmd = (text.match(/^\/(\w+)(?:@\w+)?(?:\s+(\S+))?/) || []);
      if (!msg.reply_to_message && cmd[1] === 'close' && (await closePlain(msg, (msg.from && (msg.from.username || msg.from.first_name)) || 'agent'))) return;
      if (cmd[1] === 'tickets' && targetsOf(await config()).includes(String(chat.id))) return listTickets(chat.id);
      if (cmd[1] === 'chatid') return say(chat.id, `This chat's ID: <code>${esc(chat.id)}</code>`);
      if (cmd[1] === 'link') return linkGroup(chat, cmd[2]);
      return fromStaff(msg);
    }
    if (from.is_bot) return;
    { const ents = (msg.entities || []).filter(e => e.type === 'custom_emoji'), codes = ents.map(e => `<code>[[${esc(e.custom_emoji_id)}|${esc(text.slice(e.offset, e.offset + e.length) || '*')}]]</code>`);
      if (msg.sticker && msg.sticker.custom_emoji_id) codes.push(`<code>[[${esc(msg.sticker.custom_emoji_id)}|${esc(msg.sticker.emoji || '*')}]]</code>`);
      if (codes.length) return say(chat.id, 'Animated emoji code' + (codes.length > 1 ? 's' : '') + ' - copy and paste into your welcome message:\n' + codes.join(' ')); }
    if (/^\/myid\b/i.test(text)) return say(chat.id, `Your Telegram ID: <code>${esc(from.id)}</code>`);
    if (msg.reply_to_message && (await fromStaff(msg))) return;   // an agent answering a member in a private chat with the bot
    if (/^\/close(@\w+)?\s*$/i.test(text) && (await closePlain(msg, from.username || from.first_name || 'agent'))) return;
    if (/^\/tickets(@\w+)?\b/i.test(text) && targetsOf(await config()).includes(String(chat.id))) return listTickets(chat.id);
    const c = await getChat(chat.id);
    const recentMsgs = recent(c.flood, 60000); if (recentMsgs.length >= 40) return;
    await putChat(chat.id, { flood: recentMsgs.concat(Date.now()), name: from.first_name || '', username: from.username || '', lastAt: Date.now() });
    if (/^\/start\b/i.test(text) || /^\/menu\b/i.test(text)) { await putChat(chat.id, { flow: '', step: '', data: {} }); return say(chat.id, `Welcome to <b>${esc(await brand())}</b> customer service. How can we help?`, menuKeys()); }
    if (/^\/cancel\b/i.test(text)) { await putChat(chat.id, { flow: '', step: '', data: {} }); return say(chat.id, 'Cancelled.', menuKeys()); }
    if (/^\/end\b/i.test(text)) { if (c.ticketId) { const t = await closeTicket(c.ticketId, 'member'); if (t) await tellAgents(`Ticket #${t.no} was ended by the member.`); } return say(chat.id, 'Conversation ended. Send /start any time.', menuKeys()); }
    if ((c.flow === 'reset' || c.flow === 'reward') && /^\//.test(text)) return say(chat.id, 'I am waiting for the information I asked for. Send it, or send /cancel to stop.');   // a command is never taken as an answer
    if (c.flow === 'reset' && text) return resetStep(chat.id, from, text);
    if (c.flow === 'reward' && text) return rewardClaim(chat.id, text);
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
    if (data.startsWith('tk:x:')) {
      const cfg = await config(); if (!targetsOf(cfg).includes(String(chat.id))) return;
      const ok = await closeFull(data.slice(5), from.username || from.first_name || 'agent', chat.id); if (ok) await putChat(chat.id, { lastTicket: '' }); return;
    }
    if (chat.type !== 'private') return;
    if (data === 'm:reset') return resetStart(chat.id);
    if (data === 'm:reward') return rewardStart(chat.id);
    if (data === 'm:agent') return openTicket(chat.id, from, '');
  }
  async function linkGroup(chat, code) {
    const cfg = await config(true), p = cfg.pairCode && cfg.pairExpires > Date.now() && code && code === cfg.pairCode ? cfg.pairRole : '';
    if (!p) return say(chat.id, 'That link code is not valid, or it expired. Make a new one in the admin panel (Bot tab).');
    await saveConfig({ [p === 'staff' ? 'staffChatId' : 'feedChatId']: String(chat.id), pairCode: '', pairRole: '', pairExpires: 0 });
    return say(chat.id, p === 'staff' ? 'This group is now the <b>staff group</b>: member messages and password reset requests arrive here. Reply to a ticket message to answer the member.' : 'This group is now the <b>duel feed</b>: finished duels are posted here.');
  }
  async function handle(u) {
    try { st.lastUpdateAt = Date.now(); if (u.message) await onMessage(u.message); else if (u.callback_query) await onCallback(u.callback_query); }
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
        const ups = await tg('getUpdates', { offset: st.offset, timeout: POLL_SECS, allowed_updates: ['message', 'callback_query'] }, (POLL_SECS + 15) * 1000);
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
  async function stop() { st.stop = true; if (feedBuf.length) { try { await flushFeed(); } catch (_) {} } }

  // ---------- the owner's panel ----------
  const owner = (req, res) => { if (!verifyOwner(req)) { res.status(401).json({ status: 'error', message: 'Unauthorized' }); return false; } return true; };
  app.get('/admin/bot/status', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const cfg = await config(true), pend = await db.collection('botResetRequests').where('status', '==', 'pending').get(), open = await db.collection('botTickets').where('status', '==', 'open').get();
      const recentReq = await db.collection('botResetRequests').orderBy('createdAt', 'desc').limit(15).get().catch(() => ({ docs: [] }));
      res.json({ status: 'success', tokenSet: !!TOKEN(), running: st.running && !!st.me, botUsername: st.me ? st.me.username : '', lastError: st.lastError, lastOkAt: st.lastOkAt,
        welcomeImage: await (async () => { try { const d = await db.collection('botMedia').doc('welcome').get(); return d.exists && d.data().b64 ? { mime: d.data().mime, kb: Math.round((d.data().size || 0) / 1024) } : null; } catch (_) { return null; } })(), agents: (cfg.agentIds || []).map(String), config: { enabled: cfg.enabled, resetMode: cfg.resetMode, rewardEnabled: cfg.rewardEnabled, rewardAmount: cfg.rewardAmount, rewardMaxAgeDays: cfg.rewardMaxAgeDays, rewardPerDay: cfg.rewardPerDay, feedEnabled: cfg.feedEnabled, mod: Object.fromEntries(Object.keys(MOD_DEFAULTS).map(k => [k, cfg[k]])), staffLinked: !!cfg.staffChatId, feedLinked: !!cfg.feedChatId },
        pairCode: cfg.pairCode && cfg.pairExpires > Date.now() ? { code: cfg.pairCode, role: cfg.pairRole, secondsLeft: Math.ceil((cfg.pairExpires - Date.now()) / 1000) } : null,
        pendingResets: pend.docs.length, openTickets: open.docs.length,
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
      if ('feedEnabled' in b) p.feedEnabled = b.feedEnabled === true;
      for (const k of ['modEnabled', 'modLinks', 'modSpam', 'modFlood', 'modJoinLeave', 'modWarn', 'welcomeEnabled']) if (k in b) p[k] = b[k] === true;
      if ('welcomeButtons' in b) {
        if (!Array.isArray(b.welcomeButtons) || b.welcomeButtons.length > 4) return res.status(400).json({ status: 'error', message: 'At most 4 buttons.' });
        const out = []; for (const x of b.welcomeButtons) { const text = String((x && x.text) || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 40), url = String((x && x.url) || '').trim(); if (!text && !url) continue; if (!text) return res.status(400).json({ status: 'error', message: 'Every button needs a name.' }); if (!/^https?:\/\/[^\s]{3,480}$/.test(url)) return res.status(400).json({ status: 'error', message: 'The link of "' + text + '" must start with https://' }); out.push({ text, url }); }
        p.welcomeButtons = out;
      }
      for (const [k, max] of [['bannedWords', 8000], ['linkAllow', 2000], ['welcomeText', 1000]]) if (k in b) p[k] = String(b[k] == null ? '' : b[k]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
      for (const [k, lo, hi] of [['rewardAmount', 1, 1000000], ['rewardMaxAgeDays', 1, 365], ['rewardPerDay', 1, 100], ['floodMax', 2, 30], ['floodSecs', 3, 60], ['strikeLimit', 0, 20], ['muteMinutes', 0, 10080], ['welcomeDeleteSecs', 0, 3600]]) if (k in b) { const n = Math.round(Number(b[k])); if (!Number.isFinite(n) || n < lo || n > hi) return res.status(400).json({ status: 'error', message: `${k} must be a number between ${lo} and ${hi}` }); p[k] = n; }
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
  app.post('/admin/bot/agent/remove', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || ''); const cfg = await config(true);
    await saveConfig({ agentIds: (cfg.agentIds || []).map(String).filter(x => x !== id) }); await audit('bot_agent_removed', { id }); res.json({ status: 'success' });
  });
  // the welcome picture: sent as base64 from the admin panel, checked by its first bytes, kept in its own document
  app.post('/admin/bot/welcome-image', async (req, res) => {
    if (!owner(req, res)) return;
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).data || ''));
    if (!m) return res.status(400).json({ status: 'error', message: 'Choose a JPG, PNG, WEBP or GIF picture.' });
    const buf = Buffer.from(m[2], 'base64'); if (buf.length < 100) return res.status(400).json({ status: 'error', message: 'That picture is empty.' }); if (buf.length > 3 * 1024 * 1024) return res.status(400).json({ status: 'error', message: 'The picture is too big (3 MB at most).' });
    const head = buf.subarray(0, 12), okMagic = (m[1] === 'image/jpeg' && head[0] === 0xff && head[1] === 0xd8) || (m[1] === 'image/png' && head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) || (m[1] === 'image/webp' && head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP') || (m[1] === 'image/gif' && head.subarray(0, 3).toString() === 'GIF');
    if (!okMagic) return res.status(400).json({ status: 'error', message: 'That file is not really a ' + m[1].split('/')[1].toUpperCase() + ' picture.' });
    await db.collection('botMedia').doc('welcome').set({ mime: m[1], b64: m[2], size: buf.length, fileId: '', at: Date.now() }); await audit('bot_welcome_image_set', { size: buf.length }); res.json({ status: 'success', kb: Math.round(buf.length / 1024) });
  });
  app.get('/admin/bot/welcome-image', async (req, res) => {
    if (!owner(req, res)) return; const d = await db.collection('botMedia').doc('welcome').get();
    res.json(d.exists && d.data().b64 ? { status: 'success', dataUrl: 'data:' + d.data().mime + ';base64,' + d.data().b64 } : { status: 'success', dataUrl: '' });
  });
  app.post('/admin/bot/welcome-image/remove', async (req, res) => { if (!owner(req, res)) return; await db.collection('botMedia').doc('welcome').set({ mime: '', b64: '', size: 0, fileId: '', at: Date.now() }); res.json({ status: 'success' }); });
  app.post('/admin/bot/welcome-test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true); if (!TOKEN()) return res.status(400).json({ status: 'error', message: 'The bot token is not set on the server yet.' }); if (!cfg.feedChatId) return res.status(400).json({ status: 'error', message: 'The duel feed group is not linked yet.' });
    let title = 'this group'; try { title = (await tg('getChat', { chat_id: cfg.feedChatId })).title || title; } catch (_) {}
    const text = richEmoji(esc(String(cfg.welcomeText || MOD_DEFAULTS.welcomeText))).replace(/\{name\}/g, '<b>Test member</b>').replace(/\{group\}/g, esc(title)), r = await sendWelcome(cfg.feedChatId, text, cfg);
    res.status(r ? 200 : 400).json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Is the bot an admin of the group?' });
  });
  app.post('/admin/bot/pair', async (req, res) => {
    if (!owner(req, res)) return;
    const role = (req.body || {}).role === 'feed' ? 'feed' : 'staff', code = crypto.randomBytes(4).toString('hex').toUpperCase();
    await saveConfig({ pairCode: code, pairRole: role, pairExpires: Date.now() + 10 * 60 * 1000 });
    res.json({ status: 'success', code, role, command: '/link ' + code, expiresInSec: 600 });
  });
  app.post('/admin/bot/unlink', async (req, res) => {
    if (!owner(req, res)) return; const role = (req.body || {}).role === 'feed' ? 'feedChatId' : 'staffChatId';
    await saveConfig({ [role]: '' }); res.json({ status: 'success' });
  });
  app.post('/admin/bot/test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true), role = (req.body || {}).role === 'feed' ? 'feedChatId' : 'staffChatId';
    if (!TOKEN()) return res.status(400).json({ status: 'error', message: 'The bot token is not set on the server yet.' });
    if ((req.body || {}).role === 'agent') { const ids = (cfg.agentIds || []).map(String); if (!ids.length) return res.status(400).json({ status: 'error', message: 'No agent added yet.' }); let bad = 0; for (const a of ids) { const r = await say(a, 'Test message from the admin panel. You will receive tickets here.'); if (!r) bad++; } return res.status(bad ? 400 : 200).json(bad ? { status: 'error', message: bad + ' agent(s) could not be reached. They must press Start in the bot.' } : { status: 'success' }); }
    if (!cfg[role]) return res.status(400).json({ status: 'error', message: 'That group is not linked yet.' });
    const r = await say(cfg[role], 'Test message from the admin panel. The bot can write in this group.'); res.json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Is the bot still in the group?' });
  });
  app.post('/admin/bot/reset/decide', async (req, res) => {
    if (!owner(req, res)) return; const b = req.body || {};
    const r = await decideReset(String(b.id || ''), b.approve === true, 'admin panel'); res.status(r.ok ? 200 : 400).json(r.ok ? { status: 'success' } : { status: 'error', message: r.message || 'Could not do that.' });
  });

  return { start, stop, feedDuel, config, _state: st, _decideReset: decideReset };
};

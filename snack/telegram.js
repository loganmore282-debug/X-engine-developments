'use strict';
// THE SNACK TELEGRAM BOT.
//
//   * The GROUP: looked after like Tap Duel's feed group (links, spam, flood, banned words, "joined/left" lines, warnings, mutes) and new members get a
//     welcome (text, one picture, up to 4 link buttons, animated emoji). Group admins are never touched.
//   * PRIVATE CHAT (buttons with emojis, English or French by the member's Telegram language):
//       - the member must be IN THE GROUP to use the bot (the owner can switch this off);
//       - "Daily check-in": once a day (Cameroon day), the reward set in the admin panel. NO password: the member sends their phone number once;
//       - "Referral rewards": the owner sets targets ("5 friends -> FCFA 1,000"); each target pays once per member, counting the direct friends who
//         bought a product (the owner can also count every registered friend).
//     There is NO password reset through the bot, on purpose.
// It reads Telegram with long polling (no webhook, no domain, nothing to open on the firewall) and starts only when TELEGRAM_BOT_TOKEN is set AND the
// owner switched it on in Admin > Telegram. The group is linked from the admin panel: it shows a code, the owner sends  /link CODE  in the group.
const crypto = require('node:crypto');

const API_BASE = (process.env.NODE_ENV !== 'production' && process.env.SNACK_TELEGRAM_API) || 'https://api.telegram.org';
const POLL_SECS = Number(process.env.SNACK_TELEGRAM_POLL_SECS) || 25;
const DAY = 24 * 3600 * 1000;
const MOD_DEFAULTS = { modEnabled: false, modLinks: true, modSpam: true, modFlood: true, modJoinLeave: true, modWarn: true, floodMax: 5, floodSecs: 10, strikeLimit: 3, muteMinutes: 30, linkAllow: '', bannedWords: '', welcomeEnabled: false, welcomeText: 'Welcome {name} to {group}!', welcomeDeleteSecs: 60, welcomeButtons: [] };
// The owner's referral tasks (Tâche 1 .. 8): friends needed -> reward in FCFA.
const DEFAULT_TIERS = [[5, 2000], [10, 4000], [20, 8000], [40, 16000], [60, 24000], [100, 40000], [150, 60000], [200, 80000]].map(([count, reward]) => ({ count, reward }));
// botLang: 'fr' (default: the bot always speaks French), 'en', or 'auto' (each member's own Telegram language).
const DEFAULTS = Object.assign({ enabled: false, groupChatId: '', requireGroup: true, checkinEnabled: false, checkinReward: 20, refTiers: DEFAULT_TIERS, refEnabled: true, refAuto: true, refNeedPurchase: true, botLang: 'fr' }, MOD_DEFAULTS, { welcomeText: 'Bienvenue {name} dans {group} !' });

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const maskPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 6 ? '+' + d.slice(0, 3) + '****' + d.slice(-3) : '****'; };

// What the bot says, in English and French (the member's Telegram language decides).
const TX = {
  en: {
    hello: b => `Welcome to <b>${b}</b> 👋\nWhat would you like to do?`,
    join: '🔒 To use this bot, please join our group first, then tap “I have joined”.',
    notYet: '😕 I cannot see you in the group yet. Join it, then tap “I have joined”.',
    joinBtn: '📢 Join our group', joinedBtn: '✅ I have joined',
    askPhone: (hint) => `📱 Send your phone number (${hint}) so I know which account to use. No password is needed.`,
    badPhone: hint => `That does not look like a valid number. Send ${hint}.`,
    notFound: m => `I cannot find an account with ${m}. Check the number and try again.`,
    banned: '⛔ This account is suspended. Please contact customer service.',
    unfinished: 'This account has not finished its registration yet. Finish it in the app first.',
    linked: m => `✅ Linked to account <b>${m}</b>.`,
    tooMany: '⏳ Too many tries. Please try again tomorrow.',
    ciOff: 'Daily check-in is not open right now.',
    ciOk: (amt, m) => `✅ Check-in done! <b>${amt}</b> was added to account ${m}.\nCome back tomorrow for more 🎁`,
    ciAgain: 'You have already checked in today. Come back tomorrow! 🌙',
    rrOff: 'Referral rewards are not open right now.',
    rrHead: (n, needBuy) => `🎯 <b>Referral rewards</b>\nYou have <b>${n}</b> ${needBuy ? 'level-1 investor(s) (friends who joined with your code and bought a product)' : 'friend(s) who joined with your code'}.`,
    rrPaid: (amt, m) => `🎉 Reward added: <b>${amt}</b> to account ${m}!`,
    rrNone: 'No new target reached yet. Keep inviting! 💪',
    rrAuto: (lines, amt, m) => `🎉 <b>Referral reward!</b>\n${lines.join('\n')}\n\n<b>${amt}</b> was added to account ${m}. Keep inviting! 💪`,
    rrAll: 'You have received every reward. Thank you! 🏆',
    chg: '🔄 Send the new phone number.',
    err: 'Something went wrong. Please try again in a moment.',
    cancel: 'Cancelled.',
    btnCheckin: '✅ Daily check-in', btnRef: '🎯 Referral rewards', btnChange: '🔄 Change number',
    tier: (i, count, amt, done) => `${done ? '✅' : '⬜'} Task ${i}: invite ${count} level-1 investors → Reward: ${amt}${done ? ' (received)' : ''}`,
    removed: (name, why, muted) => `${name}, your message was removed: ${why}.${muted ? ` You are muted for ${muted} minutes.` : ''}`,
    why: { flood: 'too many messages too fast', links: 'links are not allowed here', word: 'a word that is not allowed here', fwd: 'forwarded messages are not allowed here', mention: 'too many mentions', long: 'message too long', dup: 'the same message again and again' },
    emoji: codes => 'Animated emoji code' + (codes.length > 1 ? 's' : '') + ' - copy and paste into your welcome message:\n' + codes.join(' ')
  },
  fr: {
    hello: b => `Bienvenue sur <b>${b}</b> 👋\nQue souhaitez-vous faire ?`,
    join: '🔒 Pour utiliser ce bot, rejoignez d’abord notre groupe, puis touchez « J’ai rejoint ».',
    notYet: '😕 Je ne vous vois pas encore dans le groupe. Rejoignez-le, puis touchez « J’ai rejoint ».',
    joinBtn: '📢 Rejoindre notre groupe', joinedBtn: '✅ J’ai rejoint',
    askPhone: hint => `📱 Envoyez votre numéro de téléphone (${hint}) pour que je sache quel compte utiliser. Aucun mot de passe n’est nécessaire.`,
    badPhone: hint => `Ce numéro n’est pas valide. Envoyez ${hint}.`,
    notFound: m => `Je ne trouve aucun compte avec ${m}. Vérifiez le numéro et réessayez.`,
    banned: '⛔ Ce compte est suspendu. Veuillez contacter le service client.',
    unfinished: 'Ce compte n’a pas encore terminé son inscription. Terminez-la d’abord dans l’application.',
    linked: m => `✅ Relié au compte <b>${m}</b>.`,
    tooMany: '⏳ Trop d’essais. Réessayez demain.',
    ciOff: 'La présence quotidienne n’est pas ouverte pour le moment.',
    ciOk: (amt, m) => `✅ Présence enregistrée ! <b>${amt}</b> ont été ajoutés au compte ${m}.\nRevenez demain pour en recevoir plus 🎁`,
    ciAgain: 'Vous avez déjà pointé aujourd’hui. Revenez demain ! 🌙',
    rrOff: 'Les récompenses de parrainage ne sont pas ouvertes pour le moment.',
    rrHead: (n, needBuy) => `🎯 <b>Récompenses de parrainage</b>\nVous avez <b>${n}</b> ${needBuy ? 'investisseur(s) de niveau 1 (amis inscrits avec votre code ayant acheté un produit)' : 'ami(s) inscrit(s) avec votre code'}.`,
    rrPaid: (amt, m) => `🎉 Récompense ajoutée : <b>${amt}</b> sur le compte ${m} !`,
    rrNone: 'Aucun nouvel objectif atteint. Continuez à inviter ! 💪',
    rrAuto: (lines, amt, m) => `🎉 <b>Récompense de parrainage !</b>\n${lines.join('\n')}\n\n<b>${amt}</b> ont été ajoutés au compte ${m}. Continuez à inviter ! 💪`,
    rrAll: 'Vous avez reçu toutes les récompenses. Merci ! 🏆',
    chg: '🔄 Envoyez le nouveau numéro de téléphone.',
    err: 'Une erreur est survenue. Réessayez dans un instant.',
    cancel: 'Annulé.',
    btnCheckin: '✅ Présence quotidienne', btnRef: '🎯 Récompenses de parrainage', btnChange: '🔄 Changer de numéro',
    tier: (i, count, amt, done) => `${done ? '✅' : '⬜'} Tâche ${i} : inviter ${count} investisseurs de niveau 1 → Récompense : ${amt}${done ? ' (reçu)' : ''}`,
    removed: (name, why, muted) => `${name}, votre message a été supprimé : ${why}.${muted ? ` Vous êtes en sourdine pendant ${muted} minutes.` : ''}`,
    why: { flood: 'trop de messages trop vite', links: 'les liens ne sont pas autorisés ici', word: 'un mot non autorisé ici', fwd: 'les messages transférés ne sont pas autorisés ici', mention: 'trop de mentions', long: 'message trop long', dup: 'le même message encore et encore' },
    emoji: codes => 'Code' + (codes.length > 1 ? 's' : '') + ' d’émoji animé - copiez-collez dans votre message de bienvenue :\n' + codes.join(' ')
  }
};
const langOf = (from, cfg) => { const mode = cfg && (cfg.botLang === 'en' || cfg.botLang === 'auto') ? cfg.botLang : 'fr'; return mode === 'auto' ? ((from && /^fr/i.test(String(from.language_code || ''))) ? 'fr' : 'en') : mode; };
// French reads 2 000, English 2,000.
const numFmt = (str, lang) => lang === 'fr' ? String(str).replace(/,/g, '\u202f') : String(str);

module.exports = function createBot(ctx) {
  const { app, db, FieldValue, withLock, getSettings, verifyOwner, memberAccountId, cleanPhone, eatNow, newStatementId, nowStr, money, phoneHint } = ctx;
  const log = ctx.log || console;
  const TOKEN = () => String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const st = { running: false, stop: false, offset: 0, me: null, lastError: '', groupError: '', lastUpdateAt: 0, lastOkAt: 0, polls: 0 };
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
  const kb = rows => ({ reply_markup: { inline_keyboard: rows } });

  // ---------- the owner's settings (kept in their own document) ----------
  async function config(force) {
    if (!force && cfgCache && Date.now() - cfgAt < 3000) return cfgCache;
    let d = {}; try { const s = await db.collection('botConfig').doc('main').get(); d = s.exists ? s.data() : {}; } catch (_) {}
    cfgCache = Object.assign({}, DEFAULTS, d); cfgAt = Date.now(); return cfgCache;
  }
  const saveConfig = async patch => { await db.collection('botConfig').doc('main').set(patch, { merge: true }); cfgCache = null; return config(true); };
  const brand = async () => { try { return String((await getSettings()).brandName || 'Snack'); } catch (_) { return 'Snack'; } };
  const chatDoc = id => db.collection('botChats').doc(String(id));
  const getChat = async id => { const s = await chatDoc(id).get(); return s.exists ? s.data() : {}; };
  const putChat = (id, patch) => chatDoc(id).set(Object.assign({ updatedAt: Date.now() }, patch), { merge: true });
  const recent = (arr, ms) => (Array.isArray(arr) ? arr : []).filter(t => Date.now() - t < (ms || DAY));
  async function audit(action, meta) { try { await db.collection('adminAuditLog').add({ actor: 'telegram-bot', role: 'bot', action, meta: meta || {}, ip: null, createdAt: FieldValue.serverTimestamp() }); } catch (_) {} }

  // ---------- who may use the bot: members of the group ----------
  const memberCache = new Map();
  async function inGroup(cfg, userId) {
    if (!cfg.requireGroup || !cfg.groupChatId) return true;    // not asked for, or no group linked yet: nothing to check
    const k = String(userId), c = memberCache.get(k); if (c && Date.now() - c.t < 60 * 1000) return c.v;
    let v = true;
    try {
      const m = await tg('getChatMember', { chat_id: cfg.groupChatId, user_id: userId });
      v = ['creator', 'administrator', 'member'].includes(m.status) || (m.status === 'restricted' && m.is_member !== false);
      st.groupError = '';
    } catch (e) { st.groupError = e.message; v = true; log.warn && log.warn('Telegram could not check the group (is the bot an admin of it?): ' + e.message); }   // Telegram not answering must never lock everybody out
    memberCache.set(k, { t: Date.now(), v }); if (memberCache.size > 5000) memberCache.clear(); return v;
  }
  async function groupUrl() { try { const u = String((await getSettings()).telegramGroup || '').trim(); return /^https:\/\/[^\s]{3,300}$/.test(u) ? u : ''; } catch (_) { return ''; } }
  async function askJoin(chatId, lang, again) {
    const t = TX[lang], url = await groupUrl(), rows = []; if (url) rows.push([{ text: t.joinBtn, url }]); rows.push([{ text: t.joinedBtn, callback_data: 'ok:join' }]);
    return say(chatId, again ? t.notYet : t.join, kb(rows));
  }

  // ---------- members, check-in, referral rewards ----------
  async function memberByPhone(local) {
    const phone = cleanPhone(local); if (!phone) return { bad: true };
    const a = await db.collection('authAccounts').doc(memberAccountId(phone)).get(); if (!a.exists || !a.data().uid) return { phone, missing: true };
    const u = await db.collection('users').doc(String(a.data().uid)).get(); if (!u.exists) return { phone, missing: true };
    return { phone, uid: u.id, user: u.data() };
  }
  const menuRows = (t, linked) => { const rows = [[{ text: t.btnCheckin, callback_data: 'm:ci' }], [{ text: t.btnRef, callback_data: 'm:rr' }]]; if (linked) rows.push([{ text: t.btnChange, callback_data: 'm:chg' }]); return rows; };
  async function showMenu(chatId, lang, text) { const c = await getChat(chatId); return say(chatId, text || TX[lang].hello(esc(await brand())), kb(menuRows(TX[lang], !!c.memberId))); }
  const dayKey = () => eatNow().toISOString().slice(0, 10);
  async function pay(uid, amount, type, description, extra) {
    const { date, time } = nowStr();
    await db.collection('transactions').add(Object.assign({ userId: uid, statementId: newStatementId(), type, description, amount, status: 'success', date, time, createdAt: FieldValue.serverTimestamp() }, extra || {}));
  }
  async function checkin(chatId, lang, c) {
    const t = TX[lang], cfg = await config(); const amount = Math.round(Number(cfg.checkinReward) || 0);
    if (!cfg.checkinEnabled || amount <= 0) return showMenu(chatId, lang, t.ciOff);
    const uid = c.memberId, today = dayKey(); let out = null;
    await withLock('botci:' + uid, async () => {
      const u = await db.collection('users').doc(uid).get();
      if (!u.exists) { out = t.notFound(esc(c.phoneMasked || '')); return; }
      if (u.data().status === 'banned') { out = t.banned; return; }
      if (u.data().registrationDone === false) { out = t.unfinished; return; }
      const applied = await withLock('bal:' + uid, () => db.collection('users').doc(uid).updateIf({ botCheckinDay: { $ne: today } }, { walletBalance: FieldValue.increment(amount), totalEarned: FieldValue.increment(amount), botCheckinDay: today }));
      if (!applied) { out = t.ciAgain; return; }
      await pay(uid, amount, 'checkin', 'Daily check-in', {});
      out = t.ciOk(esc(numFmt(money(amount), lang)), esc(c.phoneMasked || ''));
    });
    return showMenu(chatId, lang, out);
  }
  const tiersOf = cfg => (Array.isArray(cfg.refTiers) ? cfg.refTiers : []).map(x => ({ count: Math.round(Number(x && x.count)), reward: Math.round(Number(x && x.reward)) })).filter(x => x.count > 0 && x.reward > 0).sort((a, b) => a.count - b.count);
  // An empty saved list (rows left blank) means "the 8 default tasks", never "no tasks"; the switch below is how the owner closes referral rewards.
  const tiersFull = cfg => { const t = tiersOf(cfg); return t.length ? t : DEFAULT_TIERS.map(x => Object.assign({}, x)); };
  async function validFriends(uid, needBuy) {
    const snap = await db.collection('users').where('referredBy', '==', uid).get(); let n = 0;
    snap.forEach(d => { const v = d.data(); if (v.status === 'banned' || v.registrationDone === false) return; if (needBuy && !(Number(v.totalInvested) > 0)) return; n++; });
    return n;
  }
  // Pays every target the member has reached and not yet received. ONE place for the button and for the automatic trigger: it runs under the member's
  // lock, and each target is guarded by an atomic updateIf on botRefClaimed, so it can never pay twice (two taps, a tap and an automatic run, two friends buying at once).
  async function claimTargets(uid, cfg, tiers) {
    let res = null;
    await withLock('botref:' + uid, async () => {
      const u = await db.collection('users').doc(uid).get();
      if (!u.exists) { res = { s: 'notfound' }; return; }
      if (u.data().status === 'banned') { res = { s: 'banned' }; return; }
      if (u.data().registrationDone === false) { res = { s: 'unfinished' }; return; }
      const n = await validFriends(uid, cfg.refNeedPurchase !== false); let paid = 0; const won = [];
      for (let i = 0; i < tiers.length; i++) {
        const tier = tiers[i]; if (n < tier.count) break;
        const key = 'r' + tier.count;
        const applied = await withLock('bal:' + uid, () => db.collection('users').doc(uid).updateIf({ botRefClaimed: { $ne: key } }, { walletBalance: FieldValue.increment(tier.reward), totalEarned: FieldValue.increment(tier.reward), botRefClaimed: FieldValue.arrayUnion(key) }));
        if (!applied) continue;
        await pay(uid, tier.reward, 'referral_target', 'Referral target: ' + tier.count + ' friend(s)', { targetKey: key }); paid += tier.reward; won.push({ i: i + 1, tier });
      }
      const fresh = await db.collection('users').doc(uid).get();
      res = { s: 'ok', n, paid, won, got: (fresh.exists && Array.isArray(fresh.data().botRefClaimed)) ? fresh.data().botRefClaimed : [] };
      if (paid > 0) await audit('bot_referral_reward', { uid, amount: paid });
    });
    return res;
  }
  async function referral(chatId, lang, c) {
    const t = TX[lang], cfg = await config(), tiers = tiersFull(cfg);
    if (cfg.refEnabled === false) return showMenu(chatId, lang, t.rrOff);
    const r = await claimTargets(c.memberId, cfg, tiers); let out;
    if (r.s === 'notfound') out = t.notFound(esc(c.phoneMasked || '')); else if (r.s === 'banned') out = t.banned; else if (r.s === 'unfinished') out = t.unfinished;
    else {
      const lines = tiers.map((x, i) => t.tier(i + 1, x.count, esc(numFmt(money(x.reward), lang)), r.got.includes('r' + x.count)));
      const tail = r.paid > 0 ? t.rrPaid(esc(numFmt(money(r.paid), lang)), esc(c.phoneMasked || '')) : (tiers.every(x => r.got.includes('r' + x.count)) ? t.rrAll : t.rrNone);
      out = t.rrHead(r.n, cfg.refNeedPurchase !== false) + '\n\n' + lines.join('\n') + '\n\n' + tail;
    }
    return showMenu(chatId, lang, out);
  }
  // Called by the server after a friend bought a product, was given one, or finished registering: pay at once and tell the member in Telegram.
  // It never throws and never blocks the purchase. Off unless the bot is on, referral rewards are open and "automatic" is ticked.
  async function referralChanged(referrerUid) {
    try {
      if (!referrerUid) return;
      const cfg = await config(); if (cfg.enabled !== true || cfg.refEnabled === false || cfg.refAuto === false) return;
      const r = await claimTargets(String(referrerUid), cfg, tiersFull(cfg)); if (!r || r.s !== 'ok' || !(r.paid > 0)) return;
      const snap = await db.collection('botChats').where('memberId', '==', String(referrerUid)).get(), chats = []; snap.forEach(d => chats.push({ id: d.id, c: d.data() }));
      for (const ch of chats) {
        const lang = cfg.botLang === 'en' ? 'en' : (cfg.botLang === 'auto' ? (ch.c.lang === 'en' ? 'en' : 'fr') : 'fr'), t = TX[lang];
        const lines = r.won.map(w => t.tier(w.i, w.tier.count, esc(numFmt(money(w.tier.reward), lang)), true));
        try { await showMenu(ch.id, lang, t.rrAuto(lines, esc(numFmt(money(r.paid), lang)), esc(ch.c.phoneMasked || ''))); } catch (_) {}
      }
    } catch (e) { try { log.warn && log.warn('Referral reward (automatic) failed: ' + e.message); } catch (_) {} }
  }
  // the member sends the phone number once; after that the chat remembers it
  async function takePhone(chatId, from, text, c, lang) {
    const t = TX[lang];
    const fails = recent(c.phoneFails, DAY); if (fails.length >= 8) return say(chatId, t.tooMany);
    const r = await memberByPhone(text);
    if (r.bad) { await putChat(chatId, { phoneFails: fails.concat(Date.now()) }); return say(chatId, t.badPhone(phoneHint(lang))); }
    if (r.missing) { await putChat(chatId, { phoneFails: fails.concat(Date.now()) }); return say(chatId, t.notFound(esc(maskPhone(r.phone)))); }
    if (r.user.status === 'banned') return say(chatId, t.banned);
    const changes = recent(c.changes, DAY); if (c.memberId && c.memberId !== r.uid && changes.length >= 3) return say(chatId, t.tooMany);
    const next = c.memberId && c.memberId !== r.uid ? changes.concat(Date.now()) : changes;
    await putChat(chatId, { memberId: r.uid, lang, phoneMasked: maskPhone(r.phone), flow: '', pending: '', changes: next, phoneFails: [], name: from.first_name || '', username: from.username || '' });
    await say(chatId, t.linked(esc(maskPhone(r.phone))));
    const c2 = Object.assign({}, c, { memberId: r.uid, phoneMasked: maskPhone(r.phone) });
    if (c.pending === 'ci') return checkin(chatId, lang, c2);
    if (c.pending === 'rr') return referral(chatId, lang, c2);
    return showMenu(chatId, lang);
  }

  // ---------- the group: moderation and the welcome ----------
  const listOf = s => String(s || '').split(/[\n,]/).map(x => x.trim().toLowerCase()).filter(Boolean);
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const normText = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const floodMap = new Map(), dupMap = new Map(), strikeMap = new Map(), exemptCache = new Map();
  let wordsKey = null, wordsRe = [];
  function bannedRegexes(cfg) {
    if (wordsKey !== cfg.bannedWords) { wordsKey = cfg.bannedWords; wordsRe = listOf(cfg.bannedWords).map(w => normText(w)).filter(Boolean).map(w => new RegExp('(^|[^\\p{L}\\p{N}])' + escRe(w).replace(/ /g, '\\s+') + '(?=$|[^\\p{L}\\p{N}])', 'u')); }
    return wordsRe;
  }
  async function isExempt(chatId, userId) {
    const k = chatId + ':' + userId, c = exemptCache.get(k); if (c && Date.now() - c.t < 5 * 60 * 1000) return c.v;
    let v = false; try { const m = await tg('getChatMember', { chat_id: chatId, user_id: userId }); v = m.status === 'creator' || m.status === 'administrator'; } catch (_) {}
    exemptCache.set(k, { t: Date.now(), v }); if (exemptCache.size > 5000) exemptCache.clear(); return v;
  }
  const hostsIn = msg => {
    const text = msg.text || msg.caption || '', ents = msg.entities || msg.caption_entities || [], hosts = [];
    for (const e of ents) { if (e.type === 'text_link' && e.url) { try { hosts.push(new URL(e.url).hostname.toLowerCase()); } catch (_) { hosts.push('?'); } } else if (e.type === 'url') hosts.push(text.slice(e.offset, e.offset + e.length).toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[\/?#:]/)[0]); }
    const re = /(?:https?:\/\/|www\.|t\.me\/|wa\.me\/|bit\.ly\/)[^\s]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|me|ug|cm|co|app|link|xyz|ly|to|gg|info|biz|top|site|online|club|vip|click|cc|tv|ru|in|ke|tz|fr)\b/gi;
    for (const m of text.matchAll(re)) hosts.push(m[0].toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[\/?#:]/)[0]);
    return hosts.map(h => h.replace(/^www\./, ''));
  };
  const allowed = (h, cfg) => { const al = listOf(cfg.linkAllow).map(x => x.replace(/^www\./, '')); return al.some(a => h === a || h.endsWith('.' + a)); };
  const warnTemp = async (chatId, text) => { if (!text) return; const m = await say(chatId, text); if (m) { const t = setTimeout(() => tg('deleteMessage', { chat_id: chatId, message_id: m.message_id }).catch(() => {}), 8000); t.unref && t.unref(); } };
  const del = (chatId, id) => tg('deleteMessage', { chat_id: chatId, message_id: id }).catch(e => { log.warn && log.warn('Telegram could not delete a message (is the bot an admin with Delete messages?): ' + e.message); return null; });
  async function punish(chatId, msg, cfg, whyKey, extraIds) {
    const u = msg.from || {}, t = TX[langOf(u, cfg)];
    await del(chatId, msg.message_id); for (const id of extraIds || []) await del(chatId, id);
    const key = chatId + ':' + u.id, strikes = recent((strikeMap.get(key) || []), DAY).concat(Date.now()); strikeMap.set(key, strikes); if (strikeMap.size > 5000) strikeMap.clear();
    let muted = false;
    if (cfg.strikeLimit > 0 && cfg.muteMinutes > 0 && strikes.length >= cfg.strikeLimit) { muted = !!(await tg('restrictChatMember', { chat_id: chatId, user_id: u.id, permissions: { can_send_messages: false }, until_date: Math.floor(Date.now() / 1000) + cfg.muteMinutes * 60 }).catch(e => { log.warn && log.warn('Telegram could not mute (is "Restrict members" allowed?): ' + e.message); return null; })); if (muted) strikeMap.set(key, []); }
    if (cfg.modWarn) await warnTemp(chatId, t.removed(esc(u.first_name || (langOf(u, cfg) === 'fr' ? 'Membre' : 'Member')), esc(t.why[whyKey]), muted ? cfg.muteMinutes : 0));
    await audit('bot_group_removed', { chat: String(chatId), user: String(u.id || ''), reason: whyKey }); return true;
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
    const rows = buttonsOf(cfg), markup = rows.length ? { inline_keyboard: rows } : undefined;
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
      const text = richEmoji(esc(String(cfg.welcomeText || DEFAULTS.welcomeText))).replace(/\{name\}/g, '<b>' + list.map(esc).join(', ') + '</b>').replace(/\{group\}/g, esc(title));
      const m = await sendWelcome(chatId, text, cfg); if (m && cfg.welcomeDeleteSecs > 0) { const t = setTimeout(() => tg('deleteMessage', { chat_id: chatId, message_id: m.message_id }).catch(() => {}), cfg.welcomeDeleteSecs * 1000); t.unref && t.unref(); }
    }, 2500);
    if (welcomeTimer.unref) welcomeTimer.unref();
  }
  async function moderate(msg) {
    const cfg = await config(); if (!cfg.modEnabled && !cfg.welcomeEnabled) return false;
    const chatId = msg.chat.id;
    if (msg.new_chat_members || msg.left_chat_member) {
      if (msg.new_chat_members) { const humans = msg.new_chat_members.filter(m => !m.is_bot); if (cfg.welcomeEnabled && humans.length) welcomeLater(chatId, humans.map(m => m.first_name || 'friend')); }
      if (cfg.modEnabled && cfg.modJoinLeave) await del(chatId, msg.message_id);
      return true;
    }
    if (!cfg.modEnabled) return false;
    const u = msg.from; if (!u || u.is_bot) return false;
    if (msg.sender_chat && String(msg.sender_chat.id) === String(chatId)) return false;   // an anonymous admin
    if (await isExempt(chatId, u.id)) return false;
    const text = msg.text || msg.caption || '', norm = normText(text), now = Date.now(), key = chatId + ':' + u.id;
    // flood: more than floodMax messages in floodSecs from one member - the extra ones go (and the member is warned / muted by the strikes)
    if (cfg.modFlood) {
      const list = (floodMap.get(key) || []).filter(x => now - x.t < cfg.floodSecs * 1000); list.push({ t: now, id: msg.message_id }); floodMap.set(key, list); if (floodMap.size > 5000) floodMap.clear();
      if (list.length > cfg.floodMax) { const extra = list.slice(cfg.floodMax, -1).map(x => x.id); floodMap.set(key, list.slice(0, cfg.floodMax)); return punish(chatId, msg, cfg, 'flood', extra); }
    }
    if (cfg.modLinks) { const bad = hostsIn(msg).filter(h => !allowed(h, cfg)); if (bad.length) return punish(chatId, msg, cfg, 'links'); }
    const res = bannedRegexes(cfg); if (norm && res.some(r => r.test(norm))) return punish(chatId, msg, cfg, 'word');
    if (cfg.modSpam) {
      let why = '';
      if (msg.forward_origin || msg.forward_from || msg.forward_from_chat || msg.forward_date) why = 'fwd';
      else if ((msg.entities || []).filter(e => e.type === 'mention' || e.type === 'text_mention').length > 3) why = 'mention';
      else if (text.length > 1500) why = 'long';
      else if (norm.length >= 6) {
        const dk = chatId + '|' + norm, seen = recent(dupMap.get(dk) || [], 60000).concat(now); dupMap.set(dk, seen); if (dupMap.size > 5000) dupMap.clear();
        if (seen.length >= 3) why = 'dup';
      }
      if (why) return punish(chatId, msg, cfg, why);
    }
    return false;
  }

  // ---------- one update ----------
  async function linkGroup(chat, code) {
    const cfg = await config(true), ok = cfg.pairCode && cfg.pairExpires > Date.now() && code && code === cfg.pairCode;
    if (!ok) return say(chat.id, 'That link code is not valid, or it expired. Make a new one in the admin panel (Telegram tab).');
    await saveConfig({ groupChatId: String(chat.id), pairCode: '', pairExpires: 0 }); memberCache.clear();
    return say(chat.id, 'This group is now <b>linked</b>: the bot looks after it and welcomes new members here.');
  }
  async function onMessage(msg) {
    const chat = msg.chat || {}, from = msg.from || {}, text = typeof msg.text === 'string' ? msg.text : '';
    if (chat.type !== 'private') {
      const cfg = await config(); if (cfg.groupChatId && String(chat.id) === String(cfg.groupChatId) && (await moderate(msg))) return;   // the linked group is looked after
      const cmd = (text.match(/^\/(\w+)(?:@\w+)?(?:\s+(\S+))?/) || []);
      if (cmd[1] === 'chatid') return say(chat.id, `This chat's ID: <code>${esc(chat.id)}</code>`);
      if (cmd[1] === 'link') return linkGroup(chat, cmd[2]);
      return;
    }
    if (from.is_bot) return;
    const lang = langOf(from, await config()), t = TX[lang];
    { const ents = (msg.entities || []).filter(e => e.type === 'custom_emoji'), codes = ents.map(e => `<code>[[${esc(e.custom_emoji_id)}|${esc(text.slice(e.offset, e.offset + e.length) || '*')}]]</code>`);
      if (msg.sticker && msg.sticker.custom_emoji_id) codes.push(`<code>[[${esc(msg.sticker.custom_emoji_id)}|${esc(msg.sticker.emoji || '*')}]]</code>`);
      if (codes.length) return say(chat.id, t.emoji(codes)); }
    const c = await getChat(chat.id);
    const recentMsgs = recent(c.flood, 60000); if (recentMsgs.length >= 40) return;
    await putChat(chat.id, { flood: recentMsgs.concat(Date.now()), name: from.first_name || '', username: from.username || '', lastAt: Date.now() });
    const cfg = await config();
    if (!(await inGroup(cfg, from.id))) return askJoin(chat.id, lang, false);
    if (/^\/(start|menu)\b/i.test(text)) { await putChat(chat.id, { flow: '', pending: '' }); return showMenu(chat.id, lang); }
    if (/^\/cancel\b/i.test(text)) { await putChat(chat.id, { flow: '', pending: '' }); return showMenu(chat.id, lang, t.cancel); }
    if (c.flow === 'phone' && text && !/^\//.test(text)) return takePhone(chat.id, from, text, c, lang);
    return showMenu(chat.id, lang);
  }
  async function onCallback(cb) {
    const data = String(cb.data || ''), chat = cb.message && cb.message.chat, from = cb.from || {}, lang = langOf(from, await config());
    tg('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    if (!chat || chat.type !== 'private') return;
    const cfg = await config();
    if (data === 'ok:join') { memberCache.delete(String(from.id)); if (!(await inGroup(cfg, from.id))) return askJoin(chat.id, lang, true); return showMenu(chat.id, lang); }
    if (!(await inGroup(cfg, from.id))) return askJoin(chat.id, lang, false);
    const c = await getChat(chat.id);
    if (data === 'm:chg') { await putChat(chat.id, { flow: 'phone', pending: '' }); return say(chat.id, TX[lang].chg); }
    if (data === 'm:ci' || data === 'm:rr') {
      const want = data === 'm:ci' ? 'ci' : 'rr';
      if (!c.memberId) { await putChat(chat.id, { flow: 'phone', pending: want }); return say(chat.id, TX[lang].askPhone(phoneHint(lang))); }
      try { return want === 'ci' ? await checkin(chat.id, lang, c) : await referral(chat.id, lang, c); }
      catch (e) { log.error && log.error('Telegram action failed: ' + e.message); return say(chat.id, TX[lang].err); }
    }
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
  async function stop() { st.stop = true; }

  // ---------- the owner's panel ----------
  const owner = (req, res) => { if (!verifyOwner(req)) { res.status(401).json({ status: 'error', message: 'Unauthorized' }); return false; } return true; };
  const bad = (res, message) => res.status(400).json({ status: 'error', message });
  app.get('/admin/bot/status', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const cfg = await config(true);
      let image = null; try { const d = await db.collection('botMedia').doc('welcome').get(); if (d.exists && d.data().b64) image = { mime: d.data().mime, kb: Math.round((d.data().size || 0) / 1024) }; } catch (_) {}
      res.json({ status: 'success', tokenSet: !!TOKEN(), running: st.running && !!st.me, botUsername: st.me ? st.me.username : '', lastError: st.lastError, groupError: st.groupError, lastOkAt: st.lastOkAt, welcomeImage: image,
        pairCode: cfg.pairCode && cfg.pairExpires > Date.now() ? { code: cfg.pairCode, secondsLeft: Math.ceil((cfg.pairExpires - Date.now()) / 1000) } : null,
        config: { enabled: cfg.enabled, groupLinked: !!cfg.groupChatId, requireGroup: cfg.requireGroup !== false, checkinEnabled: cfg.checkinEnabled === true, checkinReward: cfg.checkinReward, refTiers: tiersFull(cfg), refEnabled: cfg.refEnabled !== false, refAuto: cfg.refAuto !== false, refNeedPurchase: cfg.refNeedPurchase !== false, botLang: (cfg.botLang === 'en' || cfg.botLang === 'auto') ? cfg.botLang : 'fr',
          mod: { modEnabled: cfg.modEnabled, modLinks: cfg.modLinks, modSpam: cfg.modSpam, modFlood: cfg.modFlood, modJoinLeave: cfg.modJoinLeave, modWarn: cfg.modWarn, floodMax: cfg.floodMax, floodSecs: cfg.floodSecs, strikeLimit: cfg.strikeLimit, muteMinutes: cfg.muteMinutes, linkAllow: cfg.linkAllow, bannedWords: cfg.bannedWords, welcomeEnabled: cfg.welcomeEnabled, welcomeText: cfg.welcomeText, welcomeDeleteSecs: cfg.welcomeDeleteSecs, welcomeButtons: cfg.welcomeButtons || [] } } });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/save', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const b = req.body || {}, p = {};
      for (const k of ['enabled', 'requireGroup', 'checkinEnabled', 'refEnabled', 'refAuto', 'refNeedPurchase', 'modEnabled', 'modLinks', 'modSpam', 'modFlood', 'modJoinLeave', 'modWarn', 'welcomeEnabled']) if (k in b) p[k] = b[k] === true;
      if ('botLang' in b) { if (!['fr', 'en', 'auto'].includes(b.botLang)) return bad(res, 'Choose French, English or each member’s own language.'); p.botLang = b.botLang; }
      if ('refTiers' in b) {
        if (!Array.isArray(b.refTiers) || b.refTiers.length > 12) return bad(res, 'At most 12 referral targets.');
        const out = [], seen = new Set();
        for (const x of b.refTiers) {
          const count = Math.round(Number(x && x.count)), reward = Math.round(Number(x && x.reward)), empty = (x && x.count === '' || x && x.count == null) && (x && x.reward === '' || x && x.reward == null);
          if (empty) continue;
          if (!Number.isFinite(count) || count < 1 || count > 100000) return bad(res, 'Each target needs a number of friends from 1 to 100000.');
          if (!Number.isFinite(reward) || reward < 1 || reward > 100000000) return bad(res, 'Each target needs a reward of at least 1.');
          if (seen.has(count)) return bad(res, 'Two targets have the same number of friends.'); seen.add(count); out.push({ count, reward });
        }
        p.refTiers = out.sort((a, c) => a.count - c.count);
      }
      if ('welcomeButtons' in b) {
        if (!Array.isArray(b.welcomeButtons) || b.welcomeButtons.length > 4) return bad(res, 'At most 4 buttons.');
        const out = []; for (const x of b.welcomeButtons) { const text = String((x && x.text) || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 40), url = String((x && x.url) || '').trim(); if (!text && !url) continue; if (!text) return bad(res, 'Every button needs a name.'); if (!/^https?:\/\/[^\s]{3,480}$/.test(url)) return bad(res, 'Every button needs a link that starts with https://'); out.push({ text, url }); }
        p.welcomeButtons = out;
      }
      for (const [k, max] of [['bannedWords', 8000], ['linkAllow', 2000], ['welcomeText', 1000]]) if (k in b) p[k] = String(b[k] == null ? '' : b[k]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
      for (const [k, lo, hi] of [['checkinReward', 1, 100000000], ['floodMax', 2, 30], ['floodSecs', 3, 60], ['strikeLimit', 0, 20], ['muteMinutes', 0, 10080], ['welcomeDeleteSecs', 0, 3600]]) if (k in b) { const n = Math.round(Number(b[k])); if (!Number.isFinite(n) || n < lo || n > hi) return bad(res, `${k} must be a number from ${lo} to ${hi}.`); p[k] = n; }
      await saveConfig(p); memberCache.clear(); await audit('bot_settings_saved', Object.keys(p)); res.json({ status: 'success' });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  // the welcome picture: sent as base64 from the admin panel, checked by its first bytes, kept in its own document
  app.post('/admin/bot/welcome-image', async (req, res) => {
    if (!owner(req, res)) return;
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).data || ''));
    if (!m) return bad(res, 'Choose a JPG, PNG, WEBP or GIF picture.');
    const buf = Buffer.from(m[2], 'base64'); if (buf.length < 100) return bad(res, 'That picture is empty.'); if (buf.length > 3 * 1024 * 1024) return bad(res, 'The picture is too big (3 MB at most).');
    const head = buf.subarray(0, 12), okMagic = (m[1] === 'image/jpeg' && head[0] === 0xff && head[1] === 0xd8) || (m[1] === 'image/png' && head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) || (m[1] === 'image/webp' && head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP') || (m[1] === 'image/gif' && head.subarray(0, 3).toString() === 'GIF');
    if (!okMagic) return bad(res, 'That file is not really a ' + m[1].split('/')[1].toUpperCase() + ' picture.');
    await db.collection('botMedia').doc('welcome').set({ mime: m[1], b64: m[2], size: buf.length, fileId: '', at: Date.now() }); await audit('bot_welcome_image_set', { size: buf.length }); res.json({ status: 'success', kb: Math.round(buf.length / 1024) });
  });
  app.get('/admin/bot/welcome-image', async (req, res) => {
    if (!owner(req, res)) return; const d = await db.collection('botMedia').doc('welcome').get();
    res.json(d.exists && d.data().b64 ? { status: 'success', dataUrl: 'data:' + d.data().mime + ';base64,' + d.data().b64 } : { status: 'success', dataUrl: '' });
  });
  app.post('/admin/bot/welcome-image/remove', async (req, res) => { if (!owner(req, res)) return; await db.collection('botMedia').doc('welcome').set({ mime: '', b64: '', size: 0, fileId: '', at: Date.now() }); res.json({ status: 'success' }); });
  app.post('/admin/bot/welcome-test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true); if (!TOKEN()) return bad(res, 'The bot token is not set on the server yet.'); if (!cfg.groupChatId) return bad(res, 'The group is not linked yet.');
    let title = 'this group'; try { title = (await tg('getChat', { chat_id: cfg.groupChatId })).title || title; } catch (_) {}
    const text = richEmoji(esc(String(cfg.welcomeText || DEFAULTS.welcomeText))).replace(/\{name\}/g, '<b>Test member</b>').replace(/\{group\}/g, esc(title)), r = await sendWelcome(cfg.groupChatId, text, cfg);
    res.status(r ? 200 : 400).json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Is the bot an admin of the group?' });
  });
  app.post('/admin/bot/pair', async (req, res) => {
    if (!owner(req, res)) return; const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    await saveConfig({ pairCode: code, pairExpires: Date.now() + 10 * 60 * 1000 });
    res.json({ status: 'success', code, command: '/link ' + code, expiresInSec: 600 });
  });
  app.post('/admin/bot/unlink', async (req, res) => { if (!owner(req, res)) return; await saveConfig({ groupChatId: '' }); memberCache.clear(); res.json({ status: 'success' }); });
  app.post('/admin/bot/test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true);
    if (!TOKEN()) return bad(res, 'The bot token is not set on the server yet.'); if (!cfg.groupChatId) return bad(res, 'The group is not linked yet.');
    const r = await say(cfg.groupChatId, cfg.botLang === 'en' ? 'Test message from the admin panel. The bot can write in this group.' : 'Message de test du panneau d’administration. Le bot peut écrire dans ce groupe.'); res.json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Is the bot still in the group?' });
  });

  return { start, stop, config, referralChanged, _state: st };
};

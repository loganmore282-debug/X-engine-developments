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
// Treasure drops count in real minutes; the two dev-only knobs (ignored in production) let the tests run a "minute" in a fraction of a second.
const DEV = process.env.NODE_ENV !== 'production';
const MINUTE_MS = (DEV && Number(process.env.SNACK_TELEGRAM_MINUTE_MS)) || 60000, DROP_TICK_MS = (DEV && Number(process.env.SNACK_TELEGRAM_DROP_TICK_MS)) || 30000;
const DAY = 24 * 3600 * 1000;
const MOD_DEFAULTS = { modEnabled: false, modLinks: true, modSpam: true, modFlood: true, modJoinLeave: true, modWarn: true, floodMax: 5, floodSecs: 10, strikeLimit: 3, muteMinutes: 30, linkAllow: '', bannedWords: '', welcomeEnabled: false, welcomeText: 'Welcome {name} to {group}!', welcomeDeleteSecs: 60, welcomeButtons: [] };
// The owner's referral tasks (Tâche 1 .. 8): friends needed -> reward in FCFA.
const DEFAULT_TIERS = [[5, 2000], [10, 4000], [20, 8000], [40, 16000], [60, 24000], [100, 40000], [150, 60000], [200, 80000]].map(([count, reward]) => ({ count, reward }));
// botLang: 'fr' (default: the bot always speaks French), 'en', or 'auto' (each member's own Telegram language).
const DEFAULTS = Object.assign({ enabled: false, groupChatId: '', requireGroup: true, checkinEnabled: false, checkinReward: 20, refTiers: DEFAULT_TIERS, refEnabled: true, refAuto: true, refNeedPurchase: true, botLang: 'fr',
  // Treasure chest drops: the bot makes a real treasure code every dropEveryMin minutes (inside the optional Cameroon-time window) and posts it to the group.
  ownerTgId: '',
  dropPin: true, dropButtons: [], lastDropPinId: '', dropPinError: '', botUsername: '', dropEnabled: false, dropTimes: '19:00', dropToGroup: true, dropToUsers: true, lastDropSlot: '', lastPicSlot: '', dropPicLeadMin: 5, dropStats: null, dropEveryMin: 360, dropFrom: '', dropTo: '', dropMin: 10, dropMax: 70, dropUses: 0, dropExpireMin: 60, dropBuyersOnly: false, dropText: '', dropButtonText: '', dropButtonUrl: '', lastDropAt: 0, dropError: '' }, MOD_DEFAULTS, { welcomeText: 'Bienvenue {name} dans {group} !' });

Object.assign(DEFAULTS, { seenChannels: [], channelChatId: '', channelTitle: '', channelUrl: '', requireJoin: true, agentIds: [], dropToChannel: true, bcStats: null });
const LEAN_T = {
  welcome: 'Welcome {name} to {group} customer service 👋\nWrite your message here and one of our agents will reply.',
  join: '🔒 To use this bot, please join our channel first, then tap “I have joined”.', notYet: '😕 I cannot see you in the channel yet. Join it, then tap “I have joined”.',
  joinBtn: '📢 Join our channel', joinedBtn: '✅ I have joined',
  sent: 'Your message was sent. An agent will reply here.', noAgents: 'Our agents are not connected to this bot yet. Please try again later.', unreachable: 'Our agents cannot be reached right now. Please try again later.',
  closedByTeam: 'This conversation was closed by our team. Send us a message any time if you need us again.',
  agentSelf: 'You are one of the agents of this bot, so you cannot open a chat with yourself. To test it, write to the bot from another Telegram account.',
  agentHelp: 'You are an agent of this bot. Member messages arrive here as tickets: reply to a ticket message to answer. /tickets lists the open ones, and /close (as a reply) ends one.',
  savedW: (pic, nb) => `✅ Welcome message saved (media: ${pic ? 'yes' : 'no'}, buttons: ${nb}). Everyone who starts the bot sees it now. Test it in the admin panel, Telegram tab.`
};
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
    refBlocked: '⛔ Referral rewards are not available for this account.',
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
    refBlocked: '⛔ Les récompenses de parrainage ne sont pas disponibles pour ce compte.',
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

// ---- treasure drop schedule (pure, so it can be tested without waiting) ----
const toMin = hhmm => { const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '')); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
const fmtHM = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
// "09:00, 18:00" -> [540, 1080] (sorted, no repeats, at most 4); null when something is not a time
function parseTimes(csv) { const out = []; for (const x of String(csv || '').split(/[,;\s]+/)) { if (!x) continue; const m = toMin(x); if (m === null) return null; if (!out.includes(m)) out.push(m); } return out.length > 4 ? null : out.sort((a, b) => a - b); }
function inDropWindow(cfg, localMin) {
  const a = toMin(cfg.dropFrom), b = toMin(cfg.dropTo); if (a === null || b === null || a === b) return true;
  return a < b ? (localMin >= a && localMin < b) : (localMin >= a || localMin < b);
}
// the latest daily time that has already passed today, as "YYYY-MM-DD HH:MM" ('' when none yet)
function latestSlot(times, todayKey, localMin) { let best = ''; for (const m of times) if (m <= localMin) best = todayKey + ' ' + fmtHM(m); return best; }
// Is a drop due now? Two ways to schedule: fixed times every day (dropTimes, Cameroon time: each one fires once a day, and a missed one fires once when the bot is back),
// or every dropEveryMin minutes (inside the optional hours). Returns null, or { slot } (the daily slot being served, '' for the interval way).
function dropPlan(cfg, nowMs, todayKey, localMin, minuteMs) {
  if (!cfg || cfg.enabled !== true || cfg.dropEnabled !== true) return null;
  if (!((cfg.dropToGroup !== false && cfg.groupChatId) || cfg.dropToUsers !== false)) return null;
  const times = parseTimes(cfg.dropTimes);
  if (times && times.length) { const slot = latestSlot(times, todayKey, localMin); if (!slot || String(cfg.lastDropSlot || '') >= slot) return null; return { slot }; }
  const every = Math.max(1, Math.round(Number(cfg.dropEveryMin) || 0)) * (minuteMs || 60000), last = Number(cfg.lastDropAt) || 0;
  if (!(last > 0) || nowMs - last < every || !inDropWindow(cfg, localMin)) return null;
  return { slot: '' };
}
const dropDue = (cfg, nowMs, todayKey, localMin, minuteMs) => !!dropPlan(cfg, nowMs, todayKey, localMin, minuteMs);
// ---------- messages the owner sends straight to the bot (formatting, animated emoji, buttons) ----------
// a Telegram message holds 4096 characters; the saved welcome / treasure text may be 3500, which leaves room for the names and numbers filled in
const TEXT_MAX = 3500;
const RICH_EMOJI_RE = /\[\[(\d{5,25})\|([^\]\[|<>&]{1,12})\]\]/g;
// Text the owner saved is plain text with a few safe tags (<b> <i> <u> <s> <code> <pre> <tg-spoiler> <a href="https://...">). Everything is escaped first, then ONLY those tags are let through,
// and only when they are balanced (so a stray tag can never make Telegram refuse the message).
function allowTags(e) {
  const tags = e.match(/&lt;\/?(?:b|i|u|s|code|pre|tg-spoiler)&gt;|&lt;a href="https?:\/\/[^"<>\s]{3,480}"&gt;|&lt;\/a&gt;/g); if (!tags) return e;
  const st = []; for (const t of tags) { const m = /^&lt;(\/?)([a-z-]+)/.exec(t); if (m[1]) { if (st.pop() !== m[2]) return e; } else st.push(m[2]); } if (st.length) return e;
  return e.replace(/&lt;(\/?)(b|i|u|s|code|pre|tg-spoiler)&gt;/g, '<$1$2>').replace(/&lt;a href="(https?:\/\/[^"<>\s]{3,480})"&gt;/g, '<a href="$1">').replace(/&lt;\/a&gt;/g, '</a>');
}
const fmtRich = raw => allowTags(esc(raw)).replace(RICH_EMOJI_RE, '<tg-emoji emoji-id="$1">$2</tg-emoji>');
const stripRich = h => String(h).replace(/<tg-emoji[^>]*>([^<]*)<\/tg-emoji>/g, '$1').replace(/<\/?(?:b|i|u|s|code|pre|tg-spoiler)>/g, '').replace(/<a href="[^"]*">/g, '').replace(/<\/a>/g, '');
// Telegram's entities (bold, links, animated emoji ...) -> the saved text. Offsets are UTF-16 units, the same as JavaScript's string indexes.
function entitiesToMarkup(text, ents) {
  text = String(text || ''); const L = text.length, TAG = { bold: 'b', italic: 'i', underline: 'u', strikethrough: 's', code: 'code', pre: 'pre', spoiler: 'tg-spoiler' }, items = [], emoji = {};
  for (const e of (Array.isArray(ents) ? ents : [])) {
    if (!e || !Number.isInteger(e.offset) || !Number.isInteger(e.length) || e.length < 1 || e.offset < 0 || e.offset >= L) continue; const end = Math.min(L, e.offset + e.length);
    if (TAG[e.type]) items.push({ s: e.offset, e: end, open: '<' + TAG[e.type] + '>', close: '</' + TAG[e.type] + '>' });
    else if (e.type === 'text_link' && /^https?:\/\/[^\s"<>]{3,480}$/.test(String(e.url || ''))) items.push({ s: e.offset, e: end, open: '<a href="' + e.url + '">', close: '</a>' });
    else if (e.type === 'custom_emoji' && /^\d{5,25}$/.test(String(e.custom_emoji_id || ''))) emoji[e.offset] = { id: String(e.custom_emoji_id), to: end };
  }
  let out = '', stack = [], skipTo = 0;
  for (let i = 0; i <= L; i++) {
    if (stack.some(it => it.e === i)) { const again = []; while (stack.some(it => it.e === i)) { const top = stack.pop(); out += top.close; if (top.e !== i) again.push(top); } for (const it of again.reverse()) { out += it.open; stack.push(it); } }
    if (i === L) break;
    for (const it of items.filter(x => x.s === i).sort((a, b) => b.e - a.e)) { out += it.open; stack.push(it); }
    if (emoji[i]) { const ch = text.slice(i, emoji[i].to); out += /^[^\]\[|<>&]{1,12}$/.test(ch) ? '[[' + emoji[i].id + '|' + ch + ']]' : ch; skipTo = emoji[i].to; }
    if (i < skipTo) continue;
    out += text[i];
  }
  return out;
}
// Lines at the end of the message like "Button: Register now | https://example.com" become buttons (and leave the text).
function splitButtons(text) {
  const lines = String(text || '').split('\n'), buttons = []; let end = lines.length;
  while (end > 0) { const l = lines[end - 1]; if (!l.trim()) { end--; continue; } const m = /^\s*(?:button|bouton)\s*[:：]\s*(.{1,40}?)\s*[|｜]\s*(https?:\/\/\S{3,480})\s*$/i.exec(l); if (!m) break; buttons.unshift({ text: m[1].trim(), url: m[2] }); end--; }
  return buttons.length ? { text: lines.slice(0, end).join('\n').replace(/\s+$/, ''), buttons } : { text: String(text || ''), buttons: [] };
}
const OT = {
  fr: {
    got: (len, pic, nb, mk) => `Message reçu : ${len} caractères, image : ${pic ? 'oui' : 'non'}, ${nb} bouton(s).` + (mk && mk !== 'photo' ? ' Fichier joint : ' + mk + '.' : '') + (pic ? '' : '\nPour ajouter une image, envoyez-la maintenant (sans légende).') + (len === 0 && pic ? '\nSans texte : l’enregistrement ne change que le média, le texte reste comme il est.' : (len > 0 && !pic ? '\nSans média : l’enregistrement garde le média actuel (utilisez les boutons Retirer pour l’enlever).' : '')) + '\nQue voulez-vous en faire ?',
    btnW: '👋 Enregistrer comme message de bienvenue', btnT: '🎁 Enregistrer comme message du coffre au trésor', btnX: '✖ Annuler', btnP: n => `🖼 Enregistrer comme image d’instruction ${n}`,
    savedP: n => `✅ Image d’instruction ${n} enregistrée. Les deux images partent avant le message du coffre au trésor.`, needPic: 'Envoyez d’abord l’image (comme photo), puis touchez ce bouton.',
    none: 'Rien n’est en attente. Envoyez-moi d’abord le message (texte, ou image avec légende). Pour des boutons, ajoutez à la fin des lignes : Bouton : Nom | https://lien',
    cancelled: 'Annulé.', unsupported: 'Envoyez une photo, un GIF, une vidéo ou un fichier. Les autocollants et les messages vocaux ne sont pas pris en charge.', unsupportedL: 'Envoyez une photo, un GIF, une vidéo ou un fichier. Les autocollants et les messages vocaux ne sont pas pris en charge.',
    empty: 'Ajoutez du texte ou un média (image, GIF, vidéo, fichier) à votre message, puis renvoyez-le.', savedMW: '✅ Média de bienvenue enregistré. Le texte et les boutons ne changent pas.', savedMT: '✅ Média du coffre au trésor enregistré. Le texte et les boutons ne changent pas.', btnRW: '🗑 Retirer le média de bienvenue', btnRT: '🗑 Retirer le média du coffre au trésor', removedMW: '✅ Le média de bienvenue est retiré.', removedMT: '✅ Le média du coffre au trésor est retiré.', noCode: 'Le message du coffre doit contenir {code} à l’endroit où le code doit apparaître. Modifiez-le puis renvoyez-le.',
    tooLong: 'Le texte est trop long (3500 caractères au maximum). Raccourcissez-le puis renvoyez-le.', picFail: 'Je n’ai pas pu télécharger l’image (JPG, PNG, WEBP ou GIF de moins de 3 Mo). Renvoyez-la.',
    savedW: (pic, nb) => `✅ Message de bienvenue enregistré (média : ${pic ? 'oui' : 'non'}, boutons : ${nb}). Il sera utilisé pour les nouveaux membres. Testez-le dans le panneau d’administration, onglet Telegram.`,
    savedT: (pic, nb, extra) => `✅ Message du coffre au trésor enregistré (média : ${pic ? 'oui' : 'non'}, boutons : ${nb ? 'oui' : 'non'}). Les prochains codes l’utiliseront.` + (extra ? '\nSeuls les 4 premiers boutons sont gardés.' : ''),
    myid: id => `Votre identifiant Telegram : <code>${id}</code>\nSaisissez-le dans le panneau d’administration, onglet Telegram, pour que le bot n’écoute que vous.`,
    btnB: '📣 Envoyer à tous ceux qui ont écrit au bot', bcYes: '✅ Oui, envoyer maintenant', bcAsk: (n, mk, nb) => `Voici l’aperçu ci-dessus. Il partira maintenant vers ${n} personne(s)` + (mk ? ' (avec ' + mk + ')' : '') + (nb ? `, ${nb} bouton(s)` : '') + '. Envoyer ?',
    bcStarted: n => `✅ Envoi en cours vers ${n} personne(s). Suivez-le dans le panneau d’administration, onglet Telegram, « Historique des messages ».`
  },
  en: {
    got: (len, pic, nb, mk) => `Message received: ${len} characters, picture: ${pic ? 'yes' : 'no'}, ${nb} button(s).` + (mk && mk !== 'photo' ? ' Attached: ' + mk + '.' : '') + (pic ? '' : '\nTo add a picture, send it now (no caption needed).') + (len === 0 && pic ? '\nNo text: saving only changes the media, the text stays as it is.' : (len > 0 && !pic ? '\nNo media: saving keeps the current media (use the Remove buttons to take it away).' : '')) + '\nWhat should I do with it?',
    btnW: '👋 Save as the welcome message', btnT: '🎁 Save as the treasure chest message', btnX: '✖ Cancel', btnP: n => `🖼 Save as instruction picture ${n}`,
    savedP: n => `✅ Instruction picture ${n} saved. The two pictures go out before the treasure chest message.`, needPic: 'Send the picture first (as a photo), then tap this button.',
    none: 'Nothing is waiting. Send me the message first (text, or a picture with a caption). For buttons, add lines at the end like: Button: Name | https://link',
    cancelled: 'Cancelled.', unsupported: 'Send a photo, a GIF, a video or a file. Stickers and voice messages are not supported.', unsupportedL: 'Send a photo, a GIF, a video or a file. Stickers and voice messages are not supported.',
    empty: 'Add some text or some media (a picture, GIF, video or file) to your message, then send it again.', savedMW: '✅ Welcome media saved. The text and buttons stay as they are.', savedMT: '✅ Treasure chest media saved. The text and buttons stay as they are.', btnRW: '🗑 Remove the welcome media', btnRT: '🗑 Remove the treasure chest media', removedMW: '✅ The welcome media is removed.', removedMT: '✅ The treasure chest media is removed.', noCode: 'The treasure chest message must contain {code} where the code should appear. Change it and send it again.',
    tooLong: 'The text is too long (3500 characters at most). Shorten it and send it again.', picFail: 'I could not download the picture (JPG, PNG, WEBP or GIF under 3 MB). Send it again.',
    savedW: (pic, nb) => `✅ Welcome message saved (media: ${pic ? 'yes' : 'no'}, buttons: ${nb}). It is used for new members now. Test it in the admin panel, Telegram tab.`,
    savedT: (pic, nb, extra) => `✅ Treasure chest message saved (media: ${pic ? 'yes' : 'no'}, buttons: ${nb ? 'yes' : 'no'}). The next codes use it.` + (extra ? '\nOnly the first 4 buttons are kept.' : ''),
    myid: id => `Your Telegram ID: <code>${id}</code>\nEnter it in the admin panel, Telegram tab, so the bot listens only to you.`,
    btnB: '📣 Send to everyone who messaged the bot', bcYes: '✅ Yes, send it now', bcAsk: (n, mk, nb) => `That is the preview above. It will go to ${n} ${n === 1 ? 'person' : 'people'} now` + (mk ? ' (with a ' + mk + ')' : '') + (nb ? `, ${nb} button(s)` : '') + '. Send it?',
    bcStarted: n => `✅ Sending to ${n} ${n === 1 ? 'person' : 'people'}. Follow it in the admin panel, Telegram tab, Message history.`
  }
};
// The two instruction pictures (botMedia/howto1, howto2) go out BEFORE the code: dropPicLeadMin minutes before each daily time (0 = right before the code message).
// Returns the daily slot ("YYYY-MM-DD HH:MM") whose pictures are due now, or null.
function picDue(cfg, todayKey, localMin) {
  const times = parseTimes(cfg && cfg.dropTimes); if (!times || !times.length) return null;
  const lead = Math.max(0, Math.min(120, Math.round(Number(cfg.dropPicLeadMin) || 0))); if (!(lead > 0)) return null;
  const next = times.find(m => m > localMin && m - lead <= localMin); let key;
  if (next !== undefined) key = todayKey + ' ' + fmtHM(next);
  else if (times[0] === 0 && localMin >= 1440 - lead) key = new Date(Date.parse(todayKey + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10) + ' 00:00';   // a midnight time: its pictures go out in the last minutes of the day before
  else return null;
  return (String(cfg.lastPicSlot || '') !== key && String(cfg.lastDropSlot || '') < key) ? key : null;
}
const DROP_TEXT_ALL = {
  fr: '🎁 Coffre au trésor !\n\nCode : {code}\nRécompense : de {min} à {max}\nValable {expires}, pour tous les membres.\n\nEntrez-le vite dans l’application, page « Coffre au trésor » !',
  en: '🎁 Treasure chest!\n\nCode: {code}\nReward: {min} to {max}\nValid for {expires}, for every member.\n\nEnter it quickly in the app, on the Treasure Chest page!'
};
const DROP_TEXT = {
  fr: '🎁 Coffre au trésor !\n\nCode : {code}\nRécompense : de {min} à {max}\nValable {expires}, pour les {uses} premiers membres.\n\nEntrez-le vite dans l’application, page « Coffre au trésor » !',
  en: '🎁 Treasure chest!\n\nCode: {code}\nReward: {min} to {max}\nValid for {expires}, for the first {uses} members.\n\nEnter it quickly in the app, on the Treasure Chest page!'
};
module.exports = function createBot(ctx) {
  const { app, db, FieldValue, withLock, getSettings, referralBlockedOf, verifyOwner, makeTreasureCode, memberAccountId, cleanPhone, eatNow, newStatementId, nowStr, money, phoneHint } = ctx;
  // LEAN = the Uganda copy: the bot only does customer service in its inbox, makes people join the channel, lets the owner write to everyone who messaged it, has an owner-set welcome
  // message, and posts the treasure chest codes to the channel. Group moderation, check-in and referral rewards are off there (the Cameroon bot keeps all of them).
  const LEAN = !!ctx.lean;
  const log = ctx.log || console;
  const TOKEN = () => String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const st = { running: false, stop: false, offset: 0, me: null, lastError: '', groupError: '', lastUpdateAt: 0, lastOkAt: 0, polls: 0 };
  let cfgCache = null, cfgAt = 0;

  // ---------- Telegram ----------
  // Quick calls (a reply, a delete, a member check) give up after 12 s instead of making everyone wait; getUpdates passes its own, longer time.
  async function tg(method, params, ms) {
    const r = await postJson(API_BASE + '/bot' + TOKEN() + '/' + method, JSON.stringify(params || {}), ms || 12000);
    let j = null; try { j = JSON.parse(r.text); } catch (_) {}
    if (!j || j.ok !== true) { const e = new Error((j && j.description) || ('Telegram answered ' + r.status)); e.code = j && j.error_code; e.retry = j && j.parameters && j.parameters.retry_after; throw e; }
    return j.result;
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
    cfgCache = Object.assign({}, DEFAULTS, LEAN ? { dropToUsers: false, dropTimes: '00:00' } : {}, d);
    // the lean bot looks at the CHANNEL where the Cameroon bot looks at the group: the drop, the pin and the "must join" check all follow it
    if (LEAN) Object.assign(cfgCache, { botLang: 'en', modEnabled: false, welcomeEnabled: false, checkinEnabled: false, refEnabled: false, refAuto: false, groupChatId: cfgCache.channelChatId || '', requireGroup: false, dropToGroup: cfgCache.dropToChannel !== false });
    cfgAt = Date.now(); return cfgCache;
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
  async function groupUrl() {
    if (LEAN) { const u = String((await config()).channelUrl || '').trim(); return /^https:\/\/[^\s]{3,300}$/.test(u) ? u : ''; }
    try { const u = String((await getSettings()).telegramGroup || '').trim(); return /^https:\/\/[^\s]{3,300}$/.test(u) ? u : ''; } catch (_) { return ''; }
  }
  async function askJoin(chatId, lang, again) {
    const t = LEAN ? LEAN_T : TX[lang], url = await groupUrl(), rows = []; if (url) rows.push([{ text: t.joinBtn, url }]); rows.push([{ text: t.joinedBtn, callback_data: 'ok:join' }]);
    return say(chatId, again ? t.notYet : t.join, kb(rows));
  }

  // ---------- LEAN bot: customer service in the inbox (tickets) ----------
  // A member's message is copied to every agent (each agent's own private chat with the bot) under a ticket; an agent answers by REPLYING to it and the answer is copied back.
  const targetsOf = cfg => Array.from(new Set((Array.isArray(cfg.agentIds) ? cfg.agentIds : []).map(String)));
  async function ticketNumber() { return withLock('bot:ticketno', async () => { const r = db.collection('botMeta').doc('tickets'), s0 = await r.get(), n = (s0.exists ? Number(s0.data().n) || 0 : 0) + 1; await r.set({ n }, { merge: true }); return n; }); }
  const closeKeys = ticketId => ({ reply_markup: { inline_keyboard: [[{ text: 'Close ticket', callback_data: 'tk:x:' + ticketId }]] } });
  async function openTicket(chatId, from) {
    const cfg = await config(), c = await getChat(chatId), targets = targetsOf(cfg).filter(t => t !== String(chatId));
    if (!targets.length) { await say(chatId, targetsOf(cfg).includes(String(chatId)) ? LEAN_T.agentSelf : LEAN_T.noAgents); return null; }
    if (c.ticketId) { const t = await db.collection('botTickets').doc(c.ticketId).get(); if (t.exists && t.data().status === 'open') return { t: t.data(), fresh: false }; }
    const no = await ticketNumber(), id = 'T' + no;
    const t = { id, no, chatId: String(chatId), userName: [from && from.first_name, from && from.last_name].filter(Boolean).join(' ').slice(0, 60), username: (from && from.username) || '', status: 'open', openedAt: Date.now(), heads: {} };
    await putChat(chatId, { ticketId: id });
    const text = `<b>Ticket #${no}</b> from ${esc(t.userName || 'a member')}${t.username ? ' (@' + esc(t.username) + ')' : ''}\n<i>Reply to any message of this ticket to answer. Reply /close to end it.</i>`;
    for (const tg_ of targets) { const head = await say(tg_, text, closeKeys(id)); if (head) { t.heads[tg_] = head.message_id; await db.collection('botRelay').doc(tg_ + ':' + head.message_id).set({ ticketId: id, chatId: String(chatId) }); } }
    await db.collection('botTickets').doc(id).set(t);
    if (!Object.keys(t.heads).length) { await db.collection('botTickets').doc(id).update({ status: 'closed', closedAt: Date.now(), closedBy: 'nobody reachable' }); await putChat(chatId, { ticketId: '' }); await say(chatId, LEAN_T.unreachable); return null; }
    return { t, fresh: true };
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
    const r = db.collection('botTickets').doc(ticketId), s0 = await r.get(); if (!s0.exists || s0.data().status !== 'open') return null;
    await r.update({ status: 'closed', closedAt: Date.now(), closedBy: byLabel || '' }); await putChat(s0.data().chatId, { ticketId: '' }); return s0.data();
  }
  // closing a ticket from anywhere (button, /close as a reply, plain /close): the member is told, the buttons disappear, every agent sees who closed it
  async function closeFull(ticketId, who, replyChat) {
    const t = await closeTicket(ticketId, who);
    if (!t) { if (replyChat) await say(replyChat, 'That ticket is already closed.'); return false; }
    await say(t.chatId, LEAN_T.closedByTeam);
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
  // the welcome the owner set (text, picture, buttons) is what everyone sees when they start the bot
  async function leanWelcome(chatId, from, cfg) {
    const saved = String(cfg.welcomeText || '').trim(), raw = (!saved || saved === DEFAULTS.welcomeText) ? LEAN_T.welcome : saved;
    const text = fmtRich(raw).replace(/\{name\}/g, '<b>' + esc((from && from.first_name) || 'friend') + '</b>').replace(/\{group\}/g, esc(await brand()));
    return sendWelcome(chatId, text, cfg);
  }
  // ---------- LEAN bot: the owner writes to everyone who messaged the bot ----------
  let bcBusy = false;
  const BC_MEDIA = { photo: ['sendPhoto', 'photo'], animation: ['sendAnimation', 'animation'], video: ['sendVideo', 'video'], document: ['sendDocument', 'document'] };
  const unEsc = h => String(h).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  // ONE member's copy of a message: text only, or a photo / GIF / video / file with the text as its caption (a long text follows the media as its own message, so nothing is cut).
  // item = { text (the saved markup: <b>, links, animated emoji), buttons: [{text,url}], media: { kind, fileId } | null }
  async function sendBcTo(chatId, item) {
    const rich = item.text ? fmtRich(item.text) : '', plain = unEsc(stripRich(rich)), rows = (item.buttons || []).slice(0, 4).map(b => [{ text: b.text, url: b.url }]), markup = rows.length ? { inline_keyboard: rows } : undefined;
    const sendText = async () => { try { return await tg('sendMessage', { chat_id: chatId, text: rich, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: markup }); } catch (e) { if (e.code === 403 || e.code === 429) throw e; return tg('sendMessage', { chat_id: chatId, text: plain, disable_web_page_preview: true, reply_markup: markup }); } };   // Telegram could not read the formatting: the plain text goes instead
    const m = item.media && BC_MEDIA[item.media.kind] ? item.media : null;
    if (!m) return sendText();
    const [method, field] = BC_MEDIA[m.kind], inCaption = !!rich && rich.length <= 1000, base = { chat_id: chatId, [field]: m.fileId };
    if (m.kind === 'video') base.supports_streaming = true;
    const first = Object.assign({}, base, inCaption ? { caption: rich, parse_mode: 'HTML' } : {}, inCaption && markup ? { reply_markup: markup } : (!rich && markup ? { reply_markup: markup } : {}));
    let sent; try { sent = await tg(method, first); } catch (e) { if (e.code === 403 || e.code === 429 || !inCaption) throw e; sent = await tg(method, Object.assign({}, base, { caption: plain.slice(0, 1000), reply_markup: markup })); }
    if (rich && !inCaption) await sendText();
    return sent;
  }
  async function bcHistory() { try { const hs = await db.collection('botBroadcasts').orderBy('at', 'desc').limit(30).get(), out = []; hs.forEach(d => { const x = d.data() || {}; out.push({ id: d.id, at: Number(x.at) || 0, by: x.by === 'bot' ? 'bot' : 'admin', text: String(x.text || ''), media: String(x.media || ''), buttons: Number(x.buttons) || 0, total: Number(x.total) || 0, sent: Number(x.sent) || 0, blocked: Number(x.blocked) || 0, failed: Number(x.failed) || 0, running: x.running === true, doneAt: Number(x.doneAt) || 0 }); }); return out; } catch (_) { return []; } }
  // Starts a broadcast and records it (Admin > Telegram > Message history). Returns the stats at once; the sending carries on in the background.
  async function startBroadcastItem(item, by) {
    const body = String(item.text || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim(), media = item.media && BC_MEDIA[item.media.kind] && item.media.fileId ? item.media : null;
    if (!body && !media) throw new Error('Write the message first.'); if (body.length > TEXT_MAX) throw new Error('The message is too long (' + TEXT_MAX + ' characters at most).');
    if (!TOKEN() || !st.me) throw new Error('The bot is not running yet. Switch it on and save first.');
    if (bcBusy) throw new Error('A message is being sent right now. Wait until it is finished.');
    const buttons = (item.buttons || []).filter(b => b && b.text && /^https?:\/\/\S{3,480}$/.test(String(b.url || ''))).slice(0, 4).map(b => ({ text: String(b.text).slice(0, 40), url: String(b.url) })), it = { text: body, buttons, media };
    const snap = await db.collection('botChats').get(), chats = []; snap.forEach(d => { const c = d.data(); if (c && c.blocked !== true) chats.push(d.id); });
    if (!chats.length) throw new Error('Nobody has messaged the bot yet.');
    bcBusy = true; const stats = { at: Date.now(), total: chats.length, sent: 0, blocked: 0, failed: 0, running: true, chars: body.length };
    const hid = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), hist = () => db.collection('botBroadcasts').doc(hid).set({ at: stats.at, by: by || 'admin', text: body.slice(0, 600), media: media ? media.kind : '', buttons: buttons.length, total: stats.total, sent: stats.sent, blocked: stats.blocked, failed: stats.failed, running: stats.running, doneAt: stats.doneAt || 0 }).catch(() => {});
    await saveConfig({ bcStats: stats }); await hist();
    (async () => {
      try {
        for (const id of chats) {
          if (st.stop) break;
          try { try { await sendBcTo(id, it); } catch (e) { if (e.code === 429 && e.retry) { await sleepMs(Math.min(30, Number(e.retry) || 1) * 1000); await sendBcTo(id, it); } else throw e; } stats.sent++; }
          catch (e) { if (e.code === 403) { stats.blocked++; await putChat(id, { blocked: true }).catch(() => {}); } else stats.failed++; }
          if ((stats.sent + stats.blocked + stats.failed) % 20 === 0) { await saveConfig({ bcStats: Object.assign({}, stats) }).catch(() => {}); await hist(); }
          await sleepMs(DEV ? 5 : 40);   // under Telegram's limit of about 30 messages a second
        }
      } catch (e) { log.warn && log.warn('Broadcast stopped: ' + e.message); }
      stats.running = false; stats.doneAt = Date.now(); await saveConfig({ bcStats: Object.assign({}, stats) }).catch(() => {}); await hist(); await audit('bot_broadcast', { total: stats.total, sent: stats.sent, blocked: stats.blocked, failed: stats.failed, by: by || 'admin', media: media ? media.kind : '' }); bcBusy = false;
    })();
    return stats;
  }
  // the admin box: plain text with the optional "Button: Name | https://link" lines
  async function startBroadcast(raw) {
    const sp = splitButtons(String(raw || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
    return startBroadcastItem({ text: sp.text, buttons: sp.buttons.slice(0, 4) }, 'admin');
  }
  // the owner's message in the bot chat: Send to everyone shows the preview (exactly what members will get) and asks; Yes sends it
  async function bcFromBot(data, chat, f, o) {
    const text = String(f.text || ''), media = f.bc && BC_MEDIA[f.bc.kind] ? f.bc : null, buttons = (Array.isArray(f.buttons) ? f.buttons : []).filter(b => b && b.text && /^https?:\/\/\S{3,480}$/.test(String(b.url || ''))).slice(0, 4);
    if (!text.trim() && !media) return say(chat.id, o.empty); if (text.length > TEXT_MAX) return say(chat.id, o.tooLong);
    const snap = await db.collection('botChats').get(); let n = 0; snap.forEach(d => { const c = d.data(); if (c && c.blocked !== true) n++; });
    if (!n) return say(chat.id, 'Nobody has messaged the bot yet.');
    if (data === 'fmt:b') {
      try { await sendBcTo(String(chat.id), { text, buttons, media }); } catch (e) { log.warn && log.warn('Broadcast preview failed: ' + e.message); return say(chat.id, 'Telegram would not accept this message: ' + esc(String(e.message || '').slice(0, 160))); }
      return say(chat.id, o.bcAsk(n, media && media.kind !== 'photo' ? media.kind : (media ? 'photo' : ''), buttons.length), kb([[{ text: o.bcYes, callback_data: 'fmt:by' }], [{ text: o.btnX, callback_data: 'fmt:x' }]]));
    }
    try { const stats = await startBroadcastItem({ text, buttons, media }, 'bot'); await putChat(chat.id, { fmt: null }); return say(chat.id, o.bcStarted(stats.total)); }
    catch (e) { return say(chat.id, esc(String(e.message || 'Could not send it'))); }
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
    const snap = await db.collection('users').where('referredBy', '==', uid).get(); let n = 0, sett = null;
    try { sett = await getSettings(); } catch (_) {}
    // A friend the multi-account guard has flagged (same address / same withdrawal or deposit number as another account) does not count toward a target.
    snap.forEach(d => { const v = d.data(); if (v.status === 'banned' || v.registrationDone === false) return; if (referralBlockedOf && referralBlockedOf(v, sett)) return; if (needBuy && !(Number(v.totalInvested) > 0)) return; n++; });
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
      if (referralBlockedOf && referralBlockedOf(u.data(), await getSettings())) { res = { s: 'blocked' }; return; }   // a flagged member earns no referral target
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
    if (r.s === 'notfound') out = t.notFound(esc(c.phoneMasked || '')); else if (r.s === 'banned') out = t.banned; else if (r.s === 'blocked') out = t.refBlocked; else if (r.s === 'unfinished') out = t.unfinished;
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
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt', 'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx', 'application/vnd.android.package-archive': 'apk' };
  // What a saved welcome / treasure message can carry: a photo, a GIF, a video or any file. kind + mime say which; an older picture without a kind is a photo (a GIF if its mime says so).
  const MEDIA_SEND = { photo: ['sendPhoto', 'photo'], animation: ['sendAnimation', 'animation'], video: ['sendVideo', 'video'], document: ['sendDocument', 'document'] };
  const mediaKindOf = m => (m && MEDIA_SEND[m.kind]) ? m.kind : (m && m.mime === 'image/gif' ? 'animation' : 'photo');
  const mediaFileId = (kind, r) => kind === 'photo' ? (Array.isArray(r && r.photo) && r.photo.length ? r.photo[r.photo.length - 1].file_id : '') : String((r && r[kind] && r[kind].file_id) || (r && r.document && r.document.file_id) || '');
  const safeName = (n, fallback) => String(n || '').replace(/[^A-Za-z0-9._ -]/g, '').trim().slice(0, 60) || fallback;
  const buttonsOf = cfg => (Array.isArray(cfg.welcomeButtons) ? cfg.welcomeButtons : []).filter(b => b && b.text && /^https?:\/\/\S+$/.test(String(b.url || ''))).slice(0, 4).map(b => [{ text: String(b.text).slice(0, 40), url: String(b.url).slice(0, 500) }]);
  // Telegram's animated (custom) emoji: the owner writes [[ID|🔥]] in the welcome text; it is sent as <tg-emoji>. If Telegram does not let this bot use them, the plain emoji is sent instead.
  const richEmoji = escaped => escaped.replace(/\[\[(\d{5,25})\|([^\]\[|<>&]{1,12})\]\]/g, '<tg-emoji emoji-id="$1">$2</tg-emoji>');
  async function sendWelcome(chatId, rich, cfg) {
    const plain = rich.replace(/<tg-emoji[^>]*>([^<]*)<\/tg-emoji>/g, '$1');
    for (const text of Array.from(new Set([rich, plain, stripRich(rich)]))) { const r = await sendWelcomeOnce(chatId, text, cfg); if (r) return r; }
    return null;
  }
  async function sendWelcomeOnce(chatId, text, cfg) { return sendRich(chatId, text, buttonsOf(cfg), 'welcome', false); }
  // Text with the picture saved under botMedia/<doc> (if any) and a row of buttons. strict = throw Telegram's error (so a blocked member can be noticed); otherwise swallow it.
  async function sendRich(chatId, text, rows, doc, strict) {
    const markup = rows && rows.length ? { inline_keyboard: rows } : undefined, ref = () => db.collection('botMedia').doc(doc);
    let media = null; try { const d = await ref().get(); media = d.exists ? d.data() : null; } catch (_) {}
    if (media && (media.b64 || media.fileId)) {
      const kind = mediaKindOf(media), [method, field] = MEDIA_SEND[kind], short = text.length <= 1000, extra = kind === 'video' ? { supports_streaming: true } : {};
      try {
        let r;
        if (media.fileId) r = await tg(method, Object.assign({ chat_id: chatId, [field]: media.fileId }, extra, short ? { caption: text, parse_mode: 'HTML' } : {}, short && markup ? { reply_markup: markup } : {}));
        else {
          const fd = new FormData(); fd.append('chat_id', String(chatId)); if (kind === 'video') fd.append('supports_streaming', 'true'); if (short) { fd.append('caption', text); fd.append('parse_mode', 'HTML'); if (markup) fd.append('reply_markup', JSON.stringify(markup)); }
          fd.append(field, new Blob([Buffer.from(media.b64, 'base64')], { type: media.mime || 'application/octet-stream' }), kind === 'document' ? safeName(media.name, doc + '.' + (EXT[media.mime] || 'bin')) : doc + '.' + (EXT[media.mime] || (kind === 'video' ? 'mp4' : 'jpg'))); r = await tgForm(method, fd);
          const id = mediaFileId(kind, r); if (id) await ref().update({ fileId: id }).catch(() => {});
        }
        if (!short) return (strict ? await tg('sendMessage', Object.assign({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }, markup ? { reply_markup: markup } : {})) : await say(chatId, text, markup ? { reply_markup: markup } : {})) || r;
        return r;
      } catch (e) {
        if (strict && (e.code === 403 || e.code === 429)) throw e;   // a blocked member / a flood limit is not a picture problem
        log.warn && log.warn(doc + ' media failed, sending the text only: ' + e.message); if (media.fileId) await ref().update(media.b64 ? { fileId: '' } : { fileId: '', mime: '', kind: '', size: 0 }).catch(() => {});
      }
    }
    return strict ? tg('sendMessage', Object.assign({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }, markup ? { reply_markup: markup } : {})) : say(chatId, text, markup ? { reply_markup: markup } : {});
  }
  let welcomeBuf = [], welcomeTimer = null;
  function welcomeLater(chatId, names) {
    welcomeBuf = welcomeBuf.concat(names);
    if (!welcomeTimer) welcomeTimer = setTimeout(async () => {
      welcomeTimer = null; const list = Array.from(new Set(welcomeBuf)).slice(0, 8); welcomeBuf = []; const cfg = await config(); if (!cfg.welcomeEnabled || !list.length) return;
      let title = 'this group'; try { title = (await tg('getChat', { chat_id: chatId })).title || title; } catch (_) {}
      const text = fmtRich(String(cfg.welcomeText || DEFAULTS.welcomeText)).replace(/\{name\}/g, '<b>' + list.map(esc).join(', ') + '</b>').replace(/\{group\}/g, esc(title));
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
  // ---------- the owner sends the welcome / treasure chest message straight to the bot ----------
  // Only the Telegram account whose ID the owner typed in the admin panel is listened to. Anyone else is just a member.
  const isOwnerUser = (cfg, from) => !!(cfg && /^\d{5,15}$/.test(String(cfg.ownerTgId || '')) && from && String(from.id) === String(cfg.ownerTgId));
  const FMT_TTL = 30 * 60 * 1000;
  async function downloadPicture(fileId) {
    const f = await tg('getFile', { file_id: fileId }); if (!f || !f.file_path || (f.file_size && f.file_size > 3 * 1024 * 1024)) throw new Error('picture not available');
    const r = await fetch(API_BASE + '/file/bot' + TOKEN() + '/' + f.file_path, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('download failed');
    const buf = Buffer.from(await r.arrayBuffer()); if (buf.length < 100 || buf.length > 3 * 1024 * 1024) throw new Error('bad size');
    const h = buf.subarray(0, 12), mime = (h[0] === 0xff && h[1] === 0xd8) ? 'image/jpeg' : h.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'image/png' : (h.subarray(0, 4).toString() === 'RIFF' && h.subarray(8, 12).toString() === 'WEBP') ? 'image/webp' : h.subarray(0, 3).toString() === 'GIF' ? 'image/gif' : '';
    if (!mime) throw new Error('not a picture'); return { mime, b64: buf.toString('base64'), size: buf.length };
  }
  async function ownerMessage(msg, chat, from, lang) {
    const o = OT[lang], text = typeof msg.text === 'string' ? msg.text : '';
    if (/^\/cancel\b/i.test(text)) { await putChat(chat.id, { fmt: null }); await say(chat.id, o.cancelled); return true; }
    if (/^\/(start|menu|myid)\b/i.test(text)) return false;
    if (/^\//.test(text)) return false;
    const c = await getChat(chat.id);
    if (msg.media_group_id) { if (c.fmtGroup === msg.media_group_id) return true; await putChat(chat.id, { fmtGroup: msg.media_group_id }); }   // an album: only its first picture counts
    const raw = typeof msg.text === 'string' ? msg.text : (typeof msg.caption === 'string' ? msg.caption : ''), ents = msg.entities || msg.caption_entities || [];
    let fileId = '', media = null;   // fileId = a picture the welcome / treasure / instruction flows download; media = what Send to everyone can carry (photo, GIF, video, file)
    if (Array.isArray(msg.photo) && msg.photo.length) { fileId = String((msg.photo[msg.photo.length - 1] || {}).file_id || ''); media = { kind: 'photo', fileId }; }
    else if (msg.document && /^image\/(jpeg|png|webp|gif)$/.test(String(msg.document.mime_type || ''))) { fileId = String(msg.document.file_id || ''); media = { kind: 'document', fileId }; }
    else if (msg.animation && msg.animation.file_id) media = { kind: 'animation', fileId: String(msg.animation.file_id), mime: String(msg.animation.mime_type || 'video/mp4'), name: safeName(msg.animation.file_name, ''), size: Number(msg.animation.file_size) || 0 };
    else if (msg.video && msg.video.file_id) media = { kind: 'video', fileId: String(msg.video.file_id), mime: String(msg.video.mime_type || 'video/mp4'), name: safeName(msg.video.file_name, ''), size: Number(msg.video.file_size) || 0 };
    else if (msg.document && msg.document.file_id) media = { kind: 'document', fileId: String(msg.document.file_id), mime: String(msg.document.mime_type || ''), name: safeName(msg.document.file_name, ''), size: Number(msg.document.file_size) || 0 };
    else if (msg.sticker || msg.audio || msg.voice || msg.video_note) { await say(chat.id, o.unsupported); return true; }
    if (!raw.trim() && !media) { await say(chat.id, o.none); return true; }
    const sp = splitButtons(raw), body = sp.text, clipped = ents.filter(e => e && e.offset < body.length);
    const buttons = sp.buttons.slice(); const rm = msg.reply_markup && msg.reply_markup.inline_keyboard;
    if (Array.isArray(rm)) for (const row of rm) for (const b of (Array.isArray(row) ? row : [])) if (b && b.text && /^https?:\/\/\S{3,480}$/.test(String(b.url || '')) && !buttons.some(x => x.url === b.url)) buttons.push({ text: String(b.text).slice(0, 40), url: b.url });
    let stored = entitiesToMarkup(body, clipped).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim(), btns = buttons.slice(0, 4);
    // A picture and its text can arrive as two messages (Telegram limits a picture's caption to about 1000 characters, so a long text cannot ride with it): a picture sent alone is added to the text
    // that is waiting, and a text sent after a picture that is waiting (with no text) takes that picture.
    const waiting = c.fmt && c.fmt.at && Date.now() - c.fmt.at <= FMT_TTL ? c.fmt : null;
    if (waiting && fileId && !stored && !btns.length && (waiting.text || (waiting.buttons || []).length)) { stored = String(waiting.text || ''); btns = (waiting.buttons || []).slice(0, 4); }
    else if (waiting && !fileId && waiting.fileId && !String(waiting.text || '').trim() && !(waiting.buttons || []).length) fileId = waiting.fileId;
    // the same pairing for a GIF / video / file and its text
    if (waiting && media && !fileId && !stored && !btns.length && (waiting.text || (waiting.buttons || []).length)) { stored = String(waiting.text || ''); btns = (waiting.buttons || []).slice(0, 4); }
    else if (waiting && !media && waiting.bc && !String(waiting.text || '').trim() && !(waiting.buttons || []).length) media = waiting.bc;
    if (!media && fileId) media = { kind: 'photo', fileId };
    await putChat(chat.id, { fmt: { text: stored, fileId, buttons: btns, at: Date.now(), bc: media || null } });
    await say(chat.id, o.got(stored.length, !!(fileId || media), btns.length, media && media.kind), kb([[{ text: o.btnW, callback_data: 'fmt:w' }], [{ text: o.btnT, callback_data: 'fmt:t' }]].concat(fileId ? [[{ text: o.btnP(1), callback_data: 'fmt:p1' }], [{ text: o.btnP(2), callback_data: 'fmt:p2' }]] : [], LEAN ? [[{ text: o.btnB, callback_data: 'fmt:b' }]] : [], [[{ text: o.btnRW, callback_data: 'fmt:rw' }], [{ text: o.btnRT, callback_data: 'fmt:rt' }]], [[{ text: o.btnX, callback_data: 'fmt:x' }]])));
    return true;
  }
  async function ownerSave(cb, data, chat, from, lang) {
    const o = OT[lang], c = await getChat(chat.id), f = c.fmt;
    if (data === 'fmt:x') { await putChat(chat.id, { fmt: null }); return say(chat.id, o.cancelled); }
    if (data === 'fmt:rw' || data === 'fmt:rt') {   // take the saved media away (the text and buttons stay)
      const slugR = data === 'fmt:rw' ? 'welcome' : 'drop'; await db.collection('botMedia').doc(slugR).set({ kind: '', mime: '', name: '', b64: '', size: 0, fileId: '', at: Date.now() }); await audit('bot_' + slugR + '_media_removed', {}); return say(chat.id, data === 'fmt:rw' ? o.removedMW : o.removedMT);
    }
    if (!f || !f.at || Date.now() - f.at > FMT_TTL) return say(chat.id, o.none);
    if (LEAN && (data === 'fmt:b' || data === 'fmt:by')) return bcFromBot(data, chat, f, o);
    if (data === 'fmt:p1' || data === 'fmt:p2') {   // an instruction picture (the text, if any, is not used)
      if (!f.fileId) return say(chat.id, o.needPic); let pic; try { pic = await downloadPicture(f.fileId); } catch (e) { log.warn && log.warn('Owner picture failed: ' + e.message); return say(chat.id, o.picFail); }
      const n = data === 'fmt:p1' ? 1 : 2; await db.collection('botMedia').doc('howto' + n).set({ mime: pic.mime, b64: pic.b64, size: pic.size, fileId: '', at: Date.now() }); await putChat(chat.id, { fmt: null }); await audit('bot_howto' + n + '_picture_sent', { size: pic.size }); return say(chat.id, o.savedP(n));
    }
    const welcome = data === 'fmt:w', slug = welcome ? 'welcome' : 'drop', text = String(f.text || ''), hasText = !!text.trim();
    // One by one: a message with text saves the text (and its buttons); a message with media saves the media; a message with both saves both. A text alone keeps the media that is saved; a media alone keeps the text.
    const viaId = !f.fileId && f.bc && f.bc.fileId && f.bc.kind && f.bc.kind !== 'photo' ? f.bc : null;   // a GIF / video / file: kept as Telegram's file_id (no download, no size limit of ours)
    const buttons = (Array.isArray(f.buttons) ? f.buttons : []).filter(b => b && b.text && /^https?:\/\/\S{3,480}$/.test(String(b.url || '')));
    if (!hasText && !f.fileId && !viaId) return say(chat.id, o.empty);
    if (hasText && text.length > TEXT_MAX) return say(chat.id, o.tooLong); if (hasText && !welcome && !/\{code\}/.test(text)) return say(chat.id, o.noCode);
    let pic = null; if (f.fileId) { try { pic = await downloadPicture(f.fileId); } catch (e) { log.warn && log.warn('Owner picture failed: ' + e.message); return say(chat.id, o.picFail); } }
    const btnList = buttons.slice(0, 4).map(b => ({ text: String(b.text).slice(0, 40), url: String(b.url) }));
    let patch = null;
    if (hasText) patch = welcome ? { welcomeText: text, welcomeButtons: btnList } : { dropText: text, dropButtons: btnList.filter(b => /^https:\/\//i.test(b.url)), dropButtonText: '', dropButtonUrl: '' };
    else if (btnList.length) patch = welcome ? { welcomeButtons: btnList } : { dropButtons: btnList.filter(b => /^https:\/\//i.test(b.url)), dropButtonText: '', dropButtonUrl: '' };
    if (patch) await saveConfig(patch);
    if (pic || viaId) await db.collection('botMedia').doc(slug).set(pic ? { kind: pic.mime === 'image/gif' ? 'animation' : 'photo', mime: pic.mime, b64: pic.b64, size: pic.size, fileId: '', at: Date.now() } : { kind: viaId.kind, mime: viaId.mime || '', name: viaId.name || '', b64: '', size: viaId.size || 0, fileId: viaId.fileId, at: Date.now() });
    await putChat(chat.id, { fmt: null }); await audit('bot_' + slug + '_format_sent', { chars: text.length, picture: !!pic, media: viaId ? viaId.kind : '', buttons: buttons.length });
    let hasMedia = !!(pic || viaId); if (!hasMedia && hasText) { try { const cur = await db.collection('botMedia').doc(slug).get(); hasMedia = !!(cur.exists && (cur.data().b64 || cur.data().fileId)); } catch (_) {} }   // a text alone keeps the saved media
    if (!hasText) return say(chat.id, welcome ? o.savedMW : o.savedMT);
    return say(chat.id, welcome ? (LEAN ? LEAN_T.savedW(hasMedia, Math.min(4, buttons.length)) : o.savedW(hasMedia, Math.min(4, buttons.length))) : o.savedT(hasMedia, buttons.length > 0, buttons.length > 4));
  }
  async function onMessage(msg) {
    const chat = msg.chat || {}, from = msg.from || {}, text = typeof msg.text === 'string' ? msg.text : '';
    if (chat.type !== 'private') {
      if (LEAN) return;   // the lean bot never reads groups or channels
      const cfg = await config(); if (cfg.groupChatId && String(chat.id) === String(cfg.groupChatId) && (await moderate(msg))) return;   // the linked group is looked after
      const cmd = (text.match(/^\/(\w+)(?:@\w+)?(?:\s+(\S+))?/) || []);
      if (cmd[1] === 'chatid') return say(chat.id, `This chat's ID: <code>${esc(chat.id)}</code>`);
      if (cmd[1] === 'link') return linkGroup(chat, cmd[2]);
      return;
    }
    if (from.is_bot) return;
    const cfg0 = await config(), lang = langOf(from, cfg0), t = TX[lang];
    if (/^\/myid\b/i.test(text)) return say(chat.id, OT[lang].myid(esc(from.id)));
    if (LEAN && String(cfg0.ownerTgId || '') === String(from.id) && msg.forward_origin && msg.forward_origin.type === 'channel' && msg.forward_origin.chat) { await noteChannel(msg.forward_origin.chat); return say(chat.id, 'Channel found: <b>' + esc(msg.forward_origin.chat.title || '') + '</b>. Now press <b>Check and save the channel</b> in the admin.'); }
    // LEAN: an agent answers a ticket by replying to it (checked BEFORE the owner's own message flow, so an owner who is also an agent can still answer)
    if (LEAN && targetsOf(cfg0).includes(String(chat.id))) {
      const who = from.username || from.first_name || 'agent';
      if (msg.reply_to_message && (await fromStaff(msg))) return;
      if (/^\/close(@\w+)?\s*$/i.test(text) && (await closePlain(msg, who))) return;
      if (/^\/tickets\b/i.test(text)) return listTickets(chat.id);
      if (!isOwnerUser(cfg0, from)) { if (/^\/(start|menu)\b/i.test(text)) return say(chat.id, LEAN_T.agentHelp); return; }   // an agent writing in their own chat without replying to a ticket: nothing to do
    }
    if (isOwnerUser(cfg0, from) && (await ownerMessage(msg, chat, from, lang))) return;
    if (!LEAN) { const ents = (msg.entities || []).filter(e => e.type === 'custom_emoji'), codes = ents.map(e => `<code>[[${esc(e.custom_emoji_id)}|${esc(text.slice(e.offset, e.offset + e.length) || '*')}]]</code>`);
      if (msg.sticker && msg.sticker.custom_emoji_id) codes.push(`<code>[[${esc(msg.sticker.custom_emoji_id)}|${esc(msg.sticker.emoji || '*')}]]</code>`);
      if (codes.length) return say(chat.id, t.emoji(codes)); }
    const c = await getChat(chat.id);
    const recentMsgs = recent(c.flood, 60000); if (recentMsgs.length >= 40) return;
    await putChat(chat.id, { flood: recentMsgs.concat(Date.now()), name: from.first_name || '', username: from.username || '', lastAt: Date.now(), tgLang: /^fr/i.test(String(from.language_code || '')) ? 'fr' : 'en', blocked: false, startedAt: c.startedAt || Date.now() });
    const cfg = await config();
    if (!(await inGroup(cfg, from.id))) return askJoin(chat.id, lang, false);
    if (LEAN) {
      // customer service: /start shows the owner's welcome; anything else goes to the agents under a ticket (the first message opens it)
      if (/^\/(start|menu)\b/i.test(text)) return leanWelcome(chat.id, from, cfg);
      if (/^\/end\b/i.test(text)) { if (c.ticketId) { const t = await closeTicket(c.ticketId, 'member'); if (t) { await tellAgents(`Ticket #${t.no} was ended by the member.`); return say(chat.id, 'Your conversation was ended. Send a message any time to start a new one.'); } } return say(chat.id, 'You have no open conversation. Just write your message.'); }
      if (/^\//.test(text)) return;
      const o = await openTicket(chat.id, from); if (!o) return;
      if (await toStaff(chat.id, msg)) { if (o.fresh) await say(chat.id, LEAN_T.sent); } else await say(chat.id, LEAN_T.unreachable);
      return;
    }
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
    if (LEAN && /^tk:x:T\d+$/.test(data)) { if (!targetsOf(cfg).includes(String(chat.id))) return; return void (await closeFull(data.slice(5), from.username || from.first_name || 'agent', chat.id)); }
    if (/^fmt:(?:[wtxb]|by|p[12]|r[wt])$/.test(data)) { if (!isOwnerUser(cfg, from)) return; return ownerSave(cb, data, chat, from, lang); }
    if (data === 'ok:join') { memberCache.delete(String(from.id)); if (!(await inGroup(cfg, from.id))) return askJoin(chat.id, lang, true); return LEAN ? leanWelcome(chat.id, from, cfg) : showMenu(chat.id, lang); }
    if (!(await inGroup(cfg, from.id))) return askJoin(chat.id, lang, false);
    if (LEAN) return;
    const c = await getChat(chat.id);
    if (data === 'm:chg') { await putChat(chat.id, { flow: 'phone', pending: '' }); return say(chat.id, TX[lang].chg); }
    if (data === 'm:ci' || data === 'm:rr') {
      const want = data === 'm:ci' ? 'ci' : 'rr';
      if (!c.memberId) { await putChat(chat.id, { flow: 'phone', pending: want }); return say(chat.id, TX[lang].askPhone(phoneHint(lang))); }
      try { return want === 'ci' ? await checkin(chat.id, lang, c) : await referral(chat.id, lang, c); }
      catch (e) { log.error && log.error('Telegram action failed: ' + e.message); return say(chat.id, TX[lang].err); }
    }
  }
  // How fast the bot answers: the time one update takes to handle, and how long it waited since the person sent it (Telegram + our queue).
  const lat = { n: 0, avgMs: 0, maxMs: 0, lastMs: 0, lagSec: 0, slow: 0, since: Date.now() };
  // PRIVATE CHANNELS have no @name, and Telegram will not let a bot look a channel up from its invite link. So the bot remembers the channels it is added to (or sees a
  // post in): the owner then only presses "Check and save the channel" and the bot uses the channel it saw.
  async function noteChannel(chat) {
    if (!LEAN || !chat || chat.type !== 'channel' || !chat.id) return;
    const cfg = await config(true), list = Array.isArray(cfg.seenChannels) ? cfg.seenChannels.slice() : [], id = String(chat.id), title = String(chat.title || '').slice(0, 120), i = list.findIndex(x => x.id === id);
    if (i >= 0) { if (list[i].title === title) return; list[i] = { id, title, at: Date.now() }; } else list.unshift({ id, title, at: Date.now() });
    await saveConfig({ seenChannels: list.slice(0, 10) });
  }
  async function handle(u) {
    const t0 = Date.now(), sent = u.message ? u.message.date : (u.callback_query && u.callback_query.message ? 0 : 0);
    try { st.lastUpdateAt = Date.now(); if (sent) lat.lagSec = Math.max(0, Math.round((t0 / 1000 - sent) * 10) / 10); if (u.message) await onMessage(u.message); else if (u.my_chat_member || u.channel_post) await noteChannel((u.my_chat_member || u.channel_post).chat); else if (u.callback_query) await onCallback(u.callback_query); }
    catch (e) { log.error && log.error('Telegram update failed: ' + e.message); }
    const ms = Date.now() - t0; lat.n++; lat.lastMs = ms; lat.avgMs = Math.round(lat.n === 1 ? ms : lat.avgMs * 0.9 + ms * 0.1); if (ms > lat.maxMs) lat.maxMs = ms; if (ms > 2000) { lat.slow++; log.warn && log.warn('Telegram: one update took ' + ms + ' ms'); }
  }
  // Updates are handled AT THE SAME TIME (one waiting line per chat, so one person's messages still keep their order): a slow call for one chat no longer holds up
  // everyone else, and the loop goes straight back to Telegram for the next update. At most 64 are in the air at once.
  const lanes = new Map(); let inflight = 0;
  const chatKeyOf = u => { const m = u.message || u.channel_post || (u.my_chat_member && { chat: u.my_chat_member.chat }) || (u.callback_query && u.callback_query.message) || {}; return String((m.chat && m.chat.id) || (u.callback_query && u.callback_query.from && u.callback_query.from.id) || 'x'); };
  function dispatch(u) {
    const key = chatKeyOf(u), prev = lanes.get(key) || Promise.resolve(); inflight++;
    const run = prev.then(() => handle(u)).catch(() => {}).then(() => { inflight--; if (lanes.get(key) === run) lanes.delete(key); });
    lanes.set(key, run); return run;
  }

  // ---------- the loop ----------
  async function loop() {
    if (st.running) return; st.running = true; st.stop = false; let wait = 1000;
    while (!st.stop) {
      try {
        if (!TOKEN()) { st.lastError = 'TELEGRAM_BOT_TOKEN is not set'; await new Promise(r => setTimeout(r, 10000)); continue; }
        const cfg = await config(true); if (!cfg.enabled) { await new Promise(r => setTimeout(r, 3000)); continue; }
        if (!st.me) { st.me = await tg('getMe', {}); await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {}); if (st.me && st.me.username && st.me.username !== cfg.botUsername) await saveConfig({ botUsername: String(st.me.username) }).catch(() => {}); }
        const ups = await tg('getUpdates', { offset: st.offset, timeout: POLL_SECS, allowed_updates: ['message', 'callback_query', 'my_chat_member', 'channel_post'] }, (POLL_SECS + 15) * 1000);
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

  // ---------- treasure chest drops ----------
  let dropTimer = null, dropBusy = false;
  const spanText = (mins, lang) => { const m = Math.round(mins), fr = lang === 'fr'; if (m >= 1440 && m % 1440 === 0) { const d = m / 1440; return fr ? d + ' jour' + (d > 1 ? 's' : '') : d + ' day' + (d > 1 ? 's' : ''); } if (m >= 60 && m % 60 === 0) { const h = m / 60; return fr ? h + ' heure' + (h > 1 ? 's' : '') : h + ' hour' + (h > 1 ? 's' : ''); } return m + ' minute' + (m > 1 ? 's' : ''); };
  function renderDrop(cfg, code, lang) {
    const everyone = !(Math.round(Number(cfg.dropUses)) >= 1), raw = String(cfg.dropText || '').trim() || (everyone ? DROP_TEXT_ALL : DROP_TEXT)[lang], n = x => esc(numFmt(money(x), lang));
    return fmtRich(raw).replace(/\{code\}/g, () => '<code>' + esc(code) + '</code>').replace(/\{min\}/g, () => '<b>' + n(cfg.dropMin) + '</b>').replace(/\{max\}/g, () => '<b>' + n(cfg.dropMax) + '</b>')
      .replace(/\{uses\}/g, () => '<b>' + (everyone ? (lang === 'en' ? 'everyone' : 'tout le monde') : Math.round(Number(cfg.dropUses))) + '</b>').replace(/\{expires\}/g, () => '<b>' + esc(spanText(cfg.dropExpireMin, lang)) + '</b>');
  }
  // When will the next code go out? (a time, or 0 when drops are off)
  function nextDropAt(cfg) {
    if (cfg.dropEnabled !== true) return 0;
    const times = parseTimes(cfg.dropTimes), tz = Math.round((eatNow().getTime() - Date.now()) / 60000) * 60000;
    if (times && times.length) {
      const d = eatNow(), midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), nowLocal = d.getUTCHours() * 60 + d.getUTCMinutes();
      const todays = times.find(m => m > nowLocal); return todays !== undefined ? midnight + todays * 60000 - tz : midnight + 86400000 + times[0] * 60000 - tz;
    }
    return Number(cfg.lastDropAt) > 0 ? Number(cfg.lastDropAt) + Math.max(1, Math.round(Number(cfg.dropEveryMin) || 0)) * MINUTE_MS : 0;
  }
  const sleepMs = ms => new Promise(r => setTimeout(r, ms));
  const dropLang = (cfg, c) => cfg.botLang === 'en' ? 'en' : (cfg.botLang === 'auto' ? ((c && c.tgLang) === 'en' ? 'en' : 'fr') : 'fr');
  const dropRows = cfg => {
    const list = (Array.isArray(cfg.dropButtons) ? cfg.dropButtons : []).filter(b => b && b.text && /^https:\/\/\S{3,480}$/i.test(String(b.url || ''))).slice(0, 4).map(b => [{ text: String(b.text).slice(0, 40), url: String(b.url) }]);
    if (list.length) return list;
    return (cfg.dropButtonText && /^https:\/\//i.test(String(cfg.dropButtonUrl || ''))) ? [[{ text: cfg.dropButtonText, url: cfg.dropButtonUrl }]] : [];
  };
  // Sends one text (with the plain emoji as a fallback when Telegram will not take the animated one).
  async function sendDropTo(chatId, rich, rows) {
    const plain = rich.replace(/<tg-emoji[^>]*>([^<]*)<\/tg-emoji>/g, '$1');
    try { return await sendRich(chatId, rich, rows, 'drop', true); }
    catch (e) {
      if (e.code === 403 || e.code === 429) throw e; const mayParse = /parse|entit/i.test(String(e.message || ''));   // the tag-free text is only tried when Telegram could not read the formatting
      if (rich === plain && !(mayParse && stripRich(rich) !== rich)) throw e;
      try { return await sendRich(chatId, plain, rows, 'drop', true); } catch (e2) { if (e2.code === 403 || e2.code === 429 || !/parse|entit/i.test(String(e2.message || '')) || stripRich(plain) === plain) throw e2; return sendRich(chatId, stripRich(plain), rows, 'drop', true); }
    }
  }
  // Makes ONE real treasure code (the same kind the admin Generate button makes) and sends it, with the owner's picture, text and button, to the group and/or to every member
  // who started the bot. A code nobody could be told about is switched off again.
  async function runDrop(cfg) {
    const min = Number(cfg.dropMin), max = Number(cfg.dropMax), uses = Math.round(Number(cfg.dropUses)), mins = Math.round(Number(cfg.dropExpireMin));
    if (!(min > 0) || !(max >= min) || !(uses >= 0) || !(mins >= 1)) throw new Error('The treasure drop numbers are not valid. Open the Telegram tab and check them.');
    const toGroup = cfg.dropToGroup !== false && !!cfg.groupChatId, toUsers = cfg.dropToUsers !== false;
    if (!toGroup && !toUsers) throw new Error('Choose where the code goes: the group, the members who started the bot, or both.');
    const made = await makeTreasureCode({ minReward: min, maxReward: max, maxUses: uses, durationSeconds: mins * 60, buyersOnly: cfg.dropBuyersOnly === true }, 'telegram-bot');
    const rows = dropRows(cfg), stats = { at: Date.now(), group: false, users: 0, blocked: 0, failed: 0 }; let groupErr = '';
    if (toGroup) {
      try {
        const gm = await sendDropTo(cfg.groupChatId, renderDrop(cfg, made.code, dropLang(cfg, null)), rows); stats.group = true;
        // Pin it in the group (the bot needs the "Pin messages" right). The previous code message is unpinned first so only today's stays on top. A pin problem never stops the code.
        if (cfg.dropPin !== false && gm && gm.message_id) {
          try {
            if (cfg.lastDropPinId) await tg('unpinChatMessage', { chat_id: cfg.groupChatId, message_id: Number(cfg.lastDropPinId) }).catch(() => {});
            await tg('pinChatMessage', { chat_id: cfg.groupChatId, message_id: gm.message_id, disable_notification: false });
            stats.pinned = true; await saveConfig({ lastDropPinId: String(gm.message_id), dropPinError: '' });
          } catch (e) { stats.pinned = false; await saveConfig({ dropPinError: String(e.message || e).slice(0, 200) }); }
        }
      } catch (e) { groupErr = e.message; }
    }
    if (toUsers) {
      const snap = await db.collection('botChats').get(), chats = []; snap.forEach(d => { const c = d.data(); if (c && c.blocked !== true) chats.push({ id: d.id, c }); });
      const needGroup = cfg.requireGroup !== false && !!cfg.groupChatId;
      for (const ch of chats) {
        if (st.stop) break;
        try {
          if (needGroup && !(await inGroup(cfg, Number(ch.id)))) continue;   // the rule "join the group first" also holds for free codes
          const text = renderDrop(cfg, made.code, dropLang(cfg, ch.c));
          try { await sendDropTo(ch.id, text, rows); }
          catch (e) { if (e.code === 429 && e.retry) { await sleepMs(Math.min(30, Number(e.retry) || 1) * 1000); await sendDropTo(ch.id, text, rows); } else throw e; }
          stats.users++;
        } catch (e) { if (e.code === 403) { stats.blocked++; await putChat(ch.id, { blocked: true }).catch(() => {}); } else stats.failed++; }
        await sleepMs(DEV ? 5 : 40);   // under Telegram's limit of about 30 messages a second
      }
    }
    if (!stats.group && !stats.users) { try { await db.collection('promoCodes').doc(made.id).update({ active: false }); } catch (_) {} throw new Error('Telegram refused the message: ' + (groupErr || 'no member could be reached')); }
    return { made, stats };
  }
  // The two instruction pictures (how to claim) that go out before the code message.
  const HOWTO = ['howto1', 'howto2'];
  async function howtoDocs() { const out = []; for (const doc of HOWTO) { try { const d = await db.collection('botMedia').doc(doc).get(); if (d.exists && d.data().b64) out.push(doc); } catch (_) {} } return out; }
  async function sendPhotoDoc(chatId, doc) {
    const ref = db.collection('botMedia').doc(doc), d = await ref.get(), media = d.exists ? d.data() : null; if (!media || !media.b64) return null;
    const gif = media.mime === 'image/gif', field = gif ? 'animation' : 'photo', method = gif ? 'sendAnimation' : 'sendPhoto';
    if (media.fileId) { try { return await tg(method, { chat_id: chatId, [field]: media.fileId }); } catch (e) { if (e.code === 403 || e.code === 429) throw e; await ref.update({ fileId: '' }).catch(() => {}); } }
    const fd = new FormData(); fd.append('chat_id', String(chatId)); fd.append(field, new Blob([Buffer.from(media.b64, 'base64')], { type: media.mime }), doc + '.' + (EXT[media.mime] || 'jpg'));
    const r = await tgForm(method, fd), id = gif ? (r.animation && r.animation.file_id) : (Array.isArray(r.photo) && r.photo.length ? r.photo[r.photo.length - 1].file_id : ''); if (id) await ref.update({ fileId: id }).catch(() => {}); return r;
  }
  // Sends the instruction pictures to the group and/or to everyone who started the bot (the same people the code goes to). A problem with one chat never stops the others.
  async function sendDropPics(cfg) {
    const docs = await howtoDocs(); if (!docs.length) return null; const stats = { at: Date.now(), group: false, users: 0, blocked: 0, failed: 0 };
    const sendAll = async chatId => { for (const doc of docs) { try { await sendPhotoDoc(chatId, doc); } catch (e) { if (e.code === 429 && e.retry) { await sleepMs(Math.min(30, Number(e.retry) || 1) * 1000); await sendPhotoDoc(chatId, doc); } else throw e; } } };
    if (cfg.dropToGroup !== false && cfg.groupChatId) { try { await sendAll(cfg.groupChatId); stats.group = true; } catch (e) { log.warn && log.warn('Instruction pictures to the group failed: ' + e.message); } }
    if (cfg.dropToUsers !== false) {
      const snap = await db.collection('botChats').get(), chats = []; snap.forEach(x => { const c = x.data(); if (c && c.blocked !== true) chats.push({ id: x.id, c }); }); const needGroup = cfg.requireGroup !== false && !!cfg.groupChatId;
      for (const ch of chats) {
        if (st.stop) break;
        try { if (needGroup && !(await inGroup(cfg, Number(ch.id)))) continue; await sendAll(ch.id); stats.users++; }
        catch (e) { if (e.code === 403) { stats.blocked++; await putChat(ch.id, { blocked: true }).catch(() => {}); } else stats.failed++; }
        await sleepMs(DEV ? 5 : 40);
      }
    }
    await audit('bot_drop_pictures', { group: stats.group, users: stats.users }); return stats;
  }
  // The timer calls this every few seconds; the owner never has to press anything. `force` (the panel's "Send one now" test button) ignores the schedule.
  async function dropTick(force) {
    if (dropBusy) return null; dropBusy = true;
    try {
      if (!TOKEN()) return null;
      const cfg = await config(true), d = eatNow(), todayKey = d.toISOString().slice(0, 10), localMin = d.getUTCHours() * 60 + d.getUTCMinutes(); let plan = null;
      if (!force) {
        if (cfg.enabled !== true || cfg.dropEnabled !== true) return null;
        const times = parseTimes(cfg.dropTimes);
        if (!(times && times.length) && !(Number(cfg.lastDropAt) > 0)) { await saveConfig({ lastDropAt: Date.now() }); return null; }
        // the instruction pictures go out a few minutes BEFORE the daily time (marked first, so a failure never repeats them)
        const target = (cfg.dropToGroup !== false && cfg.groupChatId) || cfg.dropToUsers !== false, pk = target ? picDue(cfg, todayKey, localMin) : null;
        if (pk && (await howtoDocs()).length) { await saveConfig({ lastPicSlot: pk }); cfg.lastPicSlot = pk; try { const ps = await sendDropPics(cfg); if (ps) await saveConfig({ dropPicStats: ps }); } catch (e) { log.warn && log.warn('Instruction pictures failed: ' + e.message); } }
        plan = dropPlan(cfg, Date.now(), todayKey, localMin, MINUTE_MS); if (!plan) return null;
      }
      await saveConfig(Object.assign({ lastDropAt: Date.now() }, plan && plan.slot ? { lastDropSlot: plan.slot } : {}));   // marked BEFORE sending: a failure waits for the next time instead of retrying on every tick
      // the pictures always come first: right before the code when they were not sent ahead of time (interval way, the test button, or a daily time that was missed)
      if (force || !plan || !plan.slot || String(cfg.lastPicSlot || '') !== plan.slot) { try { const ps = await sendDropPics(cfg); if (ps) await saveConfig(Object.assign({ dropPicStats: ps }, plan && plan.slot ? { lastPicSlot: plan.slot } : {})); } catch (e) { log.warn && log.warn('Instruction pictures failed: ' + e.message); } }
      try { const r = await runDrop(cfg); await saveConfig({ dropError: '', dropStats: r.stats }); await audit('bot_treasure_drop', { id: r.made.id, group: r.stats.group, users: r.stats.users }); return r.made; }
      catch (e) { await saveConfig({ dropError: String(e.message || e).slice(0, 300) }); throw e; }
    } finally { dropBusy = false; }
  }
  function start() {
    if (!dropTimer) { dropTimer = setInterval(() => { dropTick().catch(e => { try { log.warn && log.warn('Treasure drop failed: ' + e.message); } catch (_) {} }); }, DROP_TICK_MS); if (dropTimer.unref) dropTimer.unref(); }
    if (!st.running) loop().catch(e => { st.running = false; log.error && log.error('Telegram loop: ' + e.message); }); }
  async function stop() { st.stop = true; if (dropTimer) { clearInterval(dropTimer); dropTimer = null; } }

  // ---------- the owner's panel ----------
  const owner = (req, res) => { if (!verifyOwner(req)) { res.status(401).json({ status: 'error', message: 'Unauthorized' }); return false; } return true; };
  const bad = (res, message) => res.status(400).json({ status: 'error', message });
  app.get('/admin/bot/status', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const cfg = await config(true);
      const mediaInfo = d => (d.exists && (d.data().b64 || d.data().fileId)) ? { kind: mediaKindOf(d.data()), mime: d.data().mime || '', name: d.data().name || '', kb: Math.round((d.data().size || 0) / 1024), preview: !!d.data().b64 } : null;
      let image = null, dropImage = null; try { image = mediaInfo(await db.collection('botMedia').doc('welcome').get()); } catch (_) {}
      try { dropImage = mediaInfo(await db.collection('botMedia').doc('drop').get()); } catch (_) {}
      const pics = []; for (const doc of HOWTO) { try { const d = await db.collection('botMedia').doc(doc).get(); pics.push(d.exists && d.data().b64 ? { mime: d.data().mime, kb: Math.round((d.data().size || 0) / 1024) } : null); } catch (_) { pics.push(null); } }
      let chatCount = 0, blockedCount = 0; try { const cs = await db.collection('botChats').get(); cs.forEach(d => { if (d.data().blocked === true) blockedCount++; else chatCount++; }); } catch (_) {}
      res.json({ status: 'success', lean: LEAN, chatCount, blockedCount, channel: { id: cfg.channelChatId || '', title: cfg.channelTitle || '', url: cfg.channelUrl || '', require: false, error: st.groupError || '' }, agents: targetsOf(cfg), broadcast: cfg.bcStats || null, history: await bcHistory(), tokenSet: !!TOKEN(), running: st.running && !!st.me, botUsername: st.me ? st.me.username : '', latency: { n: lat.n, avgMs: lat.avgMs, maxMs: lat.maxMs, lastMs: lat.lastMs, lagSec: lat.lagSec, slow: lat.slow }, lastError: st.lastError, groupError: st.groupError, lastOkAt: st.lastOkAt, welcomeImage: image,
        pairCode: cfg.pairCode && cfg.pairExpires > Date.now() ? { code: cfg.pairCode, secondsLeft: Math.ceil((cfg.pairExpires - Date.now()) / 1000) } : null,
        config: { enabled: cfg.enabled, dropPin: cfg.dropPin !== false, dropPinError: cfg.dropPinError || '', ownerTgId: String(cfg.ownerTgId || ''), groupLinked: !!cfg.groupChatId, requireGroup: cfg.requireGroup !== false, checkinEnabled: cfg.checkinEnabled === true, checkinReward: cfg.checkinReward, refTiers: tiersFull(cfg), refEnabled: cfg.refEnabled !== false, refAuto: cfg.refAuto !== false, drop: { enabled: cfg.dropEnabled === true, times: cfg.dropTimes || '', toGroup: cfg.dropToGroup !== false, toUsers: cfg.dropToUsers !== false, everyMin: cfg.dropEveryMin, from: cfg.dropFrom || '', to: cfg.dropTo || '', min: cfg.dropMin, max: cfg.dropMax, uses: cfg.dropUses, expireMin: cfg.dropExpireMin, buyersOnly: cfg.dropBuyersOnly === true, text: cfg.dropText || '', buttonText: cfg.dropButtonText || '', buttonUrl: cfg.dropButtonUrl || '', buttons: dropRows(cfg).map(r => r[0]), lastAt: Number(cfg.lastDropAt) || 0, nextAt: nextDropAt(cfg), stats: cfg.dropStats || null, error: cfg.dropError || '', image: dropImage, pics, picLead: Number(cfg.dropPicLeadMin) || 0, picStats: cfg.dropPicStats || null, defaultText: (Math.round(Number(cfg.dropUses)) >= 1 ? DROP_TEXT : DROP_TEXT_ALL)[cfg.botLang === 'en' ? 'en' : 'fr'] }, refNeedPurchase: cfg.refNeedPurchase !== false, botLang: (cfg.botLang === 'en' || cfg.botLang === 'auto') ? cfg.botLang : 'fr',
          mod: { modEnabled: cfg.modEnabled, modLinks: cfg.modLinks, modSpam: cfg.modSpam, modFlood: cfg.modFlood, modJoinLeave: cfg.modJoinLeave, modWarn: cfg.modWarn, floodMax: cfg.floodMax, floodSecs: cfg.floodSecs, strikeLimit: cfg.strikeLimit, muteMinutes: cfg.muteMinutes, linkAllow: cfg.linkAllow, bannedWords: cfg.bannedWords, welcomeEnabled: cfg.welcomeEnabled, welcomeText: (LEAN && (!String(cfg.welcomeText || '').trim() || String(cfg.welcomeText).trim() === DEFAULTS.welcomeText)) ? LEAN_T.welcome : cfg.welcomeText, welcomeDeleteSecs: cfg.welcomeDeleteSecs, welcomeButtons: cfg.welcomeButtons || [] } } });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/save', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const b = req.body || {}, p = {};
      if (LEAN) { if ('dropToChannel' in b) b.dropToGroup = b.dropToChannel === true; delete b.requireJoin; delete b.requireGroup; }
      for (const k of ['dropToChannel', 'requireJoin']) if (k in b) p[k] = b[k] === true;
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
      { const cur = await config(true);
        if ('ownerTgId' in b) { const v = String(b.ownerTgId == null ? '' : b.ownerTgId).trim(); if (v && !/^\d{5,15}$/.test(v)) return bad(res, 'Your Telegram ID is a number of 5 to 15 digits. Send /myid to the bot to see it.'); p.ownerTgId = v; }
        for (const k of ['dropEnabled', 'dropBuyersOnly', 'dropToGroup', 'dropToUsers', 'dropPin']) if (k in b) p[k] = b[k] === true;
        if ('dropTimes' in b) { const t = parseTimes(b.dropTimes); if (t === null) return bad(res, 'Write the daily times like 09:00, 18:00 (up to 4), or leave it empty to use the interval.'); p.dropTimes = t.map(fmtHM).join(', '); }
        if ('dropEveryMin' in b) { const v = Math.round(Number(b.dropEveryMin)); if (!Number.isFinite(v) || v < 5 || v > 43200) return bad(res, 'Send a new code every 5 minutes to 30 days.'); p.dropEveryMin = v; }
        if ('dropFrom' in b || 'dropTo' in b) { const a = String(b.dropFrom || '').trim(), c = String(b.dropTo || '').trim(); if ((a === '') !== (c === '') || (a && (toMin(a) === null || toMin(c) === null))) return bad(res, 'Set both hours (like 08:00 and 22:00), or leave both empty for any time.'); p.dropFrom = a; p.dropTo = c; }
        if ('dropMin' in b || 'dropMax' in b) { const mn = Math.round(Number('dropMin' in b ? b.dropMin : cur.dropMin) * 100) / 100, mx = Math.round(Number('dropMax' in b ? b.dropMax : cur.dropMax) * 100) / 100; if (!Number.isFinite(mn) || mn <= 0 || mn > 100000000) return bad(res, 'The smallest treasure reward must be more than 0.'); if (!Number.isFinite(mx) || mx < mn || mx > 100000000) return bad(res, 'The biggest treasure reward must be at least the smallest one.'); p.dropMin = mn; p.dropMax = mx; }
        if ('dropUses' in b) { const v = Math.round(Number(b.dropUses)); if (!Number.isFinite(v) || v < 0 || v > 100000) return bad(res, 'How many members can use each code: 0 (everyone) to 100000.'); p.dropUses = v; }
        if ('dropPicLeadMin' in b) { const v = Math.round(Number(b.dropPicLeadMin)); if (!Number.isFinite(v) || v < 0 || v > 120) return bad(res, 'Send the instruction pictures 0 to 120 minutes before the code.'); p.dropPicLeadMin = v; }
        if ('dropExpireMin' in b) { const v = Math.round(Number(b.dropExpireMin)); if (!Number.isFinite(v) || v < 1 || v > 525600) return bad(res, 'Each code must stay valid for 1 minute to 1 year.'); p.dropExpireMin = v; }
        if ('dropButtons' in b) {
          if (!Array.isArray(b.dropButtons) || b.dropButtons.length > 4) return bad(res, 'At most 4 buttons.');
          const out = []; for (const x of b.dropButtons) { const t = String((x && x.text) || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 40), u = String((x && x.url) || '').trim(); if (!t && !u) continue; if (!t) return bad(res, 'Every treasure button needs a name.'); if (!/^https:\/\/[^\s<>"]{3,480}$/i.test(u)) return bad(res, 'Every treasure button needs a link that starts with https://'); out.push({ text: t, url: u }); }
          p.dropButtons = out; p.dropButtonText = ''; p.dropButtonUrl = '';
        }
        if (!('dropButtons' in b) && ('dropButtonText' in b || 'dropButtonUrl' in b)) { const t = String(b.dropButtonText || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 40), u = String(b.dropButtonUrl || '').trim(); if ((t === '') !== (u === '') || (u && !/^https:\/\/[^\s<>"]{3,480}$/i.test(u))) return bad(res, 'The treasure button needs a name and a link that starts with https://, or leave both empty.'); p.dropButtonText = t; p.dropButtonUrl = u; }
        if (('dropToGroup' in p ? p.dropToGroup : cur.dropToGroup !== false) === false && ('dropToUsers' in p ? p.dropToUsers : cur.dropToUsers !== false) === false && (p.dropEnabled === true || (cur.dropEnabled === true && p.dropEnabled !== false))) return bad(res, 'Choose where the code goes: the group, the members who started the bot, or both.');
        // Switching on (or changing the daily times) never fires the times that already passed today: the next one is the next time on the clock. The interval way waits one interval.
        if ((p.dropEnabled === true && cur.dropEnabled !== true) || ('dropTimes' in p && p.dropTimes !== (cur.dropTimes || ''))) { const dd = eatNow(), tl = parseTimes('dropTimes' in p ? p.dropTimes : cur.dropTimes) || []; p.lastDropSlot = latestSlot(tl, dd.toISOString().slice(0, 10), dd.getUTCHours() * 60 + dd.getUTCMinutes()); }
        if (p.dropEnabled === true && cur.dropEnabled !== true) p.lastDropAt = Date.now();
      }
      if ('welcomeButtons' in b) {
        if (!Array.isArray(b.welcomeButtons) || b.welcomeButtons.length > 4) return bad(res, 'At most 4 buttons.');
        const out = []; for (const x of b.welcomeButtons) { const text = String((x && x.text) || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 40), url = String((x && x.url) || '').trim(); if (!text && !url) continue; if (!text) return bad(res, 'Every button needs a name.'); if (!/^https?:\/\/[^\s]{3,480}$/.test(url)) return bad(res, 'Every button needs a link that starts with https://'); out.push({ text, url }); }
        p.welcomeButtons = out;
      }
      for (const [k, max] of [['bannedWords', 8000], ['linkAllow', 2000], ['welcomeText', TEXT_MAX], ['dropText', TEXT_MAX]]) if (k in b) p[k] = String(b[k] == null ? '' : b[k]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
      for (const [k, lo, hi] of [['checkinReward', 1, 100000000], ['floodMax', 2, 30], ['floodSecs', 3, 60], ['strikeLimit', 0, 20], ['muteMinutes', 0, 10080], ['welcomeDeleteSecs', 0, 3600]]) if (k in b) { const n = Math.round(Number(b[k])); if (!Number.isFinite(n) || n < lo || n > hi) return bad(res, `${k} must be a number from ${lo} to ${hi}.`); p[k] = n; }
      await saveConfig(p); memberCache.clear(); await audit('bot_settings_saved', Object.keys(p)); res.json({ status: 'success' });
    } catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
  });
  // the welcome picture: sent as base64 from the admin panel, checked by its first bytes, kept in its own document
  // What the admin panel may upload for the welcome / treasure message: a photo, a GIF, a video (MP4) or a file. The first bytes must match what the file says it is.
  const startsWith = (h, str) => h.subarray(0, str.length).toString('latin1') === str;
  const isZip = h => h[0] === 0x50 && h[1] === 0x4b;
  const UPLOAD_OK = {
    'image/jpeg': ['photo', h => h[0] === 0xff && h[1] === 0xd8], 'image/png': ['photo', h => h.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))],
    'image/webp': ['photo', h => startsWith(h, 'RIFF') && h.subarray(8, 12).toString() === 'WEBP'], 'image/gif': ['animation', h => startsWith(h, 'GIF')],
    'video/mp4': ['video', h => h.subarray(4, 8).toString() === 'ftyp'], 'application/pdf': ['document', h => startsWith(h, '%PDF')], 'application/zip': ['document', isZip],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['document', isZip], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['document', isZip],
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['document', isZip], 'application/vnd.android.package-archive': ['document', isZip],
    'application/msword': ['document', h => h[0] === 0xd0 && h[1] === 0xcf], 'application/vnd.ms-excel': ['document', h => h[0] === 0xd0 && h[1] === 0xcf], 'text/plain': ['document', h => !h.includes(0)]
  };
  const MEDIA_LABEL = { photo: 'picture', animation: 'GIF', video: 'video', document: 'file' };
  for (const slug of ['welcome', 'drop', 'howto1', 'howto2']) {
  const anyKind = slug === 'welcome' || slug === 'drop';   // the two instruction pictures stay pictures
  app.post('/admin/bot/' + slug + '-image', async (req, res) => {
    if (!owner(req, res)) return;
    const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).data || '')), rule = m && UPLOAD_OK[m[1]];
    if (!rule || (!anyKind && rule[0] !== 'photo' && rule[0] !== 'animation')) return bad(res, anyKind ? 'Choose a picture (JPG, PNG, WEBP), a GIF, a video (MP4) or a file (PDF, ZIP, Word, Excel, PowerPoint, text).' : 'Choose a JPG, PNG, WEBP or GIF picture.');
    const kind = rule[0], buf = Buffer.from(m[2], 'base64'); if (buf.length < 100) return bad(res, 'That file is empty.');
    const cap = (kind === 'photo' || !anyKind) ? 3 : 5; if (buf.length > cap * 1024 * 1024) return bad(res, 'That file is too big (' + cap + ' MB at most here). For a bigger one, send it to the bot in Telegram instead.');
    if (!rule[1](buf.subarray(0, 16))) return bad(res, 'That file is not really a ' + MEDIA_LABEL[kind] + ' of the kind it says.');
    const name = kind === 'document' ? safeName((req.body || {}).name, slug + '.' + (EXT[m[1]] || 'bin')) : '';
    await db.collection('botMedia').doc(slug).set({ kind, mime: m[1], name, b64: m[2], size: buf.length, fileId: '', at: Date.now() }); await audit('bot_' + slug + '_image_set', { size: buf.length, kind }); res.json({ status: 'success', kb: Math.round(buf.length / 1024), kind });
  });
  app.get('/admin/bot/' + slug + '-image', async (req, res) => {
    if (!owner(req, res)) return; const d = await db.collection('botMedia').doc(slug).get(), v = d.exists ? d.data() : null, kind = v ? mediaKindOf(v) : '';
    res.json(v && v.b64 && (kind === 'photo' || kind === 'animation') ? { status: 'success', kind, dataUrl: 'data:' + v.mime + ';base64,' + v.b64 } : { status: 'success', kind, dataUrl: '' });
  });
  app.post('/admin/bot/' + slug + '-image/remove', async (req, res) => { if (!owner(req, res)) return; await db.collection('botMedia').doc(slug).set({ kind: '', mime: '', name: '', b64: '', size: 0, fileId: '', at: Date.now() }); res.json({ status: 'success' }); });
  }
  // ---- LEAN bot: the channel, the agents, the message to everyone ----
  app.post('/admin/bot/channel', async (req, res) => {
    if (!owner(req, res)) return; const b = req.body || {}, raw = String(b.channel == null ? '' : b.channel).trim();
    try {
      const invite = /^https:\/\/t\.me\/(\+|joinchat\/)[A-Za-z0-9_-]{6,}$/.test(raw), detect = b.detect === true || invite || (!raw && /^https:\/\/[^\s]{3,300}$/.test(String(b.url || '').trim()));
      if (!raw && !detect) { await saveConfig({ channelChatId: '', channelTitle: '', channelUrl: '' }); memberCache.clear(); return res.json({ status: 'success', cleared: true }); }
      if (!detect && !/^(@[A-Za-z][A-Za-z0-9_]{3,31}|-100\d{5,15}|https:\/\/t\.me\/[A-Za-z][A-Za-z0-9_]{3,31})$/.test(raw)) return bad(res, 'Write the channel like @yourchannel (or its number that starts with -100). For a private channel, leave this empty and paste its invite link in the other box.');
      if (!TOKEN()) return bad(res, 'The bot token is not set on the server yet.');
      let ref;
      if (detect) {
        const cfg = await config(true), seen = Array.isArray(cfg.seenChannels) ? cfg.seenChannels : [];
        if (!seen.length) return bad(res, 'The bot has not seen your private channel yet. Add the bot to the channel as an admin, then post anything in the channel (or forward one of its posts to the bot) and press this button again.');
        if (seen.length > 1) return bad(res, 'The bot has seen more than one channel: ' + seen.map(x => (x.title || 'no name') + ' (' + x.id + ')').join(', ') + '. Type the number of yours (starts with -100) in the Channel box and press the button again.');
        ref = seen[0].id;
      } else ref = raw.startsWith('https://t.me/') ? '@' + raw.split('/').pop() : raw;
      let chat; try { chat = await tg('getChat', { chat_id: ref }); } catch (e) { return bad(res, 'Telegram said: ' + e.message + ' (check the name, and add the bot to the channel as an admin).'); }
      let me = st.me; if (!me) { try { me = await tg('getMe', {}); } catch (_) {} }
      try { const m = await tg('getChatMember', { chat_id: chat.id, user_id: me && me.id }); if (!['administrator', 'creator'].includes(m.status)) return bad(res, 'Make the bot an admin of this channel first.'); }
      catch (e) { return bad(res, 'Telegram said: ' + e.message + ' (add the bot to the channel as an admin).'); }
      let url = chat.username ? 'https://t.me/' + chat.username : ''; const typed = String(b.url || '').trim() || (invite ? raw : ''); if (/^https:\/\/[^\s]{3,300}$/.test(typed)) url = typed;
      await saveConfig({ channelChatId: String(chat.id), channelTitle: String(chat.title || '').slice(0, 120), channelUrl: url }); memberCache.clear();
      await audit('bot_channel_set', { id: String(chat.id) }); res.json({ status: 'success', title: chat.title || '', url });
    } catch (e) { res.status(400).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/channel-url', async (req, res) => {
    if (!owner(req, res)) return; const u = String((req.body || {}).url || '').trim();
    if (u && !/^https:\/\/[^\s]{3,300}$/.test(u)) return bad(res, 'The link must start with https://'); await saveConfig({ channelUrl: u }); res.json({ status: 'success' });
  });
  // agents: Telegram user IDs the bot writes to privately (the ID is the chat ID); each must have pressed Start in the bot once
  app.post('/admin/bot/agent/add', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || '').trim();
    if (!/^\d{5,15}$/.test(id)) return bad(res, 'A Telegram ID is a number of 5 to 15 digits. The person sends /myid to the bot to see theirs.');
    if (!TOKEN()) return bad(res, 'The bot token is not set on the server yet.');
    const cfg = await config(true); if (targetsOf(cfg).length >= 20) return bad(res, 'At most 20 agents.');
    try { await tg('sendMessage', { chat_id: id, parse_mode: 'HTML', text: 'You are now a <b>customer service agent</b> of this bot. Member messages arrive here. Reply to a ticket message to answer.' }); }
    catch (e) { return bad(res, 'Telegram could not reach that person (' + e.message + '). They must open the bot and press Start first.'); }
    await saveConfig({ agentIds: Array.from(new Set(targetsOf(cfg).concat(id))) }); await audit('bot_agent_added', { id }); res.json({ status: 'success' });
  });
  app.post('/admin/bot/agent/remove', async (req, res) => {
    if (!owner(req, res)) return; const id = String((req.body || {}).id || '').trim(), cfg = await config(true);
    await saveConfig({ agentIds: targetsOf(cfg).filter(x => x !== id) }); await audit('bot_agent_removed', { id }); res.json({ status: 'success' });
  });
  // the owner's message to everyone who messaged the bot (text, bold/links, up to 4 "Button: Name | https://..." lines)
  app.post('/admin/bot/broadcast', async (req, res) => {
    if (!owner(req, res)) return;
    try { const stats = await startBroadcast((req.body || {}).text); res.json({ status: 'success', total: stats.total }); }
    catch (e) { res.status(400).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/welcome-test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true); if (!TOKEN()) return bad(res, 'The bot token is not set on the server yet.');
    if (LEAN) {   // the welcome is private: the test goes to the owner's own chat with the bot
      if (!/^\d{5,15}$/.test(String(cfg.ownerTgId || ''))) return bad(res, 'Type your Telegram ID first (send /myid to the bot), save, then test.');
      const r = await leanWelcome(String(cfg.ownerTgId), { first_name: 'Test member' }, cfg); return res.status(r ? 200 : 400).json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Open the bot and press Start first.' });
    }
    if (!cfg.groupChatId) return bad(res, 'The group is not linked yet.');
    let title = 'this group'; try { title = (await tg('getChat', { chat_id: cfg.groupChatId })).title || title; } catch (_) {}
    const text = fmtRich(String(cfg.welcomeText || DEFAULTS.welcomeText)).replace(/\{name\}/g, '<b>Test member</b>').replace(/\{group\}/g, esc(title)), r = await sendWelcome(cfg.groupChatId, text, cfg);
    res.status(r ? 200 : 400).json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Is the bot an admin of the group?' });
  });
  app.post('/admin/bot/pair', async (req, res) => {
    if (!owner(req, res)) return; const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    await saveConfig({ pairCode: code, pairExpires: Date.now() + 10 * 60 * 1000 });
    res.json({ status: 'success', code, command: '/link ' + code, expiresInSec: 600 });
  });
  app.post('/admin/bot/unlink', async (req, res) => { if (!owner(req, res)) return; await saveConfig({ groupChatId: '' }); memberCache.clear(); res.json({ status: 'success' }); });
  app.post('/admin/bot/drop-now', async (req, res) => {
    if (!owner(req, res)) return;
    try {
      const cfg = await config(true); if (!TOKEN()) return bad(res, 'The bot token is not set on the server yet.'); if (!cfg.groupChatId && cfg.dropToUsers === false) return bad(res, 'The group is not linked yet.');
      const made = await dropTick(true); if (!made) return bad(res, 'A code is being sent already. Try again in a moment.');
      res.json({ status: 'success' });
    } catch (e) { res.status(400).json({ status: 'error', message: e.message }); }
  });
  app.post('/admin/bot/test', async (req, res) => {
    if (!owner(req, res)) return; const cfg = await config(true);
    if (!TOKEN()) return bad(res, 'The bot token is not set on the server yet.');
    if (LEAN && String((req.body || {}).role || '') === 'agent') {
      const ids = targetsOf(cfg); if (!ids.length) return bad(res, 'No agent added yet.'); let failed = 0;
      for (const a of ids) { const r = await say(a, 'Test message from the admin panel. The bot can write to you.'); if (!r) failed++; }
      return res.json(failed ? { status: 'error', message: failed + ' of ' + ids.length + ' agents could not be reached. Each agent must open the bot and press Start first.' } : { status: 'success' });
    }
    if (!cfg.groupChatId) return bad(res, LEAN ? 'The channel is not set yet.' : 'The group is not linked yet.');
    const r = await say(cfg.groupChatId, cfg.botLang === 'en' ? 'Test message from the admin panel. The bot can write in this group.' : 'Message de test du panneau d’administration. Le bot peut écrire dans ce groupe.'); res.json(r ? { status: 'success' } : { status: 'error', message: 'Telegram refused the message. Is the bot still in the group?' });
  });

  // The bot's own @username (learned from Telegram when it first connects and kept, so the app can open it even right after a restart).
  const username = async () => { if (st.me && st.me.username) return String(st.me.username); try { return String((await config()).botUsername || ''); } catch (_) { return ''; } };
  return { start, stop, config, referralChanged, username, _state: st };
};
module.exports.picDue = picDue; module.exports.fmtRich = fmtRich; module.exports.entitiesToMarkup = entitiesToMarkup; module.exports.splitButtons = splitButtons; module.exports.dropDue = dropDue; module.exports.inDropWindow = inDropWindow; module.exports.dropPlan = dropPlan; module.exports.parseTimes = parseTimes; module.exports.latestSlot = latestSlot;

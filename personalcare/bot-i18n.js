'use strict';
// THE BOT'S LANGUAGES: English, French (Français) and Amharic (አማርኛ).
// Every member-facing sentence of telegram.js is written there in English (HTML tags and all); this table gives the same sentence in the other two languages.
// {0} {1} {2} are the values put into the sentence (a number, an amount, a password ...): they are copied over untouched, never translated.
// A member's text is translated paragraph by paragraph and line by line, so a message made of several sentences (a reason + "2 more tries left.") works too.
// A sentence that is not in the table is sent in English and reported (onMiss), so a missing translation is never silent.
const LANGS = [{ code: 'en', name: 'English' }, { code: 'fr', name: 'Français' }, { code: 'am', name: 'አማርኛ' }];
const CODES = LANGS.map(l => l.code);

// [english, french, amharic]
const ROWS = [
  // ---- buttons ----
  ['Daily check-in', 'Pointage quotidien', 'ዕለታዊ ምዝገባ'],
  ['Reset my password', 'Réinitialiser mon mot de passe', 'የይለፍ ቃሌን ቀይር'],
  ['Claim withdrawal reward', 'Réclamer la récompense de retrait', 'የገንዘብ ማውጫ ሽልማት ጠይቅ'],
  ['Talk to an agent', 'Parler à un agent', 'ከወኪል ጋር ተነጋገር'],
  ['Language', 'Langue', 'ቋንቋ'],
  ['Join our channel', 'Rejoindre notre canal', 'ቻናላችንን ይቀላቀሉ'],
  ['I have joined, verify', "J'ai rejoint, vérifier", 'ተቀላቅያለሁ፣ አረጋግጥ'],
  // ---- staff commands (an agent who chose a language gets these too) ----
  ['You are one of the agents of this bot, so you cannot open a chat with yourself. To test it, write to the bot from another Telegram account.', "Vous êtes l'un des agents de ce bot, vous ne pouvez donc pas ouvrir une discussion avec vous-même. Pour le tester, écrivez au bot depuis un autre compte Telegram.", 'እርስዎ የዚህ ቦት ወኪሎች አንዱ ነዎት፣ ስለዚህ ከራስዎ ጋር ውይይት መክፈት አይችሉም። ለመሞከር ከሌላ የቴሌግራም መለያ ወደ ቦቱ ይጻፉ።'],
  ['That ticket is already closed.', 'Ce ticket est déjà clôturé.', 'ያ ትኬት ቀድሞ ተዘግቷል።'],
  ['That ticket is closed.', 'Ce ticket est clôturé.', 'ያ ትኬት ተዘግቷል።'],
  ['No open tickets.', 'Aucun ticket ouvert.', 'ምንም ክፍት ትኬት የለም።'],
  ['<b>Open tickets</b>', '<b>Tickets ouverts</b>', '<b>ክፍት ትኬቶች</b>'],
  ["There is more than one open ticket. Tap the one to close, or reply /close to that member's message.", "Il y a plus d'un ticket ouvert. Appuyez sur celui à clôturer, ou répondez /close au message de ce membre.", 'ከአንድ በላይ ክፍት ትኬት አለ። ለመዝጋት የሚፈልጉትን ይጫኑ፣ ወይም ለዚያ አባል መልእክት /close ብለው ይመልሱ።'],
  ['Your Telegram ID: <code>{0}</code>', 'Votre identifiant Telegram : <code>{0}</code>', 'የእርስዎ የቴሌግራም መታወቂያ፦ <code>{0}</code>'],
  ['Channel ID: <code>{0}</code>', 'Identifiant du canal : <code>{0}</code>', 'የቻናል መታወቂያ፦ <code>{0}</code>'],
  // ---- the start, the menu, the language ----
  ['Welcome to <b>{0}</b> customer service. How can we help?', 'Bienvenue au service client de <b>{0}</b>. Comment pouvons-nous vous aider ?', 'ወደ <b>{0}</b> የደንበኞች አገልግሎት እንኳን በደህና መጡ። እንዴት ልንረዳዎ እንችላለን?'],
  ['Please choose what you need:', 'Veuillez choisir ce dont vous avez besoin :', 'እባክዎ የሚፈልጉትን ይምረጡ፦'],
  ['Cancelled.', 'Annulé.', 'ተሰርዟል።'],
  ['Conversation ended. Send /start any time.', 'Conversation terminée. Envoyez /start à tout moment.', 'ውይይቱ አብቅቷል። በማንኛውም ጊዜ /start ይላኩ።'],
  ['Thank you for joining. How can we help?', "Merci d'avoir rejoint. Comment pouvons-nous vous aider ?", 'ስለተቀላቀሉ እናመሰግናለን። እንዴት ልንረዳዎ እንችላለን?'],
  ['Language saved.', 'Langue enregistrée.', 'ቋንቋ ተቀምጧል።'],
  ['I am waiting for the information I asked for. Send it, or send /cancel to stop.', "J'attends l'information demandée. Envoyez-la, ou envoyez /cancel pour arrêter.", 'የጠየቅኩትን መረጃ እየጠበቅሁ ነው። ይላኩት፣ ወይም ለማቆም /cancel ይላኩ።'],
  // ---- the channel gate ----
  ['To use our customer service, please <b>join our channel</b> first. After you join, tap <b>I have joined, verify</b> (or just send any message): it is checked automatically.',
    'Pour utiliser notre service client, veuillez d\'abord <b>rejoindre notre canal</b>. Après l\'avoir rejoint, appuyez sur <b>J\'ai rejoint, vérifier</b> (ou envoyez simplement un message) : la vérification est automatique.',
    'የደንበኞች አገልግሎታችንን ለመጠቀም እባክዎ መጀመሪያ <b>ቻናላችንን ይቀላቀሉ</b>። ከተቀላቀሉ በኋላ <b>ተቀላቅያለሁ፣ አረጋግጥ</b> የሚለውን ይጫኑ (ወይም ማንኛውንም መልእክት ብቻ ይላኩ)፦ በራስ-ሰር ይረጋገጣል።'],
  ['We could not see you in the channel yet. Join it, then tap the button again.', 'Nous ne vous voyons pas encore dans le canal. Rejoignez-le, puis appuyez de nouveau sur le bouton.', 'ገና በቻናሉ ውስጥ አላየንዎትም። ይቀላቀሉ፣ ከዚያ አዝራሩን እንደገና ይጫኑ።'],
  // ---- agents ----
  ['Our agents are not connected to this bot yet. Please try again later.', "Nos agents ne sont pas encore connectés à ce bot. Veuillez réessayer plus tard.", 'ወኪሎቻችን ገና ከዚህ ቦት ጋር አልተገናኙም። እባክዎ ቆይተው እንደገና ይሞክሩ።'],
  ['Our agents cannot be reached right now. Please try again later.', 'Nos agents sont injoignables pour le moment. Veuillez réessayer plus tard.', 'ወኪሎቻችን አሁን ማግኘት አልተቻለም። እባክዎ ቆይተው እንደገና ይሞክሩ።'],
  ['An agent will join you here shortly (ticket #{0}). Write your message now. Send /end when you are done.', 'Un agent va vous rejoindre ici dans un instant (ticket n°{0}). Écrivez votre message maintenant. Envoyez /end lorsque vous avez terminé.', 'አንድ ወኪል በቅርቡ እዚህ ይቀላቀልዎታል (ትኬት #{0})። መልእክትዎን አሁን ይጻፉ። ሲጨርሱ /end ይላኩ።'],
  ['This conversation was closed by our team. Send /start any time if you need us again.', "Cette conversation a été clôturée par notre équipe. Envoyez /start à tout moment si vous avez de nouveau besoin de nous.", 'ይህ ውይይት በቡድናችን ተዘግቷል። እንደገና ከፈለጉን በማንኛውም ጊዜ /start ይላኩ።'],
  // ---- password reset ----
  ['To reset your password I need to check it is really you.\n\n<b>Step 1 of 3</b> - send your <b>account number</b> (the number you log in with), for example <code>0912345678</code>.\n\nSend /cancel to stop.',
    'Pour réinitialiser votre mot de passe, je dois vérifier que c\'est bien vous.\n\n<b>Étape 1 sur 3</b> - envoyez votre <b>numéro de compte</b> (le numéro avec lequel vous vous connectez), par exemple <code>0912345678</code>.\n\nEnvoyez /cancel pour arrêter.',
    'የይለፍ ቃልዎን ለመቀየር እርስዎ መሆንዎን ማረጋገጥ አለብኝ።\n\n<b>ደረጃ 1 ከ 3</b> - <b>የመለያ ቁጥርዎን</b> (የሚገቡበትን ቁጥር) ይላኩ፣ ለምሳሌ <code>0912345678</code>።\n\nለማቆም /cancel ይላኩ።'],
  ['That does not look like a valid phone number. Send it like <code>0912345678</code>.', 'Cela ne ressemble pas à un numéro de téléphone valide. Envoyez-le sous la forme <code>0912345678</code>.', 'ይህ ትክክለኛ የስልክ ቁጥር አይመስልም። እንደ <code>0912345678</code> ያለ ይላኩ።'],
  ['<b>Step 2 of 3</b> - send the <b>withdrawal account number</b> that is saved on your account (the mobile money number you withdraw to).', '<b>Étape 2 sur 3</b> - envoyez le <b>numéro du compte de retrait</b> enregistré sur votre compte (le numéro mobile money sur lequel vous retirez).', '<b>ደረጃ 2 ከ 3</b> - በመለያዎ ላይ የተቀመጠውን <b>የገንዘብ ማውጫ አካውንት ቁጥር</b> (ገንዘብ የሚያወጡበትን የሞባይል ገንዘብ ቁጥር) ይላኩ።'],
  ['Please send the withdrawal account number.', 'Veuillez envoyer le numéro du compte de retrait.', 'እባክዎ የገንዘብ ማውጫ አካውንት ቁጥሩን ይላኩ።'],
  ['<b>Step 3 of 3</b> - send the <b>name saved with that withdrawal account</b>, <b>exactly</b> as it was saved: capital and small letters must be the same.', '<b>Étape 3 sur 3</b> - envoyez le <b>nom enregistré avec ce compte de retrait</b>, <b>exactement</b> tel qu\'il a été enregistré : les majuscules et les minuscules doivent être identiques.', '<b>ደረጃ 3 ከ 3</b> - ከዚያ የገንዘብ ማውጫ አካውንት ጋር የተቀመጠውን <b>ስም</b> <b>በትክክል</b> እንደተቀመጠው ይላኩ፦ ትልልቅና ትንንሽ ፊደሎች አንድ መሆን አለባቸው።'],
  ['Too many unsuccessful tries. An agent will help you instead.', 'Trop de tentatives infructueuses. Un agent va vous aider à la place.', 'ብዙ ያልተሳኩ ሙከራዎች። በምትኩ አንድ ወኪል ይረዳዎታል።'],
  ['We could not verify those details. Check the account number, the withdrawal account number and the name (capitals and small letters count) and try again.', 'Nous n\'avons pas pu vérifier ces informations. Vérifiez le numéro de compte, le numéro du compte de retrait et le nom (les majuscules et les minuscules comptent), puis réessayez.', 'እነዚያን መረጃዎች ማረጋገጥ አልቻልንም። የመለያ ቁጥሩን፣ የገንዘብ ማውጫ አካውንት ቁጥሩን እና ስሙን (ትልልቅና ትንንሽ ፊደሎች ይቆጠራሉ) ያረጋግጡና እንደገና ይሞክሩ።'],
  ['{0} more try left.', 'Encore {0} tentative.', '{0} ሙከራ ቀርቷል።'],
  ['{0} more tries left.', 'Encore {0} tentatives.', '{0} ሙከራዎች ቀርተዋል።'],
  ['No more tries. An agent will help you.', 'Plus de tentatives. Un agent va vous aider.', 'ሙከራ አልቋል። አንድ ወኪል ይረዳዎታል።'],
  ['No more tries for today.', "Plus de tentatives pour aujourd'hui.", 'ለዛሬ ሙከራ አልቋል።'],
  ['This account needs a person to look at it. An agent will help you.', 'Ce compte nécessite l\'attention d\'une personne. Un agent va vous aider.', 'ይህ መለያ በሰው መታየት አለበት። አንድ ወኪል ይረዳዎታል።'],
  ['The password of this account was already reset through the bot in the last 24 hours. An agent will help you.', 'Le mot de passe de ce compte a déjà été réinitialisé via le bot au cours des dernières 24 heures. Un agent va vous aider.', 'የዚህ መለያ የይለፍ ቃል ባለፉት 24 ሰዓታት ውስጥ በቦቱ ቀድሞ ተቀይሯል። አንድ ወኪል ይረዳዎታል።'],
  ['Your details are correct. Password resets are handled by our agents.', 'Vos informations sont correctes. Les réinitialisations de mot de passe sont gérées par nos agents.', 'መረጃዎ ትክክል ነው። የይለፍ ቃል ለውጦች በወኪሎቻችን ይከናወናሉ።'],
  ['Your details are correct. Your request was sent to our team. You will receive your new password here as soon as it is approved.', 'Vos informations sont correctes. Votre demande a été envoyée à notre équipe. Vous recevrez votre nouveau mot de passe ici dès qu\'elle sera approuvée.', 'መረጃዎ ትክክል ነው። ጥያቄዎ ወደ ቡድናችን ተልኳል። ሲፈቀድ አዲሱን የይለፍ ቃልዎን እዚህ ያገኛሉ።'],
  ['Your password has been reset.\n\nLog in with:\nNumber: <code>{0}</code>\nNew password: <code>{1}</code>\n\nCapital and small letters count. Please change it in Account, Login Password, after you log in. For your safety this message deletes itself in 15 minutes.',
    'Votre mot de passe a été réinitialisé.\n\nConnectez-vous avec :\nNuméro : <code>{0}</code>\nNouveau mot de passe : <code>{1}</code>\n\nLes majuscules et les minuscules comptent. Veuillez le changer dans Compte, Mot de passe de connexion, après vous être connecté. Pour votre sécurité, ce message se supprime tout seul dans 15 minutes.',
    'የይለፍ ቃልዎ ተቀይሯል።\n\nበዚህ ይግቡ፦\nቁጥር፦ <code>{0}</code>\nአዲስ የይለፍ ቃል፦ <code>{1}</code>\n\nትልልቅና ትንንሽ ፊደሎች ይቆጠራሉ። ከገቡ በኋላ እባክዎ በመለያ፣ የመግቢያ የይለፍ ቃል ውስጥ ይቀይሩት። ለደህንነትዎ ይህ መልእክት በ15 ደቂቃ ውስጥ ራሱን ይሰርዛል።'],
  ['Your password reset request was not approved. An agent can help you if you send /start and choose Talk to an agent.', "Votre demande de réinitialisation du mot de passe n'a pas été approuvée. Un agent peut vous aider si vous envoyez /start et choisissez Parler à un agent.", 'የይለፍ ቃል ለውጥ ጥያቄዎ አልተፈቀደም። /start ልከው ከወኪል ጋር ተነጋገር ን ከመረጡ አንድ ወኪል ሊረዳዎ ይችላል።'],
  // ---- daily check-in ----
  ['Daily check-in is not available right now.', "Le pointage quotidien n'est pas disponible pour le moment.", 'ዕለታዊ ምዝገባ አሁን አይገኝም።'],
  ['Daily check-in: <b>{0}</b> once every day (it renews at midnight, Ethiopia time).\n\nSend your <b>account number</b> (the number you log in with), for example <code>0912345678</code>.\n\nSend /cancel to stop.',
    'Pointage quotidien : <b>{0}</b> une fois par jour (il se renouvelle à minuit, heure de l\'Éthiopie).\n\nEnvoyez votre <b>numéro de compte</b> (le numéro avec lequel vous vous connectez), par exemple <code>0912345678</code>.\n\nEnvoyez /cancel pour arrêter.',
    'ዕለታዊ ምዝገባ፦ በየቀኑ አንድ ጊዜ <b>{0}</b> (እኩለ ሌሊት ላይ ይታደሳል፣ በኢትዮጵያ ሰዓት)።\n\n<b>የመለያ ቁጥርዎን</b> (የሚገቡበትን ቁጥር) ይላኩ፣ ለምሳሌ <code>0912345678</code>።\n\nለማቆም /cancel ይላኩ።'],
  ['Too many unsuccessful tries. Please try again tomorrow, or choose Talk to an agent.', 'Trop de tentatives infructueuses. Veuillez réessayer demain, ou choisissez Parler à un agent.', 'ብዙ ያልተሳኩ ሙከራዎች። እባክዎ ነገ እንደገና ይሞክሩ፣ ወይም ከወኪል ጋር ተነጋገር ን ይምረጡ።'],
  ['We could not find an account with that number.', "Nous n'avons trouvé aucun compte avec ce numéro.", 'በዚህ ቁጥር መለያ አላገኘንም።'],
  ['<b>{0}</b> check-in done. <b>{1}</b> was added to your wallet.', '<b>{0}</b> pointage effectué. <b>{1}</b> ont été ajoutés à votre portefeuille.', '<b>{0}</b> ምዝገባ ተጠናቋል። <b>{1}</b> ወደ የኪስ ቦርሳዎ ተጨምሯል።'],
  ['Check-in streak: {0} day.', 'Série de pointages : {0} jour.', 'ተከታታይ ምዝገባ፦ {0} ቀን።'],
  ['Check-in streak: {0} days.', 'Série de pointages : {0} jours.', 'ተከታታይ ምዝገባ፦ {0} ቀናት።'],
  ['Come back tomorrow, after midnight (Ethiopia time).', "Revenez demain, après minuit (heure de l'Éthiopie).", 'ነገ ከእኩለ ሌሊት በኋላ (በኢትዮጵያ ሰዓት) ተመልሰው ይምጡ።'],
  ['<b>{0}</b> you already checked in today. Come back after midnight (Ethiopia time).', '<b>{0}</b> vous avez déjà pointé aujourd\'hui. Revenez après minuit (heure de l\'Éthiopie).', '<b>{0}</b> ዛሬ ቀድሞ ተመዝግበዋል። ከእኩለ ሌሊት በኋላ (በኢትዮጵያ ሰዓት) ተመልሰው ይምጡ።'],
  ['This account needs a person to look at it. Choose Talk to an agent.', 'Ce compte nécessite l\'attention d\'une personne. Choisissez Parler à un agent.', 'ይህ መለያ በሰው መታየት አለበት። ከወኪል ጋር ተነጋገር ን ይምረጡ።'],
  ['Check-in is not available right now.', "Le pointage n'est pas disponible pour le moment.", 'ምዝገባ አሁን አይገኝም።'],
  // ---- withdrawal reward ----
  ['Withdrawal rewards are not available right now.', "Les récompenses de retrait ne sont pas disponibles pour le moment.", 'የገንዘብ ማውጫ ሽልማቶች አሁን አይገኙም።'],
  ['Send the <b>withdrawal ID</b> of your completed withdrawal (you find it in Withdrawal Records, it starts with a letter and has numbers).\n\nReward: <b>{0}</b> per completed withdrawal.\n\nSend /cancel to stop.',
    'Envoyez l\'<b>identifiant de retrait</b> de votre retrait terminé (vous le trouvez dans l\'Historique des retraits, il commence par une lettre et contient des chiffres).\n\nRécompense : <b>{0}</b> par retrait terminé.\n\nEnvoyez /cancel pour arrêter.',
    'የተጠናቀቀውን የገንዘብ ማውጫዎን <b>መለያ ቁጥር</b> ይላኩ (በገንዘብ ማውጫ መዝገቦች ውስጥ ያገኙታል፣ በፊደል ይጀምራል ቁጥሮችም አሉት)።\n\nሽልማት፦ ለእያንዳንዱ ለተጠናቀቀ የገንዘብ ማውጫ <b>{0}</b>።\n\nለማቆም /cancel ይላኩ።'],
  ['That is not a withdrawal ID. It looks like <code>ETH2612081234567</code>.', "Ce n'est pas un identifiant de retrait. Il ressemble à <code>ETH2612081234567</code>.", 'ይህ የገንዘብ ማውጫ መለያ ቁጥር አይደለም። እንደ <code>ETH2612081234567</code> ያለ ነው።'],
  ['We could not find that withdrawal ID. Check it in Withdrawal Records and try again.', "Nous n'avons pas trouvé cet identifiant de retrait. Vérifiez-le dans l'Historique des retraits et réessayez.", 'ያንን የገንዘብ ማውጫ መለያ ቁጥር ማግኘት አልቻልንም። በገንዘብ ማውጫ መዝገቦች ውስጥ ያረጋግጡና እንደገና ይሞክሩ።'],
  ['{0} that withdrawal is not completed yet. Come back when it shows Successful.', "{0} ce retrait n'est pas encore terminé. Revenez lorsqu'il affiche Réussi.", '{0} ያ የገንዘብ ማውጫ ገና አልተጠናቀቀም። ስኬታማ ሲል ተመልሰው ይምጡ።'],
  ['{0} that withdrawal is older than {1} days, so it no longer earns a reward.', '{0} ce retrait date de plus de {1} jours, il ne donne donc plus droit à une récompense.', '{0} ያ የገንዘብ ማውጫ ከ{1} ቀናት በላይ ስለሆነ ሽልማት አያስገኝም።'],
  ['{0} the reward for that withdrawal was already added.', '{0} la récompense de ce retrait a déjà été ajoutée.', '{0} የዚያ የገንዘብ ማውጫ ሽልማት ቀድሞ ተጨምሯል።'],
  ["{0} this account reached today's reward limit ({1}). Try again tomorrow.", "{0} ce compte a atteint la limite de récompenses d'aujourd'hui ({1}). Réessayez demain.", '{0} ይህ መለያ የዛሬውን የሽልማት ገደብ ({1}) ደርሷል። ነገ እንደገና ይሞክሩ።'],
  ['This account cannot receive the reward. An agent can help you.', 'Ce compte ne peut pas recevoir la récompense. Un agent peut vous aider.', 'ይህ መለያ ሽልማቱን መቀበል አይችልም። አንድ ወኪል ሊረዳዎ ይችላል።'],
  ['<b>{0}</b> your reward of <b>{1}</b> has been added to your account.', '<b>{0}</b> votre récompense de <b>{1}</b> a été ajoutée à votre compte.', '<b>{0}</b> የ<b>{1}</b> ሽልማትዎ ወደ መለያዎ ተጨምሯል።'],
];

const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A prepared row: the English sentence as a pattern ({0} = any text) and its two translations.
const PREP = ROWS.map(([en, fr, am]) => {
  const parts = en.split(/\{(\d)\}/);   // text, index, text, index ... (the indexes are at odd places)
  let src = '^';
  for (let i = 0; i < parts.length; i++) src += i % 2 ? '([^\\n]*?)' : esc(parts[i]);
  src += '$';
  return { en, fr, am, re: new RegExp(src), n: (en.match(/\{\d\}/g) || []).length, len: en.length };
}).sort((a, b) => b.len - a.len);
const BY_EN = new Map(PREP.map(p => [p.en, p]));
const fill = (tpl, caps) => tpl.replace(/\{(\d)\}/g, (_, i) => (caps[Number(i)] !== undefined ? caps[Number(i)] : ''));

// one piece of text -> its translation, or null when no sentence of the table fits
function unit(text, lang) {
  if (!text || !/[A-Za-z]/.test(text.replace(/<[^>]*>/g, ''))) return text;   // nothing to translate (digits, a code ...)
  const exact = BY_EN.get(text); if (exact) return exact[lang];
  for (const p of PREP) { const m = p.re.exec(text); if (m) return fill(p[lang], m.slice(1)); }
  return null;
}
// A whole message: as one piece, else paragraph by paragraph, else line by line.
function translate(text, lang, onMiss) {
  if (lang === 'en' || !CODES.includes(lang) || typeof text !== 'string' || !text) return text;
  const whole = unit(text, lang); if (whole !== null) return whole;
  return text.split('\n\n').map(par => {
    const p = unit(par, lang); if (p !== null) return p;
    return par.split('\n').map(line => { const l = unit(line, lang); if (l !== null) return l; if (onMiss) onMiss(line); return line; }).join('\n');
  }).join('\n\n');
}
// the buttons of a message (inline keyboards) are translated too
function translateExtra(extra, lang, onMiss) {
  if (!extra || !extra.reply_markup || !Array.isArray(extra.reply_markup.inline_keyboard) || lang === 'en') return extra;
  const kb = extra.reply_markup.inline_keyboard.map(row => row.map(b => (b && typeof b.text === 'string' && /^[A-Za-z]/.test(b.text) && !/^Close #|^Close ticket/.test(b.text) ? Object.assign({}, b, { text: translate(b.text, lang, onMiss) }) : b)));
  return Object.assign({}, extra, { reply_markup: Object.assign({}, extra.reply_markup, { inline_keyboard: kb }) });
}
// which language a Telegram user most likely wants (their app language), English when unknown
function detect(from) {
  const c = String((from && from.language_code) || '').toLowerCase().split('-')[0];
  return CODES.includes(c) ? c : 'en';
}
module.exports = { LANGS, CODES, ROWS, translate, translateExtra, detect };
